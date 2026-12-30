use crate::domains::remote_connections::domain::{
    ConnectionError, RecordedServerKey, ServerIdentity,
};

pub trait ServerIdentityPort: Send + Sync {
    /// Every key recorded for the host and port in both files. Fails when a file cannot be read.
    fn recorded_keys(
        &self,
        host: &str,
        port: u16,
    ) -> Result<Vec<RecordedServerKey>, ConnectionError>;
    fn remember(
        &self,
        host: &str,
        port: u16,
        identity: &ServerIdentity,
    ) -> Result<(), ConnectionError>;
    /// Removes the host and port from Fithuner's own file only.
    fn forget(&self, host: &str, port: u16) -> Result<(), ConnectionError>;
}
