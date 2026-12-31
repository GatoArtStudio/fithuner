use std::path::PathBuf;

/// What the disk says about a file that should be a copy made for opening.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CopyInspection {
    /// The path with every link resolved.
    pub canonical_path: PathBuf,
    /// False when the path itself is a link, a folder or a special file.
    pub is_regular_file: bool,
    /// True when the canonical file sits directly inside a canonical opening folder.
    pub is_directly_inside_opening_folder: bool,
    /// The first bytes of the file, at most `HEADER_PROBE_BYTES`.
    pub header: Vec<u8>,
}
