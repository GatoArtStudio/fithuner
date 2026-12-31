use crate::domains::file_transfer::application::ports::TransferFileSystemPort;
use crate::domains::file_transfer::domain::{CancellationToken, EntryKind};
use crate::domains::shared_kernel::location::Location;

/// Folders nested deeper than this are refused by the transfer, so a copy into itself (through another
/// connection, where the same-folder check cannot see the nesting) still ends. Counting stops at the same depth.
pub const MAX_FOLDER_DEPTH: usize = 64;

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub struct TreeTotals {
    pub bytes: u64,
    pub files: u64,
}

impl TreeTotals {
    pub fn plus(self, other: Self) -> Self {
        Self {
            bytes: self.bytes.saturating_add(other.bytes),
            files: self.files.saturating_add(other.files),
        }
    }
}

pub struct TransferPlanner;

impl TransferPlanner {
    pub fn measure(
        file_system: &dyn TransferFileSystemPort,
        path: &Location,
        cancellation: &CancellationToken,
    ) -> TreeTotals {
        Self::measure_at_depth(file_system, path, 0, cancellation)
    }

    fn measure_at_depth(
        file_system: &dyn TransferFileSystemPort,
        path: &Location,
        depth: usize,
        cancellation: &CancellationToken,
    ) -> TreeTotals {
        if cancellation.is_cancelled() {
            return TreeTotals::default();
        }
        let Ok(info) = file_system.entry_info(path) else {
            return TreeTotals::default();
        };

        match info.kind {
            EntryKind::File => TreeTotals {
                bytes: info.size_in_bytes,
                files: 1,
            },
            EntryKind::Symlink => TreeTotals { bytes: 0, files: 1 },
            EntryKind::Directory if depth >= MAX_FOLDER_DEPTH => TreeTotals::default(),
            EntryKind::Directory => file_system
                .read_children(path)
                .unwrap_or_default()
                .iter()
                .map(|child| Self::measure_at_depth(file_system, child, depth + 1, cancellation))
                .fold(TreeTotals::default(), TreeTotals::plus),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn totals_saturate_instead_of_overflowing() {
        let full = TreeTotals {
            bytes: u64::MAX,
            files: u64::MAX,
        };
        let one = TreeTotals { bytes: 1, files: 1 };

        assert_eq!(full.plus(one), full);
    }
}
