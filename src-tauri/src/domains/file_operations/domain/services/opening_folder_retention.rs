use std::time::{Duration, SystemTime};

use crate::domains::file_operations::domain::OpeningFolderEntry;

/// Folders made for opening copies are removed once they are older than this.
const OPENING_FOLDER_MAX_AGE: Duration = Duration::from_secs(7 * 24 * 60 * 60);

const UUID_GROUP_LENGTHS: [usize; 5] = [8, 4, 4, 4, 12];

/// Only a real folder with a UUID name made by this app is ever removed. A link, a file or any other
/// name is kept, however old it is.
pub fn should_remove(entry: &OpeningFolderEntry, now: SystemTime) -> bool {
    entry.is_real_folder
        && is_opening_folder_name(&entry.name)
        && now
            .duration_since(entry.modified_at)
            .is_ok_and(|age| age > OPENING_FOLDER_MAX_AGE)
}

/// True for the canonical lowercase or uppercase hyphenated form of a UUID, which is how the folders are named.
pub fn is_opening_folder_name(name: &str) -> bool {
    let groups: Vec<&str> = name.split('-').collect();
    groups.len() == UUID_GROUP_LENGTHS.len()
        && groups
            .iter()
            .zip(UUID_GROUP_LENGTHS)
            .all(|(group, length)| {
                group.len() == length && group.bytes().all(|byte| byte.is_ascii_hexdigit())
            })
}

#[cfg(test)]
mod tests {
    use super::*;

    const UUID: &str = "3f2b8c1e-5d4a-4b6f-9e7d-0a1b2c3d4e5f";

    fn entry(
        name: &str,
        is_real_folder: bool,
        age: Duration,
        now: SystemTime,
    ) -> OpeningFolderEntry {
        OpeningFolderEntry {
            name: name.to_owned(),
            is_real_folder,
            modified_at: now - age,
        }
    }

    #[test]
    fn an_old_real_folder_with_a_uuid_name_is_removed() {
        let now = SystemTime::now();
        let old = entry(
            UUID,
            true,
            OPENING_FOLDER_MAX_AGE + Duration::from_secs(1),
            now,
        );

        assert!(should_remove(&old, now));
    }

    #[test]
    fn a_recent_folder_is_kept() {
        let now = SystemTime::now();
        let recent = entry(UUID, true, Duration::from_secs(60), now);

        assert!(!should_remove(&recent, now));
    }

    #[test]
    fn a_folder_exactly_at_the_limit_is_kept() {
        let now = SystemTime::now();
        let at_limit = entry(UUID, true, OPENING_FOLDER_MAX_AGE, now);

        assert!(!should_remove(&at_limit, now));
    }

    #[test]
    fn a_link_is_kept_however_old() {
        let now = SystemTime::now();
        let link = entry(UUID, false, OPENING_FOLDER_MAX_AGE * 10, now);

        assert!(!should_remove(&link, now));
    }

    #[test]
    fn a_folder_with_another_name_is_kept_however_old() {
        let now = SystemTime::now();
        let other = entry("documents", true, OPENING_FOLDER_MAX_AGE * 10, now);

        assert!(!should_remove(&other, now));
    }

    #[test]
    fn a_name_that_only_looks_like_a_uuid_is_kept() {
        let now = SystemTime::now();
        let old = OPENING_FOLDER_MAX_AGE * 10;

        assert!(!should_remove(
            &entry("3f2b8c1e-5d4a-4b6f-9e7d-0a1b2c3d4e5", true, old, now),
            now
        ));
        assert!(!should_remove(
            &entry("3f2b8c1e-5d4a-4b6f-9e7d-0a1b2c3d4e5g", true, old, now),
            now
        ));
        assert!(!should_remove(
            &entry("../3f2b8c1e-5d4a-4b6f-9e7d-0a1b2c3d4e5", true, old, now),
            now
        ));
    }

    #[test]
    fn a_folder_modified_in_the_future_is_kept() {
        let now = SystemTime::now();
        let future = OpeningFolderEntry {
            name: UUID.to_owned(),
            is_real_folder: true,
            modified_at: now + Duration::from_secs(3600),
        };

        assert!(!should_remove(&future, now));
    }
}
