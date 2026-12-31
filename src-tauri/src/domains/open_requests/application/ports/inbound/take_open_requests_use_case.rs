use crate::domains::open_requests::domain::OpenRequest;

pub trait TakeOpenRequestsUseCase: Send + Sync {
    fn execute(&self) -> Vec<OpenRequest>;
}
