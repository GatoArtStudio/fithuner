mod entities;
mod enums;
mod errors;
mod services;
mod value_objects;

pub use entities::{BatchOutcome, CopyInspection, EntryMove, OpeningFolderEntry};
pub use enums::NewEntryKind;
pub use errors::FileOperationError;
pub use services::{
    HEADER_PROBE_BYTES, UniqueNameGenerator, is_opening_folder_name, is_program_file, should_remove,
};
pub use value_objects::EntryName;
