use std::sync::Arc;

use russh_sftp::client::RawSftpSession;
use russh_sftp::client::error::Error as SftpError;
use russh_sftp::protocol::{FileAttributes, OpenFlags, StatusCode};

use super::RusshRemoteFiles;
use super::requests::{live_session, run};
use crate::domains::remote_connections::domain::RemoteSessionError;
use crate::domains::remote_connections::infrastructure::adapters::russh_session::error_mapping::sftp_error;
use crate::domains::shared_kernel::location::{ConnectionId, RemotePath};

const UNSUPPORTED_RENAME_MESSAGE: &str = "The server cannot replace a file in one step";

pub fn create_directory(
    files: &RusshRemoteFiles,
    id: &ConnectionId,
    path: &RemotePath,
) -> Result<(), RemoteSessionError> {
    let session = live_session(files, id)?;
    let sftp = Arc::clone(&session.sftp);
    let path = path.as_str().to_owned();
    run(files, id, &session, async move {
        sftp.mkdir(path, FileAttributes::empty())
            .await
            .map(drop)
            .map_err(sftp_error)
    })
}

/// Creates an empty file. The path is checked first, because the server may report a taken name as a
/// generic failure.
pub fn create_file(
    files: &RusshRemoteFiles,
    id: &ConnectionId,
    path: &RemotePath,
    permissions: Option<u32>,
) -> Result<(), RemoteSessionError> {
    let session = live_session(files, id)?;
    let sftp = Arc::clone(&session.sftp);
    let path = path.as_str().to_owned();
    run(files, id, &session, async move {
        if is_taken(&sftp, &path).await? {
            return Err(RemoteSessionError::AlreadyExists);
        }
        let attributes = FileAttributes {
            permissions,
            ..FileAttributes::empty()
        };
        let flags = OpenFlags::WRITE | OpenFlags::CREATE | OpenFlags::EXCLUDE;
        let handle = sftp
            .open(path, flags, attributes)
            .await
            .map_err(sftp_error)?
            .handle;
        sftp.close(handle).await.map(drop).map_err(sftp_error)
    })
}

/// Renames without replacing: the target is checked first and the server is trusted to refuse it too.
pub fn rename_if_absent(
    files: &RusshRemoteFiles,
    id: &ConnectionId,
    from: &RemotePath,
    to: &RemotePath,
) -> Result<(), RemoteSessionError> {
    let session = live_session(files, id)?;
    let sftp = Arc::clone(&session.sftp);
    let from = from.as_str().to_owned();
    let to = to.as_str().to_owned();
    run(files, id, &session, async move {
        if is_taken(&sftp, &to).await? {
            return Err(RemoteSessionError::AlreadyExists);
        }
        sftp.rename(from, to).await.map(drop).map_err(sftp_error)
    })
}

/// Sets the permission bits and the modified time of an entry. Both are set together, as the protocol does.
pub fn set_attributes(
    files: &RusshRemoteFiles,
    id: &ConnectionId,
    path: &RemotePath,
    permissions: Option<u32>,
    modified_at_seconds: Option<u32>,
) -> Result<(), RemoteSessionError> {
    let session = live_session(files, id)?;
    let sftp = Arc::clone(&session.sftp);
    let path = path.as_str().to_owned();
    let attributes = FileAttributes {
        permissions,
        atime: modified_at_seconds,
        mtime: modified_at_seconds,
        ..FileAttributes::empty()
    };
    run(files, id, &session, async move {
        sftp.setstat(path, attributes)
            .await
            .map(drop)
            .map_err(sftp_error)
    })
}

pub fn posix_rename(
    files: &RusshRemoteFiles,
    id: &ConnectionId,
    from: &RemotePath,
    to: &RemotePath,
) -> Result<(), RemoteSessionError> {
    let session = live_session(files, id)?;
    if !session.capabilities.posix_rename {
        return Err(RemoteSessionError::Unsupported(
            UNSUPPORTED_RENAME_MESSAGE.to_owned(),
        ));
    }
    let sftp = Arc::clone(&session.sftp);
    let from = from.as_str().to_owned();
    let to = to.as_str().to_owned();
    run(files, id, &session, async move {
        sftp.posix_rename(from, to)
            .await
            .map(drop)
            .map_err(sftp_error)
    })
}

pub fn remove_file(
    files: &RusshRemoteFiles,
    id: &ConnectionId,
    path: &RemotePath,
) -> Result<(), RemoteSessionError> {
    let session = live_session(files, id)?;
    let sftp = Arc::clone(&session.sftp);
    let path = path.as_str().to_owned();
    run(files, id, &session, async move {
        sftp.remove(path).await.map(drop).map_err(sftp_error)
    })
}

pub fn remove_directory(
    files: &RusshRemoteFiles,
    id: &ConnectionId,
    path: &RemotePath,
) -> Result<(), RemoteSessionError> {
    let session = live_session(files, id)?;
    let sftp = Arc::clone(&session.sftp);
    let path = path.as_str().to_owned();
    run(files, id, &session, async move {
        sftp.rmdir(path).await.map(drop).map_err(sftp_error)
    })
}

/// True when something exists at the path, a link included. Only a missing path is a free name.
async fn is_taken(sftp: &RawSftpSession, path: &str) -> Result<bool, RemoteSessionError> {
    match sftp.lstat(path).await {
        Ok(_) => Ok(true),
        Err(SftpError::Status(status)) if status.status_code == StatusCode::NoSuchFile => Ok(false),
        Err(error) => Err(sftp_error(error)),
    }
}
