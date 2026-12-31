use std::fmt;

use crate::domains::shared_kernel::location::LocationError;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum FileTransferError {
    NotFound,
    PermissionDenied,
    AlreadyExists,
    InvalidDestination(String),
    CrossesDevices,
    Cancelled,
    NotConnected,
    /// The source is the destination, reached through another connection or through this computer.
    SameFolder,
    /// The copy is not possible, for the reason given, which is shown as it is.
    Refused(String),
    Unexpected(String),
}

impl fmt::Display for FileTransferError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::NotFound => write!(formatter, "The item does not exist"),
            Self::PermissionDenied => write!(formatter, "Permission denied"),
            Self::AlreadyExists => write!(formatter, "An item with that name already exists"),
            Self::InvalidDestination(reason) => write!(formatter, "Invalid destination: {reason}"),
            Self::CrossesDevices => write!(formatter, "The destination is on another drive"),
            Self::Cancelled => write!(formatter, "The transfer was cancelled"),
            Self::NotConnected => write!(formatter, "Connect to the server first"),
            Self::SameFolder => write!(
                formatter,
                "The source and the destination are the same folder"
            ),
            Self::Refused(reason) => write!(formatter, "{reason}"),
            Self::Unexpected(reason) => write!(formatter, "Unexpected error: {reason}"),
        }
    }
}

impl std::error::Error for FileTransferError {}

impl From<LocationError> for FileTransferError {
    fn from(error: LocationError) -> Self {
        Self::Unexpected(error.to_string())
    }
}
