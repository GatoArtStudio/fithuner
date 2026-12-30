use crate::domains::native_drag::domain::{NativeDragError, NativeDragOutcome, NativeDragRequest};

pub type NativeDragFinishedCallback = Box<dyn Fn(NativeDragOutcome) + Send + 'static>;

pub trait NativeDragPort: Send + Sync {
    /// Hands the request to the operating system. Returns once the drag has started or failed to start.
    fn start(
        &self,
        request: NativeDragRequest,
        on_finished: NativeDragFinishedCallback,
    ) -> Result<(), NativeDragError>;
}
