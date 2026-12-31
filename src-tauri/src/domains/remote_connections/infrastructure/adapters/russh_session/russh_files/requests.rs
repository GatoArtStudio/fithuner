use std::future::Future;
use std::sync::{Arc, mpsc};
use std::time::Duration;

use tokio::time::timeout;

use super::RusshRemoteFiles;
use crate::domains::remote_connections::domain::RemoteSessionError;
use crate::domains::remote_connections::infrastructure::adapters::russh_session::session_registry::ActiveSession;
use crate::domains::shared_kernel::location::ConnectionId;

/// Longest wait for the answer to one request that is not a chunk of a transfer.
pub const REQUEST_TIMEOUT: Duration = Duration::from_secs(15);
/// Longest silence between two chunks of a transfer. A transfer may take longer in total.
pub const CHUNK_IDLE_TIMEOUT: Duration = Duration::from_secs(30);
const REQUEST_ENDED_MESSAGE: &str = "The request ended unexpectedly";

/// The live session of the connection. A session that has died is forgotten here.
pub fn live_session(
    files: &RusshRemoteFiles,
    id: &ConnectionId,
) -> Result<Arc<ActiveSession>, RemoteSessionError> {
    let session = files
        .sessions
        .session(id)
        .ok_or(RemoteSessionError::NotConnected)?;
    if session.handle.is_closed() {
        files.sessions.remove_if_same(id, &session);
        return Err(RemoteSessionError::NotConnected);
    }
    Ok(session)
}

/// Runs one request on the runtime, with the request timeout, and waits for its answer.
pub fn run<T, Request>(
    files: &RusshRemoteFiles,
    id: &ConnectionId,
    session: &Arc<ActiveSession>,
    request: Request,
) -> Result<T, RemoteSessionError>
where
    T: Send + 'static,
    Request: Future<Output = Result<T, RemoteSessionError>> + Send + 'static,
{
    run_untimed(files, id, session, with_request_timeout(request))
}

/// Runs a request that has its own timeouts inside, such as a folder listing made of many requests.
pub fn run_untimed<T, Request>(
    files: &RusshRemoteFiles,
    id: &ConnectionId,
    session: &Arc<ActiveSession>,
    request: Request,
) -> Result<T, RemoteSessionError>
where
    T: Send + 'static,
    Request: Future<Output = Result<T, RemoteSessionError>> + Send + 'static,
{
    let (sender, receiver) = mpsc::channel();
    files.runtime.spawn(async move {
        let _ = sender.send(request.await);
    });
    let result = receiver.recv().unwrap_or_else(|_| {
        Err(RemoteSessionError::Unexpected(
            REQUEST_ENDED_MESSAGE.to_owned(),
        ))
    });
    finish(files, id, session, result)
}

pub async fn with_request_timeout<T>(
    request: impl Future<Output = Result<T, RemoteSessionError>>,
) -> Result<T, RemoteSessionError> {
    timeout(REQUEST_TIMEOUT, request)
        .await
        .unwrap_or(Err(RemoteSessionError::TimedOut))
}

/// A lost connection is reported as `NotConnected` and the session is forgotten. Any failure on a session
/// that has closed means the same.
pub fn finish<T>(
    files: &RusshRemoteFiles,
    id: &ConnectionId,
    session: &Arc<ActiveSession>,
    result: Result<T, RemoteSessionError>,
) -> Result<T, RemoteSessionError> {
    match result {
        Ok(value) => Ok(value),
        Err(error) if error == RemoteSessionError::NotConnected || session.handle.is_closed() => {
            files.sessions.remove_if_same(id, session);
            Err(RemoteSessionError::NotConnected)
        }
        Err(error) => Err(error),
    }
}
