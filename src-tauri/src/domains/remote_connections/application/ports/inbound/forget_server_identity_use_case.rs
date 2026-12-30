use crate::domains::remote_connections::domain::ConnectionError;
use crate::domains::shared_kernel::location::ConnectionId;

pub trait ForgetServerIdentityUseCase: Send + Sync {
    fn execute(&self, id: &ConnectionId) -> Result<(), ConnectionError>;
}
