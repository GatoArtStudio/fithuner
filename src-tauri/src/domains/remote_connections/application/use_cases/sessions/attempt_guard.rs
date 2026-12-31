use crate::domains::remote_connections::application::RemoteSessionPort;
use crate::domains::remote_connections::domain::SessionAttemptToken;

/// Ends a login attempt when it goes out of scope, so every early return leaves no attempt behind.
pub(super) struct AttemptGuard<'a> {
    sessions: &'a dyn RemoteSessionPort,
    token: &'a SessionAttemptToken,
}

impl<'a> AttemptGuard<'a> {
    pub(super) fn new(sessions: &'a dyn RemoteSessionPort, token: &'a SessionAttemptToken) -> Self {
        Self { sessions, token }
    }
}

impl Drop for AttemptGuard<'_> {
    fn drop(&mut self) {
        self.sessions.end_attempt(self.token);
    }
}
