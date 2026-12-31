use std::sync::Arc;

use crate::domains::directory_browsing::application::FileSystemPort;
use crate::domains::directory_browsing::domain::{FileEntry, FileSystemError};
use crate::domains::shared_kernel::location::Location;

/// Sends each location to the adapter of its kind: local paths to the disk, remote ones to the server.
pub struct RoutingFileSystem {
    local: Arc<dyn FileSystemPort>,
    remote: Arc<dyn FileSystemPort>,
}

impl RoutingFileSystem {
    pub fn new(local: Arc<dyn FileSystemPort>, remote: Arc<dyn FileSystemPort>) -> Self {
        Self { local, remote }
    }
}

impl FileSystemPort for RoutingFileSystem {
    fn read_directory(&self, location: &Location) -> Result<Vec<FileEntry>, FileSystemError> {
        match location {
            Location::Local(_) => self.local.read_directory(location),
            Location::Remote { .. } => self.remote.read_directory(location),
        }
    }

    fn home_directory(&self) -> Option<Location> {
        self.local.home_directory()
    }
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use super::*;

    struct Labelled(&'static str);

    impl FileSystemPort for Labelled {
        fn read_directory(&self, _location: &Location) -> Result<Vec<FileEntry>, FileSystemError> {
            Err(FileSystemError::Unexpected(self.0.to_owned()))
        }

        fn home_directory(&self) -> Option<Location> {
            Some(Location::from(PathBuf::from(self.0)))
        }
    }

    fn router() -> RoutingFileSystem {
        RoutingFileSystem::new(Arc::new(Labelled("local")), Arc::new(Labelled("remote")))
    }

    #[test]
    fn local_locations_go_to_the_local_adapter() {
        assert_eq!(
            router().read_directory(&Location::from(PathBuf::from("/data"))),
            Err(FileSystemError::Unexpected("local".to_owned()))
        );
    }

    #[test]
    fn remote_locations_go_to_the_remote_adapter() {
        assert_eq!(
            router().read_directory(&Location::parse("remote://nas/data").unwrap()),
            Err(FileSystemError::Unexpected("remote".to_owned()))
        );
    }

    #[test]
    fn the_home_folder_is_the_local_one() {
        assert_eq!(
            router().home_directory(),
            Some(Location::from(PathBuf::from("local")))
        );
    }
}
