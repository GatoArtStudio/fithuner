/// The file a server key was recorded in: Fithuner's own file or the user's system known_hosts.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RecordSource {
    Fithuner,
    System,
}
