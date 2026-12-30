use std::sync::Arc;

use crate::domains::remote_connections::application::{
    DisconnectFromServerUseCase, RemoteSessionPort,
};
use crate::domains::remote_connections::domain::ConnectionError;
use crate::domains::shared_kernel::location::ConnectionId;

pub struct DisconnectFromServer {
    sessions: Arc<dyn RemoteSessionPort>,
}

impl DisconnectFromServer {
    pub fn new(sessions: Arc<dyn RemoteSessionPort>) -> Self {
        Self { sessions }
    }
}

impl DisconnectFromServerUseCase for DisconnectFromServer {
    fn execute(&self, id: &ConnectionId) -> Result<(), ConnectionError> {
        self.sessions.disconnect(id);
        Ok(())
    }
}
