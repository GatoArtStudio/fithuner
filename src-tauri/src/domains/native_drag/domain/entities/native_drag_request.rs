use std::path::PathBuf;

use crate::domains::native_drag::domain::NativeDragMode;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NativeDragRequest {
    pub paths: Vec<PathBuf>,
    pub mode: NativeDragMode,
}
