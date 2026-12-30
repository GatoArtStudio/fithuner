use crate::domains::remote_connections::domain::{IdentityCheck, SecretKind, ServerIdentity};
use crate::domains::shared_kernel::location::RemotePath;

/// What one login attempt against a server produced, before the use case decides what to tell the user.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SessionAttempt {
    Connected {
        home: RemotePath,
        secret_used: bool,
    },
    SecretRequired {
        kind: SecretKind,
        was_rejected: bool,
    },
    UntrustedServer {
        identity: ServerIdentity,
        check: IdentityCheck,
    },
}
