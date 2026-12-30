use std::collections::HashMap;
use std::sync::{Mutex, MutexGuard, PoisonError};

use crate::domains::remote_connections::domain::ServerIdentity;
use crate::domains::shared_kernel::location::ConnectionId;

/// The unknown key the last attempt of each connection showed. Only this key can be trusted, and only
/// while the host has no recorded key. A changed key is never pending.
#[derive(Default)]
pub struct PendingIdentities {
    identities: Mutex<HashMap<ConnectionId, ServerIdentity>>,
}

impl PendingIdentities {
    pub fn remember(&self, id: &ConnectionId, identity: ServerIdentity) {
        self.lock().insert(id.clone(), identity);
    }

    pub fn get(&self, id: &ConnectionId) -> Option<ServerIdentity> {
        self.lock().get(id).cloned()
    }

    /// Drops the pending key, so it can never be trusted after the attempt that showed it is over.
    pub fn clear(&self, id: &ConnectionId) {
        self.lock().remove(id);
    }

    fn lock(&self) -> MutexGuard<'_, HashMap<ConnectionId, ServerIdentity>> {
        self.identities
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }
}
