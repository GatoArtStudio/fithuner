# Fithuner

A cross-platform file explorer focused on UI and UX, built with Tauri, React and TypeScript.

## Highlights
- Fast, virtualized folder browsing with sidebar places, an editable path bar and back/forward history
- Pin any folder to the sidebar and put your pinned folders in the order you like
- Trash in the sidebar: see what you deleted, restore it or delete it for good (Linux and Windows; on macOS it opens Finder)
- Browse servers over SFTP from the sidebar, with passwords kept in the system keychain, and create, rename, copy, move and delete files there
- Open, create, rename and trash files and folders, with a context menu and inline rename
- Copy, cut, paste and move with progress, cancellation and conflict resolution (replace, skip, keep both)
- Drag and drop between folders, tabs, the sidebar and breadcrumbs, and drop files from other apps to copy them
- System clipboard integration for files
- Undo and redo (`Ctrl+Z`, `Ctrl+Shift+Z`) for rename, create, move, copy and move to trash
- Folders refresh on their own when other programs change them, and your tabs come back after a restart
- Tabs and a split view with two panes side by side: every tab keeps its own folder, history, selection and search, and files can be dragged or sent from one pane to the other
- Search by name in the current folder and its subfolders, with type filters and results that stream in while the search runs. Results work like the files of a folder: select, rename, copy, cut, move to trash, delete or drag them, and they stay up to date as you change files
- Command palette (`Ctrl+K`) to run any command, jump to a folder or place, or type a path
- Configurable file preview in a resizable side or bottom panel, plus Quick Look with `Space`: images, text and code with syntax highlighting, Markdown, JSON, CSV, PDF, audio, video and folders
- Settings screen (`Ctrl+,`) with ten themes (Light, Dark, Black, Nord, Dracula, Catppuccin, Tokyo Night, Gruvbox, Solarized) or the one of your system, hidden files, trash confirmation and a Preview section to switch each file type on or off and set size limits
- Updates from Settings: Fithuner tells you when a new version exists and you choose when to download and install it

## Requirements
- [Node.js](https://nodejs.org) LTS and [pnpm](https://pnpm.io)
- [Rust](https://rustup.rs) stable
- Tauri system dependencies for your OS: see the [Tauri prerequisites](https://tauri.app/start/prerequisites/)

## Getting started
```bash
pnpm install
pnpm tauri dev
```

## Scripts
| Command | Description |
| --- | --- |
| `pnpm tauri dev` | Run the desktop app with hot reload |
| `pnpm tauri build` | Build installers for the current OS |
| `pnpm dev` | Run only the web frontend in the browser (Tauri commands are unavailable) |
| `pnpm lint` | Lint the frontend |
| `pnpm typecheck` | Type-check the frontend |
| `pnpm test` | Run frontend tests |
| `cargo test --manifest-path src-tauri/Cargo.toml` | Run backend tests |

## Keyboard shortcuts
| Shortcut | Action |
| --- | --- |
| `Alt+←` / `Alt+→` | Back / forward |
| `Alt+↑` | Go to parent folder |
| Mouse back / forward buttons | Back / forward in the pane under the pointer |
| `F5` | Refresh |
| `↑` `↓` `Home` `End` `PageUp` `PageDown` | Move selection (hold `Shift` to select a range) |
| `Shift` + click | Select everything from the last picked item to this one |
| `Ctrl` + click | Add an item to the selection or take it out |
| `Ctrl+Shift` + click | Add a range to the selection |
| `Ctrl+A` / `Ctrl+Shift+A` | Select all / invert the selection |
| `Ctrl+H` | Show or hide hidden files in this tab |
| `Enter` | Open selected folder |
| `Esc` | Clear selection |
| `F2` | Rename selected entry |
| `Delete` | Move selection to trash |
| `Shift+Delete` | Delete selection permanently (asks first) |
| `Delete` in the trash | Delete the selected items for good (asks first) |
| `Ctrl+Shift+N` | New folder |
| `Ctrl+Alt+N` | New file |
| `Menu` / `Shift+F10` / right click | Context menu |
| `Ctrl+C` / `Ctrl+X` / `Ctrl+V` | Copy / cut / paste files |
| `Ctrl+,` | Open settings |
| `Ctrl+Z` / `Ctrl+Shift+Z` (or `Ctrl+Y`) | Undo / redo the last file operation |
| `Ctrl+T` / `Ctrl+W` | New tab / close tab |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` (or `Ctrl+PageDown` / `Ctrl+PageUp`) | Next / previous tab |
| `Ctrl+1` ... `Ctrl+9` | Go to that tab (`Ctrl+9` goes to the last one) |
| `Ctrl+\` | Split view on / off |
| `F6` | Switch to the other pane |
| `Ctrl+F` | Search this folder and its subfolders |
| `Esc` in the search results | Clear the selection, then close the search |
| `Ctrl+L` | Type a path in the path bar |
| `Ctrl+K` / `Ctrl+Shift+P` | Command palette |
| `Space` | Quick Look of the selected file (`↑` `↓` browse, `Space` or `Esc` close) |
| `Alt+P` | Show or hide the preview panel |
| Drag | Move to the folder under the pointer |
| `Ctrl` + drag | Copy instead of move |
| Hold a drag over a tab | Open that tab, to drop inside one of its folders |
| Drag a tab | Reorder it, move it to the other pane, or split the view with it |
| Drag out of the window | Drag the files to another application (copy by default, `Shift` offers move) |
| `Esc` while dragging | Cancel the drag |

## Notes
- The path bar works like Windows Explorer: click its empty area or press `Ctrl+L` to type a folder path (`~` and file URLs work too). `Enter` goes there, `Esc` cancels. Long paths hide their first folders behind a `…` button. See [Path bar](doc/path-bar.md).
- Copied files go to the system clipboard, so you can paste them in other file managers. The "cut" state is only known to Fithuner: pasting cut files elsewhere copies them.
- On Linux the clipboard works on X11 and Wayland. If the system clipboard is unavailable, Fithuner keeps the files in memory so copy and paste still work inside the app.
- Dragging files out of Fithuner into other apps uses the operating system drag, see "Drag and drop". It has been tried on Linux (Wayland) only; Windows and macOS are untested.

## Drag and drop
- Inside Fithuner, drag files onto a folder, a tab, the sidebar, a breadcrumb or the other pane. They move; hold `Ctrl` to copy.
- Drop on a tab to use the folder it shows, or hold the files over it for a moment to open it and drop in one of its folders.
- Keep dragging past the edge of the window to hand the files to the system: you can drop them on a browser, a chat, an editor or another file manager. By default the other application receives a copy, and holding `Shift` offers a move.
- On Linux, touching the edge of the window is enough, so a dock or panel drawn over Fithuner opens to receive the files.
- Files dropped into Fithuner from other applications are copied into the folder under the pointer, or into the current folder.
- Dropping into another application is up to that application, so the result depends on it. If dragging out does not start, a message says so.

## Pinned folders
- Right click a folder and choose "Pin to sidebar", or right click an empty area to pin the folder you are in. The command palette can do it too.
- Right click a pinned folder to move it up or down, or to unpin it. You can drop files on it like on any other folder.

## Trash
- "Trash" in the sidebar shows the system trash in the active pane, with the last deleted items first. Going to any folder closes it.
- Select items (`Shift` or `Ctrl` + click for several, `Ctrl+A` for all) and choose "Restore" or "Delete permanently". "Empty trash" deletes everything on the list. Deleting for good always asks first and cannot be undone.
- Restoring never overwrites: if an item with that name already exists in the original folder, you get a message and the item stays in the trash.
- On macOS, "Trash" opens the trash in Finder.

## Servers (SFTP)
- "Add connection" under Network in the sidebar saves a server and opens it like any other folder. Sign in with a password, an SSH key file or your SSH agent.
- The first time, Fithuner shows the fingerprint of the server and asks you to confirm it. If it changes later, Fithuner refuses to connect.
- Passwords are only saved when you ask for it, in the system keychain. After a restart nothing connects on its own.
- You can browse folders on a server, create, rename, copy, move and delete files there. Deleting is always permanent, because a server has no trash: Fithuner asks first, even when the trash confirmation is off.
- Preview and open files on a server: text, code, Markdown, JSON, CSV and images can be previewed, and opening a file downloads a copy to a private folder and opens that copy. Changes to the copy are not uploaded to the server. Search, the trash and dragging files to other applications do not work on servers yet. Copy and paste of server files stay inside Fithuner, not the system clipboard.
- Folders reload after a change, but there is no automatic refresh: press `F5` to see changes made by other programs. See [Remote connections](doc/remote-connections.md).

## Tabs and split view
- Each pane has its own tab bar. A new tab opens in the folder you are in; right click a tab to duplicate it, move it to the left or right side, or close the others. Middle click closes a tab.
- Drag a tab along its bar to reorder it. Drop it on the other pane's tab bar to place it there, at the position under the pointer. Drop it on the files of a single pane to split the view, with the tab on the side of the half under the pointer. Drop it on the files of the other pane to move it there. `Esc` puts a dragged tab back.
- `Ctrl+\` (or the split button in the toolbar) opens a second pane on the right and `Ctrl+\` again merges the tabs back. Drag the divider, or focus it and use `←` `→`, to resize the panes between 20% and 80%.
- The pane you click is the active one: the sidebar, the preview panel, Quick Look, the keyboard shortcuts and the command palette work on its current tab.
- Drag files onto the other pane (its empty area drops into its current folder), or use "Copy to the other pane" and "Move to the other pane" in the command palette.
- Changes made in one pane refresh every pane, so a folder open in both always shows the latest files.
- The next time you open Fithuner it brings back the tabs, folders, split view and divider position you had (history, sort order and selection start clean). A folder that no longer exists opens Home instead. Turn it off in Settings > General ("Restore tabs on startup").

## Undo and redo
- `Ctrl+Z` undoes the last file operation and `Ctrl+Shift+Z` (or `Ctrl+Y`) redoes it. They are also in the command palette ("Undo moving ..."). A short message tells you what was undone.
- Covered: rename, new file or folder, move (including drag and drop between folders and panes), copy and paste, and move to trash. Permanent deletion cannot be undone, so it still asks first.
- Undo never overwrites or deletes anything for good: if the name is taken, the file changed in the meantime or it cannot be restored, you get a message and the file stays as it is. Pasting over an existing file with "replace" cannot be undone.
- Restoring from the trash works on Linux and Windows; macOS cannot restore items yet. Moving an item back to a folder on another drive is not supported.
- The last 50 operations are kept while the app is open.

## Opening from other applications
`fithuner <path>` and "Show in folder" of other applications open the folder in the running window. On Linux, Fithuner takes these requests once it is the default folder application. See [Opening from other applications](doc/open-from-apps.md).

## Live folder updates
- Folders that are open in any tab update by themselves when files are created, renamed or deleted by other programs, keeping your selection. Turn it off in Settings > General ("Update folders automatically").
- Only the folders you are looking at are watched (not their subfolders). Some network or virtual file systems do not report changes; press `F5` there.

## Search
- `Ctrl+F` opens the search bar. Type to search by name (case and accents are ignored; every word must appear in the name). Results appear as they are found and show the folder they are in.
- Filter by type (folders, files, images, documents, audio, video, archives, code) and choose whether to include hidden items.
- `Enter` or double click opens a result (a folder opens in the explorer), `Ctrl+Enter` shows it in its folder, `Esc` closes the search. The preview panel and Quick Look follow the selected result.
- Results can be selected like the entries of a folder: `Ctrl` or `Shift` with the mouse or arrow keys, `Ctrl+A` for all, `Ctrl+Shift+A` to invert. Nothing is selected when the results arrive. The first result is only a suggestion for `Enter` and the preview.
- The right click menu of a result offers Open, Show in folder, Cut, Copy, Paste into folder (for folders), Pin to sidebar (for folders), Rename, Move to trash and Delete permanently. `F2`, `Delete`, `Shift+Delete`, `Ctrl+C`, `Ctrl+X`, `Ctrl+Z` and `Ctrl+Shift+Z` work on the selected results. New folder, New file and Paste work in folders only, not in the results.
- Renamed, moved, trashed and deleted files change the results at once. A copy adds nothing, and undo or redo runs the search again.
- Searches look at names only (not file contents) and stop after 10,000 results.

## Command palette
- `Ctrl+K` (or `Ctrl+Shift+P`) lists the available commands with their shortcuts. Type a few letters to filter them.
- Type a path (`/etc`, `~/Pictures`, `C:\Users`) to jump to it, pick a place or a recent folder, or choose "Search for ..." to search for the text you typed.
- Commands that need a selection only appear when something is selected.

## Preview
- Images zoom with the mouse wheel (around the pointer) and move when you drag them, in the side panel and in Quick Look. Double click or "Fit" returns to the fitted view.
- The panel follows the selected file; drag its edge (or focus it and use the arrow keys) to resize it. Move it to the bottom in Settings > Preview.
- Each file type can be turned off and has a size limit. Text is cut at the limit, PDFs and images over the limit offer "Preview anyway", and other types offer "Open with default app".
- Files on a server: text and images are downloaded for the preview only (images over 20 MB are not). Video, audio, PDF and other files show their name, size and date with "Open", which downloads a copy first.
- Markdown is sanitized before it is shown, and links are never followed from the preview.
- Audio and video codecs depend on your system. On Linux you may need the GStreamer plugins for some formats.
- Office documents, archives and fonts are not previewed yet.

## Settings
Settings are saved as JSON in your OS config folder (`~/.config/fithuner/settings.json` on Linux, `%APPDATA%\fithuner` on Windows, `~/Library/Application Support/fithuner` on macOS). Missing or invalid values fall back to defaults, so deleting the file is a safe reset.

## Updates
- On startup Fithuner checks, by default, whether a new version exists (it only requests a small `latest.json`; turn it off in Settings > Updates). If there is one, the settings gear shows a dot and Settings > Updates shows the version and its release notes.
- Nothing is downloaded or installed until you press **Download update**, then **Install and restart**. "Download updates automatically" is available but off by default; even then the app never restarts on its own.
- Updates are signed and verified before they are installed. Self-updating works for AppImage (Linux), the Windows installers and the macOS app. Other installs (for example a distro package) show **Open release page** instead.

## Releasing
1. Bump the version in `package.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock` and `src-tauri/tauri.conf.json` (the release workflow checks that they match the tag), and write the release notes in `doc/releases/v<version>.md`. The app shows them in Settings > Updates; the workflow stops if the file is missing.
2. Merge to `main`, then push a tag such as `v0.2.0`.
3. The `Release` workflow builds Linux, Windows and macOS installers, signs the update artifacts and creates a **draft** release with `latest.json`.
4. Check the draft and **publish** it. Editing the notes on GitHub does not change the ones the app shows, which come from `latest.json`. Until it is published, `latest.json` is not public and apps cannot see the update.
- Signing needs the repository secrets `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. The matching public key lives in `src-tauri/tauri.conf.json`. A local `pnpm tauri build` also needs `TAURI_SIGNING_PRIVATE_KEY` because the update artifacts are signed.
- To test updates locally, debug builds accept `FITHUNER_UPDATE_ENDPOINT` (a URL to a `latest.json`) and `FITHUNER_UPDATE_PUBKEY` (the public key that signed the artifact).

## Project structure
- `src-tauri/src/domains/<scope>/`: Rust backend, hexagonal architecture per business scope
- `src/<feature>/`: React frontend, screaming architecture per feature

## License
MIT © GatoArtStudio
