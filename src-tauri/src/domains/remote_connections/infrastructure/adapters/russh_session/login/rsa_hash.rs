use russh::client::Handle;
use russh::keys::{Algorithm, HashAlg};

use crate::domains::remote_connections::domain::ConnectionError;
use crate::domains::remote_connections::infrastructure::adapters::russh_session::client_handler::ClientHandler;
use crate::domains::remote_connections::infrastructure::adapters::russh_session::error_mapping::connection_error;

/// Used when the server does not say which RSA signatures it accepts. SHA-1 is never used.
const DEFAULT_RSA_HASH: HashAlg = HashAlg::Sha512;
pub const SHA1_ONLY_MESSAGE: &str =
    "The server only accepts RSA signatures made with SHA-1, which Fithuner refuses";

/// The hash an RSA key signs with. Other key types do not use a hash, so they get `None`.
pub async fn signature_hash(
    handle: &Handle<ClientHandler>,
    algorithm: &Algorithm,
) -> Result<Option<HashAlg>, ConnectionError> {
    if !matches!(algorithm, Algorithm::Rsa { .. }) {
        return Ok(None);
    }
    match handle
        .best_supported_rsa_hash()
        .await
        .map_err(connection_error)?
    {
        None => Ok(Some(DEFAULT_RSA_HASH)),
        Some(None) => Err(ConnectionError::AuthenticationFailed(
            SHA1_ONLY_MESSAGE.to_owned(),
        )),
        Some(Some(hash)) => Ok(Some(hash)),
    }
}
