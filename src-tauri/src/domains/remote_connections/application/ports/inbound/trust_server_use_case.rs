use crate::domains::remote_connections::domain::ConnectionError;
use crate::domains::shared_kernel::location::ConnectionId;

pub trait TrustServerUseCase: Send + Sync {
    fn execute(&self, id: &ConnectionId, fingerprint: &str) -> Result<(), ConnectionError>;
}
