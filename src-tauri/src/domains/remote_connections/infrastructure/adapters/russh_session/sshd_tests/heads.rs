use std::fs;
use std::path::Path;

use super::harness::logged_in;
use crate::domains::remote_connections::application::RemoteFilesPort;
use crate::domains::remote_connections::domain::RemoteSessionError;
use crate::domains::shared_kernel::location::RemotePath;

const MEGABYTE: usize = 1024 * 1024;

fn pattern(length: usize) -> Vec<u8> {
    (0..length).map(|index| (index % 251) as u8).collect()
}

fn remote_in(folder: &Path, name: &str) -> RemotePath {
    RemotePath::parse(&folder.join(name).to_string_lossy()).unwrap()
}

#[test]
#[ignore]
fn read_head_returns_a_whole_file_that_is_smaller_than_the_limit() {
    let directory = tempfile::tempdir().unwrap();
    let (_server, sessions, profile) = logged_in(directory.path());
    let content = pattern(1000);
    fs::write(directory.path().join("small.bin"), &content).unwrap();

    let head = sessions
        .files()
        .read_head(
            profile.id(),
            &remote_in(directory.path(), "small.bin"),
            4096,
        )
        .unwrap();

    assert_eq!(head.bytes, content);
    assert!(head.reached_end);
    assert_eq!(head.announced_size_in_bytes, 1000);
}

#[test]
#[ignore]
fn read_head_of_a_file_that_is_exactly_the_limit_does_not_claim_the_end() {
    let directory = tempfile::tempdir().unwrap();
    let (_server, sessions, profile) = logged_in(directory.path());
    let content = pattern(5000);
    fs::write(directory.path().join("exact.bin"), &content).unwrap();

    let head = sessions
        .files()
        .read_head(
            profile.id(),
            &remote_in(directory.path(), "exact.bin"),
            5000,
        )
        .unwrap();

    assert_eq!(head.bytes, content);
    assert!(!head.reached_end);
}

#[test]
#[ignore]
fn read_head_stops_at_the_limit_of_a_file_that_is_larger() {
    let directory = tempfile::tempdir().unwrap();
    let (_server, sessions, profile) = logged_in(directory.path());
    let content = pattern(3 * MEGABYTE);
    fs::write(directory.path().join("large.bin"), &content).unwrap();
    let limit = 100_000;

    let head = sessions
        .files()
        .read_head(
            profile.id(),
            &remote_in(directory.path(), "large.bin"),
            limit,
        )
        .unwrap();

    assert_eq!(head.bytes, content[..limit as usize]);
    assert!(!head.reached_end);
    assert_eq!(head.announced_size_in_bytes, (3 * MEGABYTE) as u64);
}

#[test]
#[ignore]
fn read_head_with_a_zero_limit_reads_nothing_and_reports_the_size() {
    let directory = tempfile::tempdir().unwrap();
    let (_server, sessions, profile) = logged_in(directory.path());
    fs::write(directory.path().join("zero.bin"), pattern(10)).unwrap();

    let head = sessions
        .files()
        .read_head(profile.id(), &remote_in(directory.path(), "zero.bin"), 0)
        .unwrap();

    assert!(head.bytes.is_empty());
    assert!(!head.reached_end);
    assert_eq!(head.announced_size_in_bytes, 10);
}

#[test]
#[ignore]
fn read_head_of_a_folder_is_refused_as_not_a_file() {
    let directory = tempfile::tempdir().unwrap();
    let (_server, sessions, profile) = logged_in(directory.path());
    fs::create_dir(directory.path().join("folder")).unwrap();

    let error = sessions
        .files()
        .read_head(profile.id(), &remote_in(directory.path(), "folder"), 10)
        .unwrap_err();

    assert_eq!(error, RemoteSessionError::NotAFile);
}
