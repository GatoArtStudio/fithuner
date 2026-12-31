use russh::client::AuthResult;
use russh::client::Handle;
use russh::keys::PublicKey;
use russh::keys::agent::AgentIdentity;
use russh::keys::agent::client::AgentClient;
use tokio::io::{AsyncRead, AsyncWrite};

use super::authentication::LoginOutcome;
use super::rsa_hash::signature_hash;
use crate::domains::remote_connections::domain::ConnectionError;
use crate::domains::remote_connections::infrastructure::adapters::russh_session::client_handler::ClientHandler;

const MAX_AGENT_IDENTITIES: usize = 5;
#[cfg(windows)]
const OPENSSH_AGENT_PIPE: &str = r"\\.\pipe\openssh-ssh-agent";
const AGENT_UNAVAILABLE_MESSAGE: &str = "No SSH agent is running that Fithuner can use";
const AGENT_LIST_FAILED_MESSAGE: &str = "The SSH agent did not list its keys";
const NO_KEY_ACCEPTED_MESSAGE: &str = "No key from the SSH agent was accepted by the server";

pub async fn login(
    handle: &mut Handle<ClientHandler>,
    user: &str,
) -> Result<LoginOutcome, ConnectionError> {
    #[cfg(unix)]
    {
        let mut agent = AgentClient::connect_env()
            .await
            .map_err(|_| agent_unavailable())?;
        try_identities(handle, user, &mut agent).await
    }
    #[cfg(windows)]
    {
        match AgentClient::connect_named_pipe(OPENSSH_AGENT_PIPE).await {
            Ok(mut agent) => try_identities(handle, user, &mut agent).await,
            Err(_) => {
                let mut pageant = AgentClient::connect_pageant()
                    .await
                    .map_err(|_| agent_unavailable())?;
                try_identities(handle, user, &mut pageant).await
            }
        }
    }
}

async fn try_identities<T>(
    handle: &mut Handle<ClientHandler>,
    user: &str,
    agent: &mut AgentClient<T>,
) -> Result<LoginOutcome, ConnectionError>
where
    T: AsyncRead + AsyncWrite + Unpin + Send + 'static,
{
    let identities = agent
        .request_identities()
        .await
        .map_err(|_| ConnectionError::AgentUnavailable(AGENT_LIST_FAILED_MESSAGE.to_owned()))?;
    let keys = identities
        .into_iter()
        .filter_map(public_key_of)
        .take(MAX_AGENT_IDENTITIES);

    let mut sha1_refusal = None;
    for key in keys {
        let hash = match signature_hash(handle, &key.algorithm()).await {
            Ok(hash) => hash,
            Err(refusal) => {
                sha1_refusal = Some(refusal);
                continue;
            }
        };
        match handle
            .authenticate_publickey_with(user, key, hash, agent)
            .await
        {
            Ok(AuthResult::Success) => {
                return Ok(LoginOutcome::Authenticated { secret_used: false });
            }
            Ok(AuthResult::Failure { .. }) => {}
            Err(_) => log::warn!("The SSH agent could not sign with one of its keys"),
        }
    }
    Err(sha1_refusal.unwrap_or_else(|| {
        ConnectionError::AuthenticationFailed(NO_KEY_ACCEPTED_MESSAGE.to_owned())
    }))
}

fn public_key_of(identity: AgentIdentity) -> Option<PublicKey> {
    match identity {
        AgentIdentity::PublicKey { key, .. } => Some(key),
        AgentIdentity::Certificate { .. } => None,
    }
}

fn agent_unavailable() -> ConnectionError {
    ConnectionError::AgentUnavailable(AGENT_UNAVAILABLE_MESSAGE.to_owned())
}
