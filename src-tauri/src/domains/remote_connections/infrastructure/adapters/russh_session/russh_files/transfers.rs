use std::collections::VecDeque;
use std::io::{self, Read};
use std::sync::Arc;
use std::time::Duration;

use russh_sftp::client::RawSftpSession;
use russh_sftp::client::error::Error as SftpError;
use russh_sftp::protocol::{Data, FileAttributes, OpenFlags, SftpHandle, Status, StatusCode};
use tokio::task::JoinHandle;
use tokio::time::timeout;

use super::RusshRemoteFiles;
use super::requests::{CHUNK_IDLE_TIMEOUT, finish, live_session, with_request_timeout};
use crate::domains::remote_connections::domain::RemoteSessionError;
use crate::domains::remote_connections::infrastructure::adapters::russh_session::error_mapping::sftp_error;
use crate::domains::shared_kernel::location::{ConnectionId, RemotePath};

/// Requests in flight at once. Memory per transfer is this many chunks.
const PIPELINE_DEPTH: usize = 8;
/// How often a waiting transfer checks for a cancel when the server sends nothing.
const WAIT_TICK: Duration = Duration::from_millis(500);
const NO_BYTES: &[u8] = &[];
const REQUEST_ENDED_MESSAGE: &str = "The transfer ended unexpectedly";
const LOCAL_READ_FAILED: &str = "The local file could not be read";

struct PendingRead {
    offset: u64,
    task: JoinHandle<Result<Data, SftpError>>,
}

struct PendingWrite {
    bytes: u64,
    task: JoinHandle<Result<Status, SftpError>>,
}

pub fn download(
    files: &RusshRemoteFiles,
    id: &ConnectionId,
    path: &RemotePath,
    on_chunk: &mut dyn FnMut(&[u8]) -> bool,
) -> Result<(), RemoteSessionError> {
    let session = live_session(files, id)?;
    let sftp = Arc::clone(&session.sftp);
    let chunk_bytes = session.capabilities.chunk_bytes;
    let path = path.as_str().to_owned();
    let result = files.runtime.block_on(async {
        let handle = with_request_timeout(async {
            sftp.open(path, OpenFlags::READ, FileAttributes::empty())
                .await
                .map(|opened| opened.handle)
                .map_err(sftp_error)
        })
        .await?;
        let read = read_in_order(&sftp, &handle, chunk_bytes, on_chunk).await;
        let closed =
            with_request_timeout(async { sftp.close(handle).await.map(drop).map_err(sftp_error) })
                .await;
        read.and(closed)
    });
    finish(files, id, &session, result)
}

pub fn upload(
    files: &RusshRemoteFiles,
    id: &ConnectionId,
    path: &RemotePath,
    source: &mut dyn Read,
    on_chunk: &mut dyn FnMut(u64) -> bool,
) -> Result<(), RemoteSessionError> {
    let session = live_session(files, id)?;
    let sftp = Arc::clone(&session.sftp);
    let chunk_bytes = session.capabilities.chunk_bytes;
    let path = path.as_str().to_owned();
    let result = files.runtime.block_on(async {
        let handle = with_request_timeout(async {
            sftp.open(path, OpenFlags::WRITE, FileAttributes::empty())
                .await
                .map(|opened| opened.handle)
                .map_err(sftp_error)
        })
        .await?;
        let written = write_in_order(&sftp, &handle, chunk_bytes, source, on_chunk).await;
        let closed =
            with_request_timeout(async { sftp.close(handle).await.map(drop).map_err(sftp_error) })
                .await;
        written.and(closed)
    });
    finish(files, id, &session, result)
}

/// Reads the file with up to `PIPELINE_DEPTH` requests in flight and hands the chunks over in order.
/// A short read restarts the pipeline at the end of the bytes received, so no bytes are skipped.
/// While the server is silent, `on_chunk` gets an empty chunk every tick, so a cancel is seen at once.
async fn read_in_order(
    sftp: &Arc<RawSftpSession>,
    handle: &SftpHandle,
    chunk_bytes: u32,
    on_chunk: &mut dyn FnMut(&[u8]) -> bool,
) -> Result<(), RemoteSessionError> {
    let mut pending: VecDeque<PendingRead> = VecDeque::new();
    let mut next_offset: u64 = 0;
    let mut reached_end = false;
    loop {
        while !reached_end && pending.len() < PIPELINE_DEPTH {
            pending.push_back(spawn_read(sftp, handle, next_offset, chunk_bytes));
            next_offset += u64::from(chunk_bytes);
        }
        let Some(front) = pending.front_mut() else {
            return Ok(());
        };
        let offset = front.offset;
        let waited = wait_for_answer(&mut front.task, &mut || {
            if on_chunk(NO_BYTES) {
                Ok(())
            } else {
                Err(RemoteSessionError::Cancelled)
            }
        })
        .await;
        let answer = match waited {
            Ok(answer) => answer,
            Err(error) => return abort_with(&mut pending, error),
        };
        pending.pop_front();
        match answer {
            Ok(data) if data.data.is_empty() => {
                reached_end = true;
                abort_all(&mut pending);
            }
            Ok(data) => {
                if !on_chunk(&data.data) {
                    return abort_with(&mut pending, RemoteSessionError::Cancelled);
                }
                if data.data.len() < chunk_bytes as usize {
                    next_offset = offset + data.data.len() as u64;
                    reached_end = false;
                    abort_all(&mut pending);
                }
            }
            Err(SftpError::Status(status)) if status.status_code == StatusCode::Eof => {
                reached_end = true;
                abort_all(&mut pending);
            }
            Err(error) => return abort_with(&mut pending, sftp_error(error)),
        }
    }
}

/// Writes `source` with up to `PIPELINE_DEPTH` requests in flight. Each acknowledged write is reported.
/// A source that is silent for a tick reports zero bytes, so a cancel is seen at once.
async fn write_in_order(
    sftp: &Arc<RawSftpSession>,
    handle: &SftpHandle,
    chunk_bytes: u32,
    source: &mut dyn Read,
    on_chunk: &mut dyn FnMut(u64) -> bool,
) -> Result<(), RemoteSessionError> {
    let mut pending: VecDeque<PendingWrite> = VecDeque::new();
    let mut offset: u64 = 0;
    loop {
        let mut buffer = vec![0u8; chunk_bytes as usize];
        let mut silence = Duration::ZERO;
        let read = match read_chunk(source, &mut buffer, &mut || {
            silence += WAIT_TICK;
            if silence >= CHUNK_IDLE_TIMEOUT {
                return Err(RemoteSessionError::TimedOut);
            }
            if on_chunk(0) {
                Ok(())
            } else {
                Err(RemoteSessionError::Cancelled)
            }
        }) {
            Ok(read) => read,
            Err(error) => return abort_with(&mut pending, error),
        };
        if read == 0 {
            break;
        }
        buffer.truncate(read);
        pending.push_back(spawn_write(sftp, handle, offset, buffer));
        offset += read as u64;
        while pending.len() >= PIPELINE_DEPTH {
            settle_write(&mut pending, on_chunk).await?;
        }
    }
    while !pending.is_empty() {
        settle_write(&mut pending, on_chunk).await?;
    }
    Ok(())
}

async fn settle_write(
    pending: &mut VecDeque<PendingWrite>,
    on_chunk: &mut dyn FnMut(u64) -> bool,
) -> Result<(), RemoteSessionError> {
    let Some(front) = pending.front_mut() else {
        return Ok(());
    };
    let bytes = front.bytes;
    let waited = wait_for_answer(&mut front.task, &mut || {
        if on_chunk(0) {
            Ok(())
        } else {
            Err(RemoteSessionError::Cancelled)
        }
    })
    .await;
    let answer = match waited {
        Ok(answer) => answer,
        Err(error) => return abort_with(pending, error),
    };
    pending.pop_front();
    if let Err(error) = answer {
        return abort_with(pending, sftp_error(error));
    }
    if on_chunk(bytes) {
        Ok(())
    } else {
        abort_with(pending, RemoteSessionError::Cancelled)
    }
}

/// Waits for the answer of one request. Each tick without an answer calls `on_tick`, which may end the
/// wait with its error. The wait also ends with `TimedOut` after `CHUNK_IDLE_TIMEOUT` of silence. The
/// request is not dropped at a tick, so its answer is still valid at the next one.
async fn wait_for_answer<Output>(
    task: &mut JoinHandle<Output>,
    on_tick: &mut dyn FnMut() -> Result<(), RemoteSessionError>,
) -> Result<Output, RemoteSessionError> {
    let mut silence = Duration::ZERO;
    loop {
        match timeout(WAIT_TICK, &mut *task).await {
            Ok(Ok(answer)) => return Ok(answer),
            Ok(Err(_)) => {
                return Err(RemoteSessionError::Unexpected(
                    REQUEST_ENDED_MESSAGE.to_owned(),
                ));
            }
            Err(_) => {
                silence += WAIT_TICK;
                on_tick()?;
                if silence >= CHUNK_IDLE_TIMEOUT {
                    return Err(RemoteSessionError::TimedOut);
                }
            }
        }
    }
}

fn spawn_read(
    sftp: &Arc<RawSftpSession>,
    handle: &SftpHandle,
    offset: u64,
    chunk_bytes: u32,
) -> PendingRead {
    let sftp = Arc::clone(sftp);
    let handle = handle.clone();
    PendingRead {
        offset,
        task: tokio::spawn(async move { sftp.read(handle, offset, chunk_bytes).await }),
    }
}

fn spawn_write(
    sftp: &Arc<RawSftpSession>,
    handle: &SftpHandle,
    offset: u64,
    data: Vec<u8>,
) -> PendingWrite {
    let sftp = Arc::clone(sftp);
    let handle = handle.clone();
    PendingWrite {
        bytes: data.len() as u64,
        task: tokio::spawn(async move { sftp.write(handle, offset, data).await }),
    }
}

/// Fills the buffer from the source. Interrupted reads are retried; a read that would block calls
/// `on_idle`, which may end the read with its error. Any other failure is reported.
fn read_chunk(
    source: &mut dyn Read,
    buffer: &mut [u8],
    on_idle: &mut dyn FnMut() -> Result<(), RemoteSessionError>,
) -> Result<usize, RemoteSessionError> {
    loop {
        match source.read(buffer) {
            Ok(read) => return Ok(read),
            Err(error) if error.kind() == io::ErrorKind::Interrupted => {}
            Err(error) if error.kind() == io::ErrorKind::WouldBlock => on_idle()?,
            Err(_) => {
                return Err(RemoteSessionError::Unexpected(LOCAL_READ_FAILED.to_owned()));
            }
        }
    }
}

fn abort_all<T>(pending: &mut VecDeque<T>)
where
    T: Abortable,
{
    for item in pending.drain(..) {
        item.abort();
    }
}

fn abort_with<T, Output>(
    pending: &mut VecDeque<T>,
    error: RemoteSessionError,
) -> Result<Output, RemoteSessionError>
where
    T: Abortable,
{
    abort_all(pending);
    Err(error)
}

/// A request that can be stopped. Its answer is ignored once stopped.
trait Abortable {
    fn abort(self);
}

impl Abortable for PendingRead {
    fn abort(self) {
        self.task.abort();
    }
}

impl Abortable for PendingWrite {
    fn abort(self) {
        self.task.abort();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn runtime() -> tokio::runtime::Runtime {
        tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap()
    }

    #[test]
    fn an_answer_that_arrives_is_returned() {
        let answer = runtime().block_on(async {
            let mut task = tokio::spawn(async { 7_u8 });
            wait_for_answer(&mut task, &mut || Ok(())).await
        });

        assert_eq!(answer, Ok(7));
    }

    #[test]
    fn a_silent_request_stops_at_the_first_tick_that_says_so() {
        let mut ticks = 0_u32;
        let answer = runtime().block_on(async {
            let mut task = tokio::spawn(std::future::pending::<u8>());
            let answer = wait_for_answer(&mut task, &mut || {
                ticks += 1;
                Err(RemoteSessionError::Cancelled)
            })
            .await;
            task.abort();
            answer
        });

        assert_eq!(answer, Err(RemoteSessionError::Cancelled));
        assert_eq!(ticks, 1);
    }
}
