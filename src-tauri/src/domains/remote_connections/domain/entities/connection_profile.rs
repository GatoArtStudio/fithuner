use std::path::{Path, PathBuf};

use crate::domains::remote_connections::domain::{AuthMethod, ConnectionDetails, ProfileError};
use crate::domains::shared_kernel::location::{ConnectionId, RemotePath};

const INVALID_PORT: u16 = 0;

/// A saved server connection. It never holds a password or passphrase.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ConnectionProfile {
    id: ConnectionId,
    name: String,
    host: String,
    port: u16,
    username: String,
    start_folder: Option<RemotePath>,
    auth_method: AuthMethod,
    private_key_path: Option<PathBuf>,
}

impl ConnectionProfile {
    pub fn new(id: ConnectionId, details: ConnectionDetails) -> Result<Self, ProfileError> {
        let private_key_path = match details.auth_method {
            AuthMethod::Key => Some(validated_key_path(details.private_key_path)?),
            AuthMethod::Password | AuthMethod::Agent => None,
        };

        Ok(Self {
            id,
            name: validated_name(&details.name)?,
            host: validated_host(&details.host)?,
            port: validated_port(details.port)?,
            username: validated_username(&details.username)?,
            start_folder: validated_start_folder(details.start_folder.as_deref())?,
            auth_method: details.auth_method,
            private_key_path,
        })
    }

    pub fn id(&self) -> &ConnectionId {
        &self.id
    }

    pub fn name(&self) -> &str {
        &self.name
    }

    pub fn host(&self) -> &str {
        &self.host
    }

    pub fn port(&self) -> u16 {
        self.port
    }

    pub fn username(&self) -> &str {
        &self.username
    }

    pub fn start_folder(&self) -> Option<&RemotePath> {
        self.start_folder.as_ref()
    }

    pub fn auth_method(&self) -> AuthMethod {
        self.auth_method
    }

    /// The name of the keyring entry that holds this login's secret. It names the server and the user,
    /// so a secret saved for one login can never be read for another, even if the file is edited by hand.
    pub fn credential_account(&self) -> String {
        format!(
            "{}:{}:{}@{}:{}",
            self.id.as_str(),
            self.auth_method.name(),
            self.username,
            self.host,
            self.port
        )
    }

    pub fn private_key_path(&self) -> Option<&Path> {
        self.private_key_path.as_deref()
    }

    /// A saved secret belongs to the host, port, user name and method. Changing any of them invalidates it.
    pub fn changes_login_identity(&self, other: &Self) -> bool {
        self.host != other.host
            || self.port != other.port
            || self.username != other.username
            || self.auth_method != other.auth_method
    }
}

fn validated_name(raw: &str) -> Result<String, ProfileError> {
    let name = raw.trim();
    if name.is_empty() {
        return Err(ProfileError::EmptyName);
    }
    Ok(name.to_owned())
}

fn validated_host(raw: &str) -> Result<String, ProfileError> {
    let host = raw.trim();
    let has_forbidden_character = host.chars().any(|character| {
        character.is_whitespace() || character.is_control() || matches!(character, '/' | '@')
    });
    if host.is_empty() || has_forbidden_character {
        return Err(ProfileError::InvalidHost);
    }
    Ok(host.to_owned())
}

fn validated_port(port: u16) -> Result<u16, ProfileError> {
    if port == INVALID_PORT {
        return Err(ProfileError::InvalidPort);
    }
    Ok(port)
}

fn validated_username(raw: &str) -> Result<String, ProfileError> {
    let username = raw.trim();
    if username.is_empty() {
        return Err(ProfileError::EmptyUsername);
    }
    if username.chars().any(char::is_control) {
        return Err(ProfileError::InvalidUsername);
    }
    Ok(username.to_owned())
}

fn validated_start_folder(raw: Option<&str>) -> Result<Option<RemotePath>, ProfileError> {
    let Some(folder) = raw.map(str::trim).filter(|folder| !folder.is_empty()) else {
        return Ok(None);
    };
    RemotePath::parse(folder)
        .map(Some)
        .map_err(|error| ProfileError::InvalidStartFolder(error.to_string()))
}

fn validated_key_path(raw: Option<PathBuf>) -> Result<PathBuf, ProfileError> {
    let path = raw.ok_or(ProfileError::MissingKeyFile)?;
    if path.as_os_str().is_empty() {
        return Err(ProfileError::MissingKeyFile);
    }
    if !path.is_absolute() {
        return Err(ProfileError::KeyFileNotAbsolute);
    }
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn id() -> ConnectionId {
        ConnectionId::parse("nas").unwrap()
    }

    fn key_path() -> PathBuf {
        std::env::temp_dir().join("id_ed25519")
    }

    fn details() -> ConnectionDetails {
        ConnectionDetails {
            name: " My server ".to_owned(),
            host: " files.example.org ".to_owned(),
            port: 22,
            username: " alice ".to_owned(),
            start_folder: Some("/var/www/".to_owned()),
            auth_method: AuthMethod::Password,
            private_key_path: None,
        }
    }

    #[test]
    fn trims_and_normalizes_the_text_fields() {
        let profile = ConnectionProfile::new(id(), details()).unwrap();

        assert_eq!(profile.name(), "My server");
        assert_eq!(profile.host(), "files.example.org");
        assert_eq!(profile.username(), "alice");
        assert_eq!(profile.start_folder().unwrap().as_str(), "/var/www");
    }

    #[test]
    fn an_empty_start_folder_means_no_start_folder() {
        let mut input = details();
        input.start_folder = Some("  ".to_owned());

        assert_eq!(
            ConnectionProfile::new(id(), input).unwrap().start_folder(),
            None
        );
    }

    #[test]
    fn rejects_an_empty_name() {
        let mut input = details();
        input.name = "   ".to_owned();

        assert_eq!(
            ConnectionProfile::new(id(), input),
            Err(ProfileError::EmptyName)
        );
    }

    #[test]
    fn rejects_hosts_with_spaces_slashes_at_signs_or_control_characters() {
        for host in ["", "bad host", "a/b", "user@host", "ho\tst", "ho\u{7}st"] {
            let mut input = details();
            input.host = host.to_owned();

            assert_eq!(
                ConnectionProfile::new(id(), input),
                Err(ProfileError::InvalidHost),
                "{host:?} should be rejected"
            );
        }
    }

    #[test]
    fn rejects_port_zero_and_accepts_the_range_limits() {
        let mut input = details();
        input.port = 0;
        assert_eq!(
            ConnectionProfile::new(id(), input.clone()),
            Err(ProfileError::InvalidPort)
        );

        input.port = 1;
        assert!(ConnectionProfile::new(id(), input.clone()).is_ok());
        input.port = u16::MAX;
        assert!(ConnectionProfile::new(id(), input).is_ok());
    }

    #[test]
    fn rejects_empty_or_control_character_user_names() {
        let mut input = details();
        input.username = " ".to_owned();
        assert_eq!(
            ConnectionProfile::new(id(), input.clone()),
            Err(ProfileError::EmptyUsername)
        );

        input.username = "al\nice".to_owned();
        assert_eq!(
            ConnectionProfile::new(id(), input),
            Err(ProfileError::InvalidUsername)
        );
    }

    #[test]
    fn rejects_a_start_folder_that_is_not_absolute() {
        let mut input = details();
        input.start_folder = Some("var/www".to_owned());

        assert!(matches!(
            ConnectionProfile::new(id(), input),
            Err(ProfileError::InvalidStartFolder(_))
        ));
    }

    #[test]
    fn a_key_connection_needs_an_absolute_key_file() {
        let mut input = details();
        input.auth_method = AuthMethod::Key;
        assert_eq!(
            ConnectionProfile::new(id(), input.clone()),
            Err(ProfileError::MissingKeyFile)
        );

        input.private_key_path = Some(PathBuf::from("relative/id_ed25519"));
        assert_eq!(
            ConnectionProfile::new(id(), input.clone()),
            Err(ProfileError::KeyFileNotAbsolute)
        );

        input.private_key_path = Some(key_path());
        let profile = ConnectionProfile::new(id(), input).unwrap();
        assert_eq!(profile.private_key_path(), Some(key_path().as_path()));
    }

    #[test]
    fn password_and_agent_connections_drop_any_key_file() {
        for method in [AuthMethod::Password, AuthMethod::Agent] {
            let mut input = details();
            input.auth_method = method;
            input.private_key_path = Some(key_path());

            assert_eq!(
                ConnectionProfile::new(id(), input)
                    .unwrap()
                    .private_key_path(),
                None
            );
        }
    }

    #[test]
    fn host_port_user_and_method_changes_invalidate_the_login() {
        let original = ConnectionProfile::new(id(), details()).unwrap();
        let renamed = ConnectionProfile::new(
            id(),
            ConnectionDetails {
                name: "Other name".to_owned(),
                start_folder: None,
                ..details()
            },
        )
        .unwrap();
        let other_port = ConnectionProfile::new(
            id(),
            ConnectionDetails {
                port: 2222,
                ..details()
            },
        )
        .unwrap();

        assert!(!original.changes_login_identity(&renamed));
        assert!(original.changes_login_identity(&other_port));
    }

    #[test]
    fn the_credential_account_names_the_login_so_a_secret_never_reaches_another_server() {
        let profile = |host: &str, username: &str| {
            ConnectionProfile::new(
                ConnectionId::parse("nas").unwrap(),
                ConnectionDetails {
                    name: "NAS".to_owned(),
                    host: host.to_owned(),
                    port: 22,
                    username: username.to_owned(),
                    start_folder: None,
                    auth_method: AuthMethod::Password,
                    private_key_path: None,
                },
            )
            .unwrap()
        };

        assert_eq!(
            profile("files.example.org", "alice").credential_account(),
            "nas:password:alice@files.example.org:22"
        );
        assert_ne!(
            profile("files.example.org", "alice").credential_account(),
            profile("other.example.org", "alice").credential_account()
        );
        assert_ne!(
            profile("files.example.org", "alice").credential_account(),
            profile("files.example.org", "bob").credential_account()
        );
    }
}
