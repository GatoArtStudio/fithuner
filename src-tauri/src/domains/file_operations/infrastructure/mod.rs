mod adapters;

pub use adapters::{
    RemoteEntryWriter, RoutingEntryWriter, StdEntryWriter, StdOpeningFolders, SystemClock,
    SystemFileOpener, TrashCrateAdapter,
};
