#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SecretStorage {
    NotRequested,
    Saved,
    Unavailable,
}
