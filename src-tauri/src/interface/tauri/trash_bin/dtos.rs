use std::path::Path;

use serde::Serialize;

use crate::domains::trash_bin::domain::{
    TrashBinError, TrashFailure, TrashOutcome, TrashedEntry, TrashedEntryKind,
};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrashedEntryDto {
    id: String,
    name: String,
    original_path: String,
    original_parent_path: String,
    deleted_at_millis: Option<i64>,
    kind: &'static str,
    size_in_bytes: Option<u64>,
}

impl From<TrashedEntry> for TrashedEntryDto {
    fn from(entry: TrashedEntry) -> Self {
        Self {
            original_path: path_to_string(&entry.original_path()),
            original_parent_path: path_to_string(&entry.original_parent),
            id: entry.id,
            name: entry.name,
            deleted_at_millis: entry.deleted_at_millis,
            kind: match entry.kind {
                TrashedEntryKind::File => "file",
                TrashedEntryKind::Directory => "directory",
            },
            size_in_bytes: entry.size_in_bytes,
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrashOutcomeDto {
    succeeded: Vec<String>,
    failed: Vec<TrashFailureDto>,
}

impl From<TrashOutcome> for TrashOutcomeDto {
    fn from(outcome: TrashOutcome) -> Self {
        Self {
            succeeded: outcome.succeeded,
            failed: outcome.failed.into_iter().map(Into::into).collect(),
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrashFailureDto {
    id: String,
    name: String,
    error: TrashBinErrorDto,
}

impl From<TrashFailure> for TrashFailureDto {
    fn from(failure: TrashFailure) -> Self {
        Self {
            id: failure.id,
            name: failure.name,
            error: failure.error.into(),
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrashBinErrorDto {
    kind: &'static str,
    message: String,
}

impl From<TrashBinError> for TrashBinErrorDto {
    fn from(error: TrashBinError) -> Self {
        Self {
            kind: match error {
                TrashBinError::NotFound => "notFound",
                TrashBinError::AlreadyExists => "alreadyExists",
                TrashBinError::PermissionDenied => "permissionDenied",
                TrashBinError::Unavailable => "unavailable",
                TrashBinError::Unexpected(_) => "unexpected",
            },
            message: error.to_string(),
        }
    }
}

fn path_to_string(path: &Path) -> String {
    path.to_string_lossy().into_owned()
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use super::*;

    fn sample_entry(kind: TrashedEntryKind, size_in_bytes: Option<u64>) -> TrashedEntry {
        TrashedEntry {
            id: "trash-id".into(),
            name: "a.txt".into(),
            original_parent: PathBuf::from("documents"),
            deleted_at_millis: Some(42_000),
            kind,
            size_in_bytes,
        }
    }

    #[test]
    fn serializes_a_trashed_entry_with_camel_case_keys() {
        let dto = TrashedEntryDto::from(sample_entry(TrashedEntryKind::File, Some(7)));

        let json = serde_json::to_value(dto).unwrap();

        assert_eq!(json["id"], "trash-id");
        assert_eq!(json["name"], "a.txt");
        assert_eq!(
            json["originalPath"],
            PathBuf::from("documents")
                .join("a.txt")
                .to_string_lossy()
                .as_ref()
        );
        assert_eq!(
            json["originalParentPath"],
            PathBuf::from("documents").to_string_lossy().as_ref()
        );
        assert_eq!(json["deletedAtMillis"], 42_000);
        assert_eq!(json["kind"], "file");
        assert_eq!(json["sizeInBytes"], 7);
    }

    #[test]
    fn serializes_unknown_times_and_sizes_as_null_and_directories_by_name() {
        let dto = TrashedEntryDto::from(TrashedEntry {
            deleted_at_millis: None,
            ..sample_entry(TrashedEntryKind::Directory, None)
        });

        let json = serde_json::to_value(dto).unwrap();

        assert!(json["deletedAtMillis"].is_null());
        assert!(json["sizeInBytes"].is_null());
        assert_eq!(json["kind"], "directory");
    }

    #[test]
    fn serializes_an_outcome_with_failures_and_error_kinds() {
        let outcome = TrashOutcome {
            succeeded: vec!["a".into()],
            failed: vec![TrashFailure {
                id: "b".into(),
                name: "b.txt".into(),
                error: TrashBinError::AlreadyExists,
            }],
        };

        let json = serde_json::to_value(TrashOutcomeDto::from(outcome)).unwrap();

        assert_eq!(json["succeeded"], serde_json::json!(["a"]));
        assert_eq!(json["failed"][0]["id"], "b");
        assert_eq!(json["failed"][0]["name"], "b.txt");
        assert_eq!(json["failed"][0]["error"]["kind"], "alreadyExists");
        assert_eq!(
            json["failed"][0]["error"]["message"],
            "An item with that name already exists in the original folder"
        );
    }

    #[test]
    fn maps_every_error_to_its_contract_kind() {
        let kinds: Vec<&str> = [
            TrashBinError::NotFound,
            TrashBinError::AlreadyExists,
            TrashBinError::PermissionDenied,
            TrashBinError::Unavailable,
            TrashBinError::Unexpected("detail".into()),
        ]
        .into_iter()
        .map(|error| TrashBinErrorDto::from(error).kind)
        .collect();

        assert_eq!(
            kinds,
            [
                "notFound",
                "alreadyExists",
                "permissionDenied",
                "unavailable",
                "unexpected"
            ]
        );
    }
}
