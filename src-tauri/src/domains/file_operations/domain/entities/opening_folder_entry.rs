use std::time::SystemTime;

/// One direct child of the folder that holds opened copies, as the disk describes it without following links.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OpeningFolderEntry {
    pub name: String,
    pub is_real_folder: bool,
    pub modified_at: SystemTime,
}
