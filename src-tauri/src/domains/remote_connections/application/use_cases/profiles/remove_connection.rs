use std::sync::Arc;

use crate::domains::remote_connections::application::use_cases::PendingIdentities;
use crate::domains::remote_connections::application::{
    ConnectionRepositoryPort, CredentialStorePort, RemoteSessionPort, RemoveConnectionUseCase,
};
use crate::domains::remote_connections::domain::ConnectionError;
use crate::domains::shared_kernel::location::ConnectionId;

pub struct RemoveConnection {
    repository: Arc<dyn ConnectionRepositoryPort>,
    credentials: Arc<dyn CredentialStorePort>,
    sessions: Arc<dyn RemoteSessionPort>,
    pending: Arc<PendingIdentities>,
}

impl RemoveConnection {
    pub fn new(
        repository: Arc<dyn ConnectionRepositoryPort>,
        credentials: Arc<dyn CredentialStorePort>,
        sessions: Arc<dyn RemoteSessionPort>,
        pending: Arc<PendingIdentities>,
    ) -> Self {
        Self {
            repository,
            credentials,
            sessions,
            pending,
        }
    }
}

impl RemoveConnectionUseCase for RemoveConnection {
    fn execute(&self, id: &ConnectionId) -> Result<(), ConnectionError> {
        let mut removed = None;
        self.repository.update(&mut |profiles| {
            let index = profiles
                .iter()
                .position(|saved| saved.id() == id)
                .ok_or(ConnectionError::NotFound)?;
            removed = Some(profiles.remove(index));
            Ok(())
        })?;
        let removed = removed.ok_or(ConnectionError::NotFound)?;

        self.sessions.disconnect(id);
        self.pending.clear(id);
        if let Err(error) = self.credentials.delete(&removed) {
            log::warn!("A saved secret of a removed connection could not be deleted: {error}");
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domains::remote_connections::application::use_cases::PendingIdentities;
    use crate::domains::remote_connections::application::use_cases::fakes::{
        FakeConnectionRepository, FakeCredentialStore, FakeRemoteSession,
    };
    use crate::domains::remote_connections::domain::{
        AuthMethod, ConnectionDetails, ConnectionProfile, SecretText,
    };

    fn id(raw: &str) -> ConnectionId {
        ConnectionId::parse(raw).unwrap()
    }

    fn profile(raw_id: &str) -> ConnectionProfile {
        ConnectionProfile::new(
            id(raw_id),
            ConnectionDetails {
                name: "Office".to_owned(),
                host: "files.example.org".to_owned(),
                port: 22,
                username: "alice".to_owned(),
                start_folder: None,
                auth_method: AuthMethod::Password,
                private_key_path: None,
            },
        )
        .unwrap()
    }

    #[test]
    fn removes_the_profile_disconnects_and_deletes_the_secret() {
        let repository = Arc::new(FakeConnectionRepository::with(vec![profile("nas")]));
        let credentials = Arc::new(FakeCredentialStore::default());
        credentials
            .store(&profile("nas"), &SecretText::new("pw".to_owned()))
            .unwrap();
        let sessions = Arc::new(FakeRemoteSession::with_connected(&["nas"]));

        RemoveConnection::new(
            repository.clone(),
            credentials.clone(),
            sessions.clone(),
            Arc::new(PendingIdentities::default()),
        )
        .execute(&id("nas"))
        .unwrap();

        assert!(repository.saved().is_empty());
        assert!(!credentials.has_secret(&profile("nas")));
        assert!(!sessions.is_connected(&id("nas")));
    }

    #[test]
    fn removing_drops_the_pending_key_of_the_connection() {
        let repository = Arc::new(FakeConnectionRepository::with(vec![profile("nas")]));
        let pending = Arc::new(PendingIdentities::default());
        pending.remember(
            &id("nas"),
            crate::domains::remote_connections::domain::ServerIdentity::new(
                "files.example.org".to_owned(),
                22,
                "ssh-ed25519".to_owned(),
                "SHA256:new".to_owned(),
                "ssh-ed25519 AAAA".to_owned(),
            ),
        );

        RemoveConnection::new(
            repository,
            Arc::new(FakeCredentialStore::default()),
            Arc::new(FakeRemoteSession::default()),
            pending.clone(),
        )
        .execute(&id("nas"))
        .unwrap();

        assert_eq!(pending.get(&id("nas")), None);
    }

    #[test]
    fn a_keyring_failure_still_removes_the_connection() {
        let repository = Arc::new(FakeConnectionRepository::with(vec![profile("nas")]));

        RemoveConnection::new(
            repository.clone(),
            Arc::new(FakeCredentialStore::failing()),
            Arc::new(FakeRemoteSession::default()),
            Arc::new(PendingIdentities::default()),
        )
        .execute(&id("nas"))
        .unwrap();

        assert!(repository.saved().is_empty());
    }

    #[test]
    fn removing_an_unknown_connection_is_not_found() {
        let result = RemoveConnection::new(
            Arc::new(FakeConnectionRepository::with(vec![])),
            Arc::new(FakeCredentialStore::default()),
            Arc::new(FakeRemoteSession::default()),
            Arc::new(PendingIdentities::default()),
        )
        .execute(&id("missing"));

        assert_eq!(result, Err(ConnectionError::NotFound));
    }
}
