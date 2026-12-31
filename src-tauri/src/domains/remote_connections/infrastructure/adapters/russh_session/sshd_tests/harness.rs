//! Starts a throwaway sshd on loopback and logs in to it. Shared by the ignored sshd tests.

use std::fs;
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use super::super::RusshRemoteSession;
use crate::domains::remote_connections::application::{RemoteSessionPort, ServerIdentityPort};
use crate::domains::remote_connections::domain::{
    AuthMethod, ConnectionDetails, ConnectionError, ConnectionProfile, RecordSource,
    RecordedServerKey, ServerIdentity, SessionAttempt,
};
use crate::domains::shared_kernel::location::ConnectionId;

const SERVER_START_TIMEOUT: Duration = Duration::from_secs(10);
const SERVER_POLL_INTERVAL: Duration = Duration::from_millis(100);
pub(super) const TEST_HOST: &str = "127.0.0.1";
pub(super) const TEST_USER_ENV: &str = "USER";

#[derive(Default)]
pub(super) struct MemoryIdentities {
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

pub(super) struct RunningServer {
    child: Child,
}

impl RunningServer {
    /// Stops the server and every session it forked, as a crash of the machine would. The sessions are
    /// children of the server process, so the whole tree is found and killed at once.
    pub(super) fn kill(&mut self) {
        let mut pids = process_tree(self.child.id());
        pids.push(self.child.id());
        let _ = Command::new("kill")
            .arg("-KILL")
            .args(pids.iter().map(u32::to_string))
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
        let _ = self.child.wait();
    }
}

/// The processes below `root`, found with `ps`, which exists on Linux and macOS alike.
fn process_tree(root: u32) -> Vec<u32> {
    let listing = Command::new("ps")
        .args(["-A", "-o", "pid=,ppid="])
        .output()
        .map(|output| String::from_utf8_lossy(&output.stdout).into_owned())
        .unwrap_or_default();
    let pairs: Vec<(u32, u32)> = listing
        .lines()
        .filter_map(|line| {
            let mut fields = line.split_whitespace().map(str::parse::<u32>);
            match (fields.next(), fields.next()) {
                (Some(Ok(pid)), Some(Ok(parent))) => Some((pid, parent)),
                _ => None,
            }
        })
        .collect();
    let mut found = Vec::new();
    let mut frontier = vec![root];
    while let Some(parent) = frontier.pop() {
        for (pid, _) in pairs.iter().filter(|(_, ppid)| *ppid == parent) {
            found.push(*pid);
            frontier.push(*pid);
        }
    }
    found
}

impl Drop for RunningServer {
    fn drop(&mut self) {
        self.kill();
    }
}

pub(super) fn generate_key(path: &Path) {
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
pub(super) fn connect_once(
    sessions: &RusshRemoteSession,
    profile: &ConnectionProfile,
) -> Result<SessionAttempt, ConnectionError> {
    let token = sessions.begin_attempt(profile.id());
    let result = sessions.connect(&token, profile, None);
    sessions.end_attempt(&token);
    result
}

/// A free port that no other test of this run has taken. The system can hand out the same port twice
/// before the first server listens on it, and a test would then talk to the server of another one.
pub(super) fn free_port() -> u16 {
    static TAKEN_PORTS: Mutex<Vec<u16>> = Mutex::new(Vec::new());
    loop {
        let port = TcpListener::bind((TEST_HOST, 0))
            .and_then(|listener| listener.local_addr())
            .expect("a free loopback port")
            .port();
        let mut taken = TAKEN_PORTS.lock().unwrap();
        if !taken.contains(&port) {
            taken.push(port);
            return port;
        }
    }
}

pub(super) fn start_server(directory: &Path, port: u16) -> RunningServer {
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

pub(super) fn profile(
    port: u16,
    user: &str,
    key: PathBuf,
    start_folder: &Path,
) -> ConnectionProfile {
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

/// Logs in to a fresh server whose root is `directory`. The session is trusted and ready for file work.
pub(super) fn logged_in(
    directory: &Path,
) -> (RunningServer, RusshRemoteSession, ConnectionProfile) {
    let user = std::env::var(TEST_USER_ENV).expect("USER must be set to log in to the test sshd");
    let port = free_port();
    let server = start_server(directory, port);
    let identities = Arc::new(MemoryIdentities::default());
    let sessions = RusshRemoteSession::new(identities.clone()).unwrap();
    let profile = profile(port, &user, directory.join("client_key"), directory);
    let first = connect_once(&sessions, &profile).unwrap();
    let identity = match first {
        SessionAttempt::UntrustedServer { identity, .. } => identity,
        _ => panic!("the first contact must ask to trust the server"),
    };
    identities.remember(TEST_HOST, port, &identity).unwrap();
    let second = connect_once(&sessions, &profile).unwrap();
    assert!(matches!(second, SessionAttempt::Connected { .. }));
    (server, sessions, profile)
}
