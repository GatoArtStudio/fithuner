use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use russh::Disconnect;
use russh::client::{self, Config, Handle};
use russh_sftp::client::RawSftpSession;
use tokio::time::timeout;

use super::authentication::{LoginOutcome, login};
use crate::domains::remote_connections::infrastructure::adapters::russh_session::server_capabilities::ServerCapabilities;
use crate::domains::remote_connections::domain::{
    ConnectionError, ConnectionProfile, IdentityCheck, RecordedServerKey, SecretText,
    SessionAttempt,
};
use crate::domains::remote_connections::infrastructure::adapters::russh_session::client_handler::{
    ClientHandler, PresentedServer, PresentedSlot, take_presented,
};
use crate::domains::remote_connections::infrastructure::adapters::russh_session::error_mapping::{
    connection_error, sftp_setup_error,
};
use crate::domains::remote_connections::infrastructure::adapters::russh_session::session_registry::ActiveSession;
use crate::domains::shared_kernel::location::RemotePath;

const CONNECT_TIMEOUT: Duration = Duration::from_secs(15);
const AUTH_TIMEOUT: Duration = Duration::from_secs(15);
const SFTP_TIMEOUT: Duration = Duration::from_secs(15);
const CERTIFICATE_MESSAGE: &str =
    "The server presents a certificate instead of a host key, which Fithuner does not support yet";
const TIMEOUT_MESSAGE: &str = "The server did not answer in time";
const SIGN_IN_TIMEOUT_MESSAGE: &str = "Signing in took too long";
const HOME_UNREADABLE_MESSAGE: &str = "The server did not report the home folder";

pub enum FlowOutcome {
    Established {
        session: ActiveSession,
        secret_used: bool,
    },
    Refused(SessionAttempt),
}

/// Runs the whole login. Nothing secret is sent before the server key has been accepted.
/// A session that is not used is closed before this returns.
pub async fn open_session(
    config: Arc<Config>,
    profile: &ConnectionProfile,
    secret: Option<SecretText>,
    recorded: Vec<RecordedServerKey>,
) -> Result<FlowOutcome, ConnectionError> {
    let presented: PresentedSlot = Arc::new(Mutex::new(None));
    let handler = ClientHandler::new(
        profile.host().to_owned(),
        profile.port(),
        recorded,
        Arc::clone(&presented),
    );
    let connecting = client::connect(config, (profile.host(), profile.port()), handler);
    let mut handle = match timeout(CONNECT_TIMEOUT, connecting).await {
        Err(_) => return Err(ConnectionError::TimedOut(TIMEOUT_MESSAGE.to_owned())),
        Ok(Ok(handle)) => handle,
        Ok(Err(error)) => return refusal(take_presented(&presented), error),
    };

    let login_outcome =
        match timeout(AUTH_TIMEOUT, login(&mut handle, profile, secret.as_ref())).await {
            Err(_) => {
                close(&handle).await;
                return Err(ConnectionError::TimedOut(
                    SIGN_IN_TIMEOUT_MESSAGE.to_owned(),
                ));
            }
            Ok(Err(error)) => {
                close(&handle).await;
                return Err(error);
            }
            Ok(Ok(outcome)) => outcome,
        };
    let secret_used = match login_outcome {
        LoginOutcome::SecretRequired { kind, was_rejected } => {
            close(&handle).await;
            return Ok(FlowOutcome::Refused(SessionAttempt::SecretRequired {
                kind,
                was_rejected,
            }));
        }
        LoginOutcome::Authenticated { secret_used } => secret_used,
    };

    match timeout(SFTP_TIMEOUT, open_sftp(&handle)).await {
        Err(_) => {
            close(&handle).await;
            Err(ConnectionError::TimedOut(TIMEOUT_MESSAGE.to_owned()))
        }
        Ok(Err(error)) => {
            close(&handle).await;
            Err(error)
        }
        Ok(Ok((sftp, home, capabilities))) => Ok(FlowOutcome::Established {
            session: ActiveSession {
                handle,
                sftp: Arc::new(sftp),
                home,
                capabilities,
            },
            secret_used,
        }),
    }
}

/// A key the server showed that is not trusted ends the attempt as a refusal; any other failure is an error.
fn refusal(
    presented: Option<PresentedServer>,
    error: russh::Error,
) -> Result<FlowOutcome, ConnectionError> {
    match presented {
        Some(PresentedServer::Key { identity, check }) if check != IdentityCheck::Known => {
            Ok(FlowOutcome::Refused(SessionAttempt::UntrustedServer {
                identity,
                check,
            }))
        }
        Some(PresentedServer::Certificate) => {
            Err(ConnectionError::Unexpected(CERTIFICATE_MESSAGE.to_owned()))
        }
        _ => Err(connection_error(error)),
    }
}

async fn open_sftp(
    handle: &Handle<ClientHandler>,
) -> Result<(RawSftpSession, RemotePath, ServerCapabilities), ConnectionError> {
    let channel = handle
        .channel_open_session()
        .await
        .map_err(connection_error)?;
    channel
        .request_subsystem(true, "sftp")
        .await
        .map_err(connection_error)?;
    let mut sftp = RawSftpSession::new(channel.into_stream());
    let version = sftp.init().await.map_err(sftp_setup_error)?;
    let capabilities = negotiate_capabilities(&mut sftp, &version.extensions).await?;
    let home = sftp.realpath(".").await.map_err(sftp_setup_error)?;
    let home_text = home
        .files
        .first()
        .and_then(|file| file.filename.to_str().ok())
        .ok_or_else(|| ConnectionError::Unexpected(HOME_UNREADABLE_MESSAGE.to_owned()))?;
    let home_path = RemotePath::parse(home_text)
        .map_err(|_| ConnectionError::Unexpected(HOME_UNREADABLE_MESSAGE.to_owned()))?;
    Ok((sftp, home_path, capabilities))
}

/// Reads the limits the server offers and applies them to the requests this session sends.
async fn negotiate_capabilities(
    sftp: &mut RawSftpSession,
    extensions: &HashMap<String, String>,
) -> Result<ServerCapabilities, ConnectionError> {
    let capabilities = ServerCapabilities::from_extensions(extensions);
    if !ServerCapabilities::offers_limits(extensions) {
        return Ok(capabilities);
    }
    let limits = sftp.limits().await.map_err(sftp_setup_error)?;
    let capabilities = capabilities.with_limits(&limits);
    sftp.set_limits(limits.into());
    Ok(capabilities)
}

async fn close(handle: &Handle<ClientHandler>) {
    // The attempt already failed; a failed goodbye cannot change what the user sees.
    let _ = handle.disconnect(Disconnect::ByApplication, "", "en").await;
}
