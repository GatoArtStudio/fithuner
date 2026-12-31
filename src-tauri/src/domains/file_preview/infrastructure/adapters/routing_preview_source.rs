use std::sync::Arc;

use crate::domains::file_preview::application::PreviewSourcePort;
use crate::domains::file_preview::domain::{
    FileHead, FilePreviewError, FolderSummary, FolderWalkLimits,
};
use crate::domains::shared_kernel::location::Location;

/// Sends each call to the source of its location: local paths to the disk, server paths to the session.
pub struct RoutingPreviewSource {
    local: Arc<dyn PreviewSourcePort>,
    remote: Arc<dyn PreviewSourcePort>,
}

impl RoutingPreviewSource {
    pub fn new(local: Arc<dyn PreviewSourcePort>, remote: Arc<dyn PreviewSourcePort>) -> Self {
        Self { local, remote }
    }

    fn source_for(&self, location: &Location) -> &dyn PreviewSourcePort {
        match location {
            Location::Local(_) => self.local.as_ref(),
            Location::Remote { .. } => self.remote.as_ref(),
        }
    }
}

impl PreviewSourcePort for RoutingPreviewSource {
    fn read_head(
        &self,
        location: &Location,
        limit_bytes: u64,
    ) -> Result<FileHead, FilePreviewError> {
        self.source_for(location).read_head(location, limit_bytes)
    }

    fn walk_folder(
        &self,
        location: &Location,
        limits: &FolderWalkLimits,
    ) -> Result<FolderSummary, FilePreviewError> {
        self.source_for(location).walk_folder(location, limits)
    }
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use super::*;
    use crate::domains::file_preview::application::FakePreviewSource;

    #[test]
    fn sends_local_and_server_paths_to_their_own_source() {
        let local = Arc::new(FakePreviewSource::with_file(b"local"));
        let remote = Arc::new(FakePreviewSource::with_file(b"remote"));
        let routing = RoutingPreviewSource::new(local.clone(), remote.clone());

        let local_head = routing
            .read_head(&Location::from(PathBuf::from("/a")), 10)
            .unwrap();
        let remote_head = routing
            .read_head(&Location::parse("remote://nas/a").unwrap(), 10)
            .unwrap();

        assert_eq!(local_head.bytes, b"local");
        assert_eq!(remote_head.bytes, b"remote");
        assert_eq!(*local.requested_head_limits.lock().unwrap(), vec![10]);
        assert_eq!(*remote.requested_head_limits.lock().unwrap(), vec![10]);
    }
}
