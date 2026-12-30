use crate::domains::trash_bin::application::TrashBinPort;
use crate::domains::trash_bin::domain::{TrashBinError, TrashedEntry, TrashedEntryKind};

// This file is compiled only on Windows and freedesktop systems, so `unix` here means freedesktop.
#[cfg(unix)]
use super::freedesktop_restore::restore_item;
#[cfg(unix)]
use super::trash_item_containment::{is_contained_in_its_trash, retain_contained_items};
#[cfg(unix)]
use super::trashinfo_guard::ensure_trashinfo_files_readable;
#[cfg(unix)]
use std::path::Path;

const UNKNOWN_DELETION_TIME_SECONDS: i64 = -1;
const MILLISECONDS_PER_SECOND: i64 = 1_000;

pub struct TrashCrateBin;

impl TrashBinPort for TrashCrateBin {
    fn is_available(&self) -> bool {
        true
    }

    fn list(&self) -> Result<Vec<TrashedEntry>, TrashBinError> {
        let items = list_items_checked()?;
        Ok(items.iter().map(to_trashed_entry).collect())
    }

    fn restore(&self, entries: &[TrashedEntry]) -> Vec<Result<(), TrashBinError>> {
        act_on_listed_items(entries, restore_item)
    }

    fn purge(&self, entries: &[TrashedEntry]) -> Vec<Result<(), TrashBinError>> {
        act_on_listed_items(entries, |item| trash::os_limited::purge_all([item]))
    }
}

/// Lists the trash once for the whole batch, then acts on each entry's real trash item.
/// An entry that is no longer listed fails with `NotFound`, and nothing is built from the id.
fn act_on_listed_items(
    entries: &[TrashedEntry],
    act: impl Fn(trash::TrashItem) -> Result<(), trash::Error>,
) -> Vec<Result<(), TrashBinError>> {
    let items = match list_items_checked() {
        Ok(items) => items,
        Err(error) => return entries.iter().map(|_| Err(error.clone())).collect(),
    };
    entries
        .iter()
        .map(|entry| -> Result<(), TrashBinError> {
            let item = find_listed_item(&items, &entry.id)?;
            ensure_item_is_contained(item)?;
            act(item.clone()).map_err(map_trash_error)
        })
        .collect()
}

fn find_listed_item<'a>(
    items: &'a [trash::TrashItem],
    id: &str,
) -> Result<&'a trash::TrashItem, TrashBinError> {
    let mut matches = items.iter().filter(|item| item.id.to_string_lossy() == id);
    match (matches.next(), matches.next()) {
        (Some(item), None) => Ok(item),
        _ => Err(TrashBinError::NotFound),
    }
}

#[cfg(unix)]
fn list_items_checked() -> Result<Vec<trash::TrashItem>, TrashBinError> {
    ensure_trashinfo_files_readable()?;
    let items = trash::os_limited::list().map_err(map_trash_error)?;
    Ok(retain_contained_items(items))
}

#[cfg(unix)]
fn ensure_item_is_contained(item: &trash::TrashItem) -> Result<(), TrashBinError> {
    if is_contained_in_its_trash(Path::new(&item.id)) {
        return Ok(());
    }
    Err(TrashBinError::Unexpected(format!(
        "the trash item {} is no longer inside a valid trash folder",
        item.id.to_string_lossy()
    )))
}

#[cfg(windows)]
fn ensure_item_is_contained(_item: &trash::TrashItem) -> Result<(), TrashBinError> {
    Ok(())
}

#[cfg(windows)]
fn restore_item(item: trash::TrashItem) -> Result<(), trash::Error> {
    trash::os_limited::restore_all([item])
}

#[cfg(windows)]
fn list_items_checked() -> Result<Vec<trash::TrashItem>, TrashBinError> {
    trash::os_limited::list().map_err(map_trash_error)
}

fn to_trashed_entry(item: &trash::TrashItem) -> TrashedEntry {
    let (kind, size_in_bytes) = match trash::os_limited::metadata(item) {
        Ok(metadata) => match metadata.size {
            trash::TrashItemSize::Bytes(bytes) => (TrashedEntryKind::File, Some(bytes)),
            trash::TrashItemSize::Entries(_) => (TrashedEntryKind::Directory, None),
        },
        Err(error) => {
            log::warn!("Could not read the metadata of a trash item: {error}");
            (TrashedEntryKind::File, None)
        }
    };

    TrashedEntry {
        id: item.id.to_string_lossy().into_owned(),
        name: item.name.to_string_lossy().into_owned(),
        original_parent: item.original_parent.clone(),
        deleted_at_millis: deleted_at_millis(item.time_deleted),
        kind,
        size_in_bytes,
    }
}

fn deleted_at_millis(time_deleted_seconds: i64) -> Option<i64> {
    if time_deleted_seconds == UNKNOWN_DELETION_TIME_SECONDS {
        return None;
    }
    time_deleted_seconds.checked_mul(MILLISECONDS_PER_SECOND)
}

fn map_trash_error(error: trash::Error) -> TrashBinError {
    match error {
        trash::Error::RestoreCollision { .. } => TrashBinError::AlreadyExists,
        #[cfg(unix)]
        trash::Error::FileSystem { path, source } => match source.kind() {
            std::io::ErrorKind::NotFound => TrashBinError::NotFound,
            std::io::ErrorKind::PermissionDenied => TrashBinError::PermissionDenied,
            std::io::ErrorKind::AlreadyExists => TrashBinError::AlreadyExists,
            _ => TrashBinError::Unexpected(format!("{}: {source}", path.display())),
        },
        other => TrashBinError::Unexpected(other.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use super::*;

    fn item(id: &str) -> trash::TrashItem {
        trash::TrashItem {
            id: id.into(),
            name: "a.txt".into(),
            original_parent: PathBuf::from("documents"),
            time_deleted: 1,
        }
    }

    #[test]
    fn finds_the_only_item_with_the_requested_id() {
        let items = [item("one"), item("two")];

        let found = find_listed_item(&items, "two").unwrap();

        assert_eq!(found.id, "two");
    }

    #[test]
    fn refuses_an_id_that_matches_no_item_or_several_items() {
        let items = [item("one"), item("one")];

        assert_eq!(
            find_listed_item(&items, "one"),
            Err(TrashBinError::NotFound)
        );
        assert_eq!(
            find_listed_item(&items, "missing"),
            Err(TrashBinError::NotFound)
        );
    }

    #[test]
    fn keeps_unknown_deletion_times_empty_and_converts_known_ones_to_millis() {
        assert_eq!(deleted_at_millis(UNKNOWN_DELETION_TIME_SECONDS), None);
        assert_eq!(deleted_at_millis(12), Some(12_000));
    }

    #[test]
    fn maps_a_restore_collision_to_already_exists() {
        let error = trash::Error::RestoreCollision {
            path: PathBuf::from("documents").join("a.txt"),
            remaining_items: Vec::new(),
        };

        assert_eq!(map_trash_error(error), TrashBinError::AlreadyExists);
    }
}
