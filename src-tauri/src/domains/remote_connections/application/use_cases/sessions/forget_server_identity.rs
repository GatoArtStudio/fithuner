use std::sync::Arc;

use crate::domains::remote_connections::application::use_cases::find_profile;
use crate::domains::remote_connections::application::{
    ConnectionRepositoryPort, ForgetServerIdentityUseCase, ServerIdentityPort,
};
use crate::domains::remote_connections::domain::ConnectionError;
use crate::domains::shared_kernel::location::ConnectionId;

pub struct ForgetServerIdentity {
    repository: Arc<dyn ConnectionRepositoryPort>,
    identities: Arc<dyn ServerIdentityPort>,
}

impl ForgetServerIdentity {
    pub fn new(
        repository: Arc<dyn ConnectionRepositoryPort>,
        identities: Arc<dyn ServerIdentityPort>,
    ) -> Self {
        Self {
            repository,
            identities,
        }
    }
}

impl ForgetServerIdentityUseCase for ForgetServerIdentity {
    fn execute(&self, id: &ConnectionId) -> Result<(), ConnectionError> {
        let profile = find_profile(self.repository.as_ref(), id)?;
        self.identities.forget(profile.host(), profile.port())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domains::remote_connections::application::use_cases::fakes::{
        FakeConnectionRepository, FakeServerIdentities,
    };
    use crate::domains::remote_connections::domain::{
        AuthMethod, ConnectionDetails, ConnectionProfile,
    };

    #[test]
    fn forgets_the_host_and_port_of_the_connection() {
        let profile = ConnectionProfile::new(
            ConnectionId::parse("nas").unwrap(),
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
        .unwrap();
        let identities = Arc::new(FakeServerIdentities::default());

        ForgetServerIdentity::new(
            Arc::new(FakeConnectionRepository::with(vec![profile])),
            identities.clone(),
        )
        .execute(&ConnectionId::parse("nas").unwrap())
        .unwrap();

        assert_eq!(
            identities.forgotten(),
            vec![("nas.example.org".to_owned(), 2222)]
        );
    }
}
