use crate::domains::remote_connections::domain::RecordSource;

/// A server key that a known_hosts file already holds for a host and port.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RecordedServerKey {
    pub algorithm: String,
    pub fingerprint: String,
    pub source: RecordSource,
    pub revoked: bool,
}
