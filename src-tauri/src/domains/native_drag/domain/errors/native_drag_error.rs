use std::fmt;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum NativeDragError {
    EmptySelection,
    RelativePath(String),
    TooManyEntries(usize),
    MissingEntries,
    Unavailable(String),
}

impl fmt::Display for NativeDragError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::EmptySelection => write!(formatter, "There is nothing to drag"),
            Self::RelativePath(path) => write!(formatter, "The path is not absolute: {path}"),
            Self::TooManyEntries(limit) => {
                write!(
                    formatter,
                    "Too many items to drag at once (the limit is {limit})"
                )
            }
            Self::MissingEntries => write!(formatter, "The items to drag no longer exist"),
            Self::Unavailable(reason) => {
                write!(
                    formatter,
                    "Dragging to other applications is unavailable: {reason}"
                )
            }
        }
    }
}

impl std::error::Error for NativeDragError {}
