use crate::domains::file_transfer::domain::FileTransferError;

const WINDOWS_FORBIDDEN_CHARACTERS: &[char] = &['\\', '/', ':', '*', '?', '"', '<', '>', '|'];
const WINDOWS_RESERVED_NAMES: &[&str] = &[
    "CON", "PRN", "AUX", "NUL", "CONIN$", "CONOUT$", "COM1", "COM2", "COM3", "COM4", "COM5",
    "COM6", "COM7", "COM8", "COM9", "COM¹", "COM²", "COM³", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5",
    "LPT6", "LPT7", "LPT8", "LPT9", "LPT¹", "LPT²", "LPT³",
];
const WINDOWS_NAME_SPACE: char = ' ';
const LAST_CONTROL_CHARACTER: char = '\u{1f}';
const DELETE_CHARACTER: char = '\u{7f}';

/// The systems that decide which names a file can have on a computer's disk.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LocalPlatform {
    Windows,
    Other,
}

impl LocalPlatform {
    pub fn current() -> Self {
        if cfg!(windows) {
            Self::Windows
        } else {
            Self::Other
        }
    }
}

/// Accepts a name that came from a server or another computer only when it is one plain entry on this
/// disk. Names are checked for the platform given, so every rule is testable on every system.
pub fn check_local_entry_name(
    name: &str,
    platform: LocalPlatform,
) -> Result<(), FileTransferError> {
    let reason = name_problem(name, platform);
    match reason {
        None => Ok(()),
        Some(reason) => Err(FileTransferError::InvalidDestination(format!(
            "{name:?} cannot be a name on this computer: {reason}"
        ))),
    }
}

fn name_problem(name: &str, platform: LocalPlatform) -> Option<&'static str> {
    if name.is_empty() || name == "." || name == ".." {
        return Some("the name is empty or refers to a folder");
    }
    if name.contains('/') || name.contains('\0') {
        return Some("the name contains a separator or NUL");
    }
    if platform == LocalPlatform::Other {
        return None;
    }
    if name.chars().any(|character| {
        WINDOWS_FORBIDDEN_CHARACTERS.contains(&character)
            || character <= LAST_CONTROL_CHARACTER
            || character == DELETE_CHARACTER
    }) {
        return Some("the name contains a character Windows does not allow");
    }
    if name.ends_with('.') || name.ends_with(' ') {
        return Some("Windows does not allow a name that ends with a dot or a space");
    }
    let stem = name
        .split('.')
        .next()
        .unwrap_or_default()
        .trim_matches(WINDOWS_NAME_SPACE);
    if WINDOWS_RESERVED_NAMES
        .iter()
        .any(|reserved| stem.eq_ignore_ascii_case(reserved))
    {
        return Some("the name is reserved by Windows");
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    fn accepted(name: &str, platform: LocalPlatform) -> bool {
        check_local_entry_name(name, platform).is_ok()
    }

    #[test]
    fn plain_names_are_accepted_everywhere() {
        for platform in [LocalPlatform::Windows, LocalPlatform::Other] {
            assert!(accepted("notes.txt", platform));
            assert!(accepted(".config", platform));
            assert!(accepted("café", platform));
        }
    }

    #[test]
    fn dot_names_and_separators_are_refused_everywhere() {
        for platform in [LocalPlatform::Windows, LocalPlatform::Other] {
            for name in ["", ".", "..", "a/b", "a\0b"] {
                assert!(!accepted(name, platform), "{name:?} should be refused");
            }
        }
    }

    #[test]
    fn windows_refuses_its_forbidden_characters() {
        for name in [
            "a\\b", "a:b", "a*b", "a?b", "a\"b", "a<b", "a>b", "a|b", "a\u{1}b", "a\u{7f}b",
        ] {
            assert!(
                !accepted(name, LocalPlatform::Windows),
                "{name:?} should be refused"
            );
        }
    }

    #[test]
    fn windows_refuses_trailing_dots_and_spaces() {
        assert!(!accepted("name.", LocalPlatform::Windows));
        assert!(!accepted("name ", LocalPlatform::Windows));
        assert!(accepted("name.", LocalPlatform::Other));
    }

    #[test]
    fn windows_refuses_reserved_names_with_or_without_an_extension() {
        for name in ["CON", "nul", "com1", "LPT9.txt", "Aux.tar.gz"] {
            assert!(
                !accepted(name, LocalPlatform::Windows),
                "{name:?} should be refused"
            );
        }
        assert!(accepted("CONSOLE.txt", LocalPlatform::Windows));
        assert!(accepted("COM10", LocalPlatform::Windows));
        assert!(accepted("CON", LocalPlatform::Other));
    }

    #[test]
    fn windows_refuses_the_console_devices_and_the_superscript_ports() {
        for name in ["CONIN$", "conout$.log", "COM¹", "lpt³.txt", "COM²", "LPT¹"] {
            assert!(
                !accepted(name, LocalPlatform::Windows),
                "{name:?} should be refused"
            );
        }
    }

    #[test]
    fn windows_ignores_spaces_before_the_first_dot_of_a_reserved_name() {
        assert!(!accepted("CON .txt", LocalPlatform::Windows));
        assert!(!accepted("nul  .tar.gz", LocalPlatform::Windows));
        assert!(accepted("CON .txt", LocalPlatform::Other));
    }
}
