mod inbound;
mod outbound;

pub use inbound::{
    IsTrashViewAvailableUseCase, ListTrashUseCase, OpenSystemTrashUseCase,
    PurgeTrashedEntriesUseCase, RestoreTrashedEntriesUseCase,
};
pub use outbound::{SystemTrashOpenerPort, TrashBinPort};
