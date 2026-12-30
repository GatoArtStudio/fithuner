use std::collections::{HashMap, HashSet};

use crate::domains::trash_bin::domain::{TrashBinError, TrashFailure, TrashedEntry};

/// Matches requested ids against a fresh listing. Each requested id is matched exactly, and only
/// an id that names exactly one listed entry is accepted. Unknown and ambiguous ids fail with
/// `NotFound`. Repeated ids are resolved once, at their first position.
pub fn resolve_requested_entries(
    requested_ids: &[String],
    listed: &[TrashedEntry],
) -> Vec<Result<TrashedEntry, TrashFailure>> {
    let mut listed_by_id: HashMap<&str, Vec<&TrashedEntry>> = HashMap::new();
    for entry in listed {
        listed_by_id
            .entry(entry.id.as_str())
            .or_default()
            .push(entry);
    }

    let mut seen_ids: HashSet<&str> = HashSet::new();
    requested_ids
        .iter()
        .filter(|id| seen_ids.insert(id.as_str()))
        .map(
            |id| match listed_by_id.get(id.as_str()).map(Vec::as_slice) {
                Some([entry]) => Ok((*entry).clone()),
                _ => Err(TrashFailure {
                    id: id.clone(),
                    name: id.clone(),
                    error: TrashBinError::NotFound,
                }),
            },
        )
        .collect()
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use super::*;
    use crate::domains::trash_bin::domain::TrashedEntryKind;

    fn entry(id: &str) -> TrashedEntry {
        TrashedEntry {
            id: id.into(),
            name: format!("{id}.txt"),
            original_parent: PathBuf::from("folder"),
            deleted_at_millis: Some(1_000),
            kind: TrashedEntryKind::File,
            size_in_bytes: Some(1),
        }
    }

    fn ids(values: &[&str]) -> Vec<String> {
        values.iter().map(|value| value.to_string()).collect()
    }

    #[test]
    fn resolves_an_id_that_names_exactly_one_listed_entry() {
        let listed = [entry("a"), entry("b")];

        let resolutions = resolve_requested_entries(&ids(&["b"]), &listed);

        assert_eq!(resolutions, vec![Ok(entry("b"))]);
    }

    #[test]
    fn fails_an_unknown_id_as_not_found_and_keeps_its_id_as_name() {
        let listed = [entry("a")];

        let resolutions = resolve_requested_entries(&ids(&["missing"]), &listed);

        assert_eq!(
            resolutions,
            vec![Err(TrashFailure {
                id: "missing".into(),
                name: "missing".into(),
                error: TrashBinError::NotFound,
            })]
        );
    }

    #[test]
    fn fails_an_ambiguous_id_as_not_found() {
        let listed = [entry("a"), entry("a")];

        let resolutions = resolve_requested_entries(&ids(&["a"]), &listed);

        assert!(matches!(
            resolutions.as_slice(),
            [Err(TrashFailure {
                error: TrashBinError::NotFound,
                ..
            })]
        ));
    }

    #[test]
    fn resolves_a_repeated_id_only_once() {
        let listed = [entry("a")];

        let resolutions = resolve_requested_entries(&ids(&["a", "a", "a"]), &listed);

        assert_eq!(resolutions, vec![Ok(entry("a"))]);
    }
}
