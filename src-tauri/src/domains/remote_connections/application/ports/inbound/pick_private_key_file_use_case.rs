use crate::domains::remote_connections::domain::ConnectionError;

pub trait PickPrivateKeyFileUseCase: Send + Sync {
    /// The private key path to save, or null when the user cancels.
    fn execute(&self) -> Result<Option<String>, ConnectionError>;
}
