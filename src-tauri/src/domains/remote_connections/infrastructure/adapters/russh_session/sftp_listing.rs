use std::sync::Arc;
use std::time::{Duration, UNIX_EPOCH};

use tokio::sync::Semaphore;
use tokio::task::JoinSet;
use tokio::time::{Instant, timeout, timeout_at};

use russh_sftp::client::RawSftpSession;
use russh_sftp::client::error::Error as SftpError;
use russh_sftp::protocol::{File, FileAttributes, FileType, SftpHandle, StatusCode};

use super::error_mapping::sftp_error;
use super::russh_files::requests::REQUEST_TIMEOUT;
use crate::domains::remote_connections::domain::{
    RemoteEntry, RemoteEntryKind, RemoteSessionError, entry_name_from_bytes,
};
use crate::domains::shared_kernel::location::RemotePath;

pub const MAX_ENTRIES_PER_FOLDER: usize = 200_000;
const MAX_SYMLINK_LOOKUPS: usize = 200;
const MAX_CONCURRENT_LOOKUPS: usize = 32;
const SYMLINK_BUDGET: Duration = Duration::from_secs(5);

/// Lists one folder in the order the server gives. Symlinks are followed for up to a fixed number of
/// lookups per folder, several at a time within a time budget; a link not resolved in time is shown as
/// a file. Names that are not one plain entry are skipped.
pub async fn list_folder(
    sftp: Arc<RawSftpSession>,
    folder: &RemotePath,
) -> Result<Vec<RemoteEntry>, RemoteSessionError> {
    let names = read_names(&sftp, folder.as_str()).await?;
    let mut candidates = Vec::with_capacity(names.len());
    for file in names {
        let Some(name) = entry_name_from_bytes(file.filename.as_bytes()) else {
            continue;
        };
        let Ok(child) = folder.join(name) else {
            continue;
        };
        candidates.push(Candidate {
            name: name.to_owned(),
            child,
            is_symlink: file.attrs.file_type() == FileType::Symlink,
            attributes: file.attrs,
        });
    }

    let links: Vec<(usize, String)> = candidates
        .iter()
        .enumerate()
        .filter(|(_, candidate)| candidate.is_symlink)
        .take(MAX_SYMLINK_LOOKUPS)
        .map(|(index, candidate)| (index, candidate.child.as_str().to_owned()))
        .collect();
    let mut targets: Vec<Option<FileAttributes>> = vec![None; candidates.len()];
    for (index, attributes) in resolve_symlinks(sftp, links).await {
        targets[index] = Some(attributes);
    }

    Ok(candidates
        .into_iter()
        .zip(targets)
        .map(|(candidate, target)| {
            let attributes = target.unwrap_or(candidate.attributes);
            entry_from(&candidate.name, &attributes, candidate.is_symlink)
        })
        .collect())
}

struct Candidate {
    name: String,
    child: RemotePath,
    is_symlink: bool,
    attributes: FileAttributes,
}

/// Stats the links at up to 32 at a time and stops when the budget is spent. The results found
/// so far are kept; the rest stay unresolved.
async fn resolve_symlinks(
    sftp: Arc<RawSftpSession>,
    links: Vec<(usize, String)>,
) -> Vec<(usize, FileAttributes)> {
    let permits = Arc::new(Semaphore::new(MAX_CONCURRENT_LOOKUPS));
    let mut lookups = JoinSet::new();
    for (index, path) in links {
        let sftp = Arc::clone(&sftp);
        let permits = Arc::clone(&permits);
        lookups.spawn(async move {
            let _permit = permits.acquire_owned().await;
            (index, sftp.stat(&path).await)
        });
    }

    let mut resolved = Vec::new();
    let deadline = Instant::now() + SYMLINK_BUDGET;
    while let Ok(Some(joined)) = timeout_at(deadline, lookups.join_next()).await {
        if let Ok((index, Ok(stat))) = joined {
            resolved.push((index, stat.attrs));
        }
    }
    lookups.abort_all();
    resolved
}

/// Reads every name of a folder. Each request has its own timeout, so a large folder is read in full
/// as long as the server keeps answering.
pub(super) async fn read_names(
    sftp: &RawSftpSession,
    folder: &str,
) -> Result<Vec<File>, RemoteSessionError> {
    let handle = match timeout(REQUEST_TIMEOUT, sftp.opendir(folder)).await {
        Ok(Ok(opened)) => opened.handle,
        Ok(Err(error)) => return Err(open_error(sftp, folder, error).await),
        Err(_) => return Err(RemoteSessionError::TimedOut),
    };
    let names = read_all_batches(sftp, &handle).await;
    // A failed read is the error to report, so a failure to close the handle afterwards is not reported again.
    match names {
        Ok(names) => {
            sftp.close(handle).await.map_err(sftp_error)?;
            Ok(names)
        }
        Err(error) => {
            let _ = sftp.close(handle).await;
            Err(error)
        }
    }
}

/// A folder that is really a file is reported as such; servers answer that with a generic failure.
async fn open_error(sftp: &RawSftpSession, folder: &str, error: SftpError) -> RemoteSessionError {
    let is_generic_failure =
        matches!(&error, SftpError::Status(status) if status.status_code == StatusCode::Failure);
    if is_generic_failure
        && let Ok(attributes) = sftp.stat(folder).await
        && attributes.attrs.file_type() != FileType::Dir
    {
        return RemoteSessionError::NotADirectory;
    }
    sftp_error(error)
}

async fn read_all_batches(
    sftp: &RawSftpSession,
    handle: &SftpHandle,
) -> Result<Vec<File>, RemoteSessionError> {
    let mut names = Vec::new();
    loop {
        match timeout(REQUEST_TIMEOUT, sftp.readdir(handle.clone())).await {
            Err(_) => return Err(RemoteSessionError::TimedOut),
            Ok(Ok(batch)) => {
                for file in batch.files {
                    if names.len() == MAX_ENTRIES_PER_FOLDER {
                        return Err(RemoteSessionError::TooManyEntries);
                    }
                    names.push(file);
                }
            }
            Ok(Err(SftpError::Status(status))) if status.status_code == StatusCode::Eof => {
                return Ok(names);
            }
            Ok(Err(error)) => return Err(sftp_error(error)),
        }
    }
}

fn entry_from(name: &str, attributes: &FileAttributes, is_symlink: bool) -> RemoteEntry {
    let is_directory = attributes.file_type() == FileType::Dir;
    RemoteEntry {
        name: name.to_owned(),
        kind: if is_directory {
            RemoteEntryKind::Directory
        } else {
            RemoteEntryKind::File
        },
        is_symlink,
        size_in_bytes: if is_directory { 0 } else { attributes.len() },
        modified_at_millis: attributes
            .modified()
            .ok()
            .and_then(|modified| modified.duration_since(UNIX_EPOCH).ok())
            .and_then(|elapsed| u64::try_from(elapsed.as_millis()).ok()),
    }
}
