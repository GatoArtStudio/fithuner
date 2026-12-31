use std::path::Path;

use crate::domains::open_requests::domain::PathKind;

pub trait PathInspectorPort: Send + Sync {
    fn kind_of(&self, path: &Path) -> PathKind;
}
