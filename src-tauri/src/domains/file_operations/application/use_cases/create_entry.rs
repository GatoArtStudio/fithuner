use std::sync::Arc;

use crate::domains::file_operations::application::ports::{CreateEntryUseCase, EntryWriterPort};
use crate::domains::file_operations::domain::{
    FileOperationError, NewEntryKind, UniqueNameGenerator,
};
use crate::domains::shared_kernel::location::Location;

pub struct CreateEntry {
    entry_writer: Arc<dyn EntryWriterPort>,
}

impl CreateEntry {
    pub fn new(entry_writer: Arc<dyn EntryWriterPort>) -> Self {
        Self { entry_writer }
    }
}

impl CreateEntryUseCase for CreateEntry {
    fn execute(
        &self,
        parent_directory: &Location,
        kind: NewEntryKind,
    ) -> Result<Location, FileOperationError> {
        let existing_names = self.entry_writer.list_entry_names(parent_directory)?;
        let new_location =
            parent_directory.join(UniqueNameGenerator::generate(kind, &existing_names))?;

        match kind {
            NewEntryKind::File => self.entry_writer.create_file(&new_location)?,
            NewEntryKind::Directory => self.entry_writer.create_directory(&new_location)?,
        }
        Ok(new_location)
    }
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use super::*;
    use crate::domains::file_operations::application::use_cases::fake_ports::InMemoryEntries;

    fn local(path: &str) -> Location {
        Location::from(PathBuf::from(path))
    }

    #[test]
    fn creates_a_folder_with_a_free_default_name() {
        let entries = Arc::new(InMemoryEntries::with_entries(&["/docs/New folder"]));

        let created = CreateEntry::new(entries.clone())
            .execute(&local("/docs"), NewEntryKind::Directory)
            .unwrap();

        assert_eq!(created, local("/docs/New folder (2)"));
        assert!(entries.contains("/docs/New folder (2)"));
    }

    #[test]
    fn creates_a_file_with_the_default_name() {
        let entries = Arc::new(InMemoryEntries::default());

        let created = CreateEntry::new(entries)
            .execute(&local("/docs"), NewEntryKind::File)
            .unwrap();

        assert_eq!(created, local("/docs/New file.txt"));
    }
}
