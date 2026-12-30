use crate::domains::remote_connections::domain::{ConnectOutcome, ConnectionError, SecretText};
use crate::domains::shared_kernel::location::ConnectionId;

pub trait ConnectToServerUseCase: Send + Sync {
    /// Blocks until the attempt ends. A `None` secret tries the saved one first.
    fn execute(
        &self,
        id: &ConnectionId,
        secret: Option<SecretText>,
        remember: bool,
    ) -> Result<ConnectOutcome, ConnectionError>;
}
