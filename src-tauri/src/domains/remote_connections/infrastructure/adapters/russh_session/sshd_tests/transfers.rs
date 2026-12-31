use std::fs;
use std::io::Read;
use std::os::unix::fs::PermissionsExt;
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, UNIX_EPOCH};

use super::harness::logged_in;
use crate::domains::file_transfer::application::TransferFileSystemPort;
use crate::domains::file_transfer::domain::FileTransferError;
use crate::domains::file_transfer::infrastructure::RemoteTransferFileSystem;
use crate::domains::remote_connections::application::RemoteFilesPort;
use crate::domains::remote_connections::domain::{RemoteFileHead, RemoteNode, RemoteSessionError};
use crate::domains::shared_kernel::location::{ConnectionId, Location, RemotePath};

const MEGABYTE: usize = 1024 * 1024;

fn pattern(length: usize) -> Vec<u8> {
    (0..length).map(|index| (index % 251) as u8).collect()
}

fn remote_in(folder: &Path, name: &str) -> RemotePath {
    RemotePath::parse(&folder.join(name).to_string_lossy()).unwrap()
}

fn partial_files(folder: &Path) -> usize {
    fs::read_dir(folder)
        .unwrap()
        .filter_map(Result::ok)
        .filter(|entry| {
            entry
                .file_name()
                .to_string_lossy()
                .contains(".fithuner-part-")
        })
        .count()
}

#[test]
#[ignore]
fn uploads_and_downloads_keep_the_content_for_0_1_and_5_mb() {
    let directory = tempfile::tempdir().unwrap();
    let (_server, sessions, profile) = logged_in(directory.path());
    let files = sessions.files();

    for length in [0, 1, 5 * MEGABYTE] {
        let content = pattern(length);
        let remote = remote_in(directory.path(), &format!("sized-{length}.bin"));
        files
            .create_file(profile.id(), &remote, Some(0o644))
            .unwrap();

        files
            .upload(profile.id(), &remote, &mut content.as_slice(), &mut |_| {
                true
            })
            .unwrap();
        let mut downloaded = Vec::new();
        files
            .download(profile.id(), &remote, &mut |chunk| {
                downloaded.extend_from_slice(chunk);
                true
            })
            .unwrap();

        assert_eq!(downloaded, content, "download of {length} bytes");
        assert_eq!(
            fs::read(directory.path().join(format!("sized-{length}.bin"))).unwrap(),
            content,
            "file on the server after an upload of {length} bytes"
        );
    }
}

#[test]
#[ignore]
fn a_cancelled_upload_leaves_no_partial_file_and_keeps_the_target() {
    let directory = tempfile::tempdir().unwrap();
    let (_server, sessions, _profile) = logged_in(directory.path());
    let source = directory.path().join("source.bin");
    let target = directory.path().join("target.bin");
    fs::write(&source, pattern(3 * MEGABYTE)).unwrap();
    fs::write(&target, "old").unwrap();
    let transfers = RemoteTransferFileSystem::new(Arc::new(sessions.files()));

    let error = transfers
        .copy_file(
            &Location::from(source.clone()),
            &Location::parse(&format!("remote://test-server{}", target.display())).unwrap(),
            &mut |_| false,
        )
        .unwrap_err();

    assert_eq!(error, FileTransferError::Cancelled);
    assert_eq!(fs::read_to_string(&target).unwrap(), "old");
    assert_eq!(partial_files(directory.path()), 0);
}

#[test]
#[ignore]
fn a_server_that_dies_mid_upload_leaves_the_original_target_untouched() {
    let directory = tempfile::tempdir().unwrap();
    let (mut server, sessions, _profile) = logged_in(directory.path());
    let source = directory.path().join("source.bin");
    let target = directory.path().join("target.bin");
    fs::write(&source, pattern(5 * MEGABYTE)).unwrap();
    fs::write(&target, "original").unwrap();
    let transfers = RemoteTransferFileSystem::new(Arc::new(sessions.files()));
    let mut sent: u64 = 0;

    let error = transfers
        .copy_file(
            &Location::from(source.clone()),
            &Location::parse(&format!("remote://test-server{}", target.display())).unwrap(),
            &mut |bytes| {
                sent += bytes;
                if sent >= MEGABYTE as u64 {
                    server.kill();
                }
                true
            },
        )
        .unwrap_err();

    assert_eq!(error, FileTransferError::NotConnected);
    assert_eq!(fs::read_to_string(&target).unwrap(), "original");
}

#[test]
#[ignore]
fn replacing_a_file_on_the_server_puts_the_new_content_in_place() {
    let directory = tempfile::tempdir().unwrap();
    let (_server, sessions, _profile) = logged_in(directory.path());
    let source = directory.path().join("source.txt");
    let target = directory.path().join("target.txt");
    fs::write(&source, "new").unwrap();
    fs::write(&target, "old").unwrap();
    let transfers = RemoteTransferFileSystem::new(Arc::new(sessions.files()));

    transfers
        .copy_file(
            &Location::from(source.clone()),
            &Location::parse(&format!("remote://test-server{}", target.display())).unwrap(),
            &mut |_| true,
        )
        .unwrap();

    assert_eq!(fs::read_to_string(&target).unwrap(), "new");
    assert_eq!(partial_files(directory.path()), 0);
}

fn server_location(path: &Path) -> Location {
    Location::parse(&format!("remote://test-server{}", path.display())).unwrap()
}

/// The files of a server that does not offer the one-step rename. A replace on it takes the backup path.
struct WithoutPosixRename(Arc<dyn RemoteFilesPort>);

impl RemoteFilesPort for WithoutPosixRename {
    fn node_info(
        &self,
        id: &ConnectionId,
        path: &RemotePath,
    ) -> Result<RemoteNode, RemoteSessionError> {
        self.0.node_info(id, path)
    }

    fn list_names(
        &self,
        id: &ConnectionId,
        folder: &RemotePath,
    ) -> Result<Vec<String>, RemoteSessionError> {
        self.0.list_names(id, folder)
    }

    fn canonicalize(
        &self,
        id: &ConnectionId,
        path: &RemotePath,
    ) -> Result<RemotePath, RemoteSessionError> {
        self.0.canonicalize(id, path)
    }

    fn create_directory(
        &self,
        id: &ConnectionId,
        path: &RemotePath,
    ) -> Result<(), RemoteSessionError> {
        self.0.create_directory(id, path)
    }

    fn create_file(
        &self,
        id: &ConnectionId,
        path: &RemotePath,
        permissions: Option<u32>,
    ) -> Result<(), RemoteSessionError> {
        self.0.create_file(id, path, permissions)
    }

    fn set_attributes(
        &self,
        id: &ConnectionId,
        path: &RemotePath,
        permissions: Option<u32>,
        modified_at_seconds: Option<u32>,
    ) -> Result<(), RemoteSessionError> {
        self.0
            .set_attributes(id, path, permissions, modified_at_seconds)
    }

    fn rename_if_absent(
        &self,
        id: &ConnectionId,
        from: &RemotePath,
        to: &RemotePath,
    ) -> Result<(), RemoteSessionError> {
        self.0.rename_if_absent(id, from, to)
    }

    fn has_posix_rename(&self, _id: &ConnectionId) -> bool {
        false
    }

    fn posix_rename(
        &self,
        id: &ConnectionId,
        from: &RemotePath,
        to: &RemotePath,
    ) -> Result<(), RemoteSessionError> {
        self.0.posix_rename(id, from, to)
    }

    fn remove_file(&self, id: &ConnectionId, path: &RemotePath) -> Result<(), RemoteSessionError> {
        self.0.remove_file(id, path)
    }

    fn remove_directory(
        &self,
        id: &ConnectionId,
        path: &RemotePath,
    ) -> Result<(), RemoteSessionError> {
        self.0.remove_directory(id, path)
    }

    fn read_link(
        &self,
        id: &ConnectionId,
        path: &RemotePath,
    ) -> Result<String, RemoteSessionError> {
        self.0.read_link(id, path)
    }

    fn create_link(
        &self,
        id: &ConnectionId,
        target: &str,
        link: &RemotePath,
    ) -> Result<(), RemoteSessionError> {
        self.0.create_link(id, target, link)
    }

    fn read_head(
        &self,
        id: &ConnectionId,
        path: &RemotePath,
        limit_bytes: u64,
    ) -> Result<RemoteFileHead, RemoteSessionError> {
        self.0.read_head(id, path, limit_bytes)
    }

    fn download(
        &self,
        id: &ConnectionId,
        path: &RemotePath,
        on_chunk: &mut dyn FnMut(&[u8]) -> bool,
    ) -> Result<(), RemoteSessionError> {
        self.0.download(id, path, on_chunk)
    }

    fn upload(
        &self,
        id: &ConnectionId,
        path: &RemotePath,
        source: &mut dyn Read,
        on_chunk: &mut dyn FnMut(u64) -> bool,
    ) -> Result<(), RemoteSessionError> {
        self.0.upload(id, path, source, on_chunk)
    }
}

#[test]
#[ignore]
fn a_read_only_file_is_uploaded_and_stays_read_only() {
    let directory = tempfile::tempdir().unwrap();
    let (_server, sessions, _profile) = logged_in(directory.path());
    let source = directory.path().join("source.obj");
    let target = directory.path().join("target.obj");
    fs::write(&source, pattern(4096)).unwrap();
    fs::set_permissions(&source, fs::Permissions::from_mode(0o444)).unwrap();
    let transfers = RemoteTransferFileSystem::new(Arc::new(sessions.files()));

    transfers
        .copy_file(
            &Location::from(source),
            &server_location(&target),
            &mut |_| true,
        )
        .unwrap();

    assert_eq!(fs::read(&target).unwrap(), pattern(4096));
    assert_eq!(
        fs::metadata(&target).unwrap().permissions().mode() & 0o777,
        0o444
    );
}

#[test]
#[ignore]
fn an_executable_keeps_its_mode_and_a_setuid_bit_is_never_copied() {
    let directory = tempfile::tempdir().unwrap();
    let (_server, sessions, _profile) = logged_in(directory.path());
    let source = directory.path().join("source.sh");
    let target = directory.path().join("target.sh");
    fs::write(&source, "#!/bin/sh\n").unwrap();
    fs::set_permissions(&source, fs::Permissions::from_mode(0o4755)).unwrap();
    let transfers = RemoteTransferFileSystem::new(Arc::new(sessions.files()));

    transfers
        .copy_file(
            &Location::from(source),
            &server_location(&target),
            &mut |_| true,
        )
        .unwrap();

    assert_eq!(
        fs::metadata(&target).unwrap().permissions().mode() & 0o7777,
        0o755
    );
}

#[test]
#[ignore]
fn an_upload_keeps_the_modified_time_of_its_source() {
    let directory = tempfile::tempdir().unwrap();
    let (_server, sessions, _profile) = logged_in(directory.path());
    let source = directory.path().join("source.txt");
    let target = directory.path().join("target.txt");
    fs::write(&source, "dated").unwrap();
    let dated = UNIX_EPOCH + Duration::from_secs(1_700_000_000);
    fs::File::options()
        .write(true)
        .open(&source)
        .unwrap()
        .set_modified(dated)
        .unwrap();
    let transfers = RemoteTransferFileSystem::new(Arc::new(sessions.files()));

    transfers
        .copy_file(
            &Location::from(source),
            &server_location(&target),
            &mut |_| true,
        )
        .unwrap();

    let kept = fs::metadata(&target).unwrap().modified().unwrap();
    assert_eq!(
        kept.duration_since(UNIX_EPOCH).unwrap().as_secs(),
        1_700_000_000
    );
}

#[test]
#[ignore]
fn creating_a_folder_that_exists_is_accepted_and_a_file_in_the_way_is_refused() {
    let directory = tempfile::tempdir().unwrap();
    let (_server, sessions, _profile) = logged_in(directory.path());
    let folder = directory.path().join("merged");
    let file = directory.path().join("in-the-way");
    fs::create_dir(&folder).unwrap();
    fs::write(&file, "file").unwrap();
    let transfers = RemoteTransferFileSystem::new(Arc::new(sessions.files()));

    transfers
        .create_directory(&server_location(&folder))
        .unwrap();

    assert!(transfers.create_directory(&server_location(&file)).is_err());
}

#[test]
#[ignore]
fn a_replace_without_posix_rename_leaves_only_the_new_file() {
    let directory = tempfile::tempdir().unwrap();
    let (_server, sessions, _profile) = logged_in(directory.path());
    let source = directory.path().join("source.txt");
    let target = directory.path().join("target.txt");
    fs::write(&source, "new").unwrap();
    fs::write(&target, "old").unwrap();
    let plain: Arc<dyn RemoteFilesPort> = Arc::new(WithoutPosixRename(Arc::new(sessions.files())));
    let transfers = RemoteTransferFileSystem::new(plain);

    transfers
        .copy_file(
            &Location::from(source),
            &server_location(&target),
            &mut |_| true,
        )
        .unwrap();

    assert_eq!(fs::read_to_string(&target).unwrap(), "new");
    let leftovers = fs::read_dir(directory.path())
        .unwrap()
        .filter_map(Result::ok)
        .filter(|entry| entry.file_name().to_string_lossy().contains(".fithuner-"))
        .count();
    assert_eq!(leftovers, 0);
}

#[test]
#[ignore]
fn uploading_a_file_onto_itself_through_a_server_on_this_computer_is_refused() {
    let directory = tempfile::tempdir().unwrap();
    let (_server, sessions, _profile) = logged_in(directory.path());
    let source = directory.path().join("same.txt");
    fs::write(&source, "keep").unwrap();
    let transfers = RemoteTransferFileSystem::new(Arc::new(sessions.files()));

    let result = transfers.copy_file(
        &Location::from(source.clone()),
        &server_location(&source),
        &mut |_| true,
    );

    assert_eq!(result, Err(FileTransferError::SameFolder));
    assert_eq!(fs::read_to_string(&source).unwrap(), "keep");
    assert_eq!(partial_files(directory.path()), 0);
}
