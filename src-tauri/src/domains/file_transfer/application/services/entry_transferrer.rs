use std::collections::{HashMap, HashSet};
use std::ffi::OsStr;
use std::path::PathBuf;

use crate::domains::file_transfer::application::ports::{
    ConflictResolverPort, TransferFileSystemPort, TransferProgressPort,
};
use crate::domains::file_transfer::application::services::{
    MAX_FOLDER_DEPTH, TransferPlanner, TreeTotals,
};
use crate::domains::file_transfer::domain::{
    CancellationToken, ConflictResolution, DestinationGuard, EntryInfo, EntryKind,
    FileTransferError, LocalPlatform, TransferConflict, TransferMode, TransferOutcome,
    TransferProgress, TransferredEntry, check_local_entry_name,
};
use crate::domains::shared_kernel::location::Location;
use crate::domains::shared_kernel::naming::next_available_name;

const LINK_BETWEEN_SYSTEMS_MESSAGE: &str =
    "Symbolic links can only be copied inside one server or this computer";
const FOLDER_TOO_DEEP_MESSAGE: &str = "The folders nest too deeply to copy safely";
const ADDED_DURING_MOVE_MESSAGE: &str = "Some items were added during the move and were kept";
/// How many names are tried for a copy before giving up, when every candidate is taken on disk.
const MAX_NAME_ATTEMPTS: usize = 10_000;

pub struct EntryTransferrer<'a> {
    file_system: &'a dyn TransferFileSystemPort,
    progress_port: &'a dyn TransferProgressPort,
    conflict_resolver: &'a dyn ConflictResolverPort,
    cancellation: &'a CancellationToken,
    mode: TransferMode,
    progress: TransferProgress,
    remembered_resolution: Option<ConflictResolution>,
    outcome: TransferOutcome,
    is_top_level_pending: bool,
    created_top_level: Option<Location>,
    connection_lost: bool,
    platform: LocalPlatform,
    folder_depth: usize,
    /// Source files copied for the top level item being moved. They are deleted only once the whole item is copied.
    copied_leaves: Vec<Location>,
    /// Source folders entered for the top level item being moved, in the order they were entered.
    entered_folders: Vec<Location>,
    /// Folded paths of every target this transfer created or wrote. Such a target is never replaced or merged.
    written_targets: HashSet<String>,
    /// Folded names in each folder before this transfer first wrote into it. `None` when it could not be listed.
    folder_listings: HashMap<String, Option<HashSet<String>>>,
}

impl<'a> EntryTransferrer<'a> {
    pub fn new(
        file_system: &'a dyn TransferFileSystemPort,
        progress_port: &'a dyn TransferProgressPort,
        conflict_resolver: &'a dyn ConflictResolverPort,
        cancellation: &'a CancellationToken,
        mode: TransferMode,
        totals: TreeTotals,
    ) -> Self {
        Self {
            file_system,
            progress_port,
            conflict_resolver,
            cancellation,
            mode,
            progress: TransferProgress {
                bytes_done: 0,
                bytes_total: totals.bytes,
                files_done: 0,
                files_total: totals.files,
                current_path: Location::from(PathBuf::new()),
            },
            remembered_resolution: None,
            outcome: TransferOutcome::default(),
            is_top_level_pending: false,
            created_top_level: None,
            connection_lost: false,
            platform: LocalPlatform::current(),
            folder_depth: 0,
            copied_leaves: Vec::new(),
            entered_folders: Vec::new(),
            written_targets: HashSet::new(),
            folder_listings: HashMap::new(),
        }
    }

    pub fn run(
        mut self,
        sources: &[Location],
        destination_directory: &Location,
    ) -> TransferOutcome {
        for source in sources {
            if self.cancellation.is_cancelled() || self.connection_lost {
                break;
            }
            self.transfer_top_level(source, destination_directory);
        }
        self.outcome.cancelled = self.cancellation.is_cancelled();
        self.outcome
    }

    fn transfer_top_level(&mut self, source: &Location, destination_directory: &Location) {
        let Some(name) = source.file_name() else {
            self.record_failure(source, FileTransferError::NotFound);
            return;
        };
        let is_already_there = DestinationGuard::is_already_in(source, destination_directory);
        if self.mode == TransferMode::Move && is_already_there {
            return;
        }

        let mut target = match destination_directory.join(name) {
            Ok(target) => target,
            Err(error) => {
                self.record_failure(source, error.into());
                return;
            }
        };
        if let Err(error) = self.check_local_target(&target) {
            self.record_failure(source, error);
            return;
        }
        if is_already_there {
            let is_file = self
                .file_system
                .entry_info(source)
                .is_ok_and(|info| info.kind != EntryKind::Directory);
            target = match self.unique_sibling(&target, is_file) {
                Ok(sibling) => sibling,
                Err(error) => {
                    self.record_failure(source, error);
                    return;
                }
            };
        }

        match self.is_folder_merged_into_itself(source, &target) {
            Ok(false) => {}
            Ok(true) => {
                self.record_failure(source, FileTransferError::SameFolder);
                return;
            }
            Err(error) => {
                self.record_failure(source, error);
                return;
            }
        }

        if self.mode == TransferMode::Move && self.try_fast_move(source, &target) {
            return;
        }
        self.is_top_level_pending = true;
        self.created_top_level = None;
        self.copied_leaves.clear();
        self.entered_folders.clear();
        let transferred_everything = self.transfer_entry(source, &target);
        self.is_top_level_pending = false;
        let created = self.created_top_level.take();

        let is_complete = transferred_everything && !self.cancellation.is_cancelled();
        let mut source_removed = true;
        if self.mode == TransferMode::Move && is_complete {
            source_removed = self.remove_moved_source(source);
        }
        if let Some(to) = created
            && is_complete
            && source_removed
        {
            self.outcome.transferred.push(TransferredEntry {
                from: source.clone(),
                to,
            });
        }
    }

    fn try_fast_move(&mut self, source: &Location, target: &Location) -> bool {
        match self.file_system.exists(target) {
            Ok(false) => {}
            Ok(true) => return false,
            Err(error) => {
                self.record_failure(source, error);
                return true;
            }
        }
        self.note_folder(target);
        match self.file_system.rename(source, target) {
            Ok(()) => {
                self.remember_written(target);
                self.outcome.transferred.push(TransferredEntry {
                    from: source.clone(),
                    to: target.clone(),
                });
                let moved = TransferPlanner::measure(self.file_system, target, self.cancellation);
                self.progress.bytes_done += moved.bytes;
                self.progress.files_done += moved.files;
                self.outcome.transferred_files += moved.files;
                self.progress.current_path = target.clone();
                self.report();
                true
            }
            Err(FileTransferError::CrossesDevices) => false,
            Err(error) => {
                self.record_failure(source, error);
                true
            }
        }
    }

    fn transfer_entry(&mut self, source: &Location, target: &Location) -> bool {
        if self.cancellation.is_cancelled() {
            return false;
        }
        self.note_folder(target);
        match self.file_system.entry_info(source) {
            Ok(info) if info.kind == EntryKind::Directory => {
                self.transfer_directory(source, target, info)
            }
            Ok(info) => self.transfer_leaf(source, target, info),
            Err(error) => {
                self.record_failure(source, error);
                false
            }
        }
    }

    /// A folder copied onto an existing folder merges into it. When both are the same folder, the merge would
    /// copy the source onto itself, and a move would then delete it. That is refused before anything is written.
    fn is_folder_merged_into_itself(
        &self,
        source: &Location,
        target: &Location,
    ) -> Result<bool, FileTransferError> {
        if source.is_on_same_system_as(target)
            || self.file_system.entry_info(source)?.kind != EntryKind::Directory
        {
            return Ok(false);
        }
        match self.file_system.entry_info(target) {
            Ok(existing) if existing.kind == EntryKind::Directory => {
                self.file_system.is_same_folder(source, target)
            }
            Ok(_) | Err(FileTransferError::NotFound) => Ok(false),
            Err(error) => Err(error),
        }
    }

    fn transfer_directory(
        &mut self,
        source: &Location,
        target: &Location,
        info: EntryInfo,
    ) -> bool {
        if self.folder_depth >= MAX_FOLDER_DEPTH {
            self.record_failure(
                source,
                FileTransferError::Refused(FOLDER_TOO_DEEP_MESSAGE.to_owned()),
            );
            return false;
        }
        let Some(final_target) = self.prepare_target(source, target, info) else {
            return false;
        };
        if let Err(error) = self.file_system.create_directory(&final_target) {
            self.record_failure(source, error);
            return false;
        }
        self.remember_written(&final_target);
        self.entered_folders.push(source.clone());
        self.folder_depth += 1;
        let transferred_everything = self.transfer_children(source, &final_target);
        self.folder_depth -= 1;
        transferred_everything
    }

    fn transfer_children(&mut self, source: &Location, final_target: &Location) -> bool {
        let children = match self.file_system.read_children(source) {
            Ok(children) => children,
            Err(error) => {
                self.record_failure(source, error);
                return false;
            }
        };

        let mut transferred_everything = true;
        for child in children {
            if self.connection_lost {
                transferred_everything = false;
                break;
            }
            let Some(child_name) = child.file_name() else {
                self.record_failure(&child, FileTransferError::NotFound);
                transferred_everything = false;
                continue;
            };
            let child_target = match final_target
                .join(child_name)
                .map_err(FileTransferError::from)
                .and_then(|child_target| {
                    self.check_local_target(&child_target)
                        .map(|()| child_target)
                }) {
                Ok(child_target) => child_target,
                Err(error) => {
                    self.record_failure(&child, error);
                    transferred_everything = false;
                    continue;
                }
            };
            transferred_everything &= self.transfer_entry(&child, &child_target);
        }
        transferred_everything
    }

    fn transfer_leaf(&mut self, source: &Location, target: &Location, info: EntryInfo) -> bool {
        // Checked before the conflict: replacing would delete the target for a copy that cannot succeed.
        if info.kind == EntryKind::Symlink && !source.is_on_same_system_as(target) {
            self.record_failure(
                source,
                FileTransferError::Refused(LINK_BETWEEN_SYSTEMS_MESSAGE.to_owned()),
            );
            return false;
        }
        let Some(final_target) = self.prepare_target(source, target, info) else {
            return false;
        };
        self.progress.current_path = source.clone();

        let file_system = self.file_system;
        let result = if info.kind == EntryKind::Symlink {
            file_system.copy_symlink(source, &final_target)
        } else {
            file_system.copy_file(source, &final_target, &mut |written_bytes| {
                self.progress.bytes_done += written_bytes;
                self.report();
                !self.cancellation.is_cancelled()
            })
        };

        match result {
            Ok(()) => {
                self.remember_written(&final_target);
                self.copied_leaves.push(source.clone());
                self.progress.files_done += 1;
                self.outcome.transferred_files += 1;
                self.report();
                true
            }
            Err(error) => {
                self.record_failure(source, error);
                false
            }
        }
    }

    fn prepare_target(
        &mut self,
        source: &Location,
        target: &Location,
        info: EntryInfo,
    ) -> Option<Location> {
        let is_top_level = std::mem::take(&mut self.is_top_level_pending);
        let prepared = self.choose_target(source, target, info);
        if is_top_level && let Some((final_target, true)) = &prepared {
            self.created_top_level = Some(final_target.clone());
        }
        prepared.map(|(final_target, _)| final_target)
    }

    /// Returns the location to write to and whether it is a brand new entry (not a merge or a replacement).
    fn choose_target(
        &mut self,
        source: &Location,
        target: &Location,
        info: EntryInfo,
    ) -> Option<(Location, bool)> {
        let existing = match self.file_system.entry_info(target) {
            Ok(existing) => existing,
            Err(FileTransferError::NotFound) => return Some((target.clone(), true)),
            Err(error) => {
                self.record_failure(target, error);
                return None;
            }
        };
        if self.is_written_here(target, source) {
            return match self.unique_sibling(target, info.kind != EntryKind::Directory) {
                Ok(sibling) => Some((sibling, true)),
                Err(error) => {
                    self.record_failure(target, error);
                    None
                }
            };
        }
        if info.kind == EntryKind::Directory && existing.kind == EntryKind::Directory {
            return Some((target.clone(), false));
        }

        match self.resolve_conflict(source, target, info, existing) {
            ConflictResolution::Replace => {
                if info.kind == EntryKind::File && existing.kind == EntryKind::File {
                    return Some((target.clone(), false));
                }
                match self.file_system.remove_entry(target) {
                    Ok(()) => Some((target.clone(), false)),
                    Err(error) => {
                        self.record_failure(target, error);
                        None
                    }
                }
            }
            ConflictResolution::KeepBoth => {
                match self.unique_sibling(target, info.kind != EntryKind::Directory) {
                    Ok(sibling) => Some((sibling, true)),
                    Err(error) => {
                        self.record_failure(target, error);
                        None
                    }
                }
            }
            ConflictResolution::Skip => {
                self.outcome.skipped.push(source.clone());
                None
            }
            ConflictResolution::Cancel => None,
        }
    }

    /// True when the existing `target` is something this transfer wrote, even under another spelling of its
    /// name: a folded path that was written, or a name that was not in its folder before the first write.
    /// A target that is the source itself is never ours.
    fn is_written_here(&self, target: &Location, source: &Location) -> bool {
        let target_key = folded_key(target);
        if target_key == folded_key(source) {
            return false;
        }
        if self.written_targets.contains(&target_key) {
            return true;
        }
        let Some(parent) = target.parent() else {
            return false;
        };
        match self.folder_listings.get(&folded_key(&parent)) {
            None => false,
            Some(None) => true,
            Some(Some(names)) => !target
                .file_name()
                .is_some_and(|name| names.contains(&fold_name(name))),
        }
    }

    /// Lists the folder before the first write into it, so that later a name that is missing from the listing
    /// is known to have come from this transfer.
    fn note_folder(&mut self, target: &Location) {
        let Some(parent) = target.parent() else {
            return;
        };
        let key = folded_key(&parent);
        if self.folder_listings.contains_key(&key) {
            return;
        }
        let listing: Option<HashSet<String>> =
            self.file_system
                .read_children(&parent)
                .ok()
                .map(|children| {
                    children
                        .iter()
                        .filter_map(Location::file_name)
                        .map(fold_name)
                        .collect()
                });
        self.folder_listings.insert(key, listing);
    }

    fn remember_written(&mut self, target: &Location) {
        self.written_targets.insert(folded_key(target));
    }

    /// Deletes what was copied out of a moved item, then its folders from the deepest up. Called only when the
    /// whole item was copied. A file or folder that was written into the source since is kept. Returns true
    /// when everything was removed.
    fn remove_moved_source(&mut self, source: &Location) -> bool {
        let mut is_complete = true;
        let mut has_added_items = false;
        for leaf in std::mem::take(&mut self.copied_leaves) {
            if self.written_targets.contains(&folded_key(&leaf)) {
                has_added_items = true;
                is_complete = false;
            } else if let Err(error) = self.file_system.remove_entry(&leaf) {
                self.record_failure(&leaf, error);
                is_complete = false;
            }
        }
        for folder in std::mem::take(&mut self.entered_folders).iter().rev() {
            if let Err(error) = self.file_system.remove_empty_directory(folder) {
                is_complete = false;
                if self.holds_entries(folder) {
                    has_added_items = true;
                } else {
                    self.record_failure(folder, error);
                }
            }
        }
        if has_added_items {
            self.record_failure(
                source,
                FileTransferError::Refused(ADDED_DURING_MOVE_MESSAGE.to_owned()),
            );
        }
        is_complete
    }

    fn holds_entries(&self, folder: &Location) -> bool {
        self.file_system
            .read_children(folder)
            .is_ok_and(|children| !children.is_empty())
    }

    fn resolve_conflict(
        &mut self,
        source: &Location,
        target: &Location,
        source_info: EntryInfo,
        target_info: EntryInfo,
    ) -> ConflictResolution {
        if let Some(resolution) = self.remembered_resolution {
            return resolution;
        }
        let decision = self.conflict_resolver.resolve(&TransferConflict {
            source: source.clone(),
            target: target.clone(),
            source_info,
            target_info,
        });
        if decision.resolution == ConflictResolution::Cancel {
            self.cancellation.cancel();
        } else if decision.apply_to_all {
            self.remembered_resolution = Some(decision.resolution);
        }
        decision.resolution
    }

    /// A name next to `target` that nothing uses, neither in the listing nor on disk. A name that is free in the
    /// listing but taken on disk (another spelling of the same name) is skipped.
    fn unique_sibling(
        &self,
        target: &Location,
        preserve_extension: bool,
    ) -> Result<Location, FileTransferError> {
        let (Some(parent), Some(name)) = (target.parent(), target.file_name()) else {
            return Ok(target.clone());
        };
        let mut taken: Vec<String> = self
            .file_system
            .read_children(&parent)?
            .iter()
            .filter_map(Location::file_name)
            .map(|name| name.to_string_lossy().into_owned())
            .collect();

        for _ in 0..MAX_NAME_ATTEMPTS {
            let sibling_name =
                next_available_name(&name.to_string_lossy(), &taken, preserve_extension);
            let sibling = parent.join(&sibling_name)?;
            if !self.file_system.exists(&sibling)? {
                return Ok(sibling);
            }
            taken.push(sibling_name);
        }
        Err(FileTransferError::Unexpected(
            "no free name was found for the copy".to_owned(),
        ))
    }

    /// A name that a local disk cannot hold is refused before anything is written. Remote targets are not checked here.
    fn check_local_target(&self, target: &Location) -> Result<(), FileTransferError> {
        match (target, target.file_name().and_then(|name| name.to_str())) {
            (Location::Local(_), Some(name)) => check_local_entry_name(name, self.platform),
            _ => Ok(()),
        }
    }

    /// Stops the whole transfer when the connection is lost: the rest would fail the same way.
    fn record_failure(&mut self, path: &Location, error: FileTransferError) {
        if error == FileTransferError::Cancelled {
            return;
        }
        if error == FileTransferError::NotConnected {
            self.connection_lost = true;
        }
        self.outcome.failed.push((path.clone(), error));
    }

    fn report(&self) {
        self.progress_port.report(&self.progress);
    }
}

/// The key that tells two targets apart on a case-insensitive disk. Names that differ only in Unicode
/// normalization are not folded here: they are caught by the folder listing instead.
fn folded_key(location: &Location) -> String {
    location.to_string().to_lowercase()
}

fn fold_name(name: &OsStr) -> String {
    name.to_string_lossy().to_lowercase()
}
