use std::collections::HashSet;
use std::path::PathBuf;

pub const MAX_PINNED_FOLDERS: usize = 50;

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct SidebarSettings {
    pinned_folders: Vec<PathBuf>,
}

impl SidebarSettings {
    /// Keeps the order of the input. Relative paths are dropped and a repeated
    /// folder keeps its first position. Existence is not checked: a drive may be unplugged.
    pub fn new(folders: impl IntoIterator<Item = PathBuf>) -> Self {
        let mut seen = HashSet::new();
        let pinned_folders = folders
            .into_iter()
            .filter(|folder| folder.is_absolute())
            .filter(|folder| seen.insert(folder.clone()))
            .take(MAX_PINNED_FOLDERS)
            .collect();

        Self { pinned_folders }
    }

    pub fn pinned_folders(&self) -> &[PathBuf] {
        &self.pinned_folders
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn absolute(name: &str) -> PathBuf {
        std::env::temp_dir().join(name)
    }

    fn folders(names: &[&str]) -> Vec<PathBuf> {
        names.iter().map(|name| absolute(name)).collect()
    }

    #[test]
    fn keeps_absolute_folders_in_their_order() {
        let settings = SidebarSettings::new(folders(&["projects", "music", "photos"]));

        assert_eq!(
            settings.pinned_folders(),
            folders(&["projects", "music", "photos"])
        );
    }

    #[test]
    fn drops_relative_folders() {
        let settings = SidebarSettings::new([PathBuf::from("relative"), absolute("kept")]);

        assert_eq!(settings.pinned_folders(), [absolute("kept")]);
    }

    #[test]
    fn keeps_the_first_position_of_a_repeated_folder() {
        let settings = SidebarSettings::new(folders(&["a", "b", "a", "c", "b"]));

        assert_eq!(settings.pinned_folders(), folders(&["a", "b", "c"]));
    }

    #[test]
    fn keeps_at_most_the_maximum_number_of_folders() {
        let all: Vec<PathBuf> = (0..MAX_PINNED_FOLDERS + 10)
            .map(|index| absolute(&format!("folder-{index}")))
            .collect();

        let settings = SidebarSettings::new(all.clone());

        assert_eq!(settings.pinned_folders(), &all[..MAX_PINNED_FOLDERS]);
    }

    #[test]
    fn is_empty_by_default() {
        assert!(SidebarSettings::default().pinned_folders().is_empty());
    }
}
