use crate::domains::remote_connections::domain::ConnectionError;
use crate::domains::shared_kernel::location::ConnectionId;

pub trait DisconnectFromServerUseCase: Send + Sync {
    /// Also cancels a connection attempt in progress.
    fn execute(&self, id: &ConnectionId) -> Result<(), ConnectionError>;
}
