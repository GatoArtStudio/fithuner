use crate::domains::remote_connections::domain::{ConnectionError, ConnectionListItem};

pub trait ListConnectionsUseCase: Send + Sync {
    fn execute(&self) -> Result<Vec<ConnectionListItem>, ConnectionError>;
}
