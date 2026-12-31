use crate::domains::remote_connections::domain::ConnectionError;
use crate::domains::shared_kernel::location::ConnectionId;

const GENERATED_ID_FAILED_MESSAGE: &str = "A new connection id could not be created";

pub fn new_connection_id() -> Result<ConnectionId, ConnectionError> {
    ConnectionId::parse(&uuid::Uuid::new_v4().to_string())
        .map_err(|_| ConnectionError::Unexpected(GENERATED_ID_FAILED_MESSAGE.to_owned()))
}
