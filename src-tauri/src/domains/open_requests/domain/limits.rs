/// Paths taken from one call (command line or D-Bus message). The rest is ignored.
pub const MAX_PATHS_PER_CALL: usize = 20;

/// Requests waiting for the window. Requests beyond this are dropped.
pub const MAX_WAITING_REQUESTS: usize = 100;
