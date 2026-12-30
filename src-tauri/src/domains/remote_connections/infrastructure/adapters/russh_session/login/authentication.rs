use std::path::Path;
use std::sync::Arc;

use russh::MethodKind;
use russh::client::{AuthResult, Handle, KeyboardInteractiveAuthResponse};
use russh::keys::PrivateKeyWithHashAlg;

use super::agent_login;
use super::key_file::{KeyFileError, load_key};
use super::rsa_hash::signature_hash;
use crate::domains::remote_connections::domain::{
    AuthMethod, ConnectionError, ConnectionProfile, SecretKind, SecretText,
};
use crate::domains::remote_connections::infrastructure::adapters::russh_session::client_handler::ClientHandler;
use crate::domains::remote_connections::infrastructure::adapters::russh_session::error_mapping::connection_error;

const KEY_UNREADABLE_MESSAGE: &str =
    "The private key file could not be read or is larger than 1 MB";
const KEY_REJECTED_MESSAGE: &str = "The server did not accept the private key";
const UNANSWERABLE_PROMPT_MESSAGE: &str = "The server asked for answers that Fithuner cannot give";

pub enum LoginOutcome {
    Authenticated {
        secret_used: bool,
    },
    SecretRequired {
        kind: SecretKind,
        was_rejected: bool,
    },
}

/// Signs in with the method of the profile. A missing secret is asked for, never guessed.
pub async fn login(
    handle: &mut Handle<ClientHandler>,
    profile: &ConnectionProfile,
    secret: Option<&SecretText>,
) -> Result<LoginOutcome, ConnectionError> {
    match profile.auth_method() {
        AuthMethod::Password => password_login(handle, profile.username(), secret).await,
        AuthMethod::Key => {
            key_login(
                handle,
                profile.username(),
                profile.private_key_path(),
                secret,
            )
            .await
        }
        AuthMethod::Agent => agent_login::login(handle, profile.username()).await,
    }
}

async fn password_login(
    handle: &mut Handle<ClientHandler>,
    user: &str,
    secret: Option<&SecretText>,
) -> Result<LoginOutcome, ConnectionError> {
    let Some(secret) = secret else {
        return Ok(password_required(false));
    };
    // russh takes the password as an owned String, so a copy of it lives until the call returns.
    let result = handle
        .authenticate_password(user, secret.expose().to_owned())
        .await
        .map_err(connection_error)?;
    match result {
        AuthResult::Success => Ok(LoginOutcome::Authenticated { secret_used: true }),
        AuthResult::Failure {
            remaining_methods, ..
        } => {
            if remaining_methods.contains(&MethodKind::KeyboardInteractive) {
                keyboard_interactive_login(handle, user, secret).await
            } else {
                Ok(password_required(true))
            }
        }
    }
}

/// The most interactive rounds a server may take. OpenSSH with PAM sends a few empty rounds before the
/// password prompt, and a server that keeps asking is not worth waiting for.
const MAX_KEYBOARD_INTERACTIVE_ROUNDS: usize = 5;

/// What Fithuner answers to one keyboard-interactive request.
#[derive(Debug, PartialEq, Eq)]
pub enum Reply {
    Password,
    Empty,
    GiveUp,
}

/// The rounds of one keyboard-interactive login. The password is given at most once, and only to a
/// single prompt that does not echo; an empty request is answered with an empty list.
#[derive(Default)]
pub struct KeyboardInteractiveState {
    rounds: usize,
    password_sent: bool,
}

impl KeyboardInteractiveState {
    pub fn password_sent(&self) -> bool {
        self.password_sent
    }

    /// `echo` holds one flag per prompt of the request: true when the prompt echoes what is typed.
    pub fn reply(&mut self, echo: &[bool]) -> Reply {
        self.rounds += 1;
        if self.rounds > MAX_KEYBOARD_INTERACTIVE_ROUNDS {
            return Reply::GiveUp;
        }
        match echo {
            [] => Reply::Empty,
            [false] if !self.password_sent => {
                self.password_sent = true;
                Reply::Password
            }
            _ => Reply::GiveUp,
        }
    }
}

async fn keyboard_interactive_login(
    handle: &mut Handle<ClientHandler>,
    user: &str,
    secret: &SecretText,
) -> Result<LoginOutcome, ConnectionError> {
    let mut state = KeyboardInteractiveState::default();
    let mut response = handle
        .authenticate_keyboard_interactive_start(user, None::<String>)
        .await
        .map_err(connection_error)?;
    loop {
        match response {
            KeyboardInteractiveAuthResponse::Success => {
                return Ok(LoginOutcome::Authenticated {
                    secret_used: state.password_sent(),
                });
            }
            KeyboardInteractiveAuthResponse::Failure { .. } => {
                return Ok(password_required(state.password_sent()));
            }
            KeyboardInteractiveAuthResponse::InfoRequest { prompts, .. } => {
                let echo: Vec<bool> = prompts.iter().map(|prompt| prompt.echo).collect();
                let answers = match state.reply(&echo) {
                    Reply::Password => vec![secret.expose().to_owned()],
                    Reply::Empty => Vec::new(),
                    Reply::GiveUp => {
                        return Err(ConnectionError::AuthenticationFailed(
                            UNANSWERABLE_PROMPT_MESSAGE.to_owned(),
                        ));
                    }
                };
                response = handle
                    .authenticate_keyboard_interactive_respond(answers)
                    .await
                    .map_err(connection_error)?;
            }
        }
    }
}

async fn key_login(
    handle: &mut Handle<ClientHandler>,
    user: &str,
    key_path: Option<&Path>,
    secret: Option<&SecretText>,
) -> Result<LoginOutcome, ConnectionError> {
    let Some(key_path) = key_path else {
        return Err(ConnectionError::KeyUnreadable(
            KEY_UNREADABLE_MESSAGE.to_owned(),
        ));
    };
    let passphrase = secret.map(SecretText::expose);
    let key = match load_key(key_path, passphrase) {
        Ok(key) => key,
        Err(KeyFileError::PassphraseRequired) => return Ok(passphrase_required(false)),
        Err(KeyFileError::PassphraseRejected) => return Ok(passphrase_required(true)),
        Err(KeyFileError::Unreadable) => {
            return Err(ConnectionError::KeyUnreadable(
                KEY_UNREADABLE_MESSAGE.to_owned(),
            ));
        }
    };
    let secret_used = key.was_encrypted;
    let hash = signature_hash(handle, &key.key.algorithm()).await?;
    let result = handle
        .authenticate_publickey(user, PrivateKeyWithHashAlg::new(Arc::new(key.key), hash))
        .await
        .map_err(connection_error)?;
    match result {
        AuthResult::Success => Ok(LoginOutcome::Authenticated { secret_used }),
        AuthResult::Failure { .. } => Err(ConnectionError::AuthenticationFailed(
            KEY_REJECTED_MESSAGE.to_owned(),
        )),
    }
}

fn password_required(was_rejected: bool) -> LoginOutcome {
    LoginOutcome::SecretRequired {
        kind: SecretKind::Password,
        was_rejected,
    }
}

fn passphrase_required(was_rejected: bool) -> LoginOutcome {
    LoginOutcome::SecretRequired {
        kind: SecretKind::Passphrase,
        was_rejected,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// One round: each prompt is given as its echo flag.
    fn reply(state: &mut KeyboardInteractiveState, echo: &[bool]) -> Reply {
        state.reply(echo)
    }

    #[test]
    fn an_empty_request_is_answered_with_an_empty_list() {
        let mut state = KeyboardInteractiveState::default();

        assert_eq!(reply(&mut state, &[]), Reply::Empty);
    }

    #[test]
    fn a_single_hidden_prompt_gets_the_password() {
        let mut state = KeyboardInteractiveState::default();

        assert_eq!(reply(&mut state, &[false]), Reply::Password);
        assert!(state.password_sent());
    }

    #[test]
    fn an_empty_request_before_the_password_prompt_is_answered_and_then_the_password_is_sent() {
        let mut state = KeyboardInteractiveState::default();

        assert_eq!(reply(&mut state, &[]), Reply::Empty);
        assert_eq!(reply(&mut state, &[false]), Reply::Password);
    }

    #[test]
    fn the_password_is_sent_at_most_once() {
        let mut state = KeyboardInteractiveState::default();
        reply(&mut state, &[false]);

        assert_eq!(reply(&mut state, &[false]), Reply::GiveUp);
    }

    #[test]
    fn a_visible_prompt_is_never_answered() {
        let mut state = KeyboardInteractiveState::default();

        assert_eq!(reply(&mut state, &[true]), Reply::GiveUp);
        assert!(!state.password_sent());
    }

    #[test]
    fn several_prompts_in_one_request_are_never_answered() {
        let mut state = KeyboardInteractiveState::default();

        assert_eq!(reply(&mut state, &[false, false]), Reply::GiveUp);
    }

    #[test]
    fn empty_requests_are_answered_only_for_a_few_rounds() {
        let mut state = KeyboardInteractiveState::default();
        for _ in 0..MAX_KEYBOARD_INTERACTIVE_ROUNDS {
            assert_eq!(reply(&mut state, &[]), Reply::Empty);
        }

        assert_eq!(reply(&mut state, &[]), Reply::GiveUp);
    }
}
