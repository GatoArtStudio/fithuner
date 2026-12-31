use std::collections::VecDeque;

use crate::domains::open_requests::domain::OpenRequest;
use crate::domains::open_requests::domain::limits::MAX_WAITING_REQUESTS;

#[derive(Debug, Default)]
pub struct OpenRequestQueue {
    requests: VecDeque<OpenRequest>,
}

impl OpenRequestQueue {
    /// Adds the requests in order while there is room and returns how many were accepted.
    pub fn push_all(&mut self, requests: Vec<OpenRequest>) -> usize {
        let mut accepted = 0;
        for request in requests {
            if self.requests.len() >= MAX_WAITING_REQUESTS {
                break;
            }
            self.requests.push_back(request);
            accepted += 1;
        }
        accepted
    }

    pub fn take_all(&mut self) -> Vec<OpenRequest> {
        self.requests.drain(..).collect()
    }
}
