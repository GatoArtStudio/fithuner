use std::sync::Arc;

use crate::domains::remote_connections::application::use_cases::find_profile;
use crate::domains::remote_connections::application::{
    ConnectToServerUseCase, ConnectionRepositoryPort, CredentialStorePort, RemoteSessionPort,
};
use crate::domains::remote_connections::domain::{
    AuthMethod, ConnectOutcome, ConnectionError, ConnectionProfile, IdentityCheck, SecretStorage,
    SecretText, SessionAttempt,
};
use crate::domains::shared_kernel::location::{ConnectionId, Location};

use super::PendingIdentities;
use super::attempt_guard::AttemptGuard;

pub struct ConnectToServer {
    repository: Arc<dyn ConnectionRepositoryPort>,
    credentials: Arc<dyn CredentialStorePort>,
    sessions: Arc<dyn RemoteSessionPort>,
    pending: Arc<PendingIdentities>,
}

impl ConnectToServer {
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

    fn saved_secret(&self, profile: &ConnectionProfile) -> Option<SecretText> {
        if profile.auth_method() == AuthMethod::Agent {
            return None;
        }
        match self.credentials.load(profile) {
            Ok(secret) => secret,
            Err(error) => {
                log::warn!("The saved secret could not be read, so it will be asked for: {error}");
                None
            }
        }
    }

    fn storage_after_login(
        &self,
        profile: &ConnectionProfile,
        secret: Option<&SecretText>,
        typed_by_user: bool,
        remember: bool,
        secret_used: bool,
    ) -> SecretStorage {
        if !remember {
            if typed_by_user && self.credentials.delete(profile).is_err() {
                log::warn!("The saved secret could not be deleted");
            }
            return SecretStorage::NotRequested;
        }
        let Some(secret) = secret.filter(|_| secret_used) else {
            return SecretStorage::NotRequested;
        };
        match self.credentials.store(profile, secret) {
            Ok(()) => SecretStorage::Saved,
            Err(error) => {
                log::warn!("The secret could not be saved in the system keyring: {error}");
                SecretStorage::Unavailable
            }
        }
    }

    fn forget_rejected_secret(&self, profile: &ConnectionProfile) {
        if let Err(error) = self.credentials.delete(profile) {
            log::warn!("A rejected saved secret could not be deleted: {error}");
        }
    }
}

impl ConnectToServerUseCase for ConnectToServer {
    fn execute(
        &self,
        id: &ConnectionId,
        secret: Option<SecretText>,
        remember: bool,
    ) -> Result<ConnectOutcome, ConnectionError> {
        // The attempt starts before the profile is read and before the keychain, which may wait for an
        // unlock prompt. A disconnect, removal or edit in that time cancels it.
        let token = self.sessions.begin_attempt(id);
        let _attempt = AttemptGuard::new(self.sessions.as_ref(), &token);
        let profile = find_profile(self.repository.as_ref(), id)?;
        let typed_by_user = secret.is_some();
        let secret = secret.or_else(|| self.saved_secret(&profile));
        let secret_was_saved = !typed_by_user && secret.is_some();

        let attempt = self.sessions.connect(&token, &profile, secret.as_ref())?;
        // Nothing is stored or forgotten once the attempt has been cancelled.
        if !self.sessions.is_current_attempt(&token) {
            return Err(ConnectionError::Cancelled);
        }
        match attempt {
            SessionAttempt::Connected { home, secret_used } => {
                self.pending.clear(id);
                let folder = profile.start_folder().cloned().unwrap_or(home);
                let secret_storage = self.storage_after_login(
                    &profile,
                    secret.as_ref(),
                    typed_by_user,
                    remember,
                    secret_used,
                );
                Ok(ConnectOutcome::Connected {
                    start_location: Location::Remote {
                        connection_id: id.clone(),
                        path: folder,
                    },
                    secret_storage,
                })
            }
            SessionAttempt::SecretRequired { kind, was_rejected } => {
                if secret_was_saved && was_rejected {
                    self.forget_rejected_secret(&profile);
                }
                Ok(ConnectOutcome::SecretRequired { kind, was_rejected })
            }
            SessionAttempt::UntrustedServer { identity, check } => match check {
                IdentityCheck::Changed { recorded_in } => {
                    self.pending.clear(id);
                    Ok(ConnectOutcome::ServerChanged {
                        identity,
                        recorded_in,
                    })
                }
                IdentityCheck::Known | IdentityCheck::Unknown => {
                    self.pending.remember(id, identity.clone());
                    Ok(ConnectOutcome::UnknownServer(identity))
                }
            },
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domains::remote_connections::application::use_cases::fakes::{
        FakeConnectionRepository, FakeCredentialStore, FakeRemoteSession,
    };
    use crate::domains::remote_connections::application::{
        RemoveConnectionUseCase, SaveConnectionUseCase,
    };
    use crate::domains::remote_connections::domain::{
        ConnectionDetails, ConnectionProfile, RecordSource, SecretKind, ServerIdentity,
    };
    use crate::domains::shared_kernel::location::RemotePath;

    fn id() -> ConnectionId {
        ConnectionId::parse("nas").unwrap()
    }

    fn profile(method: AuthMethod, start_folder: Option<&str>) -> ConnectionProfile {
        ConnectionProfile::new(
            id(),
            ConnectionDetails {
                name: "NAS".to_owned(),
                host: "nas.example.org".to_owned(),
                port: 22,
                username: "alice".to_owned(),
                start_folder: start_folder.map(str::to_owned),
                auth_method: method,
                private_key_path: None,
            },
        )
        .unwrap()
    }

    fn identity() -> ServerIdentity {
        ServerIdentity::new(
            "nas.example.org".to_owned(),
            22,
            "ssh-ed25519".to_owned(),
            "SHA256:new".to_owned(),
            "ssh-ed25519 AAAA".to_owned(),
        )
    }

    fn home() -> RemotePath {
        RemotePath::parse("/home/alice").unwrap()
    }

    struct Setup {
        profile: ConnectionProfile,
        repository: Arc<FakeConnectionRepository>,
        credentials: Arc<FakeCredentialStore>,
        sessions: Arc<FakeRemoteSession>,
        pending: Arc<PendingIdentities>,
    }

    impl Setup {
        fn new(profile: ConnectionProfile) -> Self {
            Self {
                repository: Arc::new(FakeConnectionRepository::with(vec![profile.clone()])),
                profile,
                credentials: Arc::new(FakeCredentialStore::default()),
                sessions: Arc::new(FakeRemoteSession::default()),
                pending: Arc::new(PendingIdentities::default()),
            }
        }

        fn use_case(&self) -> ConnectToServer {
            ConnectToServer::new(
                self.repository.clone(),
                self.credentials.clone(),
                self.sessions.clone(),
                self.pending.clone(),
            )
        }
    }

    #[test]
    fn a_successful_login_opens_the_home_folder_and_saves_a_typed_secret_when_asked() {
        let setup = Setup::new(profile(AuthMethod::Password, None));
        setup.sessions.script(Ok(SessionAttempt::Connected {
            home: home(),
            secret_used: true,
        }));

        let outcome = setup
            .use_case()
            .execute(&id(), Some(SecretText::new("pw".to_owned())), true)
            .unwrap();

        assert_eq!(
            outcome,
            ConnectOutcome::Connected {
                start_location: Location::parse("remote://nas/home/alice").unwrap(),
                secret_storage: SecretStorage::Saved,
            }
        );
        assert!(setup.credentials.has_secret(&setup.profile));
    }

    #[test]
    fn the_start_folder_wins_over_the_home_folder() {
        let setup = Setup::new(profile(AuthMethod::Password, Some("/var/www")));
        setup.sessions.script(Ok(SessionAttempt::Connected {
            home: home(),
            secret_used: false,
        }));

        let outcome = setup.use_case().execute(&id(), None, false).unwrap();

        assert!(matches!(
            outcome,
            ConnectOutcome::Connected { start_location, .. }
                if start_location == Location::parse("remote://nas/var/www").unwrap()
        ));
    }

    #[test]
    fn remember_off_keeps_nothing_and_deletes_an_old_saved_secret_when_one_is_typed() {
        let setup = Setup::new(profile(AuthMethod::Password, None));
        setup
            .credentials
            .store(&setup.profile, &SecretText::new("old".to_owned()))
            .unwrap();
        setup.sessions.script(Ok(SessionAttempt::Connected {
            home: home(),
            secret_used: true,
        }));

        let outcome = setup
            .use_case()
            .execute(&id(), Some(SecretText::new("new".to_owned())), false)
            .unwrap();

        assert!(matches!(
            outcome,
            ConnectOutcome::Connected {
                secret_storage: SecretStorage::NotRequested,
                ..
            }
        ));
        assert!(!setup.credentials.has_secret(&setup.profile));
    }

    #[test]
    fn a_keyring_failure_keeps_the_connection_and_reports_unavailable() {
        let setup = Setup::new(profile(AuthMethod::Password, None));
        setup.credentials.set_failing(true);
        setup.sessions.script(Ok(SessionAttempt::Connected {
            home: home(),
            secret_used: true,
        }));

        let outcome = setup
            .use_case()
            .execute(&id(), Some(SecretText::new("pw".to_owned())), true)
            .unwrap();

        assert!(matches!(
            outcome,
            ConnectOutcome::Connected {
                secret_storage: SecretStorage::Unavailable,
                ..
            }
        ));
    }

    #[test]
    fn a_stored_secret_is_tried_first_when_none_is_given() {
        let setup = Setup::new(profile(AuthMethod::Password, None));
        setup
            .credentials
            .store(&setup.profile, &SecretText::new("saved".to_owned()))
            .unwrap();
        setup.sessions.script(Ok(SessionAttempt::Connected {
            home: home(),
            secret_used: true,
        }));

        setup.use_case().execute(&id(), None, true).unwrap();

        assert_eq!(
            setup.sessions.secrets_seen(),
            vec![Some("saved".to_owned())]
        );
    }

    #[test]
    fn a_rejected_stored_secret_is_asked_again_and_removed() {
        let setup = Setup::new(profile(AuthMethod::Password, None));
        setup
            .credentials
            .store(&setup.profile, &SecretText::new("stale".to_owned()))
            .unwrap();
        setup.sessions.script(Ok(SessionAttempt::SecretRequired {
            kind: SecretKind::Password,
            was_rejected: true,
        }));

        let outcome = setup.use_case().execute(&id(), None, true).unwrap();

        assert_eq!(
            outcome,
            ConnectOutcome::SecretRequired {
                kind: SecretKind::Password,
                was_rejected: true,
            }
        );
        assert!(!setup.credentials.has_secret(&setup.profile));
    }

    #[test]
    fn a_missing_secret_is_asked_for_without_being_rejected() {
        let setup = Setup::new(profile(AuthMethod::Password, None));
        setup.sessions.script(Ok(SessionAttempt::SecretRequired {
            kind: SecretKind::Password,
            was_rejected: false,
        }));

        let outcome = setup.use_case().execute(&id(), None, true).unwrap();

        assert_eq!(
            outcome,
            ConnectOutcome::SecretRequired {
                kind: SecretKind::Password,
                was_rejected: false,
            }
        );
    }

    #[test]
    fn a_new_server_key_is_reported_as_unknown_and_kept_for_trusting() {
        let setup = Setup::new(profile(AuthMethod::Password, None));
        setup.sessions.script(Ok(SessionAttempt::UntrustedServer {
            identity: identity(),
            check: IdentityCheck::Unknown,
        }));

        let outcome = setup.use_case().execute(&id(), None, false).unwrap();

        assert_eq!(outcome, ConnectOutcome::UnknownServer(identity()));
        assert_eq!(setup.pending.get(&id()), Some(identity()));
    }

    #[test]
    fn a_changed_server_key_is_reported_with_the_file_that_recorded_it() {
        let setup = Setup::new(profile(AuthMethod::Password, None));
        setup.sessions.script(Ok(SessionAttempt::UntrustedServer {
            identity: identity(),
            check: IdentityCheck::Changed {
                recorded_in: RecordSource::System,
            },
        }));

        let outcome = setup.use_case().execute(&id(), None, false).unwrap();

        assert_eq!(
            outcome,
            ConnectOutcome::ServerChanged {
                identity: identity(),
                recorded_in: RecordSource::System,
            }
        );
    }

    #[test]
    fn a_changed_key_is_not_pending_and_drops_an_earlier_unknown_one() {
        let setup = Setup::new(profile(AuthMethod::Password, None));
        setup.sessions.script(Ok(SessionAttempt::UntrustedServer {
            identity: identity(),
            check: IdentityCheck::Unknown,
        }));
        setup.use_case().execute(&id(), None, false).unwrap();
        assert_eq!(setup.pending.get(&id()), Some(identity()));
        setup.sessions.script(Ok(SessionAttempt::UntrustedServer {
            identity: identity(),
            check: IdentityCheck::Changed {
                recorded_in: RecordSource::Fithuner,
            },
        }));

        setup.use_case().execute(&id(), None, false).unwrap();

        assert_eq!(setup.pending.get(&id()), None);
    }

    #[test]
    fn a_successful_login_drops_the_pending_key() {
        let setup = Setup::new(profile(AuthMethod::Password, None));
        setup.pending.remember(&id(), identity());
        setup.sessions.script(Ok(SessionAttempt::Connected {
            home: home(),
            secret_used: false,
        }));

        setup.use_case().execute(&id(), None, false).unwrap();

        assert_eq!(setup.pending.get(&id()), None);
    }

    #[test]
    fn a_disconnect_during_the_keychain_read_cancels_the_login_before_it_connects() {
        let setup = Setup::new(profile(AuthMethod::Password, None));
        setup
            .credentials
            .store(&setup.profile, &SecretText::new("saved".to_owned()))
            .unwrap();
        setup.sessions.script(Ok(SessionAttempt::Connected {
            home: home(),
            secret_used: true,
        }));
        let sessions = setup.sessions.clone();
        setup
            .credentials
            .on_load(move || sessions.disconnect(&id()));

        let result = setup.use_case().execute(&id(), None, true);

        assert_eq!(result, Err(ConnectionError::Cancelled));
        assert_eq!(setup.sessions.connect_count(), 0);
        assert!(!setup.sessions.is_connected(&id()));
    }

    #[test]
    fn a_removal_during_the_keychain_read_cancels_the_login_before_it_connects() {
        let setup = Setup::new(profile(AuthMethod::Password, None));
        setup.sessions.script(Ok(SessionAttempt::Connected {
            home: home(),
            secret_used: false,
        }));
        let repository = setup.repository.clone();
        let credentials = setup.credentials.clone();
        let sessions = setup.sessions.clone();
        let pending = setup.pending.clone();
        setup.credentials.on_load(move || {
            let removal =
                crate::domains::remote_connections::application::use_cases::RemoveConnection::new(
                    repository.clone(),
                    credentials.clone(),
                    sessions.clone(),
                    pending.clone(),
                );
            removal.execute(&id()).unwrap();
        });

        let result = setup.use_case().execute(&id(), None, false);

        assert_eq!(result, Err(ConnectionError::Cancelled));
        assert_eq!(setup.sessions.connect_count(), 0);
    }

    #[test]
    fn an_edit_of_the_login_during_the_keychain_read_cancels_the_old_login() {
        let setup = Setup::new(profile(AuthMethod::Password, None));
        setup.sessions.script(Ok(SessionAttempt::Connected {
            home: home(),
            secret_used: false,
        }));
        let repository = setup.repository.clone();
        let credentials = setup.credentials.clone();
        let sessions = setup.sessions.clone();
        let pending = setup.pending.clone();
        setup.credentials.on_load(move || {
            let edit =
                crate::domains::remote_connections::application::use_cases::SaveConnection::new(
                    repository.clone(),
                    credentials.clone(),
                    sessions.clone(),
                    pending.clone(),
                    Box::new(|| Ok(ConnectionId::parse("generated").unwrap())),
                );
            let moved = ConnectionDetails {
                name: "NAS".to_owned(),
                host: "moved.example.org".to_owned(),
                port: 22,
                username: "alice".to_owned(),
                start_folder: None,
                auth_method: AuthMethod::Password,
                private_key_path: None,
            };
            edit.execute(Some(id()), moved).unwrap();
        });

        let result = setup.use_case().execute(&id(), None, false);

        assert_eq!(result, Err(ConnectionError::Cancelled));
        assert_eq!(setup.sessions.connect_count(), 0);
    }

    #[test]
    fn a_profile_that_is_not_found_leaves_no_attempt_or_pending_key() {
        let setup = Setup::new(profile(AuthMethod::Password, None));
        let missing = ConnectionId::parse("missing").unwrap();

        let result = setup.use_case().execute(&missing, None, false);

        assert_eq!(result, Err(ConnectionError::NotFound));
        assert_eq!(setup.pending.get(&missing), None);
        assert_eq!(setup.sessions.open_attempts(), 0);
    }

    #[test]
    fn a_cancelled_attempt_is_reported_as_cancelled() {
        let setup = Setup::new(profile(AuthMethod::Password, None));
        setup.sessions.script(Err(ConnectionError::Cancelled));

        assert_eq!(
            setup.use_case().execute(&id(), None, false),
            Err(ConnectionError::Cancelled)
        );
    }

    #[test]
    fn an_unknown_connection_is_not_found() {
        let setup = Setup::new(profile(AuthMethod::Password, None));

        assert_eq!(
            setup
                .use_case()
                .execute(&ConnectionId::parse("missing").unwrap(), None, false),
            Err(ConnectionError::NotFound)
        );
    }

    #[test]
    fn the_agent_method_never_reads_or_stores_a_secret() {
        let setup = Setup::new(profile(AuthMethod::Agent, None));
        setup
            .credentials
            .store(&setup.profile, &SecretText::new("unused".to_owned()))
            .unwrap();
        setup.sessions.script(Ok(SessionAttempt::Connected {
            home: home(),
            secret_used: false,
        }));

        let outcome = setup.use_case().execute(&id(), None, true).unwrap();

        assert_eq!(setup.sessions.secrets_seen(), vec![None]);
        assert!(matches!(
            outcome,
            ConnectOutcome::Connected {
                secret_storage: SecretStorage::NotRequested,
                ..
            }
        ));
    }

    #[test]
    fn a_session_error_other_than_cancel_reaches_the_user() {
        let setup = Setup::new(profile(AuthMethod::Password, None));
        setup.sessions.script(Err(ConnectionError::Unreachable(
            "Could not reach the server".to_owned(),
        )));

        assert!(matches!(
            setup.use_case().execute(&id(), None, false),
            Err(ConnectionError::Unreachable(_))
        ));
    }
}
