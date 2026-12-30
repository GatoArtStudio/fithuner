# Sidebar

The left column with the places of the system, the folders the user has pinned and the trash.

## How it works
- The places (home, desktop, documents, drives and so on) come from the operating system and cannot be changed.
- Pinned folders appear under "Pinned", in the order the user chooses. Clicking one opens it in the active pane, and files can be dropped on it.
- A folder is pinned from its context menu, from the context menu of an empty area (it pins the current folder) or from the command palette.
- The context menu of a pinned folder (right click, `Menu` or `Shift+F10`) moves it up or down and unpins it.
- A pinned folder that no longer exists stays in the list, because it may be on a drive that is not connected. Opening it shows the usual error.

### Trash
- "Trash" shows the system trash inside the active pane, in place of the folder. Any navigation closes it. It is not part of the back and forward history, and it is not restored after a restart.
- Each item shows its name, original folder, deletion date and size (files only), newest first. The list reloads when it opens, after each action and when the window gets the focus.
- "Restore" returns items to their original folder. It never overwrites: if the name is taken, the item stays in the trash.
- "Delete permanently" (`Delete`) and "Empty trash" always ask first. Emptying deletes only the items that were on the list when it asked, not the ones that arrive later.
- While the trash is open, the shortcuts and commands that work on files do nothing, so the hidden folder cannot be changed by mistake.

## Configuration
File: `settings.json` in the configuration folder of the system (`~/.config/fithuner` on Linux).
| Key | Default | Meaning |
|-----|---------|---------|
| `sidebar.pinnedFolders` | `[]` | Absolute paths in the order they are shown. At most 50; relative and repeated paths are ignored |

## Limits
- On macOS "Trash" opens Finder, because the system offers no way to list or restore items to the library Fithuner uses.
- Items inside the trash cannot be opened or previewed, and they are only restored to their original folder.
- On Linux, a trashed link that points to a folder cannot be restored: a message says so and the link stays in the trash.
- On Linux, if a trash information file (`.trashinfo`) is damaged, the trash shows an error with its path until that file is fixed or removed.
- On Linux, items in a trash whose `files` or `info` folder is a link are not shown, because deleting them could remove files outside the trash.
- Pinned folders cannot be renamed or reordered by dragging.
- Dropping a folder on the sidebar moves files as always; it does not pin the folder.
