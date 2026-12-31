use std::sync::Arc;

use crate::domains::remote_connections::application::{
    ConnectionRepositoryPort, ListConnectionsUseCase, RemoteSessionPort,
};
use crate::domains::remote_connections::domain::{ConnectionError, ConnectionListItem};

pub struct ListConnections {
    repository: Arc<dyn ConnectionRepositoryPort>,
    sessions: Arc<dyn RemoteSessionPort>,
}

impl ListConnections {
    pub fn new(
        repository: Arc<dyn ConnectionRepositoryPort>,
        sessions: Arc<dyn RemoteSessionPort>,
    ) -> Self {
        Self {
            repository,
            sessions,
        }
    }
}

impl ListConnectionsUseCase for ListConnections {
    fn execute(&self) -> Result<Vec<ConnectionListItem>, ConnectionError> {
        let profiles = self.repository.load_all()?;
        Ok(profiles
            .into_iter()
            .map(|profile| {
                let is_connected = self.sessions.is_connected(profile.id());
                ConnectionListItem {
                    profile,
                    is_connected,
                }
            })
            .collect())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domains::remote_connections::application::use_cases::fakes::{
        FakeConnectionRepository, FakeRemoteSession,
    };
    use crate::domains::remote_connections::domain::{
        AuthMethod, ConnectionDetails, ConnectionProfile,
    };
    use crate::domains::shared_kernel::location::ConnectionId;

    fn profile(id: &str) -> ConnectionProfile {
        ConnectionProfile::new(
            ConnectionId::parse(id).unwrap(),
            ConnectionDetails {
                name: id.to_owned(),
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
    fn lists_every_saved_connection_with_its_connection_state() {
        let repository = Arc::new(FakeConnectionRepository::with(vec![
            profile("one"),
            profile("two"),
        ]));
        let sessions = Arc::new(FakeRemoteSession::with_connected(&["two"]));

        let items = ListConnections::new(repository, sessions)
            .execute()
            .unwrap();

        assert_eq!(items.len(), 2);
        assert!(!items[0].is_connected);
        assert!(items[1].is_connected);
    }

    #[test]
    fn reports_a_storage_failure() {
        let repository = Arc::new(FakeConnectionRepository::failing());
        let sessions = Arc::new(FakeRemoteSession::default());

        assert!(matches!(
            ListConnections::new(repository, sessions).execute(),
            Err(ConnectionError::Storage(_))
        ));
    }
}
