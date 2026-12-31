use std::fmt;

/// Errors of working with a remote session. The adapters that use the session map them.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RemoteSessionError {
    NotConnected,
    NotFound,
    PermissionDenied,
    AlreadyExists,
    NotADirectory,
    NotAFile,
    TooManyEntries,
    /// The server lists a name that is not one plain entry, so the folder cannot be handled safely.
    UnrepresentableName,
    TimedOut,
    Cancelled,
    Unsupported(String),
    Unexpected(String),
}

impl fmt::Display for RemoteSessionError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::NotConnected => formatter.write_str("Connect to the server first"),
            Self::NotFound => formatter.write_str("The path does not exist"),
            Self::PermissionDenied => formatter.write_str("Permission denied"),
            Self::AlreadyExists => formatter.write_str("An item with that name already exists"),
            Self::NotADirectory => formatter.write_str("The path is not a folder"),
            Self::NotAFile => formatter.write_str("The path is not a file"),
            Self::TooManyEntries => formatter
                .write_str("The folder has more than 200,000 entries, so it cannot be shown"),
            Self::UnrepresentableName => formatter.write_str(
                "The folder has a name that cannot be handled safely, so nothing in it was changed",
            ),
            Self::TimedOut => formatter.write_str("The server did not answer in time"),
            Self::Cancelled => formatter.write_str("The transfer was cancelled"),
            Self::Unsupported(reason) => formatter.write_str(reason),
            Self::Unexpected(reason) => formatter.write_str(reason),
        }
    }
}

impl std::error::Error for RemoteSessionError {}
