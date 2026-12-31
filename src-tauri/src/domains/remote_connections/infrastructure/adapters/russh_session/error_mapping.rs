use russh_sftp::client::error::Error as SftpError;
use russh_sftp::protocol::StatusCode;

use crate::domains::remote_connections::domain::{ConnectionError, RemoteSessionError};

const UNREACHABLE_MESSAGE: &str = "Could not reach the server";
const HANDSHAKE_FAILED_MESSAGE: &str = "The secure connection could not be set up with the server";
const SFTP_UNAVAILABLE_MESSAGE: &str = "The server does not offer file access over SFTP";
const REFUSED_MESSAGE: &str = "The server refused the request";
const UNSUPPORTED_MESSAGE: &str = "The server does not support this operation";

pub fn connection_error(error: russh::Error) -> ConnectionError {
    match error {
        russh::Error::IO(_) => ConnectionError::Unreachable(UNREACHABLE_MESSAGE.to_owned()),
        _ => ConnectionError::Unexpected(HANDSHAKE_FAILED_MESSAGE.to_owned()),
    }
}

pub fn sftp_setup_error(error: SftpError) -> ConnectionError {
    match error {
        SftpError::Timeout => ConnectionError::TimedOut(
            "The server did not answer the SFTP request in time".to_owned(),
        ),
        _ => ConnectionError::Unexpected(SFTP_UNAVAILABLE_MESSAGE.to_owned()),
    }
}

pub fn sftp_error(error: SftpError) -> RemoteSessionError {
    match error {
        SftpError::Status(status) => match status.status_code {
            StatusCode::NoSuchFile => RemoteSessionError::NotFound,
            StatusCode::PermissionDenied => RemoteSessionError::PermissionDenied,
            StatusCode::NoConnection | StatusCode::ConnectionLost => {
                RemoteSessionError::NotConnected
            }
            StatusCode::OpUnsupported => {
                RemoteSessionError::Unsupported(UNSUPPORTED_MESSAGE.to_owned())
            }
            _ => RemoteSessionError::Unexpected(REFUSED_MESSAGE.to_owned()),
        },
        SftpError::Timeout => RemoteSessionError::TimedOut,
        SftpError::IO(_) => RemoteSessionError::NotConnected,
        SftpError::UnexpectedPacket | SftpError::UnexpectedBehavior(_) | SftpError::Limited(_) => {
            RemoteSessionError::Unexpected(REFUSED_MESSAGE.to_owned())
        }
    }
}
