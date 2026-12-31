use std::collections::HashMap;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};

use crate::domains::remote_connections::application::CredentialStorePort;
use crate::domains::remote_connections::domain::{ConnectionError, ConnectionProfile, SecretText};

/// Secrets keyed by the login identity, as the keyring is.
type LoadHook = Box<dyn Fn() + Send + Sync>;

#[derive(Default)]
pub struct FakeCredentialStore {
    secrets: Mutex<HashMap<String, String>>,
    failing: AtomicBool,
    on_load: Mutex<Option<LoadHook>>,
}

impl FakeCredentialStore {
    pub fn failing() -> Self {
        let store = Self::default();
        store.set_failing(true);
        store
    }

    /// Runs `hook` in the middle of every read, as a keychain unlock prompt would block it.
    pub fn on_load(&self, hook: impl Fn() + Send + Sync + 'static) {
        *self.on_load.lock().unwrap() = Some(Box::new(hook));
    }

    pub fn set_failing(&self, failing: bool) {
        self.failing.store(failing, Ordering::SeqCst);
    }

    pub fn has_secret(&self, profile: &ConnectionProfile) -> bool {
        self.secrets
            .lock()
            .unwrap()
            .contains_key(&profile.credential_account())
    }

    fn check(&self) -> Result<(), ConnectionError> {
        if self.failing.load(Ordering::SeqCst) {
            return Err(ConnectionError::Storage(
                "The system keyring is unavailable".to_owned(),
            ));
        }
        Ok(())
    }
}

impl CredentialStorePort for FakeCredentialStore {
    fn store(
        &self,
        profile: &ConnectionProfile,
        secret: &SecretText,
    ) -> Result<(), ConnectionError> {
        self.check()?;
        self.secrets
            .lock()
            .unwrap()
            .insert(profile.credential_account(), secret.expose().to_owned());
        Ok(())
    }

    fn load(&self, profile: &ConnectionProfile) -> Result<Option<SecretText>, ConnectionError> {
        if let Some(hook) = self.on_load.lock().unwrap().as_ref() {
            hook();
        }
        self.check()?;
        Ok(self
            .secrets
            .lock()
            .unwrap()
            .get(&profile.credential_account())
            .map(|text| SecretText::new(text.clone())))
    }

    fn delete(&self, profile: &ConnectionProfile) -> Result<(), ConnectionError> {
        self.check()?;
        self.secrets
            .lock()
            .unwrap()
            .remove(&profile.credential_account());
        Ok(())
    }
}
