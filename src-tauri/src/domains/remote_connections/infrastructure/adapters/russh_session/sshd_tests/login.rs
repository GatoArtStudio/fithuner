use std::fs;
use std::sync::Arc;

use super::super::RusshRemoteSession;
use super::harness::{
    MemoryIdentities, TEST_HOST, TEST_USER_ENV, connect_once, free_port, generate_key, profile,
    start_server,
};
use crate::domains::remote_connections::application::{RemoteSessionPort, ServerIdentityPort};
use crate::domains::remote_connections::domain::{
    ConnectionError, RemoteEntryKind, SessionAttempt,
};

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
