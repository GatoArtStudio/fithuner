use crate::domains::remote_connections::domain::RemoteNodeKind;

/// One entry as the server describes it, without following a link.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RemoteNode {
    pub kind: RemoteNodeKind,
    pub size_in_bytes: u64,
    pub permissions: Option<u32>,
    pub modified_at_millis: Option<u64>,
}
