use crate::domains::remote_connections::domain::RecordSource;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum IdentityCheck {
    Known,
    Unknown,
    Changed { recorded_in: RecordSource },
}
