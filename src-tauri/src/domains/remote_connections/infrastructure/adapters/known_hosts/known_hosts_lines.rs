use russh::keys::{HashAlg, PublicKey, parse_public_key_base64};

use crate::domains::remote_connections::domain::{RecordSource, RecordedServerKey};

const REVOKED_MARKER: &str = "@revoked";
const DEFAULT_SSH_PORT: u16 = 22;

/// The name OpenSSH uses for a host in known_hosts: the bare host on port 22, `[host]:port` otherwise.
pub fn host_pattern(host: &str, port: u16) -> String {
    if port == DEFAULT_SSH_PORT {
        host.to_owned()
    } else {
        format!("[{host}]:{port}")
    }
}

/// Reads the plain host names and the `@revoked` lines of a known_hosts text. Only lines that name the
/// host must be well formed: a line of another host might use a key type or option Fithuner does not read,
/// and it must not block every connection. The error names only the line number, never its content.
pub fn plain_recorded_keys(
    text: &str,
    pattern: &str,
    source: RecordSource,
) -> Result<Vec<RecordedServerKey>, usize> {
    let mut keys = Vec::new();
    for (index, line) in text.lines().enumerate() {
        let line_number = index + 1;
        let fields: Vec<&str> = line.split_whitespace().collect();
        let Some(&first) = fields.first() else {
            continue;
        };
        if first.starts_with('#') {
            continue;
        }
        let (revoked, names_index) = match first {
            REVOKED_MARKER => (true, 1),
            other if other.starts_with('@') => continue,
            _ => (false, 0),
        };
        let Some(names) = fields.get(names_index) else {
            continue;
        };
        if !names_host(names, pattern) {
            continue;
        }
        let key = fields.get(names_index + 2).ok_or(line_number)?;
        let parsed = parse_public_key_base64(key).map_err(|_| line_number)?;
        keys.push(recorded(&parsed, source, revoked));
    }
    Ok(keys)
}

/// Adds the keys russh found for the host through hashed names. A key already in `keys` (same
/// fingerprint) is not added twice, so a plain line and its hashed twin count once.
pub fn add_hashed_keys(
    keys: &mut Vec<RecordedServerKey>,
    matches: Vec<PublicKey>,
    source: RecordSource,
) {
    for key in matches {
        let candidate = recorded(&key, source, false);
        if !keys
            .iter()
            .any(|known| known.fingerprint == candidate.fingerprint)
        {
            keys.push(candidate);
        }
    }
}

/// Removes every line whose host names are exactly the pattern. Other lines are kept byte for byte.
pub fn without_host(text: &str, pattern: &str) -> (String, bool) {
    let mut removed = false;
    let mut kept = String::with_capacity(text.len());
    for line in text.split_inclusive('\n') {
        let first_field = line.split_whitespace().next().unwrap_or_default();
        if first_field.eq_ignore_ascii_case(pattern) {
            removed = true;
        } else {
            kept.push_str(line);
        }
    }
    (kept, removed)
}

pub fn has_host_key(text: &str, pattern: &str, public_key: &str) -> bool {
    text.lines().any(|line| {
        let fields: Vec<&str> = line.split_whitespace().collect();
        fields.len() >= 3
            && fields[0].eq_ignore_ascii_case(pattern)
            && public_key
                .split_whitespace()
                .eq(fields[1..3].iter().copied())
    })
}

fn names_host(names: &str, pattern: &str) -> bool {
    names
        .split(',')
        .any(|name| name.eq_ignore_ascii_case(pattern))
}

fn recorded(key: &PublicKey, source: RecordSource, revoked: bool) -> RecordedServerKey {
    RecordedServerKey {
        algorithm: key.algorithm().to_string(),
        fingerprint: key.fingerprint(HashAlg::Sha256).to_string(),
        source,
        revoked,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const ED25519_KEY: &str =
        "AAAAC3NzaC1lZDI1NTE5AAAAIJdD7y3aLq454yWBdwLWbieU1ebz9/cu7/QEXn9OIeZJ";
    const OTHER_KEY: &str = "AAAAC3NzaC1lZDI1NTE5AAAAIA6rWI3G1sz07DnfFlrouTcysQlj2P+jpNSOEWD9OJ3X";

    #[test]
    fn the_pattern_is_bare_on_port_22_and_bracketed_elsewhere() {
        assert_eq!(host_pattern("nas.example.org", 22), "nas.example.org");
        assert_eq!(
            host_pattern("nas.example.org", 2222),
            "[nas.example.org]:2222"
        );
    }

    #[test]
    fn matches_plain_names_and_comma_lists() {
        let text = format!(
            "# comment\n\nother.example.org ssh-ed25519 {OTHER_KEY}\nnas.example.org,10.0.0.5 ssh-ed25519 {ED25519_KEY}\n"
        );

        let keys = plain_recorded_keys(&text, "nas.example.org", RecordSource::System).unwrap();

        assert_eq!(keys.len(), 1);
        assert_eq!(keys[0].algorithm, "ssh-ed25519");
        assert!(keys[0].fingerprint.starts_with("SHA256:"));
        assert!(!keys[0].revoked);
    }

    #[test]
    fn a_revoked_key_for_the_host_is_reported_as_revoked() {
        let text = format!("@revoked nas.example.org ssh-ed25519 {ED25519_KEY}\n");

        let keys = plain_recorded_keys(&text, "nas.example.org", RecordSource::System).unwrap();

        assert_eq!(keys.len(), 1);
        assert!(keys[0].revoked);
    }

    #[test]
    fn a_revoked_key_for_another_host_is_ignored() {
        let text = format!("@revoked other.example.org ssh-ed25519 {ED25519_KEY}\n");

        assert!(
            plain_recorded_keys(&text, "nas.example.org", RecordSource::System)
                .unwrap()
                .is_empty()
        );
    }

    #[test]
    fn a_malformed_line_for_the_host_refuses_the_file_and_names_only_its_number() {
        let text =
            format!("nas.example.org ssh-ed25519 {ED25519_KEY}\nnas.example.org ssh-ed25519\n");

        assert_eq!(
            plain_recorded_keys(&text, "nas.example.org", RecordSource::System),
            Err(2)
        );
    }

    #[test]
    fn a_malformed_line_for_another_host_is_ignored() {
        let text = format!("garbage line\nnas.example.org ssh-ed25519 {ED25519_KEY}\n");

        assert_eq!(
            plain_recorded_keys(&text, "nas.example.org", RecordSource::System)
                .unwrap()
                .len(),
            1
        );
    }

    #[test]
    fn a_line_with_an_unreadable_key_refuses_the_file() {
        let text = "nas.example.org ssh-ed25519 not-base64!\n";

        assert_eq!(
            plain_recorded_keys(text, "nas.example.org", RecordSource::System),
            Err(1)
        );
    }

    #[test]
    fn removes_only_the_lines_of_the_host_and_keeps_the_rest() {
        let text = "[nas.example.org]:2222 ssh-ed25519 AAA\nother ssh-ed25519 BBB\n[nas.example.org]:22 x y\n";

        let (kept, removed) = without_host(text, "[nas.example.org]:2222");

        assert!(removed);
        assert_eq!(kept, "other ssh-ed25519 BBB\n[nas.example.org]:22 x y\n");
    }

    #[test]
    fn finds_a_host_key_by_its_algorithm_and_key_text() {
        let text = format!("[nas]:2222 ssh-ed25519 {ED25519_KEY}\n");
        let key = format!("ssh-ed25519 {ED25519_KEY}");

        assert!(has_host_key(&text, "[nas]:2222", &key));
        assert!(!has_host_key(
            &text,
            "[nas]:2222",
            &format!("ssh-ed25519 {OTHER_KEY}")
        ));
    }
}
