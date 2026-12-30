use std::fmt;

use crate::domains::shared_kernel::location::LocationError;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum FileSystemError {
    NotFound,
    PermissionDenied,
    NotADirectory,
    NotConnected,
    Unexpected(String),
}

impl fmt::Display for FileSystemError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::NotFound => write!(formatter, "The path does not exist"),
            Self::PermissionDenied => write!(formatter, "Permission denied"),
            Self::NotADirectory => write!(formatter, "The path is not a folder"),
            Self::NotConnected => write!(formatter, "Connect to the server first"),
            Self::Unexpected(reason) => write!(formatter, "Unexpected error: {reason}"),
        }
    }
}

impl std::error::Error for FileSystemError {}

impl From<LocationError> for FileSystemError {
    fn from(error: LocationError) -> Self {
        Self::Unexpected(error.to_string())
    }
}
