use std::collections::HashMap;

use russh_sftp::extensions::LimitsExtension;
use russh_sftp::extensions::{LIMITS, POSIX_RENAME};

/// A request never carries more than this unless the server's limits extension allows it.
pub const DEFAULT_CHUNK_BYTES: u32 = 32 * 1024;
/// Upper bound of a chunk even when the server allows more, so one request stays small in memory.
const MAX_CHUNK_BYTES: u32 = 256 * 1024;

/// What a server offers beyond the basic SFTP operations, read once after the session starts.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ServerCapabilities {
    pub posix_rename: bool,
    pub chunk_bytes: u32,
}

impl ServerCapabilities {
    pub fn from_extensions(extensions: &HashMap<String, String>) -> Self {
        Self {
            posix_rename: extensions.contains_key(POSIX_RENAME),
            chunk_bytes: DEFAULT_CHUNK_BYTES,
        }
    }

    pub fn offers_limits(extensions: &HashMap<String, String>) -> bool {
        extensions.contains_key(LIMITS)
    }

    /// Applies the limits the server reports. A limit of zero means the server sets none.
    pub fn with_limits(self, limits: &LimitsExtension) -> Self {
        let smallest_limit = [limits.max_read_len, limits.max_write_len]
            .into_iter()
            .filter(|limit| *limit > 0)
            .min();
        let chunk_bytes = match smallest_limit {
            Some(limit) => u32::try_from(limit)
                .unwrap_or(MAX_CHUNK_BYTES)
                .min(MAX_CHUNK_BYTES),
            None => self.chunk_bytes,
        };
        Self {
            chunk_bytes,
            ..self
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn limits(read: u64, write: u64) -> LimitsExtension {
        LimitsExtension {
            max_packet_len: 0,
            max_read_len: read,
            max_write_len: write,
            max_open_handles: 0,
        }
    }

    fn base() -> ServerCapabilities {
        ServerCapabilities {
            posix_rename: false,
            chunk_bytes: DEFAULT_CHUNK_BYTES,
        }
    }

    #[test]
    fn keeps_32_kib_when_the_server_sets_no_limit() {
        assert_eq!(
            base().with_limits(&limits(0, 0)).chunk_bytes,
            DEFAULT_CHUNK_BYTES
        );
    }

    #[test]
    fn uses_a_larger_chunk_only_when_the_server_allows_it() {
        assert_eq!(
            base()
                .with_limits(&limits(64 * 1024, 128 * 1024))
                .chunk_bytes,
            64 * 1024
        );
        assert_eq!(
            base().with_limits(&limits(8 * 1024, 0)).chunk_bytes,
            8 * 1024
        );
    }

    #[test]
    fn never_goes_above_the_upper_bound() {
        assert_eq!(
            base().with_limits(&limits(u64::MAX, 0)).chunk_bytes,
            MAX_CHUNK_BYTES
        );
    }

    #[test]
    fn detects_posix_rename_from_the_extension_list() {
        let extensions = HashMap::from([(POSIX_RENAME.to_owned(), "1".to_owned())]);

        assert!(ServerCapabilities::from_extensions(&extensions).posix_rename);
        assert!(!ServerCapabilities::from_extensions(&HashMap::new()).posix_rename);
    }
}
