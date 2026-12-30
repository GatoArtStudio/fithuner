# Path bar

The path bar above the file list shows the folder you are in as breadcrumbs. You can also type a path into it, to go to any folder quickly.

## How it works
- Click the empty area of the path bar, or press `Ctrl+L` (`Cmd+L` on macOS), or run "Edit path" in the command palette. The breadcrumbs turn into a text field with the whole path selected.
- `Enter` checks the path and goes there. `Esc` cancels. Clicking somewhere else cancels too, but switching to another application keeps the text, so you can copy a path from elsewhere and paste it back.
- After a successful change or `Esc`, the focus returns to the file list of that pane.
- A typed path is checked before anything changes, so a wrong path never replaces the folder on screen. If it is a file, Fithuner opens its folder and selects the file.
- Accepted text: surrounding spaces and one pair of quotes are removed, `~` and `~/Documents` mean your home folder, and a `file://` address is turned into a path. Repeated separators, `.` and `..` are cleaned up, and `..` never goes above the root.
- Breadcrumbs are still clickable and still drop targets for files.
- In the trash, the bar shows "Trash". Editing still works and starts at the folder underneath.

## Long paths
When the path is longer than the bar, the first folders are hidden behind a `…` button (choose it to type the path). The last folders stay visible, the bar always keeps an empty area at the right to click, and a very long folder name is cut with an ellipsis. Resizing the pane updates this.

## Errors
Errors appear under the bar and stay until you type again or cancel.
- "Type a full path, such as /home or ~/Documents" (on Windows: "such as C:\Users or ~\Documents"): the text is not an absolute path.
- "This folder does not exist": the folder is not there.
- Other errors (for example a folder you may not read) show the reason from the system.

## Configuration
No settings. Typed paths and the edit state are not saved.

## Operating it
- If `Ctrl+L` does nothing, a dialog or the settings screen is open, or a file is being renamed. Close it first.
- On Windows and macOS, paths are cleaned up in the same way as on Linux, but the drive and network path rules are only tested on Linux so far.
