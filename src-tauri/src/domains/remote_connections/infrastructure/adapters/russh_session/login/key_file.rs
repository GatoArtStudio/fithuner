use std::fs::File;
use std::io::Read;
use std::path::Path;

use russh::keys::{Error as KeyError, PrivateKey, decode_secret_key};

pub const MAX_KEY_FILE_BYTES: u64 = 1024 * 1024;

pub struct LoadedKey {
    pub key: PrivateKey,
    /// True when the file was encrypted and the passphrase was needed to open it.
    pub was_encrypted: bool,
}

pub enum KeyFileError {
    Unreadable,
    PassphraseRequired,
    PassphraseRejected,
}

/// Reads a private key file of at most 1 MB. The file is opened without a passphrase first, so a key
/// that is not encrypted never asks for one, and a passphrase is needed only when the file is encrypted.
pub fn load_key(path: &Path, passphrase: Option<&str>) -> Result<LoadedKey, KeyFileError> {
    let content = read_limited(path)?;
    match decode_secret_key(&content, None) {
        Ok(key) => Ok(LoadedKey {
            key,
            was_encrypted: false,
        }),
        Err(KeyError::KeyIsEncrypted) => {
            let Some(passphrase) = passphrase else {
                return Err(KeyFileError::PassphraseRequired);
            };
            decode_secret_key(&content, Some(passphrase))
                .map(|key| LoadedKey {
                    key,
                    was_encrypted: true,
                })
                .map_err(|error| classify(&error, true))
        }
        Err(error) => Err(classify(&error, passphrase.is_some())),
    }
}

fn read_limited(path: &Path) -> Result<String, KeyFileError> {
    let file = File::open(path).map_err(|_| KeyFileError::Unreadable)?;
    let mut content = String::new();
    file.take(MAX_KEY_FILE_BYTES + 1)
        .read_to_string(&mut content)
        .map_err(|_| KeyFileError::Unreadable)?;
    if content.len() as u64 > MAX_KEY_FILE_BYTES {
        return Err(KeyFileError::Unreadable);
    }
    Ok(content)
}

fn classify(error: &KeyError, passphrase_given: bool) -> KeyFileError {
    match error {
        KeyError::KeyIsEncrypted => KeyFileError::PassphraseRejected,
        KeyError::SshKey(russh::keys::ssh_key::Error::Crypto) if passphrase_given => {
            KeyFileError::PassphraseRejected
        }
        _ => KeyFileError::Unreadable,
    }
}

#[cfg(test)]
mod tests {
    use std::process::{Command, Stdio};

    use super::*;

    fn generate(path: &Path, passphrase: &str) {
        let status = Command::new("ssh-keygen")
            .args(["-q", "-t", "ed25519", "-N", passphrase, "-f"])
            .arg(path)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .expect("ssh-keygen must be installed to run this test");
        assert!(status.success());
    }

    #[test]
    fn an_encrypted_key_asks_for_its_passphrase_and_is_marked_as_encrypted() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("encrypted");
        generate(&path, "correct horse");

        assert!(matches!(
            load_key(&path, None),
            Err(KeyFileError::PassphraseRequired)
        ));
        assert!(matches!(
            load_key(&path, Some("wrong")),
            Err(KeyFileError::PassphraseRejected)
        ));
        let loaded = load_key(&path, Some("correct horse")).ok().unwrap();
        assert!(loaded.was_encrypted);
    }

    #[test]
    fn an_unencrypted_key_loads_without_a_passphrase_and_is_not_marked_as_encrypted() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("plain");
        generate(&path, "");

        let loaded = load_key(&path, None).ok().unwrap();
        let typed = load_key(&path, Some("unused")).ok().unwrap();

        assert!(!loaded.was_encrypted);
        assert!(!typed.was_encrypted);
    }
}
