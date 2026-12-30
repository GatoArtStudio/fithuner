use crate::domains::shared_kernel::location::ConnectionId;

/// Names one login attempt of one connection. A newer attempt for the same connection, a disconnect,
/// or the end of the attempt makes the token stale.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SessionAttemptToken {
    connection_id: ConnectionId,
    number: u64,
}

impl SessionAttemptToken {
    pub fn new(connection_id: ConnectionId, number: u64) -> Self {
        Self {
            connection_id,
            number,
        }
    }

    pub fn connection_id(&self) -> &ConnectionId {
        &self.connection_id
    }

    pub fn number(&self) -> u64 {
        self.number
    }
}
