use serde::{Deserialize, Serialize};

use crate::domains::file_transfer::domain::{
    ConflictDecision, ConflictResolution, EntryInfo, EntryKind, FileTransferError,
    TransferConflict, TransferMode, TransferOutcome, TransferProgress,
};
use crate::interface::tauri::locations::RejectedInput;

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TransferModeDto {
    Copy,
    Move,
}

impl From<TransferModeDto> for TransferMode {
    fn from(mode: TransferModeDto) -> Self {
        match mode {
            TransferModeDto::Copy => TransferMode::Copy,
            TransferModeDto::Move => TransferMode::Move,
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TransferRequestDto {
    pub sources: Vec<String>,
    pub destination_directory: String,
    pub mode: TransferModeDto,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ConflictResolutionDto {
    Replace,
    Skip,
    KeepBoth,
    Cancel,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConflictDecisionDto {
    pub resolution: ConflictResolutionDto,
    pub apply_to_all: bool,
}

impl From<ConflictDecisionDto> for ConflictDecision {
    fn from(decision: ConflictDecisionDto) -> Self {
        Self {
            resolution: match decision.resolution {
                ConflictResolutionDto::Replace => ConflictResolution::Replace,
                ConflictResolutionDto::Skip => ConflictResolution::Skip,
                ConflictResolutionDto::KeepBoth => ConflictResolution::KeepBoth,
                ConflictResolutionDto::Cancel => ConflictResolution::Cancel,
            },
            apply_to_all: decision.apply_to_all,
        }
    }
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct TransferProgressDto {
    pub transfer_id: String,
    bytes_done: u64,
    bytes_total: u64,
    files_done: u64,
    files_total: u64,
    current_path: String,
}

impl TransferProgressDto {
    pub fn new(transfer_id: &str, progress: &TransferProgress) -> Self {
        Self {
            transfer_id: transfer_id.to_owned(),
            bytes_done: progress.bytes_done,
            bytes_total: progress.bytes_total,
            files_done: progress.files_done,
            files_total: progress.files_total,
            current_path: progress.current_path.to_string(),
        }
    }
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct EntryInfoDto {
    kind: &'static str,
    size_in_bytes: u64,
    modified_at_millis: Option<u64>,
}

impl From<EntryInfo> for EntryInfoDto {
    fn from(info: EntryInfo) -> Self {
        Self {
            kind: match info.kind {
                EntryKind::File => "file",
                EntryKind::Directory => "directory",
                EntryKind::Symlink => "symlink",
            },
            size_in_bytes: info.size_in_bytes,
            modified_at_millis: info.modified_at_millis,
        }
    }
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct TransferConflictDto {
    transfer_id: String,
    source: String,
    target: String,
    source_info: EntryInfoDto,
    target_info: EntryInfoDto,
}

impl TransferConflictDto {
    pub fn new(transfer_id: &str, conflict: &TransferConflict) -> Self {
        Self {
            transfer_id: transfer_id.to_owned(),
            source: conflict.source.to_string(),
            target: conflict.target.to_string(),
            source_info: conflict.source_info.into(),
            target_info: conflict.target_info.into(),
        }
    }
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct FailedTransferDto {
    path: String,
    kind: &'static str,
    message: String,
}

impl FailedTransferDto {
    fn new(path: String, error: &FileTransferError) -> Self {
        Self {
            path,
            kind: error_kind(error),
            message: error.to_string(),
        }
    }
}

fn error_kind(error: &FileTransferError) -> &'static str {
    match error {
        FileTransferError::NotFound => "notFound",
        FileTransferError::PermissionDenied => "permissionDenied",
        FileTransferError::AlreadyExists => "alreadyExists",
        FileTransferError::InvalidDestination(_) => "invalidDestination",
        FileTransferError::CrossesDevices => "crossesDevices",
        FileTransferError::Cancelled => "cancelled",
        FileTransferError::NotConnected => "notConnected",
        FileTransferError::SameFolder
        | FileTransferError::Refused(_)
        | FileTransferError::Unexpected(_) => "unexpected",
    }
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct TransferredEntryDto {
    from: String,
    to: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct TransferFinishedDto {
    transfer_id: String,
    transferred_files: u64,
    skipped: Vec<String>,
    failed: Vec<FailedTransferDto>,
    cancelled: bool,
    transferred: Vec<TransferredEntryDto>,
    error: Option<String>,
    error_kind: Option<&'static str>,
}

impl TransferFinishedDto {
    /// Items that could not be parsed are reported as failures next to the ones the transfer hit.
    pub fn from_result(
        transfer_id: &str,
        result: Result<TransferOutcome, FileTransferError>,
        rejected: Vec<RejectedInput>,
    ) -> Self {
        let rejected_failures = rejected.into_iter().map(|(path, error)| FailedTransferDto {
            path,
            kind: "unexpected",
            message: error.to_string(),
        });
        match result {
            Ok(outcome) => Self {
                transfer_id: transfer_id.to_owned(),
                transferred_files: outcome.transferred_files,
                skipped: outcome
                    .skipped
                    .into_iter()
                    .map(|path| path.to_string())
                    .collect(),
                failed: outcome
                    .failed
                    .into_iter()
                    .map(|(path, error)| FailedTransferDto::new(path.to_string(), &error))
                    .chain(rejected_failures)
                    .collect(),
                cancelled: outcome.cancelled,
                transferred: outcome
                    .transferred
                    .into_iter()
                    .map(|entry| TransferredEntryDto {
                        from: entry.from.to_string(),
                        to: entry.to.to_string(),
                    })
                    .collect(),
                error: None,
                error_kind: None,
            },
            Err(error) => Self {
                transfer_id: transfer_id.to_owned(),
                transferred_files: 0,
                skipped: Vec::new(),
                failed: rejected_failures.collect(),
                cancelled: false,
                transferred: Vec::new(),
                error: Some(error.to_string()),
                error_kind: Some(error_kind(&error)),
            },
        }
    }
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use serde_json::json;

    use super::*;
    use crate::domains::shared_kernel::location::{Location, LocationError};

    #[test]
    fn rejected_sources_are_reported_as_failed_items_of_a_finished_transfer() {
        let rejected = vec![(
            "remote://nas".to_owned(),
            LocationError::InvalidRemotePath("the path must start with /".to_owned()),
        )];
        let outcome = TransferOutcome {
            transferred_files: 1,
            failed: vec![(
                Location::from(PathBuf::from("base").join("locked.txt")),
                FileTransferError::PermissionDenied,
            )],
            ..TransferOutcome::default()
        };

        let json = serde_json::to_value(TransferFinishedDto::from_result(
            "transfer-1",
            Ok(outcome),
            rejected,
        ))
        .unwrap();

        assert_eq!(json["transferredFiles"], 1);
        assert_eq!(
            json["failed"],
            json!([
                {
                    "path": Location::from(PathBuf::from("base").join("locked.txt")).to_string(),
                    "kind": "permissionDenied",
                    "message": "Permission denied"
                },
                {
                    "path": "remote://nas",
                    "kind": "unexpected",
                    "message": "Invalid remote path: the path must start with /"
                }
            ])
        );
    }

    #[test]
    fn rejected_sources_are_kept_when_the_transfer_cannot_start() {
        let rejected = vec![(
            "remote://nas/a".to_owned(),
            LocationError::RemoteNotAvailable,
        )];

        let json = serde_json::to_value(TransferFinishedDto::from_result(
            "transfer-2",
            Err(FileTransferError::NotFound),
            rejected,
        ))
        .unwrap();

        assert_eq!(json["error"], "The item does not exist");
        assert_eq!(
            json["failed"],
            json!([{
                "path": "remote://nas/a",
                "kind": "unexpected",
                "message": "Remote folders are not available"
            }])
        );
    }
}
