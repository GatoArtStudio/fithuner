use crate::domains::shared_kernel::location::Location;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EntryMove {
    pub from: Location,
    pub to: Location,
}
