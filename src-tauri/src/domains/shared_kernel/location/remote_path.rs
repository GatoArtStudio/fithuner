use super::LocationError;

const ROOT: &str = "/";
const SEPARATOR: char = '/';

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct RemotePath(String);

impl RemotePath {
    /// Normalizes repeated and trailing separators and drops `.` components.
    /// A `..` component is rejected instead of being resolved.
    pub fn parse(raw: &str) -> Result<Self, LocationError> {
        if !raw.starts_with(SEPARATOR) {
            return Err(invalid_path("the path must start with /"));
        }
        if raw.contains('\0') {
            return Err(invalid_path("the path cannot contain NUL characters"));
        }

        let mut normalized = String::new();
        for component in raw.split(SEPARATOR) {
            match component {
                "" | "." => {}
                ".." => return Err(invalid_path("the path cannot contain ..")),
                _ => {
                    normalized.push(SEPARATOR);
                    normalized.push_str(component);
                }
            }
        }
        if normalized.is_empty() {
            normalized.push_str(ROOT);
        }
        Ok(Self(normalized))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }

    pub fn parent(&self) -> Option<Self> {
        if self.0 == ROOT {
            return None;
        }
        let last_separator = self.0.rfind(SEPARATOR)?;
        if last_separator == 0 {
            return Some(Self(ROOT.to_owned()));
        }
        Some(Self(self.0[..last_separator].to_owned()))
    }

    pub fn file_name(&self) -> Option<&str> {
        if self.0 == ROOT {
            return None;
        }
        self.0.rsplit(SEPARATOR).next()
    }

    /// Joins one entry name. Backslashes are ordinary characters on remote systems.
    pub fn join(&self, name: &str) -> Result<Self, LocationError> {
        if name.is_empty() || name == "." || name == ".." {
            return Err(invalid_name("the name cannot be empty, . or .."));
        }
        if name.contains(SEPARATOR) || name.contains('\0') {
            return Err(invalid_name("the name cannot contain / or NUL characters"));
        }
        let separator = if self.0 == ROOT { "" } else { "/" };
        Ok(Self(format!("{}{separator}{name}", self.0)))
    }

    /// Compares by components: `/ab` is not inside `/a`.
    pub fn starts_with(&self, base: &Self) -> bool {
        if base.0 == ROOT || self.0 == base.0 {
            return true;
        }
        self.0
            .strip_prefix(base.0.as_str())
            .is_some_and(|rest| rest.starts_with(SEPARATOR))
    }
}

fn invalid_path(reason: &str) -> LocationError {
    LocationError::InvalidRemotePath(reason.to_owned())
}

fn invalid_name(reason: &str) -> LocationError {
    LocationError::InvalidEntryName(reason.to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parsed(raw: &str) -> String {
        RemotePath::parse(raw).unwrap().as_str().to_owned()
    }

    #[test]
    fn normalizes_repeated_trailing_and_dot_separators() {
        assert_eq!(parsed("/"), "/");
        assert_eq!(parsed("//"), "/");
        assert_eq!(parsed("/a//b/"), "/a/b");
        assert_eq!(parsed("/a/./b/."), "/a/b");
    }

    #[test]
    fn rejects_dot_dot_instead_of_resolving_it() {
        for raw in ["/..", "/a/../b", "/a/b/..", "/./../a"] {
            assert!(
                matches!(
                    RemotePath::parse(raw),
                    Err(LocationError::InvalidRemotePath(_))
                ),
                "{raw:?} should be rejected"
            );
        }
    }

    #[test]
    fn rejects_relative_empty_and_nul_paths() {
        for raw in ["", "a/b", "home", "/a\0b"] {
            assert!(
                matches!(
                    RemotePath::parse(raw),
                    Err(LocationError::InvalidRemotePath(_))
                ),
                "{raw:?} should be rejected"
            );
        }
    }

    #[test]
    fn keeps_backslashes_and_percent_signs_as_plain_characters() {
        assert_eq!(parsed("/a\\b"), "/a\\b");
        assert_eq!(parsed("/a%20b"), "/a%20b");
    }

    #[test]
    fn parent_stops_at_the_root() {
        let deep = RemotePath::parse("/a/b").unwrap();

        assert_eq!(deep.parent().unwrap().as_str(), "/a");
        assert_eq!(deep.parent().unwrap().parent().unwrap().as_str(), "/");
        assert_eq!(RemotePath::parse("/").unwrap().parent(), None);
    }

    #[test]
    fn file_name_is_the_last_component() {
        assert_eq!(
            RemotePath::parse("/a/b.txt").unwrap().file_name(),
            Some("b.txt")
        );
        assert_eq!(RemotePath::parse("/a").unwrap().file_name(), Some("a"));
        assert_eq!(RemotePath::parse("/").unwrap().file_name(), None);
    }

    #[test]
    fn joins_one_name_below_the_path() {
        let root = RemotePath::parse("/").unwrap();
        let folder = RemotePath::parse("/a").unwrap();

        assert_eq!(root.join("b").unwrap().as_str(), "/b");
        assert_eq!(folder.join("b").unwrap().as_str(), "/a/b");
        assert_eq!(folder.join("b\\c").unwrap().as_str(), "/a/b\\c");
    }

    #[test]
    fn rejects_names_that_are_not_a_single_entry() {
        let folder = RemotePath::parse("/a").unwrap();

        for name in ["", ".", "..", "b/c", "/b", "b\0"] {
            assert!(
                matches!(folder.join(name), Err(LocationError::InvalidEntryName(_))),
                "{name:?} should be rejected"
            );
        }
    }

    #[test]
    fn starts_with_compares_components() {
        let folder = RemotePath::parse("/a").unwrap();

        assert!(RemotePath::parse("/a").unwrap().starts_with(&folder));
        assert!(RemotePath::parse("/a/b/c").unwrap().starts_with(&folder));
        assert!(!RemotePath::parse("/ab").unwrap().starts_with(&folder));
        assert!(!RemotePath::parse("/").unwrap().starts_with(&folder));
        assert!(
            RemotePath::parse("/ab")
                .unwrap()
                .starts_with(&RemotePath::parse("/").unwrap())
        );
    }
}
