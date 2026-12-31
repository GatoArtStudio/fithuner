use crate::domains::open_requests::application::OpenRequestInput;

pub trait QueueOpenRequestsUseCase: Send + Sync {
    /// Reads the disk: call it off the main thread.
    fn execute(&self, input: OpenRequestInput);
}
