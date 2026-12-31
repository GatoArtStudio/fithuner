use std::fmt;

pub const REMOTE_NOT_AVAILABLE_MESSAGE: &str = "Remote folders are not available";

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LocationError {
    InvalidConnectionId,
    InvalidRemotePath(String),
    InvalidEntryName(String),
    RemoteNotAvailable,
}

impl fmt::Display for LocationError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidConnectionId => write!(
                formatter,
                "Invalid connection id: use 1 to 64 letters, digits, - or _"
            ),
            Self::InvalidRemotePath(reason) => write!(formatter, "Invalid remote path: {reason}"),
            Self::InvalidEntryName(reason) => write!(formatter, "Invalid name: {reason}"),
            Self::RemoteNotAvailable => formatter.write_str(REMOTE_NOT_AVAILABLE_MESSAGE),
        }
    }
}

impl std::error::Error for LocationError {}
