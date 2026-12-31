use std::collections::HashMap;
use std::path::{Path, PathBuf};

use crate::domains::open_requests::application::PathInspectorPort;
use crate::domains::open_requests::domain::PathKind;

#[derive(Default)]
pub struct FakePathInspector {
    kinds: HashMap<PathBuf, PathKind>,
}

impl FakePathInspector {
    pub fn set(&mut self, path: PathBuf, kind: PathKind) {
        self.kinds.insert(path, kind);
    }
}

impl PathInspectorPort for FakePathInspector {
    fn kind_of(&self, path: &Path) -> PathKind {
        self.kinds.get(path).copied().unwrap_or(PathKind::Missing)
    }
}
