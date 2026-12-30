use std::path::PathBuf;

use crate::domains::native_drag::domain::{MAX_DRAG_ENTRIES, NativeDragError};

pub struct DragRequestValidator;

impl DragRequestValidator {
    /// Keeps each path once, in order, and rejects selections the operating system could not drag safely.
    pub fn validate(paths: Vec<PathBuf>) -> Result<Vec<PathBuf>, NativeDragError> {
        if paths.is_empty() {
            return Err(NativeDragError::EmptySelection);
        }
        if let Some(relative) = paths.iter().find(|path| !path.is_absolute()) {
            return Err(NativeDragError::RelativePath(
                relative.to_string_lossy().into_owned(),
            ));
        }

        let mut unique: Vec<PathBuf> = Vec::with_capacity(paths.len());
        for path in paths {
            if !unique.contains(&path) {
                unique.push(path);
            }
        }
        if unique.len() > MAX_DRAG_ENTRIES {
            return Err(NativeDragError::TooManyEntries(MAX_DRAG_ENTRIES));
        }
        Ok(unique)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn absolute(name: &str) -> PathBuf {
        std::env::temp_dir().join(name)
    }

    #[test]
    fn keeps_absolute_paths_once_and_in_order() {
        let result =
            DragRequestValidator::validate(vec![absolute("b"), absolute("a"), absolute("b")]);

        assert_eq!(result, Ok(vec![absolute("b"), absolute("a")]));
    }

    #[test]
    fn rejects_an_empty_selection() {
        assert_eq!(
            DragRequestValidator::validate(Vec::new()),
            Err(NativeDragError::EmptySelection)
        );
    }

    #[test]
    fn rejects_relative_paths() {
        let result =
            DragRequestValidator::validate(vec![absolute("a"), PathBuf::from("notes.txt")]);

        assert_eq!(
            result,
            Err(NativeDragError::RelativePath("notes.txt".into()))
        );
    }

    #[test]
    fn accepts_exactly_the_limit_and_rejects_one_more() {
        let at_limit: Vec<PathBuf> = (0..MAX_DRAG_ENTRIES)
            .map(|index| absolute(&format!("f{index}")))
            .collect();
        assert!(DragRequestValidator::validate(at_limit.clone()).is_ok());

        let mut over = at_limit;
        over.push(absolute("one-more"));
        assert_eq!(
            DragRequestValidator::validate(over),
            Err(NativeDragError::TooManyEntries(MAX_DRAG_ENTRIES))
        );
    }

    #[test]
    fn duplicates_do_not_count_towards_the_limit() {
        let repeated = vec![absolute("a"); MAX_DRAG_ENTRIES + 10];

        assert_eq!(
            DragRequestValidator::validate(repeated),
            Ok(vec![absolute("a")])
        );
    }
}
