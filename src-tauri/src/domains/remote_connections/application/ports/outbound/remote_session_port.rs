use crate::domains::remote_connections::domain::{
    ConnectionError, ConnectionProfile, RemoteEntry, RemoteSessionError, SecretText,
    SessionAttempt, SessionAttemptToken,
};
use crate::domains::shared_kernel::location::{ConnectionId, RemotePath};

/// A session with a remote server, whatever the protocol. It must not expose protocol details.
///
/// An attempt is begun before anything that can block (reading a keychain, for example), so a disconnect,
/// removal or edit that happens meanwhile cancels it. The caller ends the attempt it began.
pub trait RemoteSessionPort: Send + Sync {
    /// Starts an attempt for the connection. A newer attempt for the same connection cancels the older one.
    /// Does no I/O.
    fn begin_attempt(&self, id: &ConnectionId) -> SessionAttemptToken;
    /// Ends the attempt. A stale token changes nothing.
    fn end_attempt(&self, token: &SessionAttemptToken);
    /// False once the attempt was cancelled, replaced or ended.
    fn is_current_attempt(&self, token: &SessionAttemptToken) -> bool;
    /// Blocks until the attempt ends. A token that is not current returns `Cancelled` without connecting.
    fn connect(
        &self,
        token: &SessionAttemptToken,
        profile: &ConnectionProfile,
        secret: Option<&SecretText>,
    ) -> Result<SessionAttempt, ConnectionError>;
    /// Cancels the attempt in progress and closes the session.
    fn disconnect(&self, id: &ConnectionId);
    fn is_connected(&self, id: &ConnectionId) -> bool;
    fn read_directory(
        &self,
        id: &ConnectionId,
        path: &RemotePath,
    ) -> Result<Vec<RemoteEntry>, RemoteSessionError>;
}
