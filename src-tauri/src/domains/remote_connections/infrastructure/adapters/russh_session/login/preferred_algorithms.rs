use std::borrow::Cow;

use russh::Preferred;
use russh::keys::{Algorithm, EcdsaCurve, HashAlg};

use crate::domains::remote_connections::domain::RecordedServerKey;

/// The algorithms Fithuner accepts for a server key. SHA-1 RSA (`ssh-rsa`) is left out.
fn supported_algorithms() -> Vec<Algorithm> {
    vec![
        Algorithm::Ed25519,
        Algorithm::Ecdsa {
            curve: EcdsaCurve::NistP256,
        },
        Algorithm::Ecdsa {
            curve: EcdsaCurve::NistP384,
        },
        Algorithm::Ecdsa {
            curve: EcdsaCurve::NistP521,
        },
        Algorithm::Rsa {
            hash: Some(HashAlg::Sha512),
        },
        Algorithm::Rsa {
            hash: Some(HashAlg::Sha256),
        },
    ]
}

/// The server picks the first algorithm of the client's list that it offers. Algorithms already recorded
/// for the host come first, so a server with several keys is judged by the one Fithuner knows.
pub fn preferred_algorithms(recorded: &[RecordedServerKey]) -> Preferred {
    let mut algorithms: Vec<Algorithm> = Vec::new();
    for key in recorded.iter().filter(|key| !key.revoked) {
        let Ok(algorithm) = Algorithm::new(&key.algorithm) else {
            continue;
        };
        for accepted in accepted_for_recorded(algorithm) {
            push_unique(&mut algorithms, accepted);
        }
    }
    for algorithm in supported_algorithms() {
        push_unique(&mut algorithms, algorithm);
    }
    Preferred {
        key: Cow::Owned(algorithms),
        ..Preferred::default()
    }
}

/// A recorded `ssh-rsa` key is a SHA-1 name for RSA. The server is then offered its rsa-sha2 variants,
/// never SHA-1 itself.
fn accepted_for_recorded(algorithm: Algorithm) -> Vec<Algorithm> {
    match algorithm {
        Algorithm::Rsa { hash: None } => vec![
            Algorithm::Rsa {
                hash: Some(HashAlg::Sha512),
            },
            Algorithm::Rsa {
                hash: Some(HashAlg::Sha256),
            },
        ],
        other => vec![other],
    }
}

fn push_unique(algorithms: &mut Vec<Algorithm>, algorithm: Algorithm) {
    if !algorithms.contains(&algorithm) {
        algorithms.push(algorithm);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domains::remote_connections::domain::RecordSource;

    fn recorded(algorithm: &str) -> RecordedServerKey {
        RecordedServerKey {
            algorithm: algorithm.to_owned(),
            fingerprint: "SHA256:test".to_owned(),
            source: RecordSource::System,
            revoked: false,
        }
    }

    fn offered(recorded: &[RecordedServerKey]) -> Vec<Algorithm> {
        preferred_algorithms(recorded).key.into_owned()
    }

    #[test]
    fn a_recorded_rsa_key_is_offered_first_as_rsa_sha2_and_never_as_sha1() {
        let algorithms = offered(&[recorded("ssh-rsa"), recorded("ssh-ed25519")]);

        assert_eq!(
            algorithms[..2],
            [
                Algorithm::Rsa {
                    hash: Some(HashAlg::Sha512)
                },
                Algorithm::Rsa {
                    hash: Some(HashAlg::Sha256)
                },
            ]
        );
        assert_eq!(algorithms[2], Algorithm::Ed25519);
        assert!(!algorithms.contains(&Algorithm::Rsa { hash: None }));
    }

    #[test]
    fn a_recorded_ed25519_key_is_offered_first() {
        let algorithms = offered(&[recorded("ssh-ed25519")]);

        assert_eq!(algorithms[0], Algorithm::Ed25519);
    }
}
