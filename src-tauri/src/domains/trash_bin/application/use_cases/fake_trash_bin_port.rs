use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;

use crate::domains::trash_bin::application::ports::TrashBinPort;
use crate::domains::trash_bin::domain::{TrashBinError, TrashedEntry, TrashedEntryKind};

#[derive(Default)]
pub struct FakeTrashBinPort {
    entries: Mutex<Vec<TrashedEntry>>,
    failing_ids: HashMap<String, TrashBinError>,
    list_error: Option<TrashBinError>,
}

impl FakeTrashBinPort {
    pub fn with_entries(entries: Vec<TrashedEntry>) -> Self {
        Self {
            entries: Mutex::new(entries),
            ..Self::default()
        }
    }

    pub fn failing_on(mut self, id: &str, error: TrashBinError) -> Self {
        self.failing_ids.insert(id.into(), error);
        self
    }

    pub fn failing_listing(error: TrashBinError) -> Self {
        Self {
            list_error: Some(error),
            ..Self::default()
        }
    }

    pub fn remaining_ids(&self) -> Vec<String> {
        self.entries
            .lock()
            .unwrap()
            .iter()
            .map(|entry| entry.id.clone())
            .collect()
    }

    fn operate(&self, entries: &[TrashedEntry]) -> Vec<Result<(), TrashBinError>> {
        entries
            .iter()
            .map(|entry| {
                if let Some(error) = self.failing_ids.get(&entry.id) {
                    return Err(error.clone());
                }
                self.entries
                    .lock()
                    .unwrap()
                    .retain(|listed| listed.id != entry.id);
                Ok(())
            })
            .collect()
    }
}

impl TrashBinPort for FakeTrashBinPort {
    fn is_available(&self) -> bool {
        true
    }

    fn list(&self) -> Result<Vec<TrashedEntry>, TrashBinError> {
        match &self.list_error {
            Some(error) => Err(error.clone()),
            None => Ok(self.entries.lock().unwrap().clone()),
        }
    }

    fn restore(&self, entries: &[TrashedEntry]) -> Vec<Result<(), TrashBinError>> {
        self.operate(entries)
    }

    fn purge(&self, entries: &[TrashedEntry]) -> Vec<Result<(), TrashBinError>> {
        self.operate(entries)
    }
}

pub fn sample_entry(id: &str, deleted_at_millis: Option<i64>) -> TrashedEntry {
    TrashedEntry {
        id: id.into(),
        name: format!("{id}.txt"),
        original_parent: PathBuf::from("documents"),
        deleted_at_millis,
        kind: TrashedEntryKind::File,
        size_in_bytes: Some(10),
    }
}
