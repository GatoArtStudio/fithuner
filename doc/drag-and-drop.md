# Drag and drop

Moving files with the mouse, inside Fithuner and between Fithuner and other applications.

## How it works
- Inside the window the drag is drawn by Fithuner: the dragged items follow the pointer and the folder, sidebar entry or breadcrumb under it is highlighted. Releasing moves the items there, or copies them with `Ctrl`. `Esc` cancels.
- When the pointer leaves the window with the button still held, Fithuner ends its own drag and starts a drag of the operating system with the same files. Any application that accepts files can receive them.
- The drag out offers a copy. Holding `Shift` when the pointer leaves the window offers a move; whether the other application moves or copies is its decision.
- Files dragged in from other applications are always copied into the folder under the pointer (or the current folder).
- When the system drag ends, every open folder is reloaded.

## Limits
- At most 500 items per drag. Items that no longer exist are skipped.
- Search results cannot be dragged yet.
- Windows and macOS behavior has not been checked by hand.

## Operating it
- If a message says dragging out is unavailable, the system refused to start the drag. Try again, and check that the application you drop on accepts files.
