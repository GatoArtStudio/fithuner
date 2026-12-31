use std::path::Path;

use crate::domains::remote_connections::domain::ConnectionError;

const PUBLIC_KEY_EXTENSION: &str = "pub";
const PUBLIC_KEY_MESSAGE: &str =
    "This is a public key. Choose the private key, which has the same name without .pub";
const NOT_TEXT_MESSAGE: &str = "The file name is not valid text, so the key path cannot be saved";

/// Turns the file the user picked into the private key path a profile stores. A public key is
/// replaced by the private key next to it, and only when that file exists.
pub fn private_key_path_for(
    picked: &Path,
    is_file: impl Fn(&Path) -> bool,
) -> Result<String, ConnectionError> {
    let is_public_key = picked
        .extension()
        .is_some_and(|extension| extension == PUBLIC_KEY_EXTENSION);
    let private_key = if is_public_key {
        let private_key = picked.with_extension("");
        if !is_file(&private_key) {
            return Err(ConnectionError::KeyUnreadable(
                PUBLIC_KEY_MESSAGE.to_owned(),
            ));
        }
        private_key
    } else {
        picked.to_path_buf()
    };
    private_key
        .to_str()
        .map(str::to_owned)
        .ok_or_else(|| ConnectionError::KeyUnreadable(NOT_TEXT_MESSAGE.to_owned()))
}

#[cfg(test)]
mod tests {
    use std::path::{Path, PathBuf};

    use super::*;

    fn no_files(_: &Path) -> bool {
        false
    }

    #[test]
    fn keeps_a_private_key_path_as_it_is() {
        let picked = PathBuf::from("/home/ana/.ssh/id_ed25519");

        assert_eq!(
            private_key_path_for(&picked, no_files),
            Ok("/home/ana/.ssh/id_ed25519".to_owned())
        );
    }

    #[test]
    fn uses_the_private_key_next_to_a_chosen_public_key() {
        let picked = PathBuf::from("/home/ana/.ssh/id_ed25519.pub");
        let is_file = |path: &Path| path == Path::new("/home/ana/.ssh/id_ed25519");

        assert_eq!(
            private_key_path_for(&picked, is_file),
            Ok("/home/ana/.ssh/id_ed25519".to_owned())
        );
    }

    #[test]
    fn rejects_a_public_key_whose_private_key_is_missing() {
        let picked = PathBuf::from("/home/ana/.ssh/id_ed25519.pub");

        assert!(matches!(
            private_key_path_for(&picked, no_files),
            Err(ConnectionError::KeyUnreadable(message)) if message.contains("public key")
        ));
    }

    #[cfg(unix)]
    #[test]
    fn rejects_a_path_that_is_not_valid_text() {
        use std::ffi::OsStr;
        use std::os::unix::ffi::OsStrExt;

        let picked = Path::new(OsStr::from_bytes(b"/home/ana/key-\xff"));

        assert!(matches!(
            private_key_path_for(picked, no_files),
            Err(ConnectionError::KeyUnreadable(message)) if message.contains("not valid text")
        ));
    }
}
