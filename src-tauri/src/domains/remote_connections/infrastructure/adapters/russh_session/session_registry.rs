use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use russh::Disconnect;
use russh::client;
use russh_sftp::client::RawSftpSession;
use tokio::sync::watch;

use super::client_handler::ClientHandler;
use super::server_capabilities::ServerCapabilities;
use crate::domains::shared_kernel::location::{ConnectionId, RemotePath};

/// A logged in session: the SSH connection, the SFTP channel on it and the home folder.
pub struct ActiveSession {
    pub handle: client::Handle<ClientHandler>,
    pub sftp: Arc<RawSftpSession>,
    pub home: RemotePath,
    pub capabilities: ServerCapabilities,
}

impl ActiveSession {
    pub async fn close(&self) {
        // The session is being abandoned; a failure to say goodbye changes nothing for the user.
        let _ = self
            .handle
            .disconnect(Disconnect::ByApplication, "", "en")
            .await;
    }
}

/// The attempt in progress for a connection. Its cancel flag is set by a newer attempt or a disconnect.
struct PendingAttempt {
    number: u64,
    cancel: watch::Sender<bool>,
}

#[derive(Default)]
struct RegistryState {
    next_attempt: u64,
    pending: HashMap<ConnectionId, PendingAttempt>,
    sessions: HashMap<ConnectionId, Arc<ActiveSession>>,
}

/// Sessions and attempts per connection. The lock is never held across a network call.
#[derive(Default)]
pub struct SessionRegistry {
    state: Mutex<RegistryState>,
}

impl SessionRegistry {
    /// Starts an attempt and returns its number. The attempt before it, if any, is cancelled.
    pub fn begin_attempt(&self, id: &ConnectionId) -> u64 {
        let mut state = self.lock();
        if let Some(previous) = state.pending.remove(id) {
            previous.cancel.send_replace(true);
        }
        state.next_attempt += 1;
        let number = state.next_attempt;
        let (cancel, _) = watch::channel(false);
        state
            .pending
            .insert(id.clone(), PendingAttempt { number, cancel });
        number
    }

    /// Follows the cancel flag of an attempt that is still current. A cancelled flag stays set, so a
    /// late subscriber sees the cancellation too. None when the attempt is no longer current.
    pub fn subscribe(&self, id: &ConnectionId, number: u64) -> Option<watch::Receiver<bool>> {
        let state = self.lock();
        state
            .pending
            .get(id)
            .filter(|attempt| attempt.number == number)
            .map(|attempt| attempt.cancel.subscribe())
    }

    pub fn is_current(&self, id: &ConnectionId, number: u64) -> bool {
        is_current(&self.lock(), id, number)
    }

    /// Stores the session when its attempt is still the current one. Otherwise returns it, so the caller closes it.
    /// The session it replaces is returned too.
    pub fn install(
        &self,
        id: &ConnectionId,
        number: u64,
        session: ActiveSession,
    ) -> Result<Option<Arc<ActiveSession>>, Box<ActiveSession>> {
        let mut state = self.lock();
        if !is_current(&state, id, number) {
            return Err(Box::new(session));
        }
        Ok(state.sessions.insert(id.clone(), Arc::new(session)))
    }

    /// Ends the attempt, unless a newer attempt has replaced it. A stale attempt changes nothing.
    pub fn end_attempt(&self, id: &ConnectionId, number: u64) {
        let mut state = self.lock();
        if is_current(&state, id, number) {
            state.pending.remove(id);
        }
    }

    pub fn session(&self, id: &ConnectionId) -> Option<Arc<ActiveSession>> {
        self.lock().sessions.get(id).cloned()
    }

    /// Forgets a session that has died, unless it was already replaced by a newer one.
    pub fn remove_if_same(&self, id: &ConnectionId, session: &Arc<ActiveSession>) {
        let mut state = self.lock();
        let is_same = state
            .sessions
            .get(id)
            .is_some_and(|stored| Arc::ptr_eq(stored, session));
        if is_same {
            state.sessions.remove(id);
        }
    }

    /// Cancels the attempt in progress and forgets the session. Returns the session to close.
    pub fn disconnect(&self, id: &ConnectionId) -> Option<Arc<ActiveSession>> {
        let mut state = self.lock();
        if let Some(attempt) = state.pending.remove(id) {
            attempt.cancel.send_replace(true);
        }
        state.sessions.remove(id)
    }

    fn lock(&self) -> MutexGuard<'_, RegistryState> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

fn is_current(state: &RegistryState, id: &ConnectionId, number: u64) -> bool {
    state
        .pending
        .get(id)
        .is_some_and(|attempt| attempt.number == number)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn id() -> ConnectionId {
        ConnectionId::parse("nas").unwrap()
    }

    #[test]
    fn a_disconnect_cancels_the_attempt_in_progress() {
        let registry = SessionRegistry::default();
        let number = registry.begin_attempt(&id());
        let cancelled = registry.subscribe(&id(), number).unwrap();

        registry.disconnect(&id());

        assert!(*cancelled.borrow());
        assert!(!registry.is_current(&id(), number));
    }

    #[test]
    fn a_newer_attempt_cancels_the_older_one() {
        let registry = SessionRegistry::default();
        let older = registry.begin_attempt(&id());
        let older_cancelled = registry.subscribe(&id(), older).unwrap();

        registry.begin_attempt(&id());

        assert!(*older_cancelled.borrow());
    }

    #[test]
    fn an_older_attempt_that_resumes_late_does_not_touch_the_newer_one() {
        let registry = SessionRegistry::default();
        let older = registry.begin_attempt(&id());
        let newer = registry.begin_attempt(&id());
        let newer_cancelled = registry.subscribe(&id(), newer).unwrap();

        registry.end_attempt(&id(), older);

        assert!(registry.is_current(&id(), newer));
        assert!(!*newer_cancelled.borrow());
        assert!(registry.subscribe(&id(), older).is_none());
    }

    #[test]
    fn an_ended_attempt_can_no_longer_be_followed() {
        let registry = SessionRegistry::default();
        let number = registry.begin_attempt(&id());

        registry.end_attempt(&id(), number);

        assert!(!registry.is_current(&id(), number));
        assert!(registry.subscribe(&id(), number).is_none());
    }
}
