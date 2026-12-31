use std::ffi::OsString;
use std::fs;
use std::os::unix::ffi::OsStringExt;
use std::os::unix::fs::symlink;
use std::path::Path;
use std::sync::Arc;

use super::harness::logged_in;
use crate::domains::remote_connections::application::{RemoteFilesPort, remove_remote_tree};
use crate::domains::remote_connections::domain::RemoteSessionError;
use crate::domains::shared_kernel::location::RemotePath;

fn remote_in(folder: &Path, name: &str) -> RemotePath {
    RemotePath::parse(&folder.join(name).to_string_lossy()).unwrap()
}

fn remote_folder(folder: &Path) -> RemotePath {
    RemotePath::parse(&folder.to_string_lossy()).unwrap()
}

#[test]
#[ignore]
fn deleting_a_folder_removes_a_link_without_touching_what_it_points_to() {
    let directory = tempfile::tempdir().unwrap();
    let (_server, sessions, profile) = logged_in(directory.path());
    let outside = directory.path().join("outside");
    let tree = directory.path().join("tree");
    fs::create_dir(&outside).unwrap();
    fs::write(outside.join("keep.txt"), "keep").unwrap();
    fs::create_dir_all(tree.join("inner")).unwrap();
    symlink(&outside, tree.join("inner").join("link")).unwrap();
    fs::write(tree.join("top.txt"), "top").unwrap();
    let files = sessions.files();

    remove_remote_tree(&files, profile.id(), &remote_in(directory.path(), "tree")).unwrap();

    assert!(!tree.exists());
    assert_eq!(
        fs::read_to_string(outside.join("keep.txt")).unwrap(),
        "keep"
    );
}

#[test]
#[ignore]
fn a_link_copied_inside_the_server_points_to_the_same_target() {
    let directory = tempfile::tempdir().unwrap();
    let (_server, sessions, profile) = logged_in(directory.path());
    let target = directory.path().join("real.txt");
    let link = directory.path().join("link.txt");
    let copied = directory.path().join("copied-link.txt");
    fs::write(&target, "real").unwrap();
    symlink(&target, &link).unwrap();
    let files = sessions.files();
    let link_text = files
        .read_link(profile.id(), &remote_in(directory.path(), "link.txt"))
        .unwrap();

    files
        .create_link(
            profile.id(),
            &link_text,
            &remote_in(directory.path(), "copied-link.txt"),
        )
        .unwrap();

    assert_eq!(fs::read_link(&copied).unwrap(), target);
}

#[test]
#[ignore]
fn renaming_onto_an_existing_name_is_refused_and_both_names_stay() {
    let directory = tempfile::tempdir().unwrap();
    let (_server, sessions, profile) = logged_in(directory.path());
    fs::write(directory.path().join("a.txt"), "a").unwrap();
    fs::write(directory.path().join("b.txt"), "b").unwrap();
    let files = sessions.files();

    let error = files
        .rename_if_absent(
            profile.id(),
            &remote_in(directory.path(), "a.txt"),
            &remote_in(directory.path(), "b.txt"),
        )
        .unwrap_err();

    assert_eq!(error, RemoteSessionError::AlreadyExists);
    assert_eq!(
        fs::read_to_string(directory.path().join("b.txt")).unwrap(),
        "b"
    );
    assert!(directory.path().join("a.txt").exists());
}

#[test]
#[ignore]
fn a_name_the_server_lists_that_is_not_text_fails_the_listing() {
    let directory = tempfile::tempdir().unwrap();
    let (_server, sessions, profile) = logged_in(directory.path());
    let mut raw_name = b"caf".to_vec();
    raw_name.push(0xe9);
    fs::write(directory.path().join(OsString::from_vec(raw_name)), "x").unwrap();
    let files: Arc<dyn RemoteFilesPort> = Arc::new(sessions.files());

    let error = files
        .list_names(profile.id(), &remote_folder(directory.path()))
        .unwrap_err();

    assert_eq!(error, RemoteSessionError::UnrepresentableName);
}
