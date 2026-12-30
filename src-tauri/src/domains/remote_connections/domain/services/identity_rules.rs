use crate::domains::remote_connections::domain::{IdentityCheck, RecordSource, RecordedServerKey};

/// Decides whether the key a server presented is trusted.
///
/// A key equal to a revoked one is changed. A key equal to a trusted one is known. When
/// trusted keys are recorded and none is equal, the server is changed, even if only the algorithm
/// differs. A revoked key that is not presented does not make an unknown server known; it marks
/// the host as changed. Nothing recorded means unknown.
pub fn evaluate_identity(
    presented_fingerprint: &str,
    recorded: &[RecordedServerKey],
) -> IdentityCheck {
    let matches_presented = |key: &&RecordedServerKey| key.fingerprint == presented_fingerprint;
    let (revoked, trusted): (Vec<&RecordedServerKey>, Vec<&RecordedServerKey>) =
        recorded.iter().partition(|key| key.revoked);

    if revoked.iter().any(matches_presented) {
        return IdentityCheck::Changed {
            recorded_in: RecordSource::System,
        };
    }
    if trusted.iter().any(matches_presented) {
        return IdentityCheck::Known;
    }
    if let Some(first_trusted) = trusted
        .iter()
        .find(|key| key.source == RecordSource::Fithuner)
    {
        return IdentityCheck::Changed {
            recorded_in: first_trusted.source,
        };
    }
    if let Some(first_trusted) = trusted.first() {
        return IdentityCheck::Changed {
            recorded_in: first_trusted.source,
        };
    }
    if !revoked.is_empty() {
        return IdentityCheck::Changed {
            recorded_in: RecordSource::System,
        };
    }
    IdentityCheck::Unknown
}

#[cfg(test)]
mod tests {
    use super::*;

    fn key(fingerprint: &str, source: RecordSource, revoked: bool) -> RecordedServerKey {
        RecordedServerKey {
            algorithm: "ssh-ed25519".to_owned(),
            fingerprint: fingerprint.to_owned(),
            source,
            revoked,
        }
    }

    #[test]
    fn nothing_recorded_is_unknown() {
        assert_eq!(evaluate_identity("SHA256:a", &[]), IdentityCheck::Unknown);
    }

    #[test]
    fn an_equal_recorded_key_is_known_in_either_file() {
        let recorded = [key("SHA256:a", RecordSource::System, false)];
        assert_eq!(
            evaluate_identity("SHA256:a", &recorded),
            IdentityCheck::Known
        );

        let recorded = [key("SHA256:a", RecordSource::Fithuner, false)];
        assert_eq!(
            evaluate_identity("SHA256:a", &recorded),
            IdentityCheck::Known
        );
    }

    #[test]
    fn a_server_with_several_recorded_keys_is_known_when_one_is_equal() {
        let recorded = [
            key("SHA256:rsa", RecordSource::System, false),
            key("SHA256:ed", RecordSource::System, false),
        ];

        assert_eq!(
            evaluate_identity("SHA256:ed", &recorded),
            IdentityCheck::Known
        );
    }

    #[test]
    fn no_equal_recorded_key_means_changed_and_names_the_file() {
        let fithuner = [key("SHA256:old", RecordSource::Fithuner, false)];
        assert_eq!(
            evaluate_identity("SHA256:new", &fithuner),
            IdentityCheck::Changed {
                recorded_in: RecordSource::Fithuner
            }
        );

        let system = [key("SHA256:old", RecordSource::System, false)];
        assert_eq!(
            evaluate_identity("SHA256:new", &system),
            IdentityCheck::Changed {
                recorded_in: RecordSource::System
            }
        );
    }

    #[test]
    fn a_key_with_another_algorithm_is_changed_too() {
        let recorded = [key("SHA256:rsa", RecordSource::System, false)];

        assert!(matches!(
            evaluate_identity("SHA256:ed", &recorded),
            IdentityCheck::Changed { .. }
        ));
    }

    #[test]
    fn a_presented_revoked_key_is_changed_even_when_trusted_keys_exist() {
        let recorded = [
            key("SHA256:ed", RecordSource::System, false),
            key("SHA256:bad", RecordSource::System, true),
        ];

        assert_eq!(
            evaluate_identity("SHA256:bad", &recorded),
            IdentityCheck::Changed {
                recorded_in: RecordSource::System
            }
        );
    }

    #[test]
    fn a_revoked_key_marks_the_host_changed_when_nothing_is_trusted() {
        let recorded = [key("SHA256:bad", RecordSource::System, true)];

        assert_eq!(
            evaluate_identity("SHA256:new", &recorded),
            IdentityCheck::Changed {
                recorded_in: RecordSource::System
            }
        );
    }
}
