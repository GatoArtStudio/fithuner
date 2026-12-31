use crate::domains::remote_connections::domain::ConnectionProfile;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ConnectionListItem {
    pub profile: ConnectionProfile,
    pub is_connected: bool,
}
