use std::sync::atomic::{AtomicUsize, Ordering};

use crate::domains::open_requests::application::OpenRequestsNotifierPort;

#[derive(Default)]
pub struct FakeOpenRequestsNotifier {
    notifications: AtomicUsize,
}

impl FakeOpenRequestsNotifier {
    pub fn count(&self) -> usize {
        self.notifications.load(Ordering::SeqCst)
    }
}

impl OpenRequestsNotifierPort for FakeOpenRequestsNotifier {
    fn requests_changed(&self) {
        self.notifications.fetch_add(1, Ordering::SeqCst);
    }
}
