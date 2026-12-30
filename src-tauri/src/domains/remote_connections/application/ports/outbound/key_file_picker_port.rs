use std::path::{Path, PathBuf};

use crate::domains::remote_connections::domain::ConnectionError;

/// The system file dialog for choosing a private key, and the file checks that go with it.
pub trait KeyFilePickerPort: Send + Sync {
    /// Null when the user cancels the dialog.
    fn choose_key_file(&self) -> Result<Option<PathBuf>, ConnectionError>;
    fn is_file(&self, path: &Path) -> bool;
}
