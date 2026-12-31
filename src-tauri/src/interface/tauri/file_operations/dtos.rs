use serde::{Deserialize, Serialize};

use crate::domains::file_operations::domain::{
    BatchOutcome, EntryMove, FileOperationError, NewEntryKind,
};
use crate::domains::shared_kernel::location::Location;
use crate::interface::tauri::locations::RejectedInput;

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum NewEntryKindDto {
    File,
    Directory,
}

impl From<NewEntryKindDto> for NewEntryKind {
    fn from(kind: NewEntryKindDto) -> Self {
        match kind {
            NewEntryKindDto::File => NewEntryKind::File,
            NewEntryKindDto::Directory => NewEntryKind::Directory,
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EntryMoveDto {
    from: String,
    to: String,
}

impl EntryMoveDto {
    pub fn into_entry_move(self) -> Result<EntryMove, RejectedInput> {
        match (Location::parse(&self.from), Location::parse(&self.to)) {
            (Ok(from), Ok(to)) => Ok(EntryMove { from, to }),
            (Err(error), _) | (_, Err(error)) => Err((self.from, error)),
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileOperationErrorDto {
    kind: &'static str,
    message: String,
}

impl From<FileOperationError> for FileOperationErrorDto {
    fn from(error: FileOperationError) -> Self {
        Self {
            kind: match error {
                FileOperationError::AlreadyExists => "alreadyExists",
                FileOperationError::NotFound => "notFound",
                FileOperationError::PermissionDenied => "permissionDenied",
                FileOperationError::NotConnected => "notConnected",
                FileOperationError::Unsupported(_) => "unsupported",
                FileOperationError::InvalidName(_) => "invalidName",
                FileOperationError::Unexpected(_) => "unexpected",
            },
            message: error.to_string(),
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FailedEntryDto {
    path: String,
    error: FileOperationErrorDto,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchOutcomeDto {
    succeeded: Vec<String>,
    failed: Vec<FailedEntryDto>,
}

impl BatchOutcomeDto {
    /// Adds the items that could not be parsed, so they are reported next to the failures of the batch.
    pub fn with_rejected(mut self, rejected: Vec<RejectedInput>) -> Self {
        self.failed
            .extend(rejected.into_iter().map(|(path, error)| FailedEntryDto {
                path,
                error: FileOperationError::from(error).into(),
            }));
        self
    }
}

impl From<BatchOutcome> for BatchOutcomeDto {
    fn from(outcome: BatchOutcome) -> Self {
        Self {
            succeeded: outcome
                .succeeded
                .into_iter()
                .map(|location| location.to_string())
                .collect(),
            failed: outcome
                .failed
                .into_iter()
                .map(|(location, error)| FailedEntryDto {
                    path: location.to_string(),
                    error: error.into(),
                })
                .collect(),
        }
    }
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use serde_json::json;

    use super::*;
    use crate::domains::shared_kernel::location::LocationError;

    fn local(name: &str) -> Location {
        Location::from(PathBuf::from("base").join(name))
    }

    #[test]
    fn local_paths_are_serialized_as_written() {
        let outcome = BatchOutcome {
            succeeded: vec![local("a.txt")],
            failed: vec![(local("b.txt"), FileOperationError::NotFound)],
        };

        let json = serde_json::to_value(BatchOutcomeDto::from(outcome)).unwrap();

        assert_eq!(
            json,
            json!({
                "succeeded": [local("a.txt").to_string()],
                "failed": [{
                    "path": local("b.txt").to_string(),
                    "error": { "kind": "notFound", "message": "The item does not exist" }
                }]
            })
        );
    }

    #[test]
    fn rejected_items_are_reported_next_to_the_batch_failures() {
        let dto = BatchOutcomeDto::from(BatchOutcome::default()).with_rejected(vec![(
            "remote://nas".to_owned(),
            LocationError::InvalidRemotePath("the path must start with /".to_owned()),
        )]);

        let json = serde_json::to_value(dto).unwrap();

        assert_eq!(
            json,
            json!({
                "succeeded": [],
                "failed": [{
                    "path": "remote://nas",
                    "error": {
                        "kind": "unexpected",
                        "message": "Unexpected error: Invalid remote path: the path must start with /"
                    }
                }]
            })
        );
    }

    #[test]
    fn a_move_with_an_invalid_side_is_rejected_by_its_source() {
        let valid = EntryMoveDto {
            from: "base/a.txt".to_owned(),
            to: "remote://nas/a.txt".to_owned(),
        };
        let invalid = EntryMoveDto {
            from: "remote://nas/../b.txt".to_owned(),
            to: "base/b.txt".to_owned(),
        };

        assert!(valid.into_entry_move().is_ok());
        let (path, error) = invalid.into_entry_move().unwrap_err();
        assert_eq!(path, "remote://nas/../b.txt");
        assert!(matches!(error, LocationError::InvalidRemotePath(_)));
    }
}
