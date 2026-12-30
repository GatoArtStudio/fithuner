/// Accepts a name sent by a server only when it is one plain entry of a folder: valid UTF-8,
/// not `.` or `..`, and without `/` or NUL. Anything else is skipped, never converted lossily.
pub fn entry_name_from_bytes(raw: &[u8]) -> Option<&str> {
    if raw.is_empty()
        || raw == b"."
        || raw == b".."
        || raw.iter().any(|byte| matches!(byte, b'/' | 0))
    {
        return None;
    }
    std::str::from_utf8(raw).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_plain_utf8_names_including_hidden_ones() {
        assert_eq!(entry_name_from_bytes(b"notes.txt"), Some("notes.txt"));
        assert_eq!(entry_name_from_bytes(b".config"), Some(".config"));
        assert_eq!(entry_name_from_bytes("café".as_bytes()), Some("café"));
        assert_eq!(entry_name_from_bytes(b"back\\slash"), Some("back\\slash"));
    }

    #[test]
    fn rejects_dot_names_separators_and_nul() {
        for raw in [&b""[..], b".", b"..", b"a/b", b"a\0b", b"/"] {
            assert_eq!(
                entry_name_from_bytes(raw),
                None,
                "{raw:?} should be skipped"
            );
        }
    }

    #[test]
    fn rejects_names_that_are_not_valid_utf8() {
        assert_eq!(entry_name_from_bytes(b"caf\xe9.txt"), None);
    }
}
