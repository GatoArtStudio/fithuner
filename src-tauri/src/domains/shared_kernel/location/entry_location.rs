use std::ffi::OsStr;
use std::fmt;
use std::path::{Path, PathBuf};

use super::{ConnectionId, LocationError, RemotePath};

const REMOTE_PREFIX: &str = "remote://";

/// Where an entry lives. A remote path is never turned into a `PathBuf`.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub enum Location {
    Local(PathBuf),
    Remote {
        connection_id: ConnectionId,
        path: RemotePath,
    },
}

impl Location {
    /// Text that starts with exactly `remote://` is a remote location; anything else is a local path.
    pub fn parse(text: &str) -> Result<Self, LocationError> {
        let Some(remote_text) = text.strip_prefix(REMOTE_PREFIX) else {
            return Ok(Self::Local(PathBuf::from(text)));
        };
        let path_start = remote_text.find('/').unwrap_or(remote_text.len());
        let connection_id = ConnectionId::parse(&remote_text[..path_start])?;
        let path = RemotePath::parse(&remote_text[path_start..])?;
        Ok(Self::Remote {
            connection_id,
            path,
        })
    }

    pub fn as_local(&self) -> Option<&Path> {
        match self {
            Self::Local(path) => Some(path),
            Self::Remote { .. } => None,
        }
    }

    pub fn parent(&self) -> Option<Self> {
        match self {
            Self::Local(path) => path
                .parent()
                .map(|parent| Self::Local(parent.to_path_buf())),
            Self::Remote {
                connection_id,
                path,
            } => path.parent().map(|parent| Self::Remote {
                connection_id: connection_id.clone(),
                path: parent,
            }),
        }
    }

    pub fn file_name(&self) -> Option<&OsStr> {
        match self {
            Self::Local(path) => path.file_name(),
            Self::Remote { path, .. } => path.file_name().map(OsStr::new),
        }
    }

    /// Joins one entry name. Local names keep their exact bytes; remote names must be text.
    pub fn join(&self, name: impl AsRef<OsStr>) -> Result<Self, LocationError> {
        let name = name.as_ref();
        match self {
            Self::Local(path) => {
                validate_local_name(name)?;
                Ok(Self::Local(path.join(name)))
            }
            Self::Remote {
                connection_id,
                path,
            } => {
                let text = name.to_str().ok_or_else(|| {
                    LocationError::InvalidEntryName("the name is not valid text".to_owned())
                })?;
                Ok(Self::Remote {
                    connection_id: connection_id.clone(),
                    path: path.join(text)?,
                })
            }
        }
    }

    /// True when both are on this computer, or both on the same connection.
    pub fn is_on_same_system_as(&self, other: &Self) -> bool {
        match (self, other) {
            (Self::Local(_), Self::Local(_)) => true,
            (
                Self::Remote { connection_id, .. },
                Self::Remote {
                    connection_id: other_id,
                    ..
                },
            ) => connection_id == other_id,
            _ => false,
        }
    }

    pub fn starts_with(&self, base: &Self) -> bool {
        match (self, base) {
            (Self::Local(path), Self::Local(base_path)) => path.starts_with(base_path),
            (
                Self::Remote {
                    connection_id,
                    path,
                },
                Self::Remote {
                    connection_id: base_connection_id,
                    path: base_path,
                },
            ) => connection_id == base_connection_id && path.starts_with(base_path),
            _ => false,
        }
    }
}

fn validate_local_name(name: &OsStr) -> Result<(), LocationError> {
    let bytes = name.as_encoded_bytes();
    if bytes.is_empty() || matches!(bytes, b"." | b"..") {
        return Err(LocationError::InvalidEntryName(
            "the name cannot be empty, . or ..".to_owned(),
        ));
    }
    let separators: &[u8] = if cfg!(windows) { b"/\\" } else { b"/" };
    if bytes
        .iter()
        .any(|byte| *byte == 0 || separators.contains(byte))
    {
        return Err(LocationError::InvalidEntryName(
            "the name cannot contain a path separator or NUL".to_owned(),
        ));
    }
    Ok(())
}

impl From<PathBuf> for Location {
    fn from(path: PathBuf) -> Self {
        Self::Local(path)
    }
}

impl fmt::Display for Location {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Local(path) => write!(formatter, "{}", path.display()),
            Self::Remote {
                connection_id,
                path,
            } => write!(
                formatter,
                "{REMOTE_PREFIX}{}{}",
                connection_id.as_str(),
                path.as_str()
            ),
        }
    }
}

#[cfg(test)]
mod tests {
    #[cfg(unix)]
    use std::os::unix::ffi::OsStrExt;

    use super::*;

    fn local(relative: &str) -> Location {
        Location::from(PathBuf::from("base").join(relative))
    }

    fn remote(text: &str) -> Location {
        Location::parse(text).unwrap()
    }

    #[test]
    fn text_without_the_remote_prefix_is_a_local_path_unchanged() {
        let text = PathBuf::from("base")
            .join("notes.txt")
            .to_string_lossy()
            .into_owned();

        assert_eq!(
            Location::parse(&text).unwrap(),
            Location::from(PathBuf::from(&text))
        );
        assert_eq!(Location::parse("").unwrap(), Location::from(PathBuf::new()));
    }

    #[test]
    fn the_prefix_must_be_exact_and_lowercase() {
        for text in [
            "REMOTE://nas/data",
            "remote:/nas/data",
            "remote:nas/data",
            " remote://nas/data",
        ] {
            assert_eq!(
                Location::parse(text).unwrap(),
                Location::from(PathBuf::from(text)),
                "{text:?} should stay local"
            );
        }
    }

    #[test]
    fn parses_the_connection_and_the_path() {
        assert_eq!(
            remote("remote://nas-1/home/user"),
            Location::Remote {
                connection_id: ConnectionId::parse("nas-1").unwrap(),
                path: RemotePath::parse("/home/user").unwrap(),
            }
        );
    }

    #[test]
    fn a_remote_root_has_a_slash_path() {
        assert_eq!(remote("remote://nas/").to_string(), "remote://nas/");
    }

    #[test]
    fn remote_paths_are_normalized_and_never_percent_decoded() {
        assert_eq!(
            remote("remote://nas//a//b/").to_string(),
            "remote://nas/a/b"
        );
        assert_eq!(
            remote("remote://nas/a%20b").to_string(),
            "remote://nas/a%20b"
        );
        assert_eq!(remote("remote://nas/a\\b").to_string(), "remote://nas/a\\b");
    }

    #[test]
    fn rejects_malformed_remote_text() {
        let invalid = [
            "remote://",
            "remote:///home",
            "remote://bad id/home",
            "remote://nas",
            "remote://nas/a/../b",
            "remote://nas/a\0",
        ];
        for text in invalid {
            assert!(
                Location::parse(text).is_err(),
                "{text:?} should be rejected"
            );
        }
    }

    #[test]
    fn remote_text_is_never_a_local_path() {
        assert_eq!(remote("remote://nas/home").as_local(), None);
        assert_eq!(
            local("a").as_local(),
            Some(Path::new("base").join("a").as_path())
        );
    }

    #[test]
    fn display_gives_back_the_parsed_text() {
        for text in [
            "remote://nas/",
            "remote://nas/home/user/file.txt",
            "remote://my_box-2/x",
        ] {
            assert_eq!(remote(text).to_string(), text);
        }
        let local_text = PathBuf::from("base")
            .join("a b.txt")
            .to_string_lossy()
            .into_owned();
        assert_eq!(
            Location::parse(&local_text).unwrap().to_string(),
            local_text
        );
    }

    #[test]
    fn parent_of_local_and_remote_paths() {
        assert_eq!(local("a/b").parent(), Some(local("a")));
        assert_eq!(
            remote("remote://nas/a/b").parent(),
            Some(remote("remote://nas/a"))
        );
        assert_eq!(
            remote("remote://nas/a").parent(),
            Some(remote("remote://nas/"))
        );
        assert_eq!(remote("remote://nas/").parent(), None);
    }

    #[test]
    fn file_name_of_local_and_remote_paths() {
        assert_eq!(local("a/b.txt").file_name(), Some(OsStr::new("b.txt")));
        assert_eq!(
            remote("remote://nas/a/b.txt").file_name(),
            Some(OsStr::new("b.txt"))
        );
        assert_eq!(remote("remote://nas/").file_name(), None);
    }

    #[test]
    fn joins_one_name_to_a_local_folder() {
        assert_eq!(
            local("a").join("b.txt").unwrap(),
            Location::from(PathBuf::from("base").join("a").join("b.txt"))
        );
    }

    #[test]
    fn rejects_names_that_are_not_a_single_entry_locally() {
        for name in ["", ".", "..", "a/b", "a\0b"] {
            assert!(
                matches!(
                    local("a").join(name),
                    Err(LocationError::InvalidEntryName(_))
                ),
                "{name:?} should be rejected"
            );
        }
    }

    #[test]
    fn joins_one_name_to_a_remote_folder() {
        assert_eq!(
            remote("remote://nas/a").join("b").unwrap(),
            remote("remote://nas/a/b")
        );
        assert_eq!(
            remote("remote://nas/").join("b").unwrap(),
            remote("remote://nas/b")
        );
        assert_eq!(
            remote("remote://nas/a").join("b\\c").unwrap().to_string(),
            "remote://nas/a/b\\c"
        );
    }

    #[test]
    fn rejects_names_that_are_not_a_single_entry_remotely() {
        let folder = remote("remote://nas/a");

        for name in ["", ".", "..", "b/c", "b\0"] {
            assert!(
                matches!(folder.join(name), Err(LocationError::InvalidEntryName(_))),
                "{name:?} should be rejected"
            );
        }
    }

    #[test]
    fn a_local_path_is_inside_its_ancestors_by_component() {
        let folder = local("photos");

        assert!(local("photos/2024").starts_with(&folder));
        assert!(folder.starts_with(&folder));
        assert!(!local("photos-backup").starts_with(&folder));
    }

    #[test]
    fn a_remote_path_is_inside_its_ancestors_by_component() {
        let folder = remote("remote://nas/a");

        assert!(remote("remote://nas/a/b").starts_with(&folder));
        assert!(!remote("remote://nas/ab").starts_with(&folder));
    }

    #[test]
    fn different_connections_and_kinds_are_never_inside_each_other() {
        assert!(!remote("remote://other/a/b").starts_with(&remote("remote://nas/a")));
        assert!(!remote("remote://nas/a").starts_with(&local("a")));
        assert!(!local("a").starts_with(&remote("remote://nas/a")));
    }

    #[cfg(unix)]
    #[test]
    fn local_names_keep_their_exact_bytes() {
        let name = OsStr::from_bytes(b"caf\xe9.txt");
        let joined = local("a").join(name).unwrap();

        assert_eq!(joined.as_local().unwrap().file_name(), Some(name));
    }

    #[cfg(unix)]
    #[test]
    fn remote_names_must_be_text() {
        let name = OsStr::from_bytes(b"caf\xe9.txt");

        assert!(matches!(
            remote("remote://nas/a").join(name),
            Err(LocationError::InvalidEntryName(_))
        ));
    }
}
