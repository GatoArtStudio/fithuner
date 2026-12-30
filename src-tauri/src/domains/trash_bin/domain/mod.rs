mod entities;
mod enums;
mod errors;

pub use entities::{TrashFailure, TrashOutcome, TrashedEntry};
pub use enums::TrashedEntryKind;
pub use errors::TrashBinError;
