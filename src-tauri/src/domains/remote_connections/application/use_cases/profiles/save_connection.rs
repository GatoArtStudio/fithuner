use std::sync::Arc;

use crate::domains::remote_connections::application::use_cases::PendingIdentities;
use crate::domains::remote_connections::application::{
    ConnectionRepositoryPort, CredentialStorePort, RemoteSessionPort, SaveConnectionUseCase,
};
use crate::domains::remote_connections::domain::{
    ConnectionDetails, ConnectionError, ConnectionProfile,
};
use crate::domains::shared_kernel::location::ConnectionId;

pub struct SaveConnection {
    repository: Arc<dyn ConnectionRepositoryPort>,
    credentials: Arc<dyn CredentialStorePort>,
    sessions: Arc<dyn RemoteSessionPort>,
    pending: Arc<PendingIdentities>,
    generate_id: Box<dyn Fn() -> Result<ConnectionId, ConnectionError> + Send + Sync>,
}

impl SaveConnection {
    pub fn new(
        repository: Arc<dyn ConnectionRepositoryPort>,
        credentials: Arc<dyn CredentialStorePort>,
        sessions: Arc<dyn RemoteSessionPort>,
        pending: Arc<PendingIdentities>,
        generate_id: Box<dyn Fn() -> Result<ConnectionId, ConnectionError> + Send + Sync>,
    ) -> Self {
        Self {
            repository,
            credentials,
            sessions,
            pending,
            generate_id,
        }
    }

    fn create(&self, details: ConnectionDetails) -> Result<ConnectionProfile, ConnectionError> {
        let profile = ConnectionProfile::new((self.generate_id)()?, details)?;
        let saved = profile.clone();
        self.repository.update(&mut |profiles| {
            profiles.push(saved.clone());
            Ok(())
        })?;
        Ok(profile)
    }

    fn edit(
        &self,
        id: &ConnectionId,
        details: ConnectionDetails,
    ) -> Result<ConnectionProfile, ConnectionError> {
        let updated = ConnectionProfile::new(id.clone(), details)?;
        let mut previous = None;
        self.repository.update(&mut |profiles| {
            let index = profiles
                .iter()
                .position(|saved| saved.id() == id)
                .ok_or(ConnectionError::NotFound)?;
            previous = Some(profiles[index].clone());
            profiles[index] = updated.clone();
            Ok(())
        })?;
        let previous = previous.ok_or(ConnectionError::NotFound)?;

        // A key shown for the old host or port must not be trusted for the new one.
        self.pending.clear(id);
        if previous.changes_login_identity(&updated) {
            self.sessions.disconnect(id);
            // The secret is bound to the old login, so it cannot reach the new one. Removing it is tidy-up.
            if let Err(error) = self.credentials.delete(&previous) {
                log::warn!("The saved secret of the old login could not be deleted: {error}");
            }
        }
        Ok(updated)
    }
}

impl SaveConnectionUseCase for SaveConnection {
    fn execute(
        &self,
        id: Option<ConnectionId>,
        details: ConnectionDetails,
    ) -> Result<ConnectionProfile, ConnectionError> {
        match id {
            None => self.create(details),
            Some(id) => self.edit(&id, details),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domains::remote_connections::application::use_cases::PendingIdentities;
    use crate::domains::remote_connections::application::use_cases::fakes::{
        FakeConnectionRepository, FakeCredentialStore, FakeRemoteSession,
    };
    use crate::domains::remote_connections::domain::{AuthMethod, SecretText};

    fn id(raw: &str) -> ConnectionId {
        ConnectionId::parse(raw).unwrap()
    }

    fn details(host: &str) -> ConnectionDetails {
        ConnectionDetails {
            name: "Office".to_owned(),
            host: host.to_owned(),
            port: 22,
            username: "alice".to_owned(),
            start_folder: None,
            auth_method: AuthMethod::Password,
            private_key_path: None,
        }
    }

    fn saved_profile(raw_id: &str, host: &str) -> ConnectionProfile {
        ConnectionProfile::new(id(raw_id), details(host)).unwrap()
    }

    fn use_case(
        repository: Arc<FakeConnectionRepository>,
        credentials: Arc<FakeCredentialStore>,
        sessions: Arc<FakeRemoteSession>,
    ) -> SaveConnection {
        SaveConnection::new(
            repository,
            credentials,
            sessions,
            Arc::new(PendingIdentities::default()),
            Box::new(|| Ok(ConnectionId::parse("generated").unwrap())),
        )
    }

    #[test]
    fn a_new_connection_gets_a_backend_id_and_is_saved() {
        let repository = Arc::new(FakeConnectionRepository::with(vec![]));
        let saved = use_case(
            repository.clone(),
            Arc::new(FakeCredentialStore::default()),
            Arc::new(FakeRemoteSession::default()),
        )
        .execute(None, details("files.example.org"))
        .unwrap();

        assert_eq!(saved.id().as_str(), "generated");
        assert_eq!(repository.saved().len(), 1);
    }

    #[test]
    fn an_invalid_connection_is_rejected_and_nothing_is_saved() {
        let repository = Arc::new(FakeConnectionRepository::with(vec![]));
        let mut invalid = details("files.example.org");
        invalid.port = 0;

        let result = use_case(
            repository.clone(),
            Arc::new(FakeCredentialStore::default()),
            Arc::new(FakeRemoteSession::default()),
        )
        .execute(None, invalid);

        assert!(matches!(result, Err(ConnectionError::InvalidProfile(_))));
        assert!(repository.saved().is_empty());
    }

    #[test]
    fn editing_the_host_deletes_the_secret_and_disconnects() {
        let repository = Arc::new(FakeConnectionRepository::with(vec![saved_profile(
            "nas",
            "old.example.org",
        )]));
        let credentials = Arc::new(FakeCredentialStore::default());
        credentials
            .store(
                &saved_profile("nas", "old.example.org"),
                &SecretText::new("pw".to_owned()),
            )
            .unwrap();
        let sessions = Arc::new(FakeRemoteSession::with_connected(&["nas"]));

        use_case(repository.clone(), credentials.clone(), sessions.clone())
            .execute(Some(id("nas")), details("new.example.org"))
            .unwrap();

        assert!(!credentials.has_secret(&saved_profile("nas", "old.example.org")));
        assert!(!sessions.is_connected(&id("nas")));
        assert_eq!(repository.saved()[0].host(), "new.example.org");
    }

    #[test]
    fn editing_only_the_name_keeps_the_secret_and_the_session() {
        let repository = Arc::new(FakeConnectionRepository::with(vec![saved_profile(
            "nas",
            "files.example.org",
        )]));
        let credentials = Arc::new(FakeCredentialStore::default());
        credentials
            .store(
                &saved_profile("nas", "files.example.org"),
                &SecretText::new("pw".to_owned()),
            )
            .unwrap();
        let sessions = Arc::new(FakeRemoteSession::with_connected(&["nas"]));
        let mut renamed = details("files.example.org");
        renamed.name = "Renamed".to_owned();

        use_case(repository, credentials.clone(), sessions.clone())
            .execute(Some(id("nas")), renamed)
            .unwrap();

        assert!(credentials.has_secret(&saved_profile("nas", "files.example.org")));
        assert!(sessions.is_connected(&id("nas")));
    }

    #[test]
    fn editing_drops_the_pending_key_of_the_connection() {
        let repository = Arc::new(FakeConnectionRepository::with(vec![saved_profile(
            "nas",
            "files.example.org",
        )]));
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

        SaveConnection::new(
            repository,
            Arc::new(FakeCredentialStore::default()),
            Arc::new(FakeRemoteSession::default()),
            pending.clone(),
            Box::new(|| Ok(ConnectionId::parse("generated").unwrap())),
        )
        .execute(Some(id("nas")), details("new.example.org"))
        .unwrap();

        assert_eq!(pending.get(&id("nas")), None);
    }

    #[test]
    fn a_keyring_failure_does_not_block_a_host_change() {
        let repository = Arc::new(FakeConnectionRepository::with(vec![saved_profile(
            "nas",
            "old.example.org",
        )]));

        let saved = use_case(
            repository.clone(),
            Arc::new(FakeCredentialStore::failing()),
            Arc::new(FakeRemoteSession::default()),
        )
        .execute(Some(id("nas")), details("new.example.org"))
        .unwrap();

        assert_eq!(saved.host(), "new.example.org");
        assert_eq!(repository.saved()[0].host(), "new.example.org");
    }

    #[test]
    fn a_new_host_is_not_given_the_secret_of_the_old_one() {
        let repository = Arc::new(FakeConnectionRepository::with(vec![saved_profile(
            "nas",
            "old.example.org",
        )]));
        let credentials = Arc::new(FakeCredentialStore::failing());
        credentials.set_failing(false);
        credentials
            .store(
                &saved_profile("nas", "old.example.org"),
                &SecretText::new("pw".to_owned()),
            )
            .unwrap();

        use_case(
            repository,
            credentials.clone(),
            Arc::new(FakeRemoteSession::default()),
        )
        .execute(Some(id("nas")), details("new.example.org"))
        .unwrap();

        assert!(!credentials.has_secret(&saved_profile("nas", "new.example.org")));
    }

    #[test]
    fn an_unknown_connection_cannot_be_updated() {
        let result = use_case(
            Arc::new(FakeConnectionRepository::with(vec![])),
            Arc::new(FakeCredentialStore::default()),
            Arc::new(FakeRemoteSession::default()),
        )
        .execute(Some(id("missing")), details("files.example.org"));

        assert_eq!(result, Err(ConnectionError::NotFound));
    }
}
