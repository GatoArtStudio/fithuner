use super::file_system::local_copy::random_suffix;
use crate::domains::file_transfer::application::TransferFileSystemPort;
use crate::domains::file_transfer::domain::FileTransferError;
use crate::domains::shared_kernel::location::Location;

const SAME_FOLDER_MARKER: &str = ".fithuner-same-folder-";

/// True when both locations are one folder. A marker folder is created in the target and looked for
/// through the source, so two connections to one server, or a server that is this computer, are
/// recognized. The marker is removed in every case.
pub fn folders_are_same(
    source_system: &dyn TransferFileSystemPort,
    source: &Location,
    target_system: &dyn TransferFileSystemPort,
    target: &Location,
) -> Result<bool, FileTransferError> {
    let marker_name = format!("{SAME_FOLDER_MARKER}{}", random_suffix());
    let marker = target.join(&marker_name)?;
    target_system.create_directory(&marker)?;
    let seen = source
        .join(&marker_name)
        .map_err(FileTransferError::from)
        .and_then(|seen_at| source_system.exists(&seen_at));
    let removed = target_system.remove_entry(&marker);
    let is_seen = seen?;
    removed?;
    Ok(is_seen)
}
