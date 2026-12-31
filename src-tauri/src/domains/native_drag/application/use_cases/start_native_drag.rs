use std::sync::Arc;

use crate::domains::native_drag::application::ports::{
    EntryCheckerPort, NativeDragFinishedCallback, NativeDragKeysCallback, NativeDragPort,
    StartNativeDragUseCase,
};
use crate::domains::native_drag::domain::{
    DragRequestValidator, NativeDragError, NativeDragRequest,
};

pub struct StartNativeDrag {
    entries: Arc<dyn EntryCheckerPort>,
    drag: Arc<dyn NativeDragPort>,
}

impl StartNativeDrag {
    pub fn new(entries: Arc<dyn EntryCheckerPort>, drag: Arc<dyn NativeDragPort>) -> Self {
        Self { entries, drag }
    }
}

impl StartNativeDragUseCase for StartNativeDrag {
    fn execute(
        &self,
        request: NativeDragRequest,
        on_finished: NativeDragFinishedCallback,
        on_keys_changed: NativeDragKeysCallback,
    ) -> Result<(), NativeDragError> {
        let paths = DragRequestValidator::validate(request.paths)?;
        let existing: Vec<_> = paths
            .into_iter()
            .filter(|path| self.entries.entry_exists(path))
            .collect();
        if existing.is_empty() {
            return Err(NativeDragError::MissingEntries);
        }

        self.drag.start(
            NativeDragRequest {
                paths: existing,
                mode: request.mode,
            },
            on_finished,
            on_keys_changed,
        )
    }
}

#[cfg(test)]
mod tests {
    use std::collections::HashSet;
    use std::path::{Path, PathBuf};
    use std::sync::Mutex;

    use super::*;
    use crate::domains::native_drag::domain::{NativeDragMode, NativeDragOutcome};

    struct FakeEntries(HashSet<PathBuf>);

    impl EntryCheckerPort for FakeEntries {
        fn entry_exists(&self, path: &Path) -> bool {
            self.0.contains(path)
        }
    }

    #[derive(Default)]
    struct FakeDrag {
        started: Mutex<Vec<NativeDragRequest>>,
        failure: Mutex<Option<NativeDragError>>,
        callback: Mutex<Option<NativeDragFinishedCallback>>,
    }

    impl NativeDragPort for FakeDrag {
        fn start(
            &self,
            request: NativeDragRequest,
            on_finished: NativeDragFinishedCallback,
            _on_keys_changed: NativeDragKeysCallback,
        ) -> Result<(), NativeDragError> {
            if let Some(error) = self.failure.lock().unwrap().clone() {
                return Err(error);
            }
            self.started.lock().unwrap().push(request);
            *self.callback.lock().unwrap() = Some(on_finished);
            Ok(())
        }
    }

    fn absolute(name: &str) -> PathBuf {
        std::env::temp_dir().join(name)
    }

    fn setup(existing: &[&str]) -> (StartNativeDrag, Arc<FakeDrag>) {
        let entries = FakeEntries(existing.iter().map(|name| absolute(name)).collect());
        let drag = Arc::new(FakeDrag::default());
        (StartNativeDrag::new(Arc::new(entries), drag.clone()), drag)
    }

    fn request(names: &[&str], mode: NativeDragMode) -> NativeDragRequest {
        NativeDragRequest {
            paths: names.iter().map(|name| absolute(name)).collect(),
            mode,
        }
    }

    #[test]
    fn starts_the_drag_with_the_requested_mode() {
        let (use_case, drag) = setup(&["a", "b"]);

        use_case
            .execute(
                request(&["a", "b"], NativeDragMode::Move),
                Box::new(|_| {}),
                Box::new(|_| {}),
            )
            .unwrap();

        assert_eq!(
            *drag.started.lock().unwrap(),
            vec![request(&["a", "b"], NativeDragMode::Move)]
        );
    }

    #[test]
    fn drags_only_the_entries_that_still_exist() {
        let (use_case, drag) = setup(&["a"]);

        use_case
            .execute(
                request(&["a", "gone"], NativeDragMode::Copy),
                Box::new(|_| {}),
                Box::new(|_| {}),
            )
            .unwrap();

        assert_eq!(drag.started.lock().unwrap()[0].paths, vec![absolute("a")]);
    }

    #[test]
    fn fails_when_nothing_exists_anymore() {
        let (use_case, drag) = setup(&[]);

        let result = use_case.execute(
            request(&["gone"], NativeDragMode::Copy),
            Box::new(|_| {}),
            Box::new(|_| {}),
        );

        assert_eq!(result, Err(NativeDragError::MissingEntries));
        assert!(drag.started.lock().unwrap().is_empty());
    }

    #[test]
    fn rejects_invalid_requests_before_touching_the_system() {
        let (use_case, drag) = setup(&["a"]);

        let empty = use_case.execute(
            request(&[], NativeDragMode::Copy),
            Box::new(|_| {}),
            Box::new(|_| {}),
        );
        let relative = use_case.execute(
            NativeDragRequest {
                paths: vec![PathBuf::from("a.txt")],
                mode: NativeDragMode::Copy,
            },
            Box::new(|_| {}),
            Box::new(|_| {}),
        );

        assert_eq!(empty, Err(NativeDragError::EmptySelection));
        assert!(matches!(relative, Err(NativeDragError::RelativePath(_))));
        assert!(drag.started.lock().unwrap().is_empty());
    }

    #[test]
    fn propagates_the_error_of_the_system() {
        let (use_case, drag) = setup(&["a"]);
        *drag.failure.lock().unwrap() = Some(NativeDragError::Unavailable("no window".into()));

        let result = use_case.execute(
            request(&["a"], NativeDragMode::Copy),
            Box::new(|_| {}),
            Box::new(|_| {}),
        );

        assert_eq!(
            result,
            Err(NativeDragError::Unavailable("no window".into()))
        );
    }

    #[test]
    fn hands_the_finish_callback_to_the_system() {
        let (use_case, drag) = setup(&["a"]);
        let outcomes = Arc::new(Mutex::new(Vec::new()));
        let recorded = outcomes.clone();

        use_case
            .execute(
                request(&["a"], NativeDragMode::Copy),
                Box::new(move |outcome| recorded.lock().unwrap().push(outcome)),
                Box::new(|_| {}),
            )
            .unwrap();
        (drag.callback.lock().unwrap().as_ref().unwrap())(NativeDragOutcome::Dropped);

        assert_eq!(*outcomes.lock().unwrap(), vec![NativeDragOutcome::Dropped]);
    }
}
