use std::path::Path;

use serde::Serialize;

use crate::domains::open_requests::domain::{FailureReason, OpenRequest};

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum OpenRequestDto {
    Show {
        folder: String,
        selection: Vec<String>,
    },
    Failed {
        message: String,
    },
}

impl From<OpenRequest> for OpenRequestDto {
    fn from(request: OpenRequest) -> Self {
        match request {
            OpenRequest::Show { folder, selection } => Self::Show {
                folder: folder.to_string_lossy().into_owned(),
                selection: selection
                    .iter()
                    .map(|item| item.to_string_lossy().into_owned())
                    .collect(),
            },
            OpenRequest::Failed { path, reason } => Self::Failed {
                message: failure_message(&path, reason),
            },
        }
    }
}

fn failure_message(path: &Path, reason: FailureReason) -> String {
    let name = path.file_name().map_or_else(
        || path.to_string_lossy().into_owned(),
        |name| name.to_string_lossy().into_owned(),
    );
    match reason {
        FailureReason::Missing => format!("{name} no longer exists."),
        FailureReason::Unreadable => format!("Fithuner cannot read {name}."),
    }
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use super::*;

    #[test]
    fn a_missing_item_is_named_in_the_message() {
        let dto = OpenRequestDto::from(OpenRequest::Failed {
            path: PathBuf::from("base").join("report.pdf"),
            reason: FailureReason::Missing,
        });

        match dto {
            OpenRequestDto::Failed { message } => {
                assert_eq!(message, "report.pdf no longer exists.");
            }
            OpenRequestDto::Show { .. } => panic!("expected a failure"),
        }
    }
}
