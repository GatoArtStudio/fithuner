use crate::domains::remote_connections::domain::{ConnectionError, ConnectionProfile, SecretText};

/// The secrets of saved logins. Each secret is bound to the login identity of the profile it was saved for.
pub trait CredentialStorePort: Send + Sync {
    fn store(
        &self,
        profile: &ConnectionProfile,
        secret: &SecretText,
    ) -> Result<(), ConnectionError>;
    fn load(&self, profile: &ConnectionProfile) -> Result<Option<SecretText>, ConnectionError>;
    /// Deleting a secret that does not exist is not an error.
    fn delete(&self, profile: &ConnectionProfile) -> Result<(), ConnectionError>;
}
