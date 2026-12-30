use crate::domains::remote_connections::domain::{ConnectionError, ConnectionProfile};

pub trait ConnectionRepositoryPort: Send + Sync {
    fn load_all(&self) -> Result<Vec<ConnectionProfile>, ConnectionError>;
    /// Reads the saved list, applies `change` and writes the result back. The whole step is serialized,
    /// so two commands cannot overwrite each other's changes. Nothing is written when `change` fails.
    fn update(
        &self,
        change: &mut dyn FnMut(&mut Vec<ConnectionProfile>) -> Result<(), ConnectionError>,
    ) -> Result<(), ConnectionError>;
}
