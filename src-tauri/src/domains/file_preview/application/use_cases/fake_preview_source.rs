use std::sync::Mutex;

use crate::domains::file_preview::application::ports::PreviewSourcePort;
use crate::domains::file_preview::domain::{
    FileHead, FilePreviewError, FolderSummary, FolderWalkLimits,
};
use crate::domains::shared_kernel::location::Location;

pub struct FakePreviewSource {
    content: Vec<u8>,
    announced_size: Option<u64>,
    folder: FolderSummary,
    pub requested_limits: Mutex<Vec<FolderWalkLimits>>,
    pub requested_head_limits: Mutex<Vec<u64>>,
}

impl FakePreviewSource {
    pub fn with_file(content: &[u8]) -> Self {
        Self {
            content: content.to_vec(),
            announced_size: None,
            folder: FolderSummary::default(),
            requested_limits: Mutex::default(),
            requested_head_limits: Mutex::default(),
        }
    }

    /// A file whose reported size differs from its content, as a server reports it.
    pub fn with_announced_file(content: &[u8], announced_size: u64) -> Self {
        Self {
            announced_size: Some(announced_size),
            ..Self::with_file(content)
        }
    }

    pub fn with_folder(folder: FolderSummary) -> Self {
        Self {
            content: Vec::new(),
            announced_size: None,
            folder,
            requested_limits: Mutex::default(),
            requested_head_limits: Mutex::default(),
        }
    }
}

impl PreviewSourcePort for FakePreviewSource {
    fn read_head(&self, _path: &Location, limit_bytes: u64) -> Result<FileHead, FilePreviewError> {
        self.requested_head_limits.lock().unwrap().push(limit_bytes);
        let length = self.content.len().min(limit_bytes as usize);
        Ok(FileHead {
            bytes: self.content[..length].to_vec(),
            total_bytes: self.announced_size.unwrap_or(self.content.len() as u64),
        })
    }

    fn walk_folder(
        &self,
        _path: &Location,
        limits: &FolderWalkLimits,
    ) -> Result<FolderSummary, FilePreviewError> {
        self.requested_limits.lock().unwrap().push(*limits);
        Ok(self.folder)
    }
}
