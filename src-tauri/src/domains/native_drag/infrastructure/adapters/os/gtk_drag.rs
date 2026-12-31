use std::cell::{Cell, RefCell};
use std::path::PathBuf;
use std::rc::Rc;
use std::time::Duration;

use gtk::gdk::{self, DragAction};
use gtk::gdk_pixbuf::{Pixbuf, PixbufLoader};
use gtk::glib::{self, SignalHandlerId};
use gtk::prelude::*;
use tauri::WebviewWindow;

use super::DRAG_ICON;
use crate::domains::native_drag::application::{
    NativeDragFinishedCallback, NativeDragKeysCallback,
};
use crate::domains::native_drag::domain::{
    NativeDragKeys, NativeDragMode, NativeDragOutcome, NativeDragRequest,
};

const PRIMARY_BUTTON: i32 = 1;
const URI_TARGET_INFO: u32 = 0;
/// Tells GTK to start the drag at the current pointer position.
const CURRENT_POSITION: i32 = -1;
/// GTK keeps the keyboard during a drag and has no signal for the keys, so they are read this often.
const KEYS_INTERVAL: Duration = Duration::from_millis(50);

fn action_of(mode: NativeDragMode) -> DragAction {
    match mode {
        NativeDragMode::Copy => DragAction::COPY,
        NativeDragMode::Move => DragAction::MOVE,
    }
}

/// GTK sends nothing at all if a single URI is not plain ASCII, so every path is percent-encoded.
fn file_uris(paths: &[PathBuf]) -> Result<Vec<String>, glib::Error> {
    paths
        .iter()
        .map(|path| glib::filename_to_uri(path, None).map(|uri| uri.to_string()))
        .collect()
}

fn drag_icon() -> Option<Pixbuf> {
    let loader = PixbufLoader::new();
    loader.write(DRAG_ICON).ok()?;
    loader.close().ok()?;
    loader.pixbuf()
}

fn held_keys(display: &gdk::Display) -> Option<NativeDragKeys> {
    let state = gdk::Keymap::for_display(display)?.modifier_state();
    Some(NativeDragKeys {
        copy_key: state & gdk::ModifierType::CONTROL_MASK.bits() != 0,
        move_key: state & gdk::ModifierType::SHIFT_MASK.bits() != 0,
    })
}

/// Reports the keys now and every time they change, until the returned source is removed.
fn watch_keys(display: gdk::Display, on_keys_changed: NativeDragKeysCallback) -> glib::SourceId {
    let last = Cell::new(None);
    let report = move || {
        let keys = held_keys(&display);
        if let Some(keys) = keys.filter(|_| keys != last.get()) {
            on_keys_changed(keys);
        }
        last.set(keys);
    };
    report();
    glib::timeout_add_local(KEYS_INTERVAL, move || {
        report();
        glib::ControlFlow::Continue
    })
}

/// The `drag` crate is not used here because the versions that work with GTK 0.18 drop their data
/// handler on `drop-performed`, before the receiving application has asked for the files.
pub fn begin_drag(
    window: &WebviewWindow,
    request: NativeDragRequest,
    on_finished: NativeDragFinishedCallback,
    on_keys_changed: NativeDragKeysCallback,
) -> Result<(), String> {
    let window = window.gtk_window().map_err(|error| error.to_string())?;
    let uris = file_uris(&request.paths).map_err(|error| error.to_string())?;

    let targets = gtk::TargetList::new(&[]);
    targets.add_uri_targets(URI_TARGET_INFO);

    let handlers: Rc<RefCell<Vec<SignalHandlerId>>> = Rc::default();
    let outcome = Rc::new(Cell::new(NativeDragOutcome::Cancelled));

    let data_handler = window.connect_drag_data_get(move |_, _, data, _, _| {
        let uris: Vec<&str> = uris.iter().map(String::as_str).collect();
        data.set_uris(&uris);
    });
    let keys_watch: Rc<Cell<Option<glib::SourceId>>> = Rc::default();
    let end_handler = window.connect_drag_end({
        let handlers = handlers.clone();
        let outcome = outcome.clone();
        let keys_watch = keys_watch.clone();
        move |window, _| {
            if let Some(watch) = keys_watch.take() {
                watch.remove();
            }
            for handler in handlers.take() {
                window.disconnect(handler);
            }
            on_finished(outcome.get());
        }
    });
    handlers.borrow_mut().extend([data_handler, end_handler]);

    let Some(context) = window.drag_begin_with_coordinates(
        &targets,
        action_of(request.mode),
        PRIMARY_BUTTON,
        None::<&gdk::Event>,
        CURRENT_POSITION,
        CURRENT_POSITION,
    ) else {
        for handler in handlers.take() {
            window.disconnect(handler);
        }
        return Err("the system did not accept the drag".into());
    };

    keys_watch.set(Some(watch_keys(window.display(), on_keys_changed)));
    context.connect_drop_performed(move |_, _| outcome.set(NativeDragOutcome::Dropped));
    if let Some(icon) = drag_icon() {
        context.drag_set_icon_pixbuf(&icon, 0, 0);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encodes_spaces_accents_and_reserved_characters() {
        let uris = file_uris(&[
            PathBuf::from("/data/my file.txt"),
            PathBuf::from("/data/año #1 100%.txt"),
        ])
        .unwrap();

        assert_eq!(
            uris,
            vec![
                "file:///data/my%20file.txt",
                "file:///data/a%C3%B1o%20%231%20100%25.txt"
            ]
        );
    }

    #[test]
    fn rejects_paths_that_cannot_be_a_uri() {
        assert!(file_uris(&[PathBuf::from("relative.txt")]).is_err());
    }
}
