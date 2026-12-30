use std::sync::Mutex;

use crate::domains::remote_connections::application::ServerIdentityPort;
use crate::domains::remote_connections::domain::{
    ConnectionError, RecordedServerKey, ServerIdentity,
};

#[derive(Default)]
pub struct FakeServerIdentities {
    recorded: Mutex<Vec<RecordedServerKey>>,
    remembered: Mutex<Vec<ServerIdentity>>,
    forgotten: Mutex<Vec<(String, u16)>>,
}

impl FakeServerIdentities {
    /// A host that already has these keys recorded.
    pub fn with_recorded(keys: Vec<RecordedServerKey>) -> Self {
        Self {
            recorded: Mutex::new(keys),
            ..Self::default()
        }
    }

    pub fn remembered(&self) -> Vec<ServerIdentity> {
        self.remembered.lock().unwrap().clone()
    }

    pub fn forgotten(&self) -> Vec<(String, u16)> {
        self.forgotten.lock().unwrap().clone()
    }
}

impl ServerIdentityPort for FakeServerIdentities {
    fn recorded_keys(
        &self,
        _host: &str,
        _port: u16,
    ) -> Result<Vec<RecordedServerKey>, ConnectionError> {
        Ok(self.recorded.lock().unwrap().clone())
    }

    fn remember(
        &self,
        _host: &str,
        _port: u16,
        identity: &ServerIdentity,
    ) -> Result<(), ConnectionError> {
        self.remembered.lock().unwrap().push(identity.clone());
        Ok(())
    }

    fn forget(&self, host: &str, port: u16) -> Result<(), ConnectionError> {
        self.forgotten.lock().unwrap().push((host.to_owned(), port));
        Ok(())
    }
}
