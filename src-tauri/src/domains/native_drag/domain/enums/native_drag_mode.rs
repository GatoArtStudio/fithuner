/// What the drag offers to the application that receives the files.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NativeDragMode {
    Copy,
    Move,
}
