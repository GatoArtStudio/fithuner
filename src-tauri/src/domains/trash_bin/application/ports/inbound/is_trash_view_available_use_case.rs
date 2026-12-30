pub trait IsTrashViewAvailableUseCase: Send + Sync {
    fn execute(&self) -> bool;
}
