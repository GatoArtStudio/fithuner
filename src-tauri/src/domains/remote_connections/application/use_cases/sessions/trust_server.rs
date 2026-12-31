use std::sync::Arc;

use crate::domains::remote_connections::application::use_cases::find_profile;
use crate::domains::remote_connections::application::{
    ConnectionRepositoryPort, ServerIdentityPort, TrustServerUseCase,
};
use crate::domains::remote_connections::domain::ConnectionError;
use crate::domains::shared_kernel::location::ConnectionId;

use super::PendingIdentities;

const NO_PENDING_IDENTITY_MESSAGE: &str =
    "Connect to the server again to see its current fingerprint before trusting it";
const HOST_ALREADY_RECORDED_MESSAGE: &str =
    "This server already has a recorded key, so a new one cannot be trusted here";

pub struct TrustServer {
    repository: Arc<dyn ConnectionRepositoryPort>,
    identities: Arc<dyn ServerIdentityPort>,
    pending: Arc<PendingIdentities>,
}

impl TrustServer {
    pub fn new(
        repository: Arc<dyn ConnectionRepositoryPort>,
        identities: Arc<dyn ServerIdentityPort>,
        pending: Arc<PendingIdentities>,
    ) -> Self {
        Self {
            repository,
            identities,
            pending,
        }
    }
}

impl TrustServerUseCase for TrustServer {
    fn execute(&self, id: &ConnectionId, fingerprint: &str) -> Result<(), ConnectionError> {
        let profile = find_profile(self.repository.as_ref(), id)?;
        let identity = self
            .pending
            .get(id)
            .ok_or_else(|| ConnectionError::Unexpected(NO_PENDING_IDENTITY_MESSAGE.to_owned()))?;

        let same_server = identity.host() == profile.host() && identity.port() == profile.port();
        if !same_server || identity.fingerprint() != fingerprint {
            return Err(ConnectionError::Unexpected(
                NO_PENDING_IDENTITY_MESSAGE.to_owned(),
            ));
        }
        if !self
            .identities
            .recorded_keys(profile.host(), profile.port())?
            .is_empty()
        {
            return Err(ConnectionError::Unexpected(
                HOST_ALREADY_RECORDED_MESSAGE.to_owned(),
            ));
        }
        self.identities
            .remember(profile.host(), profile.port(), &identity)?;
        self.pending.clear(id);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domains::remote_connections::application::use_cases::fakes::{
        FakeConnectionRepository, FakeServerIdentities,
    };
    use crate::domains::remote_connections::domain::{
        AuthMethod, ConnectionDetails, ConnectionProfile, RecordSource, RecordedServerKey,
        ServerIdentity,
    };

    fn id() -> ConnectionId {
        ConnectionId::parse("nas").unwrap()
    }

    fn profile() -> ConnectionProfile {
        ConnectionProfile::new(
            id(),
            ConnectionDetails {
                name: "NAS".to_owned(),
                host: "nas.example.org".to_owned(),
                port: 2222,
                username: "alice".to_owned(),
                start_folder: None,
                auth_method: AuthMethod::Agent,
                private_key_path: None,
            },
        )
        .unwrap()
    }

    fn identity(fingerprint: &str) -> ServerIdentity {
        ServerIdentity::new(
            "nas.example.org".to_owned(),
            2222,
            "ssh-ed25519".to_owned(),
            fingerprint.to_owned(),
            "ssh-ed25519 AAAA".to_owned(),
        )
    }

    fn use_case(
        identities: Arc<FakeServerIdentities>,
        pending: Arc<PendingIdentities>,
    ) -> TrustServer {
        TrustServer::new(
            Arc::new(FakeConnectionRepository::with(vec![profile()])),
            identities,
            pending,
        )
    }

    #[test]
    fn trusts_the_fingerprint_shown_by_the_last_attempt_for_the_same_host_and_port() {
        let identities = Arc::new(FakeServerIdentities::default());
        let pending = Arc::new(PendingIdentities::default());
        pending.remember(&id(), identity("SHA256:new"));

        use_case(identities.clone(), pending)
            .execute(&id(), "SHA256:new")
            .unwrap();

        assert_eq!(identities.remembered(), vec![identity("SHA256:new")]);
    }

    #[test]
    fn refuses_when_the_host_already_has_a_recorded_key() {
        let identities = Arc::new(FakeServerIdentities::with_recorded(vec![
            RecordedServerKey {
                algorithm: "ssh-ed25519".to_owned(),
                fingerprint: "SHA256:old".to_owned(),
                source: RecordSource::Fithuner,
                revoked: false,
            },
        ]));
        let pending = Arc::new(PendingIdentities::default());
        pending.remember(&id(), identity("SHA256:new"));

        let result = use_case(identities.clone(), pending.clone()).execute(&id(), "SHA256:new");

        assert!(matches!(result, Err(ConnectionError::Unexpected(_))));
        assert!(identities.remembered().is_empty());
        assert_eq!(pending.get(&id()), Some(identity("SHA256:new")));
    }

    #[test]
    fn a_trusted_key_is_no_longer_pending() {
        let identities = Arc::new(FakeServerIdentities::default());
        let pending = Arc::new(PendingIdentities::default());
        pending.remember(&id(), identity("SHA256:new"));

        use_case(identities, pending.clone())
            .execute(&id(), "SHA256:new")
            .unwrap();

        assert_eq!(pending.get(&id()), None);
    }

    #[test]
    fn refuses_a_fingerprint_other_than_the_last_one_shown() {
        let identities = Arc::new(FakeServerIdentities::default());
        let pending = Arc::new(PendingIdentities::default());
        pending.remember(&id(), identity("SHA256:new"));

        let result = use_case(identities.clone(), pending).execute(&id(), "SHA256:other");

        assert!(matches!(result, Err(ConnectionError::Unexpected(_))));
        assert!(identities.remembered().is_empty());
    }

    #[test]
    fn refuses_when_no_attempt_showed_a_key() {
        let identities = Arc::new(FakeServerIdentities::default());

        let result = use_case(identities.clone(), Arc::new(PendingIdentities::default()))
            .execute(&id(), "SHA256:new");

        assert!(matches!(result, Err(ConnectionError::Unexpected(_))));
        assert!(identities.remembered().is_empty());
    }
}
