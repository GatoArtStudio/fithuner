//! Runs a throwaway sshd on loopback. Ignored by default: run with `cargo test -- --ignored`.
//! Needs `sshd` and `ssh-keygen` on the PATH. Every file it writes lives in a temporary folder.

use std::fs;
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use super::RusshRemoteSession;
use crate::domains::remote_connections::application::{RemoteSessionPort, ServerIdentityPort};
use crate::domains::remote_connections::domain::{
    AuthMethod, ConnectionDetails, ConnectionError, ConnectionProfile, RecordSource,
    RecordedServerKey, RemoteEntryKind, ServerIdentity, SessionAttempt,
};
use crate::domains::shared_kernel::location::ConnectionId;

const SERVER_START_TIMEOUT: Duration = Duration::from_secs(10);
const SERVER_POLL_INTERVAL: Duration = Duration::from_millis(100);
const TEST_HOST: &str = "127.0.0.1";
const TEST_USER_ENV: &str = "USER";

#[derive(Default)]
struct MemoryIdentities {
    keys: Mutex<Vec<RecordedServerKey>>,
}

impl ServerIdentityPort for MemoryIdentities {
    fn recorded_keys(
        &self,
        _host: &str,
        _port: u16,
    ) -> Result<Vec<RecordedServerKey>, ConnectionError> {
        Ok(self.keys.lock().unwrap().clone())
    }

    fn remember(
        &self,
        _host: &str,
        _port: u16,
        identity: &ServerIdentity,
    ) -> Result<(), ConnectionError> {
        self.keys.lock().unwrap().push(RecordedServerKey {
            algorithm: identity.algorithm().to_owned(),
            fingerprint: identity.fingerprint().to_owned(),
            source: RecordSource::Fithuner,
            revoked: false,
        });
        Ok(())
    }

    fn forget(&self, _host: &str, _port: u16) -> Result<(), ConnectionError> {
        self.keys.lock().unwrap().clear();
        Ok(())
    }
}

struct RunningServer {
    child: Child,
}

impl Drop for RunningServer {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

fn generate_key(path: &Path) {
    let status = Command::new("ssh-keygen")
        .args(["-q", "-t", "ed25519", "-N", "", "-f"])
        .arg(path)
        .status()
        .expect("ssh-keygen must be installed to run this test");
    assert!(status.success(), "ssh-keygen failed");
}

/// sshd refuses to start unless it is run by its absolute path, so the PATH entry is resolved here.
fn find_sshd() -> PathBuf {
    std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default())
        .map(|directory| directory.join("sshd"))
        .find(|candidate| candidate.is_file())
        .expect("sshd must be installed to run this test")
}

/// One login attempt, begun and ended the way the use case does it.
fn connect_once(
    sessions: &RusshRemoteSession,
    profile: &ConnectionProfile,
) -> Result<SessionAttempt, ConnectionError> {
    let token = sessions.begin_attempt(profile.id());
    let result = sessions.connect(&token, profile, None);
    sessions.end_attempt(&token);
    result
}

fn free_port() -> u16 {
    TcpListener::bind((TEST_HOST, 0))
        .and_then(|listener| listener.local_addr())
        .expect("a free loopback port")
        .port()
}

fn start_server(directory: &Path, port: u16) -> RunningServer {
    let host_key = directory.join("host_key");
    let client_key = directory.join("client_key");
    generate_key(&host_key);
    generate_key(&client_key);
    fs::copy(
        directory.join("client_key.pub"),
        directory.join("authorized_keys"),
    )
    .unwrap();

    let config = format!(
        "Port {port}\nListenAddress {TEST_HOST}\nHostKey {host}\nPidFile {pid}\nAuthorizedKeysFile {keys}\n\
         PasswordAuthentication no\nKbdInteractiveAuthentication no\nPubkeyAuthentication yes\n\
         UsePAM no\nStrictModes no\nSubsystem sftp internal-sftp\n",
        host = host_key.display(),
        pid = directory.join("sshd.pid").display(),
        keys = directory.join("authorized_keys").display(),
    );
    let config_path = directory.join("sshd_config");
    fs::write(&config_path, config).unwrap();

    let child = Command::new(find_sshd())
        .args(["-D", "-e", "-f"])
        .arg(&config_path)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .expect("sshd must be installed to run this test");
    let server = RunningServer { child };
    wait_until_listening(port);
    server
}

fn wait_until_listening(port: u16) {
    let deadline = Instant::now() + SERVER_START_TIMEOUT;
    while Instant::now() < deadline {
        if std::net::TcpStream::connect((TEST_HOST, port)).is_ok() {
            return;
        }
        thread::sleep(SERVER_POLL_INTERVAL);
    }
    panic!("the test sshd did not start listening");
}

fn profile(port: u16, user: &str, key: PathBuf, start_folder: &Path) -> ConnectionProfile {
    ConnectionProfile::new(
        ConnectionId::parse("test-server").unwrap(),
        ConnectionDetails {
            name: "Test server".to_owned(),
            host: TEST_HOST.to_owned(),
            port,
            username: user.to_owned(),
            start_folder: Some(start_folder.to_string_lossy().into_owned()),
            auth_method: AuthMethod::Key,
            private_key_path: Some(key),
        },
    )
    .unwrap()
}

#[test]
#[ignore]
fn lists_a_folder_over_sftp_after_the_server_is_trusted() {
    let user = std::env::var(TEST_USER_ENV).expect("USER must be set to log in to the test sshd");
    let directory = tempfile::tempdir().unwrap();
    let port = free_port();
    let _server = start_server(directory.path(), port);
    let listed = directory.path().join("listed");
    fs::create_dir(&listed).unwrap();
    fs::write(listed.join("visible.txt"), b"hello").unwrap();
    #[cfg(unix)]
    {
        fs::create_dir(listed.join("real")).unwrap();
        std::os::unix::fs::symlink(listed.join("real"), listed.join("link")).unwrap();
    }

    let identities = Arc::new(MemoryIdentities::default());
    let sessions = RusshRemoteSession::new(identities.clone()).unwrap();
    let profile = profile(port, &user, directory.path().join("client_key"), &listed);
    let id = profile.id().clone();

    let first = connect_once(&sessions, &profile).unwrap();
    assert!(matches!(first, SessionAttempt::UntrustedServer { .. }));
    assert!(!sessions.is_connected(&id));

    let identity = match first {
        SessionAttempt::UntrustedServer { identity, .. } => identity,
        _ => unreachable!("checked above"),
    };
    identities.remember(TEST_HOST, port, &identity).unwrap();

    let second = connect_once(&sessions, &profile).unwrap();
    assert!(matches!(second, SessionAttempt::Connected { .. }));
    assert!(sessions.is_connected(&id));

    let entries = sessions
        .read_directory(
            &id,
            &crate::domains::shared_kernel::location::RemotePath::parse(&listed.to_string_lossy())
                .unwrap(),
        )
        .unwrap();
    let visible = entries
        .iter()
        .find(|entry| entry.name == "visible.txt")
        .unwrap();
    assert_eq!(visible.size_in_bytes, 5);
    assert!(!visible.is_symlink);
    #[cfg(unix)]
    {
        assert_eq!(entries.len(), 3);
        let link = entries.iter().find(|entry| entry.name == "link").unwrap();
        assert!(link.is_symlink);
        assert_eq!(link.kind, RemoteEntryKind::Directory);
    }

    sessions.disconnect(&id);
    assert!(!sessions.is_connected(&id));
}

#[test]
#[ignore]
fn a_key_the_server_does_not_authorize_is_refused() {
    let user = std::env::var(TEST_USER_ENV).expect("USER must be set to log in to the test sshd");
    let directory = tempfile::tempdir().unwrap();
    let port = free_port();
    let _server = start_server(directory.path(), port);
    let other_key = directory.path().join("other_key");
    generate_key(&other_key);

    let identities = Arc::new(MemoryIdentities::default());
    let sessions = RusshRemoteSession::new(identities.clone()).unwrap();
    let profile = profile(port, &user, other_key, directory.path());
    let first = connect_once(&sessions, &profile).unwrap();
    let identity = match first {
        SessionAttempt::UntrustedServer { identity, .. } => identity,
        _ => panic!("the first contact must ask to trust the server"),
    };
    identities.remember(TEST_HOST, port, &identity).unwrap();

    let refused = connect_once(&sessions, &profile);

    assert!(matches!(
        refused,
        Err(ConnectionError::AuthenticationFailed(_))
    ));
    assert!(!sessions.is_connected(profile.id()));
}
