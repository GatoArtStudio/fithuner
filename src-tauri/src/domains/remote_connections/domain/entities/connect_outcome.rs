use crate::domains::remote_connections::domain::{
    RecordSource, SecretKind, SecretStorage, ServerIdentity,
};
use crate::domains::shared_kernel::location::Location;

/// The answer of a connect request, as the user sees it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ConnectOutcome {
    Connected {
        start_location: Location,
        secret_storage: SecretStorage,
    },
    SecretRequired {
        kind: SecretKind,
        was_rejected: bool,
    },
    UnknownServer(ServerIdentity),
    ServerChanged {
        identity: ServerIdentity,
        recorded_in: RecordSource,
    },
}
