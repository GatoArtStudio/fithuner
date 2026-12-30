use crate::domains::remote_connections::domain::RemoteEntryKind;

/// One item of a remote folder. A symlink already carries the kind of its target.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RemoteEntry {
    pub name: String,
    pub kind: RemoteEntryKind,
    pub is_symlink: bool,
    pub size_in_bytes: u64,
    pub modified_at_millis: Option<u64>,
}
