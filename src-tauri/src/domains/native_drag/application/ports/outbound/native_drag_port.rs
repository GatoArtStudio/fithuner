use crate::domains::native_drag::domain::{
    NativeDragError, NativeDragKeys, NativeDragOutcome, NativeDragRequest,
};

pub type NativeDragFinishedCallback = Box<dyn Fn(NativeDragOutcome) + Send + 'static>;

/// Runs when the drag starts and every time the keys change, on the systems that report them.
pub type NativeDragKeysCallback = Box<dyn Fn(NativeDragKeys) + Send + 'static>;

pub trait NativeDragPort: Send + Sync {
    /// Hands the request to the operating system. Returns once the drag has started or failed to start.
    fn start(
        &self,
        request: NativeDragRequest,
        on_finished: NativeDragFinishedCallback,
        on_keys_changed: NativeDragKeysCallback,
    ) -> Result<(), NativeDragError>;
}
