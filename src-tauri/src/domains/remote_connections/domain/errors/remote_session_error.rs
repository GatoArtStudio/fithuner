use std::fmt;

/// Errors of reading a folder through a remote session. The adapters that use the session map them.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RemoteSessionError {
    NotConnected,
    NotFound,
    PermissionDenied,
    NotADirectory,
    TooManyEntries,
    TimedOut,
    Unexpected(String),
}

impl fmt::Display for RemoteSessionError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::NotConnected => formatter.write_str("Connect to the server first"),
            Self::NotFound => formatter.write_str("The path does not exist"),
            Self::PermissionDenied => formatter.write_str("Permission denied"),
            Self::NotADirectory => formatter.write_str("The path is not a folder"),
            Self::TooManyEntries => formatter
                .write_str("The folder has more than 200,000 entries, so it cannot be shown"),
            Self::TimedOut => formatter.write_str("The server did not answer in time"),
            Self::Unexpected(reason) => formatter.write_str(reason),
        }
    }
}

impl std::error::Error for RemoteSessionError {}
