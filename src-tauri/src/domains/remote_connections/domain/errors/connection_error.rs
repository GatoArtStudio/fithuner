use std::fmt;

use super::ProfileError;

/// Errors of connection management. Messages are fixed texts written for the user; they never
/// contain a secret, a host name or the text of a remote answer.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ConnectionError {
    NotFound,
    InvalidProfile(String),
    Unreachable(String),
    TimedOut(String),
    AuthenticationFailed(String),
    KeyUnreadable(String),
    AgentUnavailable(String),
    Cancelled,
    Storage(String),
    Unexpected(String),
}

impl fmt::Display for ConnectionError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::NotFound => formatter.write_str("The connection does not exist"),
            Self::Cancelled => formatter.write_str("The connection attempt was cancelled"),
            Self::InvalidProfile(message)
            | Self::Unreachable(message)
            | Self::TimedOut(message)
            | Self::AuthenticationFailed(message)
            | Self::KeyUnreadable(message)
            | Self::AgentUnavailable(message)
            | Self::Storage(message)
            | Self::Unexpected(message) => formatter.write_str(message),
        }
    }
}

impl std::error::Error for ConnectionError {}

impl From<ProfileError> for ConnectionError {
    fn from(error: ProfileError) -> Self {
        Self::InvalidProfile(error.to_string())
    }
}
