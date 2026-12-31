use std::path::PathBuf;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum OpenRequest {
    /// Opens `folder` and selects `selection` in it, in the order they were asked for.
    Show {
        folder: PathBuf,
        selection: Vec<PathBuf>,
    },
    /// The item could not be used, so the user is told why.
    Failed {
        path: PathBuf,
        reason: FailureReason,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FailureReason {
    Missing,
    Unreadable,
}
