use std::cmp::Ordering;
use std::sync::Arc;

use crate::domains::trash_bin::application::ports::{ListTrashUseCase, TrashBinPort};
use crate::domains::trash_bin::domain::{TrashBinError, TrashedEntry};

pub struct ListTrash {
    trash_bin: Arc<dyn TrashBinPort>,
}

impl ListTrash {
    pub fn new(trash_bin: Arc<dyn TrashBinPort>) -> Self {
        Self { trash_bin }
    }
}

impl ListTrashUseCase for ListTrash {
    fn execute(&self) -> Result<Vec<TrashedEntry>, TrashBinError> {
        let mut entries = self.trash_bin.list()?;
        entries.sort_by(newest_first);
        Ok(entries)
    }
}

/// Entries without a known deletion time sort last.
fn newest_first(left: &TrashedEntry, right: &TrashedEntry) -> Ordering {
    right
        .deleted_at_millis
        .cmp(&left.deleted_at_millis)
        .then_with(|| left.id.cmp(&right.id))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domains::trash_bin::application::use_cases::fake_trash_bin_port::{
        FakeTrashBinPort, sample_entry,
    };

    #[test]
    fn lists_the_newest_deletions_first_and_unknown_times_last() {
        let port = FakeTrashBinPort::with_entries(vec![
            sample_entry("old", Some(1_000)),
            sample_entry("unknown", None),
            sample_entry("new", Some(5_000)),
        ]);

        let ids: Vec<String> = ListTrash::new(Arc::new(port))
            .execute()
            .unwrap()
            .into_iter()
            .map(|entry| entry.id)
            .collect();

        assert_eq!(ids, ["new", "old", "unknown"]);
    }

    #[test]
    fn reports_a_port_failure_instead_of_an_empty_list() {
        let port = FakeTrashBinPort::failing_listing(TrashBinError::Unexpected("damaged".into()));

        let result = ListTrash::new(Arc::new(port)).execute();

        assert_eq!(result, Err(TrashBinError::Unexpected("damaged".into())));
    }
}
