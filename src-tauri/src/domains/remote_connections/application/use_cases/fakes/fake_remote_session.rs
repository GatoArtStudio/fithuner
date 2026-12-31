use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::Mutex;
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};

use crate::domains::remote_connections::application::RemoteSessionPort;
use crate::domains::remote_connections::domain::{
    ConnectionError, ConnectionProfile, RemoteEntry, RemoteSessionError, SecretText,
    SessionAttempt, SessionAttemptToken,
};
use crate::domains::shared_kernel::location::{ConnectionId, RemotePath};

pub struct FakeRemoteSession {
    attempts: Mutex<VecDeque<Result<SessionAttempt, ConnectionError>>>,
    secrets_seen: Mutex<Vec<Option<String>>>,
    connected: Mutex<HashSet<ConnectionId>>,
    entries: Vec<RemoteEntry>,
    connect_calls: AtomicUsize,
    current_attempts: Mutex<HashMap<ConnectionId, u64>>,
    attempt_numbers: AtomicU64,
}

impl Default for FakeRemoteSession {
    fn default() -> Self {
        Self {
            attempts: Mutex::new(VecDeque::new()),
            secrets_seen: Mutex::new(Vec::new()),
            connected: Mutex::new(HashSet::new()),
            entries: Vec::new(),
            connect_calls: AtomicUsize::new(0),
            current_attempts: Mutex::new(HashMap::new()),
            attempt_numbers: AtomicU64::new(0),
        }
    }
}

impl FakeRemoteSession {
    pub fn with_connected(ids: &[&str]) -> Self {
        let session = Self::default();
        for id in ids {
            session
                .connected
                .lock()
                .unwrap()
                .insert(ConnectionId::parse(id).unwrap());
        }
        session
    }

    pub fn script(&self, attempt: Result<SessionAttempt, ConnectionError>) {
        self.attempts.lock().unwrap().push_back(attempt);
    }

    /// Attempts that were begun and not yet ended.
    pub fn open_attempts(&self) -> usize {
        self.current_attempts.lock().unwrap().len()
    }

    /// How many connects reached the point where a network connection would be opened.
    pub fn connect_count(&self) -> usize {
        self.connect_calls.load(Ordering::SeqCst)
    }

    pub fn secrets_seen(&self) -> Vec<Option<String>> {
        self.secrets_seen.lock().unwrap().clone()
    }
}

impl RemoteSessionPort for FakeRemoteSession {
    fn begin_attempt(&self, id: &ConnectionId) -> SessionAttemptToken {
        let number = self.attempt_numbers.fetch_add(1, Ordering::SeqCst) + 1;
        self.current_attempts
            .lock()
            .unwrap()
            .insert(id.clone(), number);
        SessionAttemptToken::new(id.clone(), number)
    }

    fn end_attempt(&self, token: &SessionAttemptToken) {
        let mut attempts = self.current_attempts.lock().unwrap();
        if attempts.get(token.connection_id()) == Some(&token.number()) {
            attempts.remove(token.connection_id());
        }
    }

    fn is_current_attempt(&self, token: &SessionAttemptToken) -> bool {
        self.current_attempts
            .lock()
            .unwrap()
            .get(token.connection_id())
            == Some(&token.number())
    }

    fn connect(
        &self,
        token: &SessionAttemptToken,
        profile: &ConnectionProfile,
        secret: Option<&SecretText>,
    ) -> Result<SessionAttempt, ConnectionError> {
        if !self.is_current_attempt(token) {
            return Err(ConnectionError::Cancelled);
        }
        self.connect_calls.fetch_add(1, Ordering::SeqCst);
        self.secrets_seen
            .lock()
            .unwrap()
            .push(secret.map(|text| text.expose().to_owned()));
        let attempt = self.attempts.lock().unwrap().pop_front().unwrap_or(Err(
            ConnectionError::Unexpected("No attempt was scripted".to_owned()),
        ))?;
        if let SessionAttempt::Connected { .. } = attempt {
            self.connected.lock().unwrap().insert(profile.id().clone());
        }
        Ok(attempt)
    }

    fn disconnect(&self, id: &ConnectionId) {
        self.current_attempts.lock().unwrap().remove(id);
        self.connected.lock().unwrap().remove(id);
    }

    fn is_connected(&self, id: &ConnectionId) -> bool {
        self.connected.lock().unwrap().contains(id)
    }

    fn read_directory(
        &self,
        id: &ConnectionId,
        _path: &RemotePath,
    ) -> Result<Vec<RemoteEntry>, RemoteSessionError> {
        if !self.is_connected(id) {
            return Err(RemoteSessionError::NotConnected);
        }
        Ok(self.entries.clone())
    }
}
