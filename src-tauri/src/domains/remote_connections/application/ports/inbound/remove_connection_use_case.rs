use crate::domains::remote_connections::domain::ConnectionError;
use crate::domains::shared_kernel::location::ConnectionId;

pub trait RemoveConnectionUseCase: Send + Sync {
    fn execute(&self, id: &ConnectionId) -> Result<(), ConnectionError>;
}
