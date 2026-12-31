use std::sync::{Arc, Mutex, MutexGuard};

use crate::domains::open_requests::application::TakeOpenRequestsUseCase;
use crate::domains::open_requests::domain::{OpenRequest, OpenRequestQueue};

pub struct TakeOpenRequests {
    queue: Arc<Mutex<OpenRequestQueue>>,
}

impl TakeOpenRequests {
    pub fn new(queue: Arc<Mutex<OpenRequestQueue>>) -> Self {
        Self { queue }
    }
}

impl TakeOpenRequestsUseCase for TakeOpenRequests {
    fn execute(&self) -> Vec<OpenRequest> {
        lock(&self.queue).take_all()
    }
}

fn lock(queue: &Mutex<OpenRequestQueue>) -> MutexGuard<'_, OpenRequestQueue> {
    queue
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}
