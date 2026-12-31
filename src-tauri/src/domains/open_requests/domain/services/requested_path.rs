use std::path::{Path, PathBuf};

use crate::domains::open_requests::domain::RequestedPathError;

const FILE_SCHEME: &str = "file://";
const SCHEME_SEPARATOR: &str = "://";
const LOCALHOST: &str = "localhost";
const PERCENT: u8 = b'%';

/// Turns a text from another program into an absolute path. Relative paths are resolved against
/// `base_directory`, and `file://` URIs are decoded. Other schemes are refused.
pub fn parse_requested_path(
    text: &str,
    base_directory: &Path,
) -> Result<PathBuf, RequestedPathError> {
    if text.is_empty() {
        return Err(RequestedPathError::Empty);
    }
    if text.contains('\0') {
        return Err(RequestedPathError::ContainsNul);
    }
    if let Some(uri_rest) = strip_file_scheme(text) {
        return file_uri_path(uri_rest);
    }
    if text.contains(SCHEME_SEPARATOR) {
        return Err(RequestedPathError::UnsupportedScheme);
    }
    let path = Path::new(text);
    if path.is_absolute() {
        Ok(tidied(path))
    } else {
        Ok(tidied(&base_directory.join(path)))
    }
}

/// Drops `.` segments and trailing separators, so the path matches the one a listing reports.
fn tidied(path: &Path) -> PathBuf {
    path.components().collect()
}

fn strip_file_scheme(text: &str) -> Option<&str> {
    let scheme = text.get(..FILE_SCHEME.len())?;
    scheme
        .eq_ignore_ascii_case(FILE_SCHEME)
        .then(|| &text[FILE_SCHEME.len()..])
}

fn file_uri_path(uri_rest: &str) -> Result<PathBuf, RequestedPathError> {
    let Some(slash_index) = uri_rest.find('/') else {
        return Err(RequestedPathError::MissingUriPath);
    };
    let (host, encoded_path) = uri_rest.split_at(slash_index);
    if !host.is_empty() && !host.eq_ignore_ascii_case(LOCALHOST) {
        return Err(RequestedPathError::UnsupportedHost);
    }
    let decoded = percent_decode(encoded_path)?;
    if decoded.contains('\0') {
        return Err(RequestedPathError::ContainsNul);
    }
    let path = uri_path_to_path(&decoded);
    if path.is_absolute() {
        Ok(tidied(&path))
    } else {
        Err(RequestedPathError::MissingUriPath)
    }
}

fn percent_decode(encoded: &str) -> Result<String, RequestedPathError> {
    let bytes = encoded.as_bytes();
    let mut decoded = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] != PERCENT {
            decoded.push(bytes[index]);
            index += 1;
            continue;
        }
        let high = bytes.get(index + 1).and_then(|byte| hex_value(*byte));
        let low = bytes.get(index + 2).and_then(|byte| hex_value(*byte));
        match (high, low) {
            (Some(high), Some(low)) => decoded.push(high * 16 + low),
            _ => return Err(RequestedPathError::InvalidEncoding),
        }
        index += 3;
    }
    String::from_utf8(decoded).map_err(|_| RequestedPathError::InvalidEncoding)
}

fn hex_value(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}

#[cfg(windows)]
fn uri_path_to_path(decoded: &str) -> PathBuf {
    // Joining `C:` and `Users` would give `C:Users`, which is relative to the drive, so the text stays whole.
    PathBuf::from(decoded.strip_prefix('/').unwrap_or(decoded))
}

#[cfg(not(windows))]
fn uri_path_to_path(decoded: &str) -> PathBuf {
    PathBuf::from(decoded)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn base() -> PathBuf {
        PathBuf::from("base")
    }

    fn native(text: &str) -> PathBuf {
        text.split('/').collect()
    }

    #[test]
    fn relative_paths_are_resolved_against_the_caller_directory() {
        let path = parse_requested_path("notes.txt", &base()).unwrap();

        assert_eq!(path, base().join("notes.txt"));
    }

    #[test]
    fn current_folder_segments_are_dropped() {
        let path = parse_requested_path("./notes.txt", &base()).unwrap();

        assert_eq!(path, base().join("notes.txt"));
    }

    #[test]
    fn spaces_and_accents_are_kept_in_plain_paths() {
        let path = parse_requested_path("my café/a b", &base()).unwrap();

        assert_eq!(path, base().join(native("my café/a b")));
    }

    #[test]
    fn percent_signs_in_plain_paths_are_not_decoded() {
        let path = parse_requested_path("100%20done", &base()).unwrap();

        assert_eq!(path, base().join("100%20done"));
    }

    #[cfg(not(windows))]
    #[test]
    fn file_uris_are_decoded_with_an_empty_or_localhost_host() {
        assert_eq!(
            parse_requested_path("file:///home/user/a%20b%C3%A9", &base()),
            Ok(PathBuf::from("/home/user/a bé"))
        );
        assert_eq!(
            parse_requested_path("file://localhost/home/user", &base()),
            Ok(PathBuf::from("/home/user"))
        );
        assert_eq!(
            parse_requested_path("FILE:///tmp", &base()),
            Ok(PathBuf::from("/tmp"))
        );
    }

    #[cfg(windows)]
    #[test]
    fn file_uris_become_windows_paths() {
        assert_eq!(
            parse_requested_path("file:///C:/Users/a%20b", &base()),
            Ok(PathBuf::from("C:\\Users\\a b"))
        );
    }

    #[test]
    fn bad_escapes_and_invalid_utf8_are_refused() {
        assert_eq!(
            parse_requested_path("file:///tmp/a%zz", &base()),
            Err(RequestedPathError::InvalidEncoding)
        );
        assert_eq!(
            parse_requested_path("file:///tmp/a%2", &base()),
            Err(RequestedPathError::InvalidEncoding)
        );
        assert_eq!(
            parse_requested_path("file:///tmp/%FF", &base()),
            Err(RequestedPathError::InvalidEncoding)
        );
    }

    #[test]
    fn other_hosts_and_schemes_are_refused() {
        assert_eq!(
            parse_requested_path("file://nas/share", &base()),
            Err(RequestedPathError::UnsupportedHost)
        );
        assert_eq!(
            parse_requested_path("remote://nas/home", &base()),
            Err(RequestedPathError::UnsupportedScheme)
        );
        assert_eq!(
            parse_requested_path("https://example.com/a", &base()),
            Err(RequestedPathError::UnsupportedScheme)
        );
    }

    #[test]
    fn empty_text_and_nul_bytes_are_refused() {
        assert_eq!(
            parse_requested_path("", &base()),
            Err(RequestedPathError::Empty)
        );
        assert_eq!(
            parse_requested_path("a\0b", &base()),
            Err(RequestedPathError::ContainsNul)
        );
        assert_eq!(
            parse_requested_path("file:///tmp/%00", &base()),
            Err(RequestedPathError::ContainsNul)
        );
    }

    #[test]
    fn a_file_uri_without_a_path_is_refused() {
        assert_eq!(
            parse_requested_path("file://localhost", &base()),
            Err(RequestedPathError::MissingUriPath)
        );
    }

    #[cfg(windows)]
    #[test]
    fn windows_drive_paths_are_absolute_and_kept() {
        assert_eq!(
            parse_requested_path("C:\\Users\\me", &base()),
            Ok(PathBuf::from("C:\\Users\\me"))
        );
    }
}
