use crate::domains::trash_bin::domain::{TrashBinError, TrashFailure, TrashOutcome, TrashedEntry};

/// Runs one batch operation on the entries that resolved and merges the per-item results with the
/// failures that were already known. Each item is reported once, in request order.
pub fn apply_resolutions(
    resolutions: Vec<Result<TrashedEntry, TrashFailure>>,
    operate: impl FnOnce(&[TrashedEntry]) -> Vec<Result<(), TrashBinError>>,
) -> TrashOutcome {
    let resolved: Vec<TrashedEntry> = resolutions
        .iter()
        .filter_map(|resolution| resolution.as_ref().ok().cloned())
        .collect();
    let mut results = operate(&resolved).into_iter();

    let mut outcome = TrashOutcome::default();
    for resolution in resolutions {
        let entry = match resolution {
            Ok(entry) => entry,
            Err(failure) => {
                outcome.failed.push(failure);
                continue;
            }
        };
        let result = results.next().unwrap_or_else(|| {
            Err(TrashBinError::Unexpected(
                "the trash did not report a result for this item".into(),
            ))
        });
        match result {
            Ok(()) => outcome.succeeded.push(entry.id),
            Err(error) => outcome.failed.push(TrashFailure {
                id: entry.id,
                name: entry.name,
                error,
            }),
        }
    }
    outcome
}
