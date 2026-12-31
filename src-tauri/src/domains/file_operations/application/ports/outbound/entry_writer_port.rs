use crate::domains::file_operations::domain::FileOperationError;
use crate::domains::shared_kernel::location::Location;

pub trait EntryWriterPort: Send + Sync {
    fn entry_exists(&self, path: &Location) -> Result<bool, FileOperationError>;
    fn list_entry_names(&self, directory: &Location) -> Result<Vec<String>, FileOperationError>;
    fn create_file(&self, path: &Location) -> Result<(), FileOperationError>;
    fn create_directory(&self, path: &Location) -> Result<(), FileOperationError>;
    fn rename(&self, from: &Location, to: &Location) -> Result<(), FileOperationError>;
    fn delete_permanently(&self, path: &Location) -> Result<(), FileOperationError>;
}
