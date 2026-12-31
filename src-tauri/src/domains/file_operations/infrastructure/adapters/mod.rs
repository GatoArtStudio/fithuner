mod desktop;
mod file_system;
mod opening;
mod remote_files;
mod routing_entry_writer;
mod trash;

pub use desktop::SystemFileOpener;
pub use file_system::StdEntryWriter;
pub use opening::{StdOpeningFolders, SystemClock};
pub use remote_files::RemoteEntryWriter;
pub use routing_entry_writer::RoutingEntryWriter;
pub use trash::TrashCrateAdapter;
