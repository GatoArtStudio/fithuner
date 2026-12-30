#[cfg(not(target_os = "linux"))]
mod drag_crate_drag;
#[cfg(target_os = "linux")]
mod gtk_drag;
mod os_drag_adapter;

pub use os_drag_adapter::OsDragAdapter;

const DRAG_ICON: &[u8] = include_bytes!("../../../../../../icons/32x32.png");
