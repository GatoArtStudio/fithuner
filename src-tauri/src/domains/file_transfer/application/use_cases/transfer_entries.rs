use std::sync::Arc;

use crate::domains::file_transfer::application::ports::{
    ConflictResolverPort, TransferEntriesUseCase, TransferFileSystemPort, TransferProgressPort,
};
use crate::domains::file_transfer::application::services::{
    EntryTransferrer, TransferPlanner, TreeTotals,
};
use crate::domains::file_transfer::domain::{
    CancellationToken, DestinationGuard, EntryKind, FileTransferError, TransferOutcome,
    TransferRequest,
};
use crate::domains::shared_kernel::location::Location;

pub struct TransferEntries {
    file_system: Arc<dyn TransferFileSystemPort>,
}

impl TransferEntries {
    pub fn new(file_system: Arc<dyn TransferFileSystemPort>) -> Self {
        Self { file_system }
    }

    fn canonical_source(&self, source: &Location) -> Result<Location, FileTransferError> {
        let (Some(parent), Some(name)) = (source.parent(), source.file_name()) else {
            return Err(FileTransferError::NotFound);
        };
        Ok(self.file_system.canonicalize(&parent)?.join(name)?)
    }
}

impl TransferEntriesUseCase for TransferEntries {
    fn execute(
        &self,
        request: TransferRequest,
        progress: &dyn TransferProgressPort,
        conflict_resolver: &dyn ConflictResolverPort,
        cancellation: &CancellationToken,
    ) -> Result<TransferOutcome, FileTransferError> {
        let destination = self
            .file_system
            .canonicalize(&request.destination_directory)?;
        if self.file_system.entry_info(&destination)?.kind != EntryKind::Directory {
            return Err(FileTransferError::InvalidDestination(
                "the destination is not a folder".into(),
            ));
        }
        let sources = request
            .sources
            .iter()
            .map(|source| self.canonical_source(source))
            .collect::<Result<Vec<_>, _>>()?;
        DestinationGuard::ensure_not_inside_sources(&sources, &destination)?;

        let totals = sources
            .iter()
            .map(|source| TransferPlanner::measure(self.file_system.as_ref(), source, cancellation))
            .fold(TreeTotals::default(), TreeTotals::plus);

        Ok(EntryTransferrer::new(
            self.file_system.as_ref(),
            progress,
            conflict_resolver,
            cancellation,
            request.mode,
            totals,
        )
        .run(&sources, &destination))
    }
}

#[cfg(test)]
mod tests {
    use std::collections::VecDeque;
    use std::path::{Path, PathBuf};
    use std::sync::Mutex;

    use super::*;
    use crate::domains::file_transfer::application::services::FakeTransferFileSystem;
    use crate::domains::file_transfer::domain::{
        ConflictDecision, ConflictResolution, EntryInfo, TransferConflict, TransferMode,
        TransferProgress,
    };

    #[derive(Default)]
    struct ScriptedResolver {
        decisions: Mutex<VecDeque<ConflictDecision>>,
        questions: Mutex<Vec<TransferConflict>>,
    }

    impl ScriptedResolver {
        fn answering(decisions: &[(ConflictResolution, bool)]) -> Self {
            Self {
                decisions: Mutex::new(
                    decisions
                        .iter()
                        .map(|(resolution, apply_to_all)| ConflictDecision {
                            resolution: *resolution,
                            apply_to_all: *apply_to_all,
                        })
                        .collect(),
                ),
                questions: Mutex::default(),
            }
        }

        fn question_count(&self) -> usize {
            self.questions.lock().unwrap().len()
        }
    }

    impl ConflictResolverPort for ScriptedResolver {
        fn resolve(&self, conflict: &TransferConflict) -> ConflictDecision {
            self.questions.lock().unwrap().push(conflict.clone());
            self.decisions
                .lock()
                .unwrap()
                .pop_front()
                .unwrap_or(ConflictDecision {
                    resolution: ConflictResolution::Skip,
                    apply_to_all: false,
                })
        }
    }

    #[derive(Default)]
    struct RecordingProgress {
        reports: Mutex<Vec<TransferProgress>>,
    }

    impl TransferProgressPort for RecordingProgress {
        fn report(&self, progress: &TransferProgress) {
            self.reports.lock().unwrap().push(progress.clone());
        }
    }

    fn run(
        file_system: &Arc<FakeTransferFileSystem>,
        mode: TransferMode,
        sources: &[&str],
        destination: &str,
        resolver: &ScriptedResolver,
    ) -> Result<TransferOutcome, FileTransferError> {
        run_with(
            file_system,
            mode,
            sources,
            destination,
            resolver,
            &RecordingProgress::default(),
            &CancellationToken::default(),
        )
    }

    fn run_with(
        file_system: &Arc<FakeTransferFileSystem>,
        mode: TransferMode,
        sources: &[&str],
        destination: &str,
        resolver: &ScriptedResolver,
        progress: &RecordingProgress,
        cancellation: &CancellationToken,
    ) -> Result<TransferOutcome, FileTransferError> {
        TransferEntries::new(file_system.clone()).execute(
            TransferRequest {
                sources: sources.iter().map(|source| local(source)).collect(),
                destination_directory: local(destination),
                mode,
            },
            progress,
            resolver,
            cancellation,
        )
    }

    fn local(path: &str) -> Location {
        Location::from(PathBuf::from(path))
    }

    fn fixture() -> Arc<FakeTransferFileSystem> {
        let file_system = Arc::new(FakeTransferFileSystem::new());
        file_system.add_directory("/dest");
        file_system
    }

    #[test]
    fn copies_a_file_and_reports_progress() {
        let file_system = fixture();
        file_system.add_file("/src/a.txt", 100);
        let progress = RecordingProgress::default();

        let outcome = run_with(
            &file_system,
            TransferMode::Copy,
            &["/src/a.txt"],
            "/dest",
            &ScriptedResolver::default(),
            &progress,
            &CancellationToken::default(),
        )
        .unwrap();

        assert_eq!(file_system.file_size("/dest/a.txt"), Some(100));
        assert!(file_system.contains("/src/a.txt"));
        assert_eq!(outcome.transferred_files, 1);
        let last_report = progress.reports.lock().unwrap().last().cloned().unwrap();
        assert_eq!(
            (last_report.bytes_done, last_report.bytes_total),
            (100, 100)
        );
        assert_eq!((last_report.files_done, last_report.files_total), (1, 1));
    }

    #[test]
    fn copies_a_folder_tree_including_empty_folders() {
        let file_system = fixture();
        file_system.add_file("/src/album/one.jpg", 10);
        file_system.add_file("/src/album/inner/two.jpg", 20);
        file_system.add_directory("/src/album/empty");

        run(
            &file_system,
            TransferMode::Copy,
            &["/src/album"],
            "/dest",
            &ScriptedResolver::default(),
        )
        .unwrap();

        assert_eq!(file_system.file_size("/dest/album/one.jpg"), Some(10));
        assert_eq!(file_system.file_size("/dest/album/inner/two.jpg"), Some(20));
        assert!(file_system.contains("/dest/album/empty"));
    }

    #[test]
    fn replace_overwrites_the_target_file() {
        let file_system = fixture();
        file_system.add_file("/src/a.txt", 100);
        file_system.add_file("/dest/a.txt", 5);
        let resolver = ScriptedResolver::answering(&[(ConflictResolution::Replace, false)]);

        run(
            &file_system,
            TransferMode::Copy,
            &["/src/a.txt"],
            "/dest",
            &resolver,
        )
        .unwrap();

        assert_eq!(file_system.file_size("/dest/a.txt"), Some(100));
    }

    #[test]
    fn skip_keeps_the_target_and_records_the_skipped_source() {
        let file_system = fixture();
        file_system.add_file("/src/a.txt", 100);
        file_system.add_file("/dest/a.txt", 5);
        let resolver = ScriptedResolver::answering(&[(ConflictResolution::Skip, false)]);

        let outcome = run(
            &file_system,
            TransferMode::Copy,
            &["/src/a.txt"],
            "/dest",
            &resolver,
        )
        .unwrap();

        assert_eq!(file_system.file_size("/dest/a.txt"), Some(5));
        assert_eq!(outcome.skipped, vec![local("/src/a.txt")]);
    }

    #[test]
    fn keep_both_creates_a_numbered_copy() {
        let file_system = fixture();
        file_system.add_file("/src/a.txt", 100);
        file_system.add_file("/dest/a.txt", 5);
        let resolver = ScriptedResolver::answering(&[(ConflictResolution::KeepBoth, false)]);

        run(
            &file_system,
            TransferMode::Copy,
            &["/src/a.txt"],
            "/dest",
            &resolver,
        )
        .unwrap();

        assert_eq!(file_system.file_size("/dest/a.txt"), Some(5));
        assert_eq!(file_system.file_size("/dest/a (2).txt"), Some(100));
    }

    #[test]
    fn keep_both_fails_instead_of_inventing_a_name_when_the_folder_cannot_be_listed() {
        let file_system = fixture();
        file_system.add_file("/src/a.txt", 100);
        file_system.add_file("/dest/a.txt", 5);
        file_system.make_unreadable("/dest");
        let resolver = ScriptedResolver::answering(&[(ConflictResolution::KeepBoth, false)]);

        let outcome = run(
            &file_system,
            TransferMode::Copy,
            &["/src/a.txt"],
            "/dest",
            &resolver,
        )
        .unwrap();

        assert!(!file_system.contains("/dest/a (2).txt"));
        assert_eq!(outcome.failed.len(), 1);
        assert!(outcome.transferred.is_empty());
    }

    #[test]
    fn apply_to_all_asks_only_once() {
        let file_system = fixture();
        file_system.add_file("/src/a.txt", 1);
        file_system.add_file("/src/b.txt", 2);
        file_system.add_file("/dest/a.txt", 9);
        file_system.add_file("/dest/b.txt", 9);
        let resolver = ScriptedResolver::answering(&[(ConflictResolution::Replace, true)]);

        run(
            &file_system,
            TransferMode::Copy,
            &["/src/a.txt", "/src/b.txt"],
            "/dest",
            &resolver,
        )
        .unwrap();

        assert_eq!(resolver.question_count(), 1);
        assert_eq!(file_system.file_size("/dest/a.txt"), Some(1));
        assert_eq!(file_system.file_size("/dest/b.txt"), Some(2));
    }

    #[test]
    fn merges_folders_without_asking_and_only_asks_for_conflicting_files() {
        let file_system = fixture();
        file_system.add_file("/src/album/new.jpg", 1);
        file_system.add_file("/src/album/same.jpg", 2);
        file_system.add_file("/dest/album/same.jpg", 9);
        file_system.add_file("/dest/album/old.jpg", 3);
        let resolver = ScriptedResolver::answering(&[(ConflictResolution::Skip, false)]);

        run(
            &file_system,
            TransferMode::Copy,
            &["/src/album"],
            "/dest",
            &resolver,
        )
        .unwrap();

        assert_eq!(resolver.question_count(), 1);
        assert_eq!(file_system.file_size("/dest/album/new.jpg"), Some(1));
        assert_eq!(file_system.file_size("/dest/album/old.jpg"), Some(3));
        assert_eq!(file_system.file_size("/dest/album/same.jpg"), Some(9));
    }

    #[test]
    fn copying_into_the_same_folder_creates_a_numbered_copy_without_asking() {
        let file_system = fixture();
        file_system.add_file("/dest/a.txt", 7);
        let resolver = ScriptedResolver::default();

        run(
            &file_system,
            TransferMode::Copy,
            &["/dest/a.txt"],
            "/dest",
            &resolver,
        )
        .unwrap();

        assert_eq!(file_system.file_size("/dest/a (2).txt"), Some(7));
        assert_eq!(resolver.question_count(), 0);
    }

    #[test]
    fn moving_on_the_same_device_renames_the_source() {
        let file_system = fixture();
        file_system.add_file("/src/album/one.jpg", 10);

        let outcome = run(
            &file_system,
            TransferMode::Move,
            &["/src/album"],
            "/dest",
            &ScriptedResolver::default(),
        )
        .unwrap();

        assert!(!file_system.contains("/src/album"));
        assert_eq!(file_system.file_size("/dest/album/one.jpg"), Some(10));
        assert_eq!(outcome.transferred_files, 1);
    }

    #[test]
    fn moving_across_devices_copies_then_deletes_the_source() {
        let file_system = Arc::new(FakeTransferFileSystem::new().on_another_device());
        file_system.add_directory("/dest");
        file_system.add_file("/src/album/one.jpg", 10);

        run(
            &file_system,
            TransferMode::Move,
            &["/src/album"],
            "/dest",
            &ScriptedResolver::default(),
        )
        .unwrap();

        assert!(!file_system.contains("/src/album"));
        assert_eq!(file_system.file_size("/dest/album/one.jpg"), Some(10));
    }

    #[test]
    fn a_skipped_file_keeps_the_source_folder_of_a_move() {
        let file_system = Arc::new(FakeTransferFileSystem::new().on_another_device());
        file_system.add_file("/src/album/one.jpg", 10);
        file_system.add_file("/dest/album/one.jpg", 99);
        let resolver = ScriptedResolver::answering(&[(ConflictResolution::Skip, false)]);

        run(
            &file_system,
            TransferMode::Move,
            &["/src/album"],
            "/dest",
            &resolver,
        )
        .unwrap();

        assert!(file_system.contains("/src/album/one.jpg"));
        assert_eq!(file_system.file_size("/dest/album/one.jpg"), Some(99));
    }

    #[test]
    fn moving_into_the_same_folder_does_nothing() {
        let file_system = fixture();
        file_system.add_file("/dest/a.txt", 7);

        let outcome = run(
            &file_system,
            TransferMode::Move,
            &["/dest/a.txt"],
            "/dest",
            &ScriptedResolver::default(),
        )
        .unwrap();

        assert_eq!(file_system.file_size("/dest/a.txt"), Some(7));
        assert_eq!(outcome.transferred_files, 0);
    }

    #[test]
    fn rejects_a_destination_inside_a_source_folder() {
        let file_system = fixture();
        file_system.add_file("/src/album/one.jpg", 1);
        file_system.add_directory("/src/album/inner");

        let result = run(
            &file_system,
            TransferMode::Copy,
            &["/src/album"],
            "/src/album/inner",
            &ScriptedResolver::default(),
        );

        assert!(matches!(
            result,
            Err(FileTransferError::InvalidDestination(_))
        ));
    }

    #[test]
    fn a_cancel_decision_stops_the_remaining_sources() {
        let file_system = fixture();
        file_system.add_file("/src/a.txt", 1);
        file_system.add_file("/src/b.txt", 2);
        file_system.add_file("/dest/a.txt", 9);
        let resolver = ScriptedResolver::answering(&[(ConflictResolution::Cancel, false)]);

        let outcome = run(
            &file_system,
            TransferMode::Copy,
            &["/src/a.txt", "/src/b.txt"],
            "/dest",
            &resolver,
        )
        .unwrap();

        assert!(outcome.cancelled);
        assert!(!file_system.contains("/dest/b.txt"));
        assert_eq!(file_system.file_size("/dest/a.txt"), Some(9));
    }

    #[test]
    fn an_already_cancelled_token_transfers_nothing() {
        let file_system = fixture();
        file_system.add_file("/src/a.txt", 1);
        let cancellation = CancellationToken::default();
        cancellation.cancel();

        let outcome = run_with(
            &file_system,
            TransferMode::Copy,
            &["/src/a.txt"],
            "/dest",
            &ScriptedResolver::default(),
            &RecordingProgress::default(),
            &cancellation,
        )
        .unwrap();

        assert!(outcome.cancelled);
        assert!(!file_system.contains("/dest/a.txt"));
    }

    #[test]
    fn collects_failures_and_keeps_transferring_the_rest() {
        let file_system = fixture();
        file_system.add_file("/src/locked.txt", 1);
        file_system.add_file("/src/fine.txt", 2);
        file_system.make_unreadable("/src/locked.txt");

        let outcome = run(
            &file_system,
            TransferMode::Copy,
            &["/src/locked.txt", "/src/fine.txt"],
            "/dest",
            &ScriptedResolver::default(),
        )
        .unwrap();

        assert_eq!(file_system.file_size("/dest/fine.txt"), Some(2));
        assert_eq!(
            outcome.failed,
            vec![(
                local("/src/locked.txt"),
                FileTransferError::PermissionDenied
            )]
        );
    }

    fn entries(outcome: &TransferOutcome) -> Vec<(String, String)> {
        outcome
            .transferred
            .iter()
            .map(|entry| {
                (
                    entry.from.to_string().replace('\\', "/"),
                    entry.to.to_string().replace('\\', "/"),
                )
            })
            .collect()
    }

    #[test]
    fn reports_where_a_copy_was_created() {
        let file_system = fixture();
        file_system.add_file("/src/a.txt", 1);
        file_system.add_file("/src/b.txt", 1);

        let outcome = run(
            &file_system,
            TransferMode::Copy,
            &["/src/a.txt", "/src/b.txt"],
            "/dest",
            &ScriptedResolver::default(),
        )
        .unwrap();

        assert_eq!(
            entries(&outcome),
            vec![
                ("/src/a.txt".into(), "/dest/a.txt".into()),
                ("/src/b.txt".into(), "/dest/b.txt".into())
            ]
        );
    }

    #[test]
    fn reports_a_fast_move_and_a_move_across_devices() {
        let file_system = fixture();
        file_system.add_file("/src/a.txt", 1);
        let fast = run(
            &file_system,
            TransferMode::Move,
            &["/src/a.txt"],
            "/dest",
            &ScriptedResolver::default(),
        )
        .unwrap();
        assert_eq!(
            entries(&fast),
            vec![("/src/a.txt".into(), "/dest/a.txt".into())]
        );

        let slow_system = Arc::new(FakeTransferFileSystem::new().on_another_device());
        slow_system.add_directory("/dest");
        slow_system.add_file("/src/album/one.jpg", 10);
        let slow = run(
            &slow_system,
            TransferMode::Move,
            &["/src/album"],
            "/dest",
            &ScriptedResolver::default(),
        )
        .unwrap();
        assert_eq!(
            entries(&slow),
            vec![("/src/album".into(), "/dest/album".into())]
        );
    }

    #[test]
    fn reports_the_numbered_name_when_both_are_kept() {
        let file_system = fixture();
        file_system.add_file("/src/a.txt", 100);
        file_system.add_file("/dest/a.txt", 5);
        let resolver = ScriptedResolver::answering(&[(ConflictResolution::KeepBoth, false)]);

        let outcome = run(
            &file_system,
            TransferMode::Copy,
            &["/src/a.txt"],
            "/dest",
            &resolver,
        )
        .unwrap();

        assert_eq!(
            entries(&outcome),
            vec![("/src/a.txt".into(), "/dest/a (2).txt".into())]
        );
    }

    #[test]
    fn reports_the_numbered_copy_made_in_the_same_folder() {
        let file_system = fixture();
        file_system.add_file("/dest/a.txt", 7);

        let outcome = run(
            &file_system,
            TransferMode::Copy,
            &["/dest/a.txt"],
            "/dest",
            &ScriptedResolver::default(),
        )
        .unwrap();

        assert_eq!(
            entries(&outcome),
            vec![("/dest/a.txt".into(), "/dest/a (2).txt".into())]
        );
    }

    #[test]
    fn leaves_out_replacements_merges_skips_and_incomplete_moves() {
        let file_system = fixture();
        file_system.add_file("/src/a.txt", 100);
        file_system.add_file("/dest/a.txt", 5);
        let replaced = run(
            &file_system,
            TransferMode::Copy,
            &["/src/a.txt"],
            "/dest",
            &ScriptedResolver::answering(&[(ConflictResolution::Replace, false)]),
        )
        .unwrap();
        assert!(replaced.transferred.is_empty());

        let merge_system = fixture();
        merge_system.add_file("/src/album/one.jpg", 1);
        merge_system.add_file("/dest/album/two.jpg", 1);
        let merged = run(
            &merge_system,
            TransferMode::Copy,
            &["/src/album"],
            "/dest",
            &ScriptedResolver::default(),
        )
        .unwrap();
        assert!(merged.transferred.is_empty());

        let skip_system = fixture();
        skip_system.add_file("/src/a.txt", 100);
        skip_system.add_file("/dest/a.txt", 5);
        let skipped = run(
            &skip_system,
            TransferMode::Copy,
            &["/src/a.txt"],
            "/dest",
            &ScriptedResolver::answering(&[(ConflictResolution::Skip, false)]),
        )
        .unwrap();
        assert!(skipped.transferred.is_empty());

        let partial_system = Arc::new(FakeTransferFileSystem::new().on_another_device());
        partial_system.add_file("/src/album/one.jpg", 10);
        partial_system.add_file("/dest/album/one.jpg", 99);
        let partial = run(
            &partial_system,
            TransferMode::Move,
            &["/src/album"],
            "/dest",
            &ScriptedResolver::answering(&[(ConflictResolution::Skip, false)]),
        )
        .unwrap();
        assert!(partial.transferred.is_empty());
    }

    #[test]
    fn a_move_keeps_a_file_that_appears_in_the_source_during_the_copy() {
        let file_system = Arc::new(FakeTransferFileSystem::new().on_another_device());
        file_system.add_directory("/dest");
        file_system.add_file("/src/album/one.jpg", 10);
        file_system.add_file_during_copy_of("/src/album/one.jpg", "/src/album/late.jpg");

        let outcome = run(
            &file_system,
            TransferMode::Move,
            &["/src/album"],
            "/dest",
            &ScriptedResolver::default(),
        )
        .unwrap();

        assert_eq!(file_system.file_size("/dest/album/one.jpg"), Some(10));
        assert!(!file_system.contains("/src/album/one.jpg"));
        assert_eq!(file_system.file_size("/src/album/late.jpg"), Some(1));
        assert!(file_system.contains("/src/album"));
        assert!(outcome.failed.iter().any(|(path, error)| {
            *path == local("/src/album")
                && error
                    .to_string()
                    .contains("Some items were added during the move and were kept")
        }));
    }

    #[test]
    fn moving_a_folder_into_its_parent_loses_nothing_when_it_holds_a_folder_of_the_same_name() {
        let file_system = Arc::new(FakeTransferFileSystem::new().on_another_device());
        file_system.add_directory("/x");
        file_system.add_file("/x/data/data/a.txt", 3);
        file_system.add_file("/x/data/data/data/f.txt", 11);

        run(
            &file_system,
            TransferMode::Move,
            &["/x/data/data"],
            "/x",
            &ScriptedResolver::default(),
        )
        .unwrap();

        assert_eq!(file_system.file_size("/x/data/a.txt"), Some(3));
        assert_eq!(file_system.file_size("/x/data/data/f.txt"), Some(11));
    }

    /// A tree `depth` folders deep with one file at the bottom. Its entries are made on demand, so a deep
    /// tree costs nothing to build.
    struct DeepChain {
        depth: usize,
    }

    impl DeepChain {
        fn level_of(&self, location: &Location) -> Option<usize> {
            let path = location.as_local()?;
            let below = path.strip_prefix("/deep").ok()?;
            Some(below.components().count())
        }

        fn folder() -> EntryInfo {
            EntryInfo {
                kind: EntryKind::Directory,
                size_in_bytes: 0,
                modified_at_millis: None,
            }
        }
    }

    impl TransferFileSystemPort for DeepChain {
        fn entry_info(&self, location: &Location) -> Result<EntryInfo, FileTransferError> {
            if location.as_local() == Some(Path::new("/dest")) {
                return Ok(Self::folder());
            }
            match self.level_of(location) {
                Some(level) if level < self.depth => Ok(Self::folder()),
                Some(level) if level == self.depth => Ok(EntryInfo {
                    kind: EntryKind::File,
                    size_in_bytes: 1,
                    modified_at_millis: None,
                }),
                _ => Err(FileTransferError::NotFound),
            }
        }

        fn exists(&self, location: &Location) -> Result<bool, FileTransferError> {
            Ok(self.entry_info(location).is_ok())
        }

        fn read_children(&self, directory: &Location) -> Result<Vec<Location>, FileTransferError> {
            match self.level_of(directory) {
                Some(level) if level < self.depth => {
                    Ok(vec![directory.join("d").map_err(FileTransferError::from)?])
                }
                _ => Ok(Vec::new()),
            }
        }

        fn canonicalize(&self, location: &Location) -> Result<Location, FileTransferError> {
            Ok(location.clone())
        }

        fn create_directory(&self, _location: &Location) -> Result<(), FileTransferError> {
            Err(FileTransferError::Unexpected("not used".into()))
        }

        fn rename(&self, _from: &Location, _to: &Location) -> Result<(), FileTransferError> {
            Err(FileTransferError::CrossesDevices)
        }

        fn remove_entry(&self, _location: &Location) -> Result<(), FileTransferError> {
            Err(FileTransferError::Unexpected("not used".into()))
        }

        fn remove_empty_directory(&self, _location: &Location) -> Result<(), FileTransferError> {
            Err(FileTransferError::Unexpected("not used".into()))
        }

        fn copy_symlink(
            &self,
            _source: &Location,
            _target: &Location,
        ) -> Result<(), FileTransferError> {
            Err(FileTransferError::Unexpected("not used".into()))
        }

        fn is_same_folder(
            &self,
            _source: &Location,
            _target: &Location,
        ) -> Result<bool, FileTransferError> {
            Ok(false)
        }

        fn copy_file(
            &self,
            _source: &Location,
            _target: &Location,
            _on_chunk: &mut dyn FnMut(u64) -> bool,
        ) -> Result<(), FileTransferError> {
            Err(FileTransferError::Unexpected("not used".into()))
        }
    }

    #[test]
    fn a_tree_nested_past_the_limit_is_measured_without_running_out_of_stack() {
        let file_system = Arc::new(DeepChain { depth: 100_000 });

        let outcome = TransferEntries::new(file_system)
            .execute(
                TransferRequest {
                    sources: vec![local("/deep")],
                    destination_directory: local("/dest"),
                    mode: TransferMode::Copy,
                },
                &RecordingProgress::default(),
                &ScriptedResolver::default(),
                &CancellationToken::default(),
            )
            .unwrap();

        assert!(!outcome.cancelled);
    }

    #[test]
    fn a_tree_nested_past_the_limit_is_measured_without_running_out_of_stack_and_honours_a_cancel()
    {
        let file_system = Arc::new(DeepChain { depth: 100_000 });
        let cancellation = CancellationToken::default();
        cancellation.cancel();

        let outcome = TransferEntries::new(file_system)
            .execute(
                TransferRequest {
                    sources: vec![local("/deep")],
                    destination_directory: local("/dest"),
                    mode: TransferMode::Copy,
                },
                &RecordingProgress::default(),
                &ScriptedResolver::default(),
                &cancellation,
            )
            .unwrap();

        assert!(outcome.cancelled);
    }

    #[test]
    fn names_that_differ_only_in_case_never_replace_each_other_on_a_case_insensitive_disk() {
        let file_system = Arc::new(FakeTransferFileSystem::new().ignoring_case());
        file_system.add_directory("/dest");
        file_system.add_file("/a/Notes.txt", 1);
        file_system.add_file("/b/notes.txt", 2);
        let resolver = ScriptedResolver::answering(&[(ConflictResolution::Replace, true)]);

        run(
            &file_system,
            TransferMode::Copy,
            &["/a/Notes.txt", "/b/notes.txt"],
            "/dest",
            &resolver,
        )
        .unwrap();

        assert_eq!(file_system.file_size("/dest/Notes.txt"), Some(1));
        assert_eq!(file_system.file_size("/dest/notes (2).txt"), Some(2));
        assert_eq!(resolver.question_count(), 0);
    }

    #[test]
    fn moving_names_that_differ_only_in_case_keeps_both_files() {
        let file_system = Arc::new(FakeTransferFileSystem::new().ignoring_case());
        file_system.add_directory("/dest");
        file_system.add_file("/a/Notes.txt", 1);
        file_system.add_file("/b/notes.txt", 2);
        let resolver = ScriptedResolver::answering(&[(ConflictResolution::Replace, true)]);

        run(
            &file_system,
            TransferMode::Move,
            &["/a/Notes.txt", "/b/notes.txt"],
            "/dest",
            &resolver,
        )
        .unwrap();

        assert!(!file_system.contains("/a/Notes.txt"));
        assert!(!file_system.contains("/b/notes.txt"));
        assert_eq!(file_system.file_size("/dest/Notes.txt"), Some(1));
        assert_eq!(file_system.file_size("/dest/notes (2).txt"), Some(2));
    }

    #[test]
    fn folders_that_differ_only_in_case_are_not_merged_on_a_case_insensitive_disk() {
        let file_system = Arc::new(FakeTransferFileSystem::new().ignoring_case());
        file_system.add_directory("/dest");
        file_system.add_file("/a/Dir/x.txt", 1);
        file_system.add_file("/b/dir/y.txt", 2);
        let resolver = ScriptedResolver::default();

        run(
            &file_system,
            TransferMode::Copy,
            &["/a/Dir", "/b/dir"],
            "/dest",
            &resolver,
        )
        .unwrap();

        assert_eq!(file_system.file_size("/dest/Dir/x.txt"), Some(1));
        assert_eq!(file_system.file_size("/dest/dir (2)/y.txt"), Some(2));
        assert!(!file_system.contains("/dest/Dir/y.txt"));
        assert_eq!(resolver.question_count(), 0);
    }

    #[test]
    fn names_that_differ_only_in_case_are_two_files_on_a_case_sensitive_disk() {
        let file_system = fixture();
        file_system.add_file("/a/Notes.txt", 1);
        file_system.add_file("/b/notes.txt", 2);
        let resolver = ScriptedResolver::default();

        run(
            &file_system,
            TransferMode::Copy,
            &["/a/Notes.txt", "/b/notes.txt"],
            "/dest",
            &resolver,
        )
        .unwrap();

        assert_eq!(file_system.file_size("/dest/Notes.txt"), Some(1));
        assert_eq!(file_system.file_size("/dest/notes.txt"), Some(2));
        assert_eq!(resolver.question_count(), 0);
    }

    #[test]
    fn merging_into_a_folder_that_was_already_there_still_works_on_a_case_insensitive_disk() {
        let file_system = Arc::new(FakeTransferFileSystem::new().ignoring_case());
        file_system.add_directory("/dest");
        file_system.add_file("/src/album/new.jpg", 1);
        file_system.add_file("/dest/album/old.jpg", 3);
        let resolver = ScriptedResolver::default();

        run(
            &file_system,
            TransferMode::Copy,
            &["/src/album"],
            "/dest",
            &resolver,
        )
        .unwrap();

        assert_eq!(file_system.file_size("/dest/album/new.jpg"), Some(1));
        assert_eq!(file_system.file_size("/dest/album/old.jpg"), Some(3));
        assert_eq!(resolver.question_count(), 0);
    }

    /// A disk where `alias` is another spelling of `stored` (as Unicode normalization makes it on some
    /// systems). The listing shows only the stored spelling.
    struct AliasedDisk {
        inner: Arc<FakeTransferFileSystem>,
        alias: PathBuf,
        stored: PathBuf,
    }

    impl AliasedDisk {
        fn stored_name(&self, location: &Location) -> Location {
            match location.as_local() {
                Some(path) if path == self.alias.as_path() => Location::from(self.stored.clone()),
                _ => location.clone(),
            }
        }
    }

    impl TransferFileSystemPort for AliasedDisk {
        fn entry_info(&self, location: &Location) -> Result<EntryInfo, FileTransferError> {
            self.inner.entry_info(&self.stored_name(location))
        }

        fn exists(&self, location: &Location) -> Result<bool, FileTransferError> {
            self.inner.exists(&self.stored_name(location))
        }

        fn read_children(&self, directory: &Location) -> Result<Vec<Location>, FileTransferError> {
            self.inner.read_children(&self.stored_name(directory))
        }

        fn canonicalize(&self, location: &Location) -> Result<Location, FileTransferError> {
            self.inner.canonicalize(&self.stored_name(location))
        }

        fn create_directory(&self, location: &Location) -> Result<(), FileTransferError> {
            self.inner.create_directory(&self.stored_name(location))
        }

        fn rename(&self, from: &Location, to: &Location) -> Result<(), FileTransferError> {
            self.inner
                .rename(&self.stored_name(from), &self.stored_name(to))
        }

        fn remove_entry(&self, location: &Location) -> Result<(), FileTransferError> {
            self.inner.remove_entry(&self.stored_name(location))
        }

        fn remove_empty_directory(&self, location: &Location) -> Result<(), FileTransferError> {
            self.inner
                .remove_empty_directory(&self.stored_name(location))
        }

        fn copy_symlink(
            &self,
            source: &Location,
            target: &Location,
        ) -> Result<(), FileTransferError> {
            self.inner
                .copy_symlink(&self.stored_name(source), &self.stored_name(target))
        }

        fn is_same_folder(
            &self,
            source: &Location,
            target: &Location,
        ) -> Result<bool, FileTransferError> {
            self.inner.is_same_folder(source, target)
        }

        fn copy_file(
            &self,
            source: &Location,
            target: &Location,
            on_chunk: &mut dyn FnMut(u64) -> bool,
        ) -> Result<(), FileTransferError> {
            self.inner.copy_file(
                &self.stored_name(source),
                &self.stored_name(target),
                on_chunk,
            )
        }
    }

    #[test]
    fn another_spelling_of_a_file_written_by_this_transfer_never_replaces_it() {
        let inner = Arc::new(FakeTransferFileSystem::new());
        inner.add_directory("/dest");
        inner.add_file("/a/caf\u{e9}.txt", 1);
        inner.add_file("/b/cafe\u{301}.txt", 2);
        let disk = AliasedDisk {
            inner: inner.clone(),
            alias: PathBuf::from("/dest/cafe\u{301}.txt"),
            stored: PathBuf::from("/dest/caf\u{e9}.txt"),
        };
        let resolver = ScriptedResolver::answering(&[(ConflictResolution::Replace, true)]);

        TransferEntries::new(Arc::new(disk))
            .execute(
                TransferRequest {
                    sources: vec![local("/a/caf\u{e9}.txt"), local("/b/cafe\u{301}.txt")],
                    destination_directory: local("/dest"),
                    mode: TransferMode::Copy,
                },
                &RecordingProgress::default(),
                &resolver,
                &CancellationToken::default(),
            )
            .unwrap();

        assert_eq!(inner.file_size("/dest/caf\u{e9}.txt"), Some(1));
        assert_eq!(inner.file_size("/dest/cafe\u{301} (2).txt"), Some(2));
        assert_eq!(resolver.question_count(), 0);
    }
}
