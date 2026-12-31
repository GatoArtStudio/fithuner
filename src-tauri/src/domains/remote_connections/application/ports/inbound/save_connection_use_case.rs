use crate::domains::remote_connections::domain::{
    ConnectionDetails, ConnectionError, ConnectionProfile,
};
use crate::domains::shared_kernel::location::ConnectionId;

pub trait SaveConnectionUseCase: Send + Sync {
    /// Creates a connection when `id` is `None`, otherwise updates the existing one.
    fn execute(
        &self,
        id: Option<ConnectionId>,
        details: ConnectionDetails,
    ) -> Result<ConnectionProfile, ConnectionError>;
}
