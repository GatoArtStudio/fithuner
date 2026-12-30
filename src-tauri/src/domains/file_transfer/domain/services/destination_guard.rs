use crate::domains::file_transfer::domain::FileTransferError;
use crate::domains::shared_kernel::location::Location;

pub struct DestinationGuard;

impl DestinationGuard {
    pub fn ensure_not_inside_sources(
        sources: &[Location],
        destination_directory: &Location,
    ) -> Result<(), FileTransferError> {
        let is_inside_a_source = sources
            .iter()
            .any(|source| destination_directory.starts_with(source));

        if is_inside_a_source {
            return Err(FileTransferError::InvalidDestination(
                "a folder cannot be copied or moved into itself".into(),
            ));
        }
        Ok(())
    }

    pub fn is_already_in(source: &Location, destination_directory: &Location) -> bool {
        source
            .parent()
            .is_some_and(|parent| parent == *destination_directory)
    }
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use super::*;

    fn locations(values: &[&str]) -> Vec<Location> {
        values
            .iter()
            .map(|value| Location::from(PathBuf::from(value)))
            .collect()
    }

    fn location(value: &str) -> Location {
        Location::from(PathBuf::from(value))
    }

    #[test]
    fn rejects_a_destination_inside_a_source_folder() {
        let result = DestinationGuard::ensure_not_inside_sources(
            &locations(&["/data/photos"]),
            &location("/data/photos/2024"),
        );

        assert!(matches!(
            result,
            Err(FileTransferError::InvalidDestination(_))
        ));
    }

    #[test]
    fn rejects_the_source_folder_itself_as_destination() {
        let result = DestinationGuard::ensure_not_inside_sources(
            &locations(&["/data/photos"]),
            &location("/data/photos"),
        );

        assert!(result.is_err());
    }

    #[test]
    fn accepts_sibling_folders_with_a_shared_name_prefix() {
        let result = DestinationGuard::ensure_not_inside_sources(
            &locations(&["/data/photos"]),
            &location("/data/photos-backup"),
        );

        assert!(result.is_ok());
    }

    #[test]
    fn detects_a_source_already_in_the_destination() {
        assert!(DestinationGuard::is_already_in(
            &location("/data/a.txt"),
            &location("/data")
        ));
        assert!(!DestinationGuard::is_already_in(
            &location("/data/sub/a.txt"),
            &location("/data")
        ));
    }
}
