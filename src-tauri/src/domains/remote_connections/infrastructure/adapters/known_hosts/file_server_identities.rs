use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};

use russh::keys::PublicKey;
use russh::keys::known_hosts::known_host_keys_path;

use super::known_hosts_lines::{
    add_hashed_keys, has_host_key, host_pattern, plain_recorded_keys, without_host,
};
use crate::domains::remote_connections::application::ServerIdentityPort;
use crate::domains::remote_connections::domain::{
    ConnectionError, RecordSource, RecordedServerKey, ServerIdentity,
};
use crate::domains::remote_connections::infrastructure::adapters::write_private_file;

const READ_FAILED_MESSAGE: &str =
    "A known hosts file could not be read, so the server cannot be checked";
const PARSE_FAILED_MESSAGE: &str = "A known hosts file has a line for this server that cannot be read, so the server cannot be checked";
const SAVE_FAILED_MESSAGE: &str = "The Fithuner known hosts file could not be saved";
const LOOKUP_FILE_NAME: &str = "known_hosts.lookup";

/// Keeps the server keys of Fithuner's own file and reads the user's system file without writing to it.
/// Changes to Fithuner's file and hashed name lookups are serialized, so two commands cannot disturb each other.
pub struct FileServerIdentities {
    fithuner_file: PathBuf,
    system_file: Option<PathBuf>,
    lookup_file: PathBuf,
    file_lock: Mutex<()>,
}

impl FileServerIdentities {
    pub fn new(fithuner_file: PathBuf, system_file: Option<PathBuf>) -> Self {
        let lookup_file = fithuner_file.with_file_name(LOOKUP_FILE_NAME);
        Self {
            fithuner_file,
            system_file,
            lookup_file,
            file_lock: Mutex::new(()),
        }
    }

    fn lock_files(&self) -> MutexGuard<'_, ()> {
        self.file_lock
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }
}

impl ServerIdentityPort for FileServerIdentities {
    fn recorded_keys(
        &self,
        host: &str,
        port: u16,
    ) -> Result<Vec<RecordedServerKey>, ConnectionError> {
        let mut keys =
            self.read_recorded_keys(&self.fithuner_file, host, port, RecordSource::Fithuner)?;
        if let Some(system_file) = &self.system_file {
            keys.extend(self.read_recorded_keys(system_file, host, port, RecordSource::System)?);
        }
        Ok(keys)
    }

    fn remember(
        &self,
        host: &str,
        port: u16,
        identity: &ServerIdentity,
    ) -> Result<(), ConnectionError> {
        let _guard = self.lock_files();
        let pattern = host_pattern(host, port);
        let mut text = read_text_or_empty(&self.fithuner_file)?;
        if has_host_key(&text, &pattern, identity.public_key()) {
            return Ok(());
        }
        if !text.is_empty() && !text.ends_with('\n') {
            text.push('\n');
        }
        text.push_str(&format!("{pattern} {}\n", identity.public_key()));
        write_private_file(&self.fithuner_file, text.as_bytes())
            .map_err(|_| ConnectionError::Storage(SAVE_FAILED_MESSAGE.to_owned()))
    }

    fn forget(&self, host: &str, port: u16) -> Result<(), ConnectionError> {
        let _guard = self.lock_files();
        let text = read_text_or_empty(&self.fithuner_file)?;
        let (kept, removed) = without_host(&text, &host_pattern(host, port));
        if !removed {
            return Ok(());
        }
        write_private_file(&self.fithuner_file, kept.as_bytes())
            .map_err(|_| ConnectionError::Storage(SAVE_FAILED_MESSAGE.to_owned()))
    }
}

impl FileServerIdentities {
    /// A missing file has no keys. A file that exists but cannot be read is an error, never "no keys".
    /// Lines of other hosts are read leniently: only the lines that name this host can make the read fail.
    fn read_recorded_keys(
        &self,
        path: &Path,
        host: &str,
        port: u16,
        source: RecordSource,
    ) -> Result<Vec<RecordedServerKey>, ConnectionError> {
        let Some(bytes) = read_bytes_or_empty(path)? else {
            return Ok(Vec::new());
        };
        let text = String::from_utf8_lossy(&bytes);
        let pattern = host_pattern(host, port);
        let mut keys = plain_recorded_keys(&text, &pattern, source)
            .map_err(|_| ConnectionError::Unexpected(PARSE_FAILED_MESSAGE.to_owned()))?;
        let matches = self.hashed_matches(path, host, port, &bytes)?;
        add_hashed_keys(&mut keys, matches, source);
        Ok(keys)
    }

    /// russh reads the file line by line and stops at invalid UTF-8, so a file that has any is read
    /// from a lossy copy kept in Fithuner's folder. The host is looked up in lower case, as OpenSSH hashes it.
    fn hashed_matches(
        &self,
        path: &Path,
        host: &str,
        port: u16,
        bytes: &[u8],
    ) -> Result<Vec<PublicKey>, ConnectionError> {
        // russh reads a missing file as "no keys", so two lookups must never share the copy.
        let _guard = self.lock_files();
        let lookup_path = if std::str::from_utf8(bytes).is_ok() {
            path.to_path_buf()
        } else {
            write_private_file(&self.lookup_file, String::from_utf8_lossy(bytes).as_bytes())
                .map_err(|_| ConnectionError::Unexpected(READ_FAILED_MESSAGE.to_owned()))?;
            self.lookup_file.clone()
        };
        let result = known_host_keys_path(&host.to_ascii_lowercase(), port, &lookup_path);
        if lookup_path == self.lookup_file
            && let Err(error) = fs::remove_file(&self.lookup_file)
        {
            log::warn!("The known hosts lookup copy could not be removed: {error}");
        }
        result
            .map(|matches| matches.into_iter().map(|(_, key)| key).collect())
            .map_err(|_| ConnectionError::Unexpected(PARSE_FAILED_MESSAGE.to_owned()))
    }
}

fn read_text_or_empty(path: &Path) -> Result<String, ConnectionError> {
    match read_bytes_or_empty(path)? {
        Some(bytes) => String::from_utf8(bytes)
            .map_err(|_| ConnectionError::Unexpected(READ_FAILED_MESSAGE.to_owned())),
        None => Ok(String::new()),
    }
}

fn read_bytes_or_empty(path: &Path) -> Result<Option<Vec<u8>>, ConnectionError> {
    match fs::read(path) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(_) => Err(ConnectionError::Unexpected(READ_FAILED_MESSAGE.to_owned())),
    }
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;
    use crate::domains::remote_connections::domain::{IdentityCheck, evaluate_identity};

    const OTHER_KEY: &str = "AAAAC3NzaC1lZDI1NTE5AAAAIA6rWI3G1sz07DnfFlrouTcysQlj2P+jpNSOEWD9OJ3X";
    const ED25519_KEY: &str =
        "AAAAC3NzaC1lZDI1NTE5AAAAIJdD7y3aLq454yWBdwLWbieU1ebz9/cu7/QEXn9OIeZJ";
    const SYSTEM_LINE: &str = "other.example.org ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIA6rWI3G1sz07DnfFlrouTcysQlj2P+jpNSOEWD9OJ3X";

    fn identity(port: u16) -> ServerIdentity {
        ServerIdentity::new(
            "nas.example.org".to_owned(),
            port,
            "ssh-ed25519".to_owned(),
            "SHA256:unused-by-the-store".to_owned(),
            format!("ssh-ed25519 {ED25519_KEY}"),
        )
    }

    fn store_in(
        directory: &tempfile::TempDir,
        system_text: Option<&str>,
    ) -> (FileServerIdentities, PathBuf) {
        let system_file = directory.path().join("system_known_hosts");
        if let Some(text) = system_text {
            fs::write(&system_file, text).unwrap();
        }
        let fithuner_file = directory.path().join("fithuner").join("known_hosts");
        (
            FileServerIdentities::new(fithuner_file, Some(system_file.clone())),
            system_file,
        )
    }

    #[test]
    fn missing_files_record_no_keys() {
        let directory = tempfile::tempdir().unwrap();
        let (store, _) = store_in(&directory, None);

        assert!(
            store
                .recorded_keys("nas.example.org", 2222)
                .unwrap()
                .is_empty()
        );
    }

    #[test]
    fn a_system_file_that_cannot_be_read_is_an_error_not_an_empty_list() {
        let directory = tempfile::tempdir().unwrap();
        let (store, system_file) = store_in(&directory, None);
        fs::create_dir(&system_file).unwrap();

        assert!(matches!(
            store.recorded_keys("nas.example.org", 2222),
            Err(ConnectionError::Unexpected(_))
        ));
    }

    #[test]
    fn a_malformed_system_line_is_an_error_not_a_host_known_by_default() {
        let directory = tempfile::tempdir().unwrap();
        let (store, _) = store_in(&directory, Some("nas.example.org ssh-ed25519 not-a-key\n"));

        assert!(matches!(
            store.recorded_keys("nas.example.org", 22),
            Err(ConnectionError::Unexpected(_))
        ));
    }

    #[test]
    fn remembered_keys_are_known_and_the_system_file_is_never_written() {
        let directory = tempfile::tempdir().unwrap();
        let (store, system_file) = store_in(&directory, Some(&format!("{SYSTEM_LINE}\n")));
        let system_before = fs::read(&system_file).unwrap();

        store
            .remember("nas.example.org", 2222, &identity(2222))
            .unwrap();
        let recorded = store.recorded_keys("nas.example.org", 2222).unwrap();

        assert_eq!(recorded.len(), 1);
        assert_eq!(recorded[0].source, RecordSource::Fithuner);
        assert_eq!(
            evaluate_identity(&recorded[0].fingerprint, &recorded),
            IdentityCheck::Known
        );
        assert_eq!(fs::read(&system_file).unwrap(), system_before);
    }

    #[test]
    fn remembering_the_same_key_twice_writes_one_line() {
        let directory = tempfile::tempdir().unwrap();
        let (store, _) = store_in(&directory, None);

        store
            .remember("nas.example.org", 2222, &identity(2222))
            .unwrap();
        store
            .remember("nas.example.org", 2222, &identity(2222))
            .unwrap();

        let text =
            fs::read_to_string(directory.path().join("fithuner").join("known_hosts")).unwrap();
        assert_eq!(text.lines().count(), 1);
    }

    #[test]
    fn forgetting_removes_only_that_host_and_port_from_the_fithuner_file() {
        let directory = tempfile::tempdir().unwrap();
        let (store, system_file) = store_in(&directory, Some(&format!("{SYSTEM_LINE}\n")));
        let system_before = fs::read(&system_file).unwrap();
        store
            .remember("nas.example.org", 2222, &identity(2222))
            .unwrap();
        store
            .remember("nas.example.org", 22, &identity(22))
            .unwrap();

        store.forget("nas.example.org", 2222).unwrap();

        let recorded = store.recorded_keys("nas.example.org", 2222).unwrap();
        assert!(
            recorded
                .iter()
                .all(|key| key.source == RecordSource::System)
        );
        assert_eq!(store.recorded_keys("nas.example.org", 22).unwrap().len(), 1);
        assert_eq!(fs::read(&system_file).unwrap(), system_before);
    }

    #[test]
    fn a_port_other_than_22_is_a_different_host_entry() {
        let directory = tempfile::tempdir().unwrap();
        let (store, _) = store_in(&directory, None);

        store
            .remember("nas.example.org", 2222, &identity(2222))
            .unwrap();

        assert!(
            store
                .recorded_keys("nas.example.org", 22)
                .unwrap()
                .is_empty()
        );
    }

    fn fingerprint_of(public_key: &str) -> String {
        russh::keys::parse_public_key_base64(public_key)
            .unwrap()
            .fingerprint(russh::keys::HashAlg::Sha256)
            .to_string()
    }

    /// Writes the text and lets ssh-keygen hash the host names, as OpenSSH does for HashKnownHosts.
    fn hashed_system_file(directory: &tempfile::TempDir, text: &str) -> PathBuf {
        let path = directory.path().join("hashed_known_hosts");
        fs::write(&path, text).unwrap();
        let status = std::process::Command::new("ssh-keygen")
            .arg("-H")
            .arg("-f")
            .arg(&path)
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .status()
            .expect("ssh-keygen must be installed to run this test");
        assert!(status.success());
        path
    }

    fn store_with_system_file(
        directory: &tempfile::TempDir,
        system_file: PathBuf,
    ) -> FileServerIdentities {
        FileServerIdentities::new(
            directory.path().join("fithuner").join("known_hosts"),
            Some(system_file),
        )
    }

    #[test]
    fn a_hashed_entry_after_comment_lines_is_found_with_its_key() {
        let directory = tempfile::tempdir().unwrap();
        let hashed = hashed_system_file(
            &directory,
            &format!("nas.example.org ssh-ed25519 {ED25519_KEY}\n"),
        );
        let text = format!(
            "# first comment\n# second comment\n{}",
            fs::read_to_string(&hashed).unwrap()
        );
        fs::write(&hashed, text).unwrap();
        let store = store_with_system_file(&directory, hashed);

        let recorded = store.recorded_keys("nas.example.org", 22).unwrap();

        assert_eq!(recorded.len(), 1);
        assert_eq!(
            evaluate_identity(&fingerprint_of(ED25519_KEY), &recorded),
            IdentityCheck::Known
        );
    }

    #[test]
    fn a_different_key_for_a_hashed_host_is_a_changed_server() {
        let directory = tempfile::tempdir().unwrap();
        let hashed = hashed_system_file(
            &directory,
            &format!("# note\nnas.example.org ssh-ed25519 {ED25519_KEY}\n"),
        );
        let store = store_with_system_file(&directory, hashed);

        let recorded = store.recorded_keys("nas.example.org", 22).unwrap();

        assert_eq!(
            evaluate_identity(&fingerprint_of(OTHER_KEY), &recorded),
            IdentityCheck::Changed {
                recorded_in: RecordSource::System
            }
        );
    }

    #[test]
    fn the_host_is_looked_up_in_lower_case_for_hashed_names() {
        let directory = tempfile::tempdir().unwrap();
        let hashed = hashed_system_file(
            &directory,
            &format!("nas.example.org ssh-ed25519 {ED25519_KEY}\n"),
        );
        let store = store_with_system_file(&directory, hashed);

        let recorded = store.recorded_keys("NAS.Example.org", 22).unwrap();

        assert_eq!(recorded.len(), 1);
    }

    #[test]
    fn an_unreadable_line_of_another_host_does_not_block_this_host() {
        let directory = tempfile::tempdir().unwrap();
        let text = format!(
            "other.example.org ssh-dss AAAAB3NzaC1kc3MAAAA\nnas.example.org ssh-ed25519 {ED25519_KEY}\n"
        );
        let store = store_with_system_file(&directory, directory.path().join("system_known_hosts"));
        fs::write(directory.path().join("system_known_hosts"), text).unwrap();

        let recorded = store.recorded_keys("nas.example.org", 22).unwrap();

        assert_eq!(recorded.len(), 1);
    }

    #[test]
    fn an_unreadable_line_of_this_host_is_an_error() {
        let directory = tempfile::tempdir().unwrap();
        let system_file = directory.path().join("system_known_hosts");
        fs::write(
            &system_file,
            "nas.example.org ssh-dss AAAAB3NzaC1kc3MAAAA\n",
        )
        .unwrap();
        let store = store_with_system_file(&directory, system_file);

        assert!(matches!(
            store.recorded_keys("nas.example.org", 22),
            Err(ConnectionError::Unexpected(_))
        ));
    }

    #[test]
    fn invalid_utf8_in_a_comment_does_not_block_the_host_and_leaves_no_copy() {
        let directory = tempfile::tempdir().unwrap();
        let hashed = hashed_system_file(
            &directory,
            &format!("nas.example.org ssh-ed25519 {ED25519_KEY}\n"),
        );
        let mut bytes = b"# caf\xE9 comment\n".to_vec();
        bytes.extend(fs::read(&hashed).unwrap());
        fs::write(&hashed, bytes).unwrap();
        let store = store_with_system_file(&directory, hashed);

        let recorded = store.recorded_keys("nas.example.org", 22).unwrap();

        assert_eq!(recorded.len(), 1);
        assert!(
            !directory
                .path()
                .join("fithuner")
                .join("known_hosts.lookup")
                .exists()
        );
    }

    #[test]
    fn lookups_at_the_same_time_never_miss_a_recorded_key() {
        const THREADS: usize = 8;
        const LOOKUPS_PER_THREAD: usize = 50;
        let directory = tempfile::tempdir().unwrap();
        let hashed = hashed_system_file(
            &directory,
            &format!("nas.example.org ssh-ed25519 {ED25519_KEY}\n"),
        );
        let mut bytes = b"# caf\xE9 comment\n".to_vec();
        bytes.extend(fs::read(&hashed).unwrap());
        fs::write(&hashed, bytes).unwrap();
        let store = store_with_system_file(&directory, hashed);

        std::thread::scope(|scope| {
            for _ in 0..THREADS {
                scope.spawn(|| {
                    for _ in 0..LOOKUPS_PER_THREAD {
                        let recorded = store.recorded_keys("nas.example.org", 22).unwrap();
                        assert_eq!(recorded.len(), 1);
                    }
                });
            }
        });
    }
}
