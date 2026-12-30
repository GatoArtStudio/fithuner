use std::sync::{Arc, Mutex, PoisonError};

use russh::client;
use russh::keys::{HashAlg, PublicKey, PublicKeyOrCertificate};

use crate::domains::remote_connections::domain::{
    IdentityCheck, RecordedServerKey, ServerIdentity, evaluate_identity,
};

/// What the server showed during the key exchange, kept for the attempt's answer.
#[derive(Debug, Clone)]
pub enum PresentedServer {
    Key {
        identity: ServerIdentity,
        check: IdentityCheck,
    },
    Certificate,
}

pub type PresentedSlot = Arc<Mutex<Option<PresentedServer>>>;

/// Accepts a server key only when it is already recorded. Everything else is decided by the use case.
pub struct ClientHandler {
    host: String,
    port: u16,
    recorded: Vec<RecordedServerKey>,
    presented: PresentedSlot,
}

impl ClientHandler {
    pub fn new(
        host: String,
        port: u16,
        recorded: Vec<RecordedServerKey>,
        presented: PresentedSlot,
    ) -> Self {
        Self {
            host,
            port,
            recorded,
            presented,
        }
    }

    fn remember(&self, presented: PresentedServer) {
        *self
            .presented
            .lock()
            .unwrap_or_else(PoisonError::into_inner) = Some(presented);
    }
}

impl client::Handler for ClientHandler {
    type Error = russh::Error;

    async fn check_server_key(
        &mut self,
        server_key: &PublicKeyOrCertificate,
    ) -> Result<bool, Self::Error> {
        let key = match server_key {
            PublicKeyOrCertificate::PublicKey { key, .. } => key,
            PublicKeyOrCertificate::Certificate { .. } => {
                self.remember(PresentedServer::Certificate);
                return Ok(false);
            }
        };
        let Some(identity) = self.identity_of(key) else {
            return Ok(false);
        };
        let check = evaluate_identity(identity.fingerprint(), &self.recorded);
        let is_known = check == IdentityCheck::Known;
        self.remember(PresentedServer::Key { identity, check });
        Ok(is_known)
    }
}

impl ClientHandler {
    fn identity_of(&self, key: &PublicKey) -> Option<ServerIdentity> {
        let public_key = key.to_openssh().ok()?;
        Some(ServerIdentity::new(
            self.host.clone(),
            self.port,
            key.algorithm().to_string(),
            key.fingerprint(HashAlg::Sha256).to_string(),
            public_key,
        ))
    }
}

pub fn take_presented(slot: &PresentedSlot) -> Option<PresentedServer> {
    slot.lock().unwrap_or_else(PoisonError::into_inner).take()
}
