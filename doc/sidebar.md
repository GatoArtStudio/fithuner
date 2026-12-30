# Sidebar

The left column with the places of the system and the folders the user has pinned.

## How it works
- The places (home, desktop, documents, drives and so on) come from the operating system and cannot be changed.
- Pinned folders appear under "Pinned", in the order the user chooses. Clicking one opens it in the active pane, and files can be dropped on it.
- A folder is pinned from its context menu, from the context menu of an empty area (it pins the current folder) or from the command palette.
- The context menu of a pinned folder (right click, `Menu` or `Shift+F10`) moves it up or down and unpins it.
- A pinned folder that no longer exists stays in the list, because it may be on a drive that is not connected. Opening it shows the usual error.

## Configuration
File: `settings.json` in the configuration folder of the system (`~/.config/fithuner` on Linux).
| Key | Default | Meaning |
|-----|---------|---------|
| `sidebar.pinnedFolders` | `[]` | Absolute paths in the order they are shown. At most 50; relative and repeated paths are ignored |

## Limits
- Pinned folders cannot be renamed or reordered by dragging.
- Dropping a folder on the sidebar moves files as always; it does not pin the folder.
