/// The keys that choose between copy and move, as they are held during a system drag.
// Only the Linux adapter can read them so far.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct NativeDragKeys {
    pub copy_key: bool,
    pub move_key: bool,
}
