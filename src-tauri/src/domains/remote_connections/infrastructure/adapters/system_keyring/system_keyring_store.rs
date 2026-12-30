use keyring::{Entry, Error as KeyringError};

use crate::domains::remote_connections::application::CredentialStorePort;
use crate::domains::remote_connections::domain::{ConnectionError, ConnectionProfile, SecretText};

const KEYRING_SERVICE: &str = "com.gatoartstudio.fithuner";
const KEYRING_UNAVAILABLE_MESSAGE: &str =
    "The system keyring is unavailable, so the password is not saved";

/// Stores secrets in the operating system keyring, one entry per login identity (see `credential_account`).
/// Keyring errors are reported without their text, which could name the account.
pub struct SystemKeyringStore;

impl SystemKeyringStore {
    fn entry(profile: &ConnectionProfile) -> Result<Entry, ConnectionError> {
        Entry::new(KEYRING_SERVICE, &profile.credential_account()).map_err(|_| unavailable())
    }
}

impl CredentialStorePort for SystemKeyringStore {
    fn store(
        &self,
        profile: &ConnectionProfile,
        secret: &SecretText,
    ) -> Result<(), ConnectionError> {
        Self::entry(profile)?
            .set_password(secret.expose())
            .map_err(|_| unavailable())
    }

    fn load(&self, profile: &ConnectionProfile) -> Result<Option<SecretText>, ConnectionError> {
        match Self::entry(profile)?.get_password() {
            Ok(text) => Ok(Some(SecretText::new(text))),
            Err(KeyringError::NoEntry) => Ok(None),
            Err(_) => Err(unavailable()),
        }
    }

    fn delete(&self, profile: &ConnectionProfile) -> Result<(), ConnectionError> {
        match Self::entry(profile)?.delete_credential() {
            Ok(()) | Err(KeyringError::NoEntry) => Ok(()),
            Err(_) => Err(unavailable()),
        }
    }
}

fn unavailable() -> ConnectionError {
    ConnectionError::Storage(KEYRING_UNAVAILABLE_MESSAGE.to_owned())
}

/// Needs a working platform keyring (on Linux, a Secret Service on the D-Bus session). Ignored by default
/// so that a normal test run never touches the user's keyring. Run only in an isolated session with
/// `cargo test system_keyring -- --ignored`.
#[cfg(test)]
mod tests {
    use super::*;
    use crate::domains::remote_connections::domain::{AuthMethod, ConnectionDetails};
    use crate::domains::shared_kernel::location::ConnectionId;

    fn profile(raw_id: &str, host: &str) -> ConnectionProfile {
        ConnectionProfile::new(
            ConnectionId::parse(raw_id).unwrap(),
            ConnectionDetails {
                name: "Keyring test".to_owned(),
                host: host.to_owned(),
                port: 22,
                username: "keyring-test".to_owned(),
                start_folder: None,
                auth_method: AuthMethod::Password,
                private_key_path: None,
            },
        )
        .unwrap()
    }

    #[test]
    #[ignore]
    fn stores_loads_and_deletes_a_secret() {
        let store = SystemKeyringStore;
        let profile = profile("keyring-test-store", "store.example.org");

        store
            .store(&profile, &SecretText::new("first".to_owned()))
            .unwrap();
        store
            .store(&profile, &SecretText::new("second".to_owned()))
            .unwrap();
        let loaded = store.load(&profile).unwrap();
        store.delete(&profile).unwrap();

        assert_eq!(
            loaded.map(|secret| secret.expose().to_owned()).as_deref(),
            Some("second")
        );
        assert!(store.load(&profile).unwrap().is_none());
    }

    #[test]
    #[ignore]
    fn a_missing_entry_loads_as_none_and_deletes_without_error() {
        let store = SystemKeyringStore;
        let profile = profile("keyring-test-missing", "missing.example.org");

        assert!(store.load(&profile).unwrap().is_none());
        assert!(store.delete(&profile).is_ok());
    }

    #[test]
    #[ignore]
    fn another_login_does_not_see_the_secret() {
        let store = SystemKeyringStore;
        let saved = profile("keyring-test-login", "first.example.org");
        let other_host = profile("keyring-test-login", "second.example.org");

        store
            .store(&saved, &SecretText::new("only for first".to_owned()))
            .unwrap();
        let seen_by_other = store.load(&other_host).unwrap();
        store.delete(&saved).unwrap();

        assert!(seen_by_other.is_none());
    }
}
