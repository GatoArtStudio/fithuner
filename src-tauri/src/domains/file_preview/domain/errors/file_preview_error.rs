use std::fmt;

use crate::domains::shared_kernel::location::LocationError;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum FilePreviewError {
    NotFound,
    PermissionDenied,
    NotAFile,
    NotADirectory,
    /// The server is not connected, so nothing can be read from it.
    NotConnected,
    /// The request has no meaning for this kind of location, such as a folder summary of a server folder.
    Unsupported(String),
    TooLarge,
    Unexpected(String),
}

impl fmt::Display for FilePreviewError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::NotFound => write!(formatter, "The item does not exist"),
            Self::PermissionDenied => write!(formatter, "Permission denied"),
            Self::NotAFile => write!(formatter, "The item is not a file"),
            Self::NotADirectory => write!(formatter, "The item is not a folder"),
            Self::NotConnected => write!(formatter, "Connect to the server first"),
            Self::Unsupported(reason) => write!(formatter, "{reason}"),
            Self::TooLarge => write!(formatter, "The file is too large to preview"),
            Self::Unexpected(reason) => write!(formatter, "Unexpected error: {reason}"),
        }
    }
}

impl std::error::Error for FilePreviewError {}

impl From<LocationError> for FilePreviewError {
    fn from(error: LocationError) -> Self {
        Self::Unexpected(error.to_string())
    }
}
