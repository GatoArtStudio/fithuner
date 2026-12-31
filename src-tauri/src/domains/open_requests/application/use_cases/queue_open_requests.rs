use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};

use crate::domains::open_requests::application::{
    OpenRequestInput, OpenRequestsNotifierPort, PathInspectorPort, QueueOpenRequestsUseCase,
};
use crate::domains::open_requests::domain::limits::MAX_PATHS_PER_CALL;
use crate::domains::open_requests::domain::{
    OpenRequestQueue, PathKind, parse_requested_path, plan_requests,
};

pub struct QueueOpenRequests {
    queue: Arc<Mutex<OpenRequestQueue>>,
    inspector: Arc<dyn PathInspectorPort>,
    notifier: Arc<dyn OpenRequestsNotifierPort>,
}

impl QueueOpenRequests {
    pub fn new(
        queue: Arc<Mutex<OpenRequestQueue>>,
        inspector: Arc<dyn PathInspectorPort>,
        notifier: Arc<dyn OpenRequestsNotifierPort>,
    ) -> Self {
        Self {
            queue,
            inspector,
            notifier,
        }
    }

    fn inspect(&self, texts: &[String], base_directory: &Path) -> Vec<(PathBuf, PathKind)> {
        texts
            .iter()
            .filter_map(|text| match parse_requested_path(text, base_directory) {
                Ok(path) => {
                    let kind = self.inspector.kind_of(&path);
                    Some((path, kind))
                }
                Err(error) => {
                    log::warn!("Ignored a path from another application: {error:?}");
                    None
                }
            })
            .collect()
    }
}

impl QueueOpenRequestsUseCase for QueueOpenRequests {
    fn execute(&self, input: OpenRequestInput) {
        let OpenRequestInput {
            mut texts,
            base_directory,
            intent,
        } = input;
        if texts.len() > MAX_PATHS_PER_CALL {
            log::warn!(
                "Ignored {} paths beyond the limit of {MAX_PATHS_PER_CALL} in one request",
                texts.len() - MAX_PATHS_PER_CALL
            );
            texts.truncate(MAX_PATHS_PER_CALL);
        }

        let requests = plan_requests(intent, self.inspect(&texts, &base_directory));
        if requests.is_empty() {
            return;
        }
        let total = requests.len();
        let accepted = lock(&self.queue).push_all(requests);
        if accepted < total {
            log::warn!(
                "Dropped {} requests because too many are waiting",
                total - accepted
            );
        }
        if accepted > 0 {
            self.notifier.requests_changed();
        }
    }
}

fn lock(queue: &Mutex<OpenRequestQueue>) -> MutexGuard<'_, OpenRequestQueue> {
    queue
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domains::open_requests::application::TakeOpenRequestsUseCase;
    use crate::domains::open_requests::application::use_cases::TakeOpenRequests;
    use crate::domains::open_requests::application::use_cases::fake_open_requests_notifier::FakeOpenRequestsNotifier;
    use crate::domains::open_requests::application::use_cases::fake_path_inspector::FakePathInspector;
    use crate::domains::open_requests::domain::limits::MAX_WAITING_REQUESTS;
    use crate::domains::open_requests::domain::{FailureReason, OpenIntent, OpenRequest};

    struct Harness {
        queue: QueueOpenRequests,
        take: TakeOpenRequests,
        notifier: Arc<FakeOpenRequestsNotifier>,
        base: PathBuf,
    }

    fn harness(inspector: FakePathInspector) -> Harness {
        let shared = Arc::new(Mutex::new(OpenRequestQueue::default()));
        let notifier = Arc::new(FakeOpenRequestsNotifier::default());
        Harness {
            queue: QueueOpenRequests::new(shared.clone(), Arc::new(inspector), notifier.clone()),
            take: TakeOpenRequests::new(shared),
            notifier,
            base: PathBuf::from("base"),
        }
    }

    fn input(harness: &Harness, texts: &[&str], intent: OpenIntent) -> OpenRequestInput {
        OpenRequestInput {
            texts: texts.iter().map(|text| text.to_string()).collect(),
            base_directory: harness.base.clone(),
            intent,
        }
    }

    #[test]
    fn an_open_folder_request_is_queued_and_the_window_is_notified() {
        let mut inspector = FakePathInspector::default();
        inspector.set(PathBuf::from("base").join("docs"), PathKind::Directory);
        let harness = harness(inspector);

        harness
            .queue
            .execute(input(&harness, &["docs"], OpenIntent::Open));

        assert_eq!(
            harness.take.execute(),
            vec![OpenRequest::Show {
                folder: harness.base.join("docs"),
                selection: vec![]
            }]
        );
        assert_eq!(harness.notifier.count(), 1);
    }

    #[test]
    fn refused_texts_queue_nothing_and_do_not_notify() {
        let harness = harness(FakePathInspector::default());

        harness.queue.execute(input(
            &harness,
            &["remote://nas/home", ""],
            OpenIntent::Reveal,
        ));

        assert!(harness.take.execute().is_empty());
        assert_eq!(harness.notifier.count(), 0);
    }

    #[test]
    fn missing_paths_become_failures_in_order() {
        let mut inspector = FakePathInspector::default();
        inspector.set(PathBuf::from("base").join("a.txt"), PathKind::File);
        let harness = harness(inspector);

        harness
            .queue
            .execute(input(&harness, &["gone", "a.txt"], OpenIntent::Open));

        assert_eq!(
            harness.take.execute(),
            vec![
                OpenRequest::Failed {
                    path: harness.base.join("gone"),
                    reason: FailureReason::Missing
                },
                OpenRequest::Show {
                    folder: harness.base.clone(),
                    selection: vec![harness.base.join("a.txt")]
                },
            ]
        );
    }

    #[test]
    fn reveals_in_one_folder_become_one_request() {
        let mut inspector = FakePathInspector::default();
        inspector.set(PathBuf::from("base").join("x"), PathKind::File);
        inspector.set(PathBuf::from("base").join("y"), PathKind::Directory);
        let harness = harness(inspector);

        harness
            .queue
            .execute(input(&harness, &["x", "y"], OpenIntent::Reveal));

        assert_eq!(
            harness.take.execute(),
            vec![OpenRequest::Show {
                folder: harness.base.clone(),
                selection: vec![harness.base.join("x"), harness.base.join("y")]
            }]
        );
    }

    #[test]
    fn only_the_first_paths_of_one_call_are_used() {
        let mut inspector = FakePathInspector::default();
        let names: Vec<String> = (0..MAX_PATHS_PER_CALL + 5)
            .map(|index| format!("file-{index}"))
            .collect();
        for name in &names {
            inspector.set(PathBuf::from("base").join(name), PathKind::File);
        }
        let harness = harness(inspector);
        let texts: Vec<&str> = names.iter().map(String::as_str).collect();

        harness
            .queue
            .execute(input(&harness, &texts, OpenIntent::Reveal));

        let requests = harness.take.execute();
        let OpenRequest::Show { selection, .. } = &requests[0] else {
            panic!("expected a folder request");
        };
        assert_eq!(selection.len(), MAX_PATHS_PER_CALL);
    }

    #[test]
    fn waiting_requests_are_capped() {
        let harness = harness(FakePathInspector::default());
        let calls = MAX_WAITING_REQUESTS / MAX_PATHS_PER_CALL + 1;
        for call in 0..calls {
            let names: Vec<String> = (0..MAX_PATHS_PER_CALL)
                .map(|index| format!("missing-{call}-{index}"))
                .collect();
            let texts: Vec<&str> = names.iter().map(String::as_str).collect();
            harness
                .queue
                .execute(input(&harness, &texts, OpenIntent::Open));
        }

        assert_eq!(harness.take.execute().len(), MAX_WAITING_REQUESTS);
    }

    #[test]
    fn requests_are_delivered_once() {
        let harness = harness(FakePathInspector::default());
        harness
            .queue
            .execute(input(&harness, &["gone"], OpenIntent::Open));

        assert_eq!(harness.take.execute().len(), 1);
        assert!(harness.take.execute().is_empty());
    }
}
