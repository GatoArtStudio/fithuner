use crate::domains::remote_connections::application::ConnectionRepositoryPort;
use crate::domains::remote_connections::domain::{ConnectionError, ConnectionProfile};
use crate::domains::shared_kernel::location::ConnectionId;

pub fn find_profile(
    repository: &dyn ConnectionRepositoryPort,
    id: &ConnectionId,
) -> Result<ConnectionProfile, ConnectionError> {
    repository
        .load_all()?
        .into_iter()
        .find(|profile| profile.id() == id)
        .ok_or(ConnectionError::NotFound)
}
