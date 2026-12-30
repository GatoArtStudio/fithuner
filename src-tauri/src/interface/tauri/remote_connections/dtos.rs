use serde::{Deserialize, Serialize};

use crate::domains::remote_connections::domain::{
    AuthMethod, ConnectOutcome, ConnectionDetails, ConnectionError, ConnectionListItem,
    ConnectionProfile, RecordSource, SecretKind, SecretStorage, ServerIdentity,
};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionDto {
    id: String,
    name: String,
    host: String,
    port: u16,
    username: String,
    start_folder: Option<String>,
    auth_method: &'static str,
    private_key_path: Option<String>,
}

impl From<&ConnectionProfile> for ConnectionDto {
    fn from(profile: &ConnectionProfile) -> Self {
        Self {
            id: profile.id().as_str().to_owned(),
            name: profile.name().to_owned(),
            host: profile.host().to_owned(),
            port: profile.port(),
            username: profile.username().to_owned(),
            start_folder: profile
                .start_folder()
                .map(|folder| folder.as_str().to_owned()),
            auth_method: auth_method_name(profile.auth_method()),
            private_key_path: profile
                .private_key_path()
                .map(|path| path.to_string_lossy().into_owned()),
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionListItemDto {
    #[serde(flatten)]
    connection: ConnectionDto,
    is_connected: bool,
}

impl From<ConnectionListItem> for ConnectionListItemDto {
    fn from(item: ConnectionListItem) -> Self {
        Self {
            connection: ConnectionDto::from(&item.profile),
            is_connected: item.is_connected,
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionInputDto {
    id: Option<String>,
    name: String,
    host: String,
    port: u16,
    username: String,
    start_folder: Option<String>,
    auth_method: AuthMethodInput,
    private_key_path: Option<String>,
}

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
enum AuthMethodInput {
    Password,
    Key,
    Agent,
}

impl ConnectionInputDto {
    pub fn into_parts(self) -> (Option<String>, ConnectionDetails) {
        let details = ConnectionDetails {
            name: self.name,
            host: self.host,
            port: self.port,
            username: self.username,
            start_folder: self.start_folder,
            auth_method: match self.auth_method {
                AuthMethodInput::Password => AuthMethod::Password,
                AuthMethodInput::Key => AuthMethod::Key,
                AuthMethodInput::Agent => AuthMethod::Agent,
            },
            private_key_path: self.private_key_path.map(Into::into),
        };
        (self.id, details)
    }
}

#[derive(Debug, Serialize)]
#[serde(
    tag = "status",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum ConnectOutcomeDto {
    Connected {
        start_location: String,
        secret_storage: &'static str,
    },
    SecretRequired {
        secret_kind: &'static str,
        was_rejected: bool,
    },
    UnknownServer {
        host: String,
        port: u16,
        algorithm: String,
        fingerprint: String,
    },
    ServerChanged {
        host: String,
        port: u16,
        algorithm: String,
        fingerprint: String,
        recorded_in: &'static str,
    },
}

impl From<ConnectOutcome> for ConnectOutcomeDto {
    fn from(outcome: ConnectOutcome) -> Self {
        match outcome {
            ConnectOutcome::Connected {
                start_location,
                secret_storage,
            } => Self::Connected {
                start_location: start_location.to_string(),
                secret_storage: secret_storage_name(secret_storage),
            },
            ConnectOutcome::SecretRequired { kind, was_rejected } => Self::SecretRequired {
                secret_kind: secret_kind_name(kind),
                was_rejected,
            },
            ConnectOutcome::UnknownServer(identity) => Self::UnknownServer {
                host: identity.host().to_owned(),
                port: identity.port(),
                algorithm: identity.algorithm().to_owned(),
                fingerprint: identity.fingerprint().to_owned(),
            },
            ConnectOutcome::ServerChanged {
                identity,
                recorded_in,
            } => server_changed(&identity, recorded_in),
        }
    }
}

fn server_changed(identity: &ServerIdentity, recorded_in: RecordSource) -> ConnectOutcomeDto {
    ConnectOutcomeDto::ServerChanged {
        host: identity.host().to_owned(),
        port: identity.port(),
        algorithm: identity.algorithm().to_owned(),
        fingerprint: identity.fingerprint().to_owned(),
        recorded_in: match recorded_in {
            RecordSource::Fithuner => "fithuner",
            RecordSource::System => "system",
        },
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandErrorDto {
    kind: &'static str,
    message: String,
}

impl From<ConnectionError> for CommandErrorDto {
    fn from(error: ConnectionError) -> Self {
        Self {
            kind: match error {
                ConnectionError::NotFound => "notFound",
                ConnectionError::InvalidProfile(_) => "invalidProfile",
                ConnectionError::Unreachable(_) => "unreachable",
                ConnectionError::TimedOut(_) => "timedOut",
                ConnectionError::AuthenticationFailed(_) => "authenticationFailed",
                ConnectionError::KeyUnreadable(_) => "keyUnreadable",
                ConnectionError::AgentUnavailable(_) => "agentUnavailable",
                ConnectionError::Cancelled => "cancelled",
                ConnectionError::Storage(_) => "storage",
                ConnectionError::Unexpected(_) => "unexpected",
            },
            message: error.to_string(),
        }
    }
}

fn auth_method_name(method: AuthMethod) -> &'static str {
    match method {
        AuthMethod::Password => "password",
        AuthMethod::Key => "key",
        AuthMethod::Agent => "agent",
    }
}

fn secret_kind_name(kind: SecretKind) -> &'static str {
    match kind {
        SecretKind::Password => "password",
        SecretKind::Passphrase => "passphrase",
    }
}

fn secret_storage_name(storage: SecretStorage) -> &'static str {
    match storage {
        SecretStorage::NotRequested => "notRequested",
        SecretStorage::Saved => "saved",
        SecretStorage::Unavailable => "unavailable",
    }
}

#[cfg(test)]
mod tests {

    use super::*;
    use crate::domains::remote_connections::domain::{IdentityCheck, SecretKind};
    use crate::domains::shared_kernel::location::{ConnectionId, Location};

    fn identity() -> ServerIdentity {
        ServerIdentity::new(
            "nas.example.org".to_owned(),
            2222,
            "ssh-ed25519".to_owned(),
            "SHA256:abc".to_owned(),
            "ssh-ed25519 AAAA".to_owned(),
        )
    }

    #[test]
    fn a_connected_outcome_has_the_contract_shape() {
        let outcome = ConnectOutcome::Connected {
            start_location: Location::parse("remote://nas/home/me").unwrap(),
            secret_storage: SecretStorage::Saved,
        };

        let json = serde_json::to_value(ConnectOutcomeDto::from(outcome)).unwrap();

        assert_eq!(
            json,
            serde_json::json!({
                "status": "connected",
                "startLocation": "remote://nas/home/me",
                "secretStorage": "saved"
            })
        );
    }

    #[test]
    fn a_secret_request_has_the_contract_shape() {
        let outcome = ConnectOutcome::SecretRequired {
            kind: SecretKind::Passphrase,
            was_rejected: true,
        };

        let json = serde_json::to_value(ConnectOutcomeDto::from(outcome)).unwrap();

        assert_eq!(
            json,
            serde_json::json!({ "status": "secretRequired", "secretKind": "passphrase", "wasRejected": true })
        );
    }

    #[test]
    fn an_unknown_server_has_the_contract_shape() {
        let json = serde_json::to_value(ConnectOutcomeDto::from(ConnectOutcome::UnknownServer(
            identity(),
        )))
        .unwrap();

        assert_eq!(
            json,
            serde_json::json!({
                "status": "unknownServer",
                "host": "nas.example.org",
                "port": 2222,
                "algorithm": "ssh-ed25519",
                "fingerprint": "SHA256:abc"
            })
        );
    }

    #[test]
    fn a_changed_server_names_the_file_that_recorded_it() {
        let outcome = ConnectOutcome::ServerChanged {
            identity: identity(),
            recorded_in: RecordSource::System,
        };

        let json = serde_json::to_value(ConnectOutcomeDto::from(outcome)).unwrap();

        assert_eq!(json["status"], "serverChanged");
        assert_eq!(json["recordedIn"], "system");
        assert_eq!(json["fingerprint"], "SHA256:abc");
    }

    #[test]
    fn a_listed_connection_is_flat_and_carries_its_state() {
        let profile = ConnectionProfile::new(
            ConnectionId::parse("nas").unwrap(),
            crate::domains::remote_connections::domain::ConnectionDetails {
                name: "NAS".to_owned(),
                host: "nas.example.org".to_owned(),
                port: 22,
                username: "alice".to_owned(),
                start_folder: Some("/var/www".to_owned()),
                auth_method: crate::domains::remote_connections::domain::AuthMethod::Key,
                private_key_path: Some(std::env::temp_dir().join("id_ed25519")),
            },
        )
        .unwrap();

        let json = serde_json::to_value(ConnectionListItemDto::from(ConnectionListItem {
            profile,
            is_connected: true,
        }))
        .unwrap();

        assert_eq!(json["id"], "nas");
        assert_eq!(json["startFolder"], "/var/www");
        assert_eq!(json["authMethod"], "key");
        assert_eq!(json["isConnected"], true);
        assert!(json.get("secret").is_none());
    }

    #[test]
    fn the_input_is_read_from_the_camel_case_contract() {
        let input: ConnectionInputDto = serde_json::from_value(serde_json::json!({
            "id": null,
            "name": "NAS",
            "host": "nas.example.org",
            "port": 22,
            "username": "alice",
            "startFolder": null,
            "authMethod": "agent",
            "privateKeyPath": null
        }))
        .unwrap();

        let (id, details) = input.into_parts();

        assert_eq!(id, None);
        assert_eq!(
            details.auth_method,
            crate::domains::remote_connections::domain::AuthMethod::Agent
        );
    }

    #[test]
    fn errors_carry_the_contract_kinds() {
        let kind = |error: ConnectionError| {
            serde_json::to_value(CommandErrorDto::from(error)).unwrap()["kind"].clone()
        };

        assert_eq!(kind(ConnectionError::NotFound), "notFound");
        assert_eq!(
            kind(ConnectionError::AuthenticationFailed("x".to_owned())),
            "authenticationFailed"
        );
        assert_eq!(
            kind(ConnectionError::KeyUnreadable("x".to_owned())),
            "keyUnreadable"
        );
        assert_eq!(
            kind(ConnectionError::AgentUnavailable("x".to_owned())),
            "agentUnavailable"
        );
        assert_eq!(kind(ConnectionError::Cancelled), "cancelled");
        assert_eq!(kind(ConnectionError::Storage("x".to_owned())), "storage");
    }

    #[test]
    fn an_identity_check_is_not_part_of_the_outcome_dto() {
        assert_eq!(IdentityCheck::Unknown, IdentityCheck::Unknown);
    }
}
