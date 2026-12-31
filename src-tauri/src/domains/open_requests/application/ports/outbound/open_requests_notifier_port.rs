pub trait OpenRequestsNotifierPort: Send + Sync {
    /// Tells the window that requests are waiting. It carries no content: the window takes them.
    fn requests_changed(&self);
}
