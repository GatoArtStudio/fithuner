use std::sync::Arc;

use crate::domains::trash_bin::application::ports::{RestoreTrashedEntriesUseCase, TrashBinPort};
use crate::domains::trash_bin::application::services::{
    apply_resolutions, resolve_requested_entries,
};
use crate::domains::trash_bin::domain::{TrashBinError, TrashOutcome};

pub struct RestoreTrashedEntries {
    trash_bin: Arc<dyn TrashBinPort>,
}

impl RestoreTrashedEntries {
    pub fn new(trash_bin: Arc<dyn TrashBinPort>) -> Self {
        Self { trash_bin }
    }
}

impl RestoreTrashedEntriesUseCase for RestoreTrashedEntries {
    fn execute(&self, ids: &[String]) -> Result<TrashOutcome, TrashBinError> {
        let listed = self.trash_bin.list()?;
        let resolutions = resolve_requested_entries(ids, &listed);
        Ok(apply_resolutions(resolutions, |entries| {
            self.trash_bin.restore(entries)
        }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domains::trash_bin::application::use_cases::fake_trash_bin_port::{
        FakeTrashBinPort, sample_entry,
    };

    fn ids(values: &[&str]) -> Vec<String> {
        values.iter().map(|value| value.to_string()).collect()
    }

    #[test]
    fn restores_known_entries_and_removes_them_from_the_trash() {
        let port = Arc::new(FakeTrashBinPort::with_entries(vec![
            sample_entry("a", Some(1)),
            sample_entry("b", Some(2)),
        ]));

        let outcome = RestoreTrashedEntries::new(port.clone())
            .execute(&ids(&["a"]))
            .unwrap();

        assert_eq!(outcome.succeeded, ["a"]);
        assert!(outcome.failed.is_empty());
        assert_eq!(port.remaining_ids(), ["b"]);
    }

    #[test]
    fn reports_an_unknown_id_as_not_found_without_touching_the_trash() {
        let port = Arc::new(FakeTrashBinPort::with_entries(vec![sample_entry(
            "a", None,
        )]));

        let outcome = RestoreTrashedEntries::new(port.clone())
            .execute(&ids(&["ghost"]))
            .unwrap();

        assert!(outcome.succeeded.is_empty());
        assert_eq!(outcome.failed[0].error, TrashBinError::NotFound);
        assert_eq!(port.remaining_ids(), ["a"]);
    }

    #[test]
    fn keeps_an_item_whose_restore_collided_and_still_restores_the_others() {
        let port = Arc::new(
            FakeTrashBinPort::with_entries(vec![
                sample_entry("a", None),
                sample_entry("b", None),
                sample_entry("c", None),
            ])
            .failing_on("b", TrashBinError::AlreadyExists),
        );

        let outcome = RestoreTrashedEntries::new(port.clone())
            .execute(&ids(&["a", "b", "c"]))
            .unwrap();

        assert_eq!(outcome.succeeded, ["a", "c"]);
        assert_eq!(outcome.failed.len(), 1);
        assert_eq!(outcome.failed[0].id, "b");
        assert_eq!(outcome.failed[0].name, "b.txt");
        assert_eq!(outcome.failed[0].error, TrashBinError::AlreadyExists);
        assert_eq!(port.remaining_ids(), ["b"]);
    }

    #[test]
    fn handles_a_duplicate_id_once() {
        let port = Arc::new(FakeTrashBinPort::with_entries(vec![sample_entry(
            "a", None,
        )]));

        let outcome = RestoreTrashedEntries::new(port)
            .execute(&ids(&["a", "a"]))
            .unwrap();

        assert_eq!(outcome.succeeded, ["a"]);
        assert!(outcome.failed.is_empty());
    }

    #[test]
    fn fails_the_whole_request_when_the_trash_cannot_be_listed() {
        let port = FakeTrashBinPort::failing_listing(TrashBinError::PermissionDenied);

        let result = RestoreTrashedEntries::new(Arc::new(port)).execute(&ids(&["a"]));

        assert_eq!(result, Err(TrashBinError::PermissionDenied));
    }
}
