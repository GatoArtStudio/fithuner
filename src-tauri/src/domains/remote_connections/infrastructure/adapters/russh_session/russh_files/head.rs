use std::sync::Arc;

use russh_sftp::client::RawSftpSession;
use russh_sftp::client::error::Error as SftpError;
use russh_sftp::protocol::{FileAttributes, OpenFlags, SftpHandle, StatusCode};

use super::RusshRemoteFiles;
use super::metadata::node_from;
use super::requests::{finish, live_session, with_request_timeout};
use crate::domains::remote_connections::domain::{
    RemoteFileHead, RemoteNodeKind, RemoteSessionError,
};
use crate::domains::remote_connections::infrastructure::adapters::russh_session::error_mapping::sftp_error;
use crate::domains::shared_kernel::location::{ConnectionId, RemotePath};

const SPECIAL_FILE_MESSAGE: &str = "Only regular files can be read from a server";

/// Reads the start of a file. The server is asked for at most `limit_bytes` in total, and never for more
/// than the bytes still missing, so a large file is not downloaded. The announced size is only reported.
pub fn read_head(
    files: &RusshRemoteFiles,
    id: &ConnectionId,
    path: &RemotePath,
    limit_bytes: u64,
) -> Result<RemoteFileHead, RemoteSessionError> {
    let session = live_session(files, id)?;
    let sftp = Arc::clone(&session.sftp);
    let chunk_bytes = session.capabilities.chunk_bytes;
    let path = path.as_str().to_owned();
    let result = files.runtime.block_on(async {
        let attributes = with_request_timeout(async {
            sftp.stat(path.clone())
                .await
                .map(|attributes| node_from(&attributes.attrs))
                .map_err(sftp_error)
        })
        .await?;
        match attributes.kind {
            RemoteNodeKind::File => {}
            RemoteNodeKind::Directory | RemoteNodeKind::Symlink => {
                return Err(RemoteSessionError::NotAFile);
            }
            RemoteNodeKind::Other => {
                return Err(RemoteSessionError::Unsupported(
                    SPECIAL_FILE_MESSAGE.to_owned(),
                ));
            }
        }
        let announced_size_in_bytes = attributes.size_in_bytes;
        if limit_bytes == 0 {
            return Ok(RemoteFileHead {
                bytes: Vec::new(),
                reached_end: false,
                announced_size_in_bytes,
            });
        }

        let handle = with_request_timeout(async {
            sftp.open(path, OpenFlags::READ, FileAttributes::empty())
                .await
                .map(|opened| opened.handle)
                .map_err(sftp_error)
        })
        .await?;
        let read = read_up_to(&sftp, &handle, chunk_bytes, limit_bytes).await;
        let closed =
            with_request_timeout(async { sftp.close(handle).await.map(drop).map_err(sftp_error) })
                .await;
        let (bytes, reached_end) = read?;
        closed?;
        Ok(RemoteFileHead {
            bytes,
            reached_end,
            announced_size_in_bytes,
        })
    });
    finish(files, id, &session, result)
}

/// Asks for chunks until the limit is reached or the server reports the end. Returns the bytes and whether
/// the end was reached inside the limit.
async fn read_up_to(
    sftp: &Arc<RawSftpSession>,
    handle: &SftpHandle,
    chunk_bytes: u32,
    limit_bytes: u64,
) -> Result<(Vec<u8>, bool), RemoteSessionError> {
    let mut bytes = Vec::new();
    while (bytes.len() as u64) < limit_bytes {
        let still_missing = limit_bytes - bytes.len() as u64;
        let wanted =
            u32::try_from(still_missing.min(u64::from(chunk_bytes))).unwrap_or(chunk_bytes);
        let answer = with_request_timeout(async {
            Ok(sftp.read(handle.clone(), bytes.len() as u64, wanted).await)
        })
        .await?;
        match answer {
            Ok(data) if data.data.is_empty() => return Ok((bytes, true)),
            Ok(data) => bytes.extend(data.data.iter().take(wanted as usize)),
            Err(SftpError::Status(status)) if status.status_code == StatusCode::Eof => {
                return Ok((bytes, true));
            }
            Err(error) => return Err(sftp_error(error)),
        }
    }
    Ok((bytes, false))
}
