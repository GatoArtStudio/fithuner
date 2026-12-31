use crate::domains::native_drag::application::ports::{
    NativeDragFinishedCallback, NativeDragKeysCallback,
};
use crate::domains::native_drag::domain::{NativeDragError, NativeDragRequest};

pub trait StartNativeDragUseCase: Send + Sync {
    /// Starts a drag of real files that other applications can receive.
    /// `on_finished` runs once, when the drag ends.
    fn execute(
        &self,
        request: NativeDragRequest,
        on_finished: NativeDragFinishedCallback,
        on_keys_changed: NativeDragKeysCallback,
    ) -> Result<(), NativeDragError>;
}
