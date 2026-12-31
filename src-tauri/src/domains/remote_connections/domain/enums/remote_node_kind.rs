/// What an entry is, read without following links.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RemoteNodeKind {
    File,
    Directory,
    Symlink,
    /// A FIFO, socket or device. It can be deleted as a file but never read.
    Other,
}
