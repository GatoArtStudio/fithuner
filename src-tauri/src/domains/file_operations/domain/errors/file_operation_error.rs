use std::fmt;

use crate::domains::shared_kernel::location::LocationError;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum FileOperationError {
    AlreadyExists,
    NotFound,
    PermissionDenied,
    NotConnected,
    /// A request the system refuses by design, such as opening a program from a server.
    Unsupported(String),
    InvalidName(String),
    Unexpected(String),
}

impl fmt::Display for FileOperationError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::AlreadyExists => write!(formatter, "An item with that name already exists"),
            Self::NotFound => write!(formatter, "The item does not exist"),
            Self::PermissionDenied => write!(formatter, "Permission denied"),
            Self::NotConnected => write!(formatter, "Connect to the server first"),
            Self::Unsupported(reason) => write!(formatter, "{reason}"),
            Self::InvalidName(reason) => write!(formatter, "Invalid name: {reason}"),
            Self::Unexpected(reason) => write!(formatter, "Unexpected error: {reason}"),
        }
    }
}

impl std::error::Error for FileOperationError {}

impl From<LocationError> for FileOperationError {
    fn from(error: LocationError) -> Self {
        Self::Unexpected(error.to_string())
    }
}
