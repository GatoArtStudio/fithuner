use std::fmt;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TrashBinError {
    NotFound,
    // Only the trash listing adapter reports a collision, and macOS has none.
    #[cfg_attr(target_os = "macos", allow(dead_code))]
    AlreadyExists,
    // Only the freedesktop adapter maps I/O permission errors, so Windows and macOS never build it.
    #[cfg_attr(not(target_os = "linux"), allow(dead_code))]
    PermissionDenied,
    Unavailable,
    Unexpected(String),
}

impl fmt::Display for TrashBinError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::NotFound => formatter.write_str("The item is no longer in the trash"),
            Self::AlreadyExists => {
                formatter.write_str("An item with that name already exists in the original folder")
            }
            Self::PermissionDenied => {
                formatter.write_str("You do not have permission to change this item")
            }
            Self::Unavailable => {
                formatter.write_str("The system trash is not available on this system")
            }
            Self::Unexpected(detail) => write!(formatter, "The trash operation failed: {detail}"),
        }
    }
}
