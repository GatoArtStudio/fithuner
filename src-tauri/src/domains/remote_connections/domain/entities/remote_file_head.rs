/// The first bytes of a server file, read without asking for more than the limit.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RemoteFileHead {
    pub bytes: Vec<u8>,
    /// True when the server reported the end of the file inside the limit, so `bytes` is the whole file.
    pub reached_end: bool,
    /// The size the server announced. It is a hint only and is never used to decide how much to read.
    pub announced_size_in_bytes: u64,
}
