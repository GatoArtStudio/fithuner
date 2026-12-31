use std::io;
use std::sync::{Arc, mpsc};
use std::time::Duration;

use russh::Preferred;
use russh::client::Config;
use tokio::runtime::{Builder, Handle as RuntimeHandle, Runtime};
use tokio::sync::watch;
use tokio::time::timeout;

use super::login::{FlowOutcome, open_session, preferred_algorithms};
use super::russh_files::RusshRemoteFiles;
use super::session_registry::{ActiveSession, SessionRegistry};
use super::sftp_listing::list_folder;
use crate::domains::remote_connections::application::{RemoteSessionPort, ServerIdentityPort};
use crate::domains::remote_connections::domain::{
    ConnectionError, ConnectionProfile, RecordedServerKey, RemoteEntry, RemoteSessionError,
    SecretText, SessionAttempt, SessionAttemptToken,
};
use crate::domains::shared_kernel::location::{ConnectionId, RemotePath};

const WORKER_THREADS: usize = 2;
const KEEPALIVE_INTERVAL: Duration = Duration::from_secs(30);
const LISTING_TIMEOUT: Duration = Duration::from_secs(20);
const ATTEMPT_ENDED_MESSAGE: &str = "The connection attempt ended unexpectedly";
const REQUEST_ENDED_MESSAGE: &str = "The request ended unexpectedly";

/// The SFTP session adapter. It owns a tokio runtime, so blocking callers never run on a tokio worker.
pub struct RusshRemoteSession {
    runtime: Arc<Runtime>,
    runtime_handle: RuntimeHandle,
    identities: Arc<dyn ServerIdentityPort>,
    sessions: Arc<SessionRegistry>,
}

struct ConnectJob {
    connection_id: ConnectionId,
    number: u64,
    cancelled: watch::Receiver<bool>,
    config: Arc<Config>,
    profile: ConnectionProfile,
    secret: Option<SecretText>,
    recorded: Vec<RecordedServerKey>,
}

impl RusshRemoteSession {
    pub fn new(identities: Arc<dyn ServerIdentityPort>) -> io::Result<Self> {
        let runtime = Builder::new_multi_thread()
            .worker_threads(WORKER_THREADS)
            .thread_name("fithuner-remote")
            .enable_all()
            .build()?;
        let runtime_handle = runtime.handle().clone();
        Ok(Self {
            runtime: Arc::new(runtime),
            runtime_handle,
            identities,
            sessions: Arc::new(SessionRegistry::default()),
        })
    }

    /// File operations on the same sessions. They keep the runtime alive, so they can outlive this value.
    pub fn files(&self) -> RusshRemoteFiles {
        RusshRemoteFiles::new(Arc::clone(&self.runtime), Arc::clone(&self.sessions))
    }

    /// The session of the connection, unless it has died; a dead one is forgotten.
    fn live_session(&self, id: &ConnectionId) -> Option<Arc<ActiveSession>> {
        let session = self.sessions.session(id)?;
        if session.handle.is_closed() {
            self.sessions.remove_if_same(id, &session);
            return None;
        }
        Some(session)
    }
}

impl RemoteSessionPort for RusshRemoteSession {
    fn begin_attempt(&self, id: &ConnectionId) -> SessionAttemptToken {
        SessionAttemptToken::new(id.clone(), self.sessions.begin_attempt(id))
    }

    fn end_attempt(&self, token: &SessionAttemptToken) {
        self.sessions
            .end_attempt(token.connection_id(), token.number());
    }

    fn is_current_attempt(&self, token: &SessionAttemptToken) -> bool {
        self.sessions
            .is_current(token.connection_id(), token.number())
    }

    fn connect(
        &self,
        token: &SessionAttemptToken,
        profile: &ConnectionProfile,
        secret: Option<&SecretText>,
    ) -> Result<SessionAttempt, ConnectionError> {
        // Followed before anything else, so a cancel that came earlier means no network connection at all.
        let cancelled = self
            .sessions
            .subscribe(token.connection_id(), token.number())
            .ok_or(ConnectionError::Cancelled)?;
        let recorded = self
            .identities
            .recorded_keys(profile.host(), profile.port())?;
        let config = Arc::new(client_config(preferred_algorithms(&recorded)));
        let job = ConnectJob {
            connection_id: token.connection_id().clone(),
            number: token.number(),
            cancelled,
            config,
            profile: profile.clone(),
            secret: secret.map(|text| SecretText::new(text.expose().to_owned())),
            recorded,
        };

        let (sender, receiver) = mpsc::channel();
        let sessions = Arc::clone(&self.sessions);
        self.runtime_handle.spawn(async move {
            let result = run_attempt(job, sessions).await;
            let _ = sender.send(result);
        });
        receiver.recv().unwrap_or_else(|_| {
            Err(ConnectionError::Unexpected(
                ATTEMPT_ENDED_MESSAGE.to_owned(),
            ))
        })
    }

    fn disconnect(&self, id: &ConnectionId) {
        if let Some(session) = self.sessions.disconnect(id) {
            self.runtime_handle.spawn(async move {
                session.close().await;
            });
        }
    }

    fn is_connected(&self, id: &ConnectionId) -> bool {
        self.live_session(id).is_some()
    }

    fn read_directory(
        &self,
        id: &ConnectionId,
        path: &RemotePath,
    ) -> Result<Vec<RemoteEntry>, RemoteSessionError> {
        let session = self
            .live_session(id)
            .ok_or(RemoteSessionError::NotConnected)?;
        let sessions = Arc::clone(&self.sessions);
        let connection_id = id.clone();
        let folder = path.clone();
        let (sender, receiver) = mpsc::channel();
        self.runtime_handle.spawn(async move {
            let listing = timeout(
                LISTING_TIMEOUT,
                list_folder(Arc::clone(&session.sftp), &folder),
            )
            .await
            .unwrap_or(Err(RemoteSessionError::TimedOut));
            if matches!(listing, Err(RemoteSessionError::NotConnected)) {
                sessions.remove_if_same(&connection_id, &session);
            }
            let _ = sender.send(listing);
        });
        receiver.recv().unwrap_or_else(|_| {
            Err(RemoteSessionError::Unexpected(
                REQUEST_ENDED_MESSAGE.to_owned(),
            ))
        })
    }
}

async fn run_attempt(
    job: ConnectJob,
    sessions: Arc<SessionRegistry>,
) -> Result<SessionAttempt, ConnectionError> {
    let ConnectJob {
        connection_id,
        number,
        cancelled,
        config,
        profile,
        secret,
        recorded,
    } = job;
    let flow = open_session(config, &profile, secret, recorded);
    let outcome = tokio::select! {
        result = flow => result,
        () = wait_cancelled(cancelled) => Err(ConnectionError::Cancelled),
    };
    match outcome {
        Ok(FlowOutcome::Established {
            session,
            secret_used,
        }) => install(&sessions, &connection_id, number, session, secret_used).await,
        Ok(FlowOutcome::Refused(attempt)) => Ok(attempt),
        Err(error) => Err(error),
    }
}

/// Resolves once the attempt is cancelled. An error from the channel means the attempt was dropped,
/// which ends it just the same.
async fn wait_cancelled(mut cancelled: watch::Receiver<bool>) {
    let _ = cancelled.wait_for(|cancelled| *cancelled).await;
}

/// A session that finishes after its attempt was cancelled is closed here, never kept.
async fn install(
    sessions: &SessionRegistry,
    connection_id: &ConnectionId,
    number: u64,
    session: ActiveSession,
    secret_used: bool,
) -> Result<SessionAttempt, ConnectionError> {
    let home = session.home.clone();
    match sessions.install(connection_id, number, session) {
        Ok(replaced) => {
            if let Some(previous) = replaced {
                previous.close().await;
            }
            Ok(SessionAttempt::Connected { home, secret_used })
        }
        Err(rejected) => {
            rejected.close().await;
            Err(ConnectionError::Cancelled)
        }
    }
}

fn client_config(preferred: Preferred) -> Config {
    let mut config = Config::default();
    config.keepalive_interval = Some(KEEPALIVE_INTERVAL);
    config.preferred = preferred;
    config
}
