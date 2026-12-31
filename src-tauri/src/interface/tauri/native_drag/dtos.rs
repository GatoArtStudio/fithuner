use serde::{Deserialize, Serialize};

use crate::domains::native_drag::domain::{
    NativeDragError, NativeDragKeys, NativeDragMode, NativeDragOutcome,
};

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum NativeDragModeDto {
    Copy,
    Move,
}

impl From<NativeDragModeDto> for NativeDragMode {
    fn from(mode: NativeDragModeDto) -> Self {
        match mode {
            NativeDragModeDto::Copy => NativeDragMode::Copy,
            NativeDragModeDto::Move => NativeDragMode::Move,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeDragFinishedDto {
    outcome: &'static str,
}

impl From<NativeDragOutcome> for NativeDragFinishedDto {
    fn from(outcome: NativeDragOutcome) -> Self {
        Self {
            outcome: match outcome {
                NativeDragOutcome::Dropped => "dropped",
                NativeDragOutcome::Cancelled => "cancelled",
            },
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeDragKeysDto {
    copy_key: bool,
    move_key: bool,
}

impl From<NativeDragKeys> for NativeDragKeysDto {
    fn from(keys: NativeDragKeys) -> Self {
        Self {
            copy_key: keys.copy_key,
            move_key: keys.move_key,
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeDragErrorDto {
    kind: &'static str,
    message: String,
}

impl From<NativeDragError> for NativeDragErrorDto {
    fn from(error: NativeDragError) -> Self {
        Self {
            kind: match error {
                NativeDragError::EmptySelection => "emptySelection",
                NativeDragError::RelativePath(_) => "relativePath",
                NativeDragError::TooManyEntries(_) => "tooManyEntries",
                NativeDragError::MissingEntries => "missingEntries",
                NativeDragError::Unavailable(_) => "unavailable",
            },
            message: error.to_string(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serializes_outcomes_and_errors_with_camel_case_names() {
        let finished =
            serde_json::to_value(NativeDragFinishedDto::from(NativeDragOutcome::Dropped));
        let error = serde_json::to_value(NativeDragErrorDto::from(NativeDragError::MissingEntries));

        assert_eq!(
            finished.unwrap(),
            serde_json::json!({ "outcome": "dropped" })
        );
        assert_eq!(error.unwrap()["kind"], serde_json::json!("missingEntries"));
    }

    #[test]
    fn serializes_the_held_keys() {
        let keys = NativeDragKeysDto::from(NativeDragKeys {
            copy_key: true,
            move_key: false,
        });

        assert_eq!(
            serde_json::to_value(keys).unwrap(),
            serde_json::json!({ "copyKey": true, "moveKey": false })
        );
    }

    #[test]
    fn reads_the_mode_from_lowercase_text() {
        let copy: NativeDragModeDto = serde_json::from_str("\"copy\"").unwrap();
        let moving: NativeDragModeDto = serde_json::from_str("\"move\"").unwrap();

        assert_eq!(NativeDragMode::from(copy), NativeDragMode::Copy);
        assert_eq!(NativeDragMode::from(moving), NativeDragMode::Move);
    }
}
