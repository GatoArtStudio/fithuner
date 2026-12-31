# Architecture

Fithuner is a Tauri 2 app: a Rust backend and a React + TypeScript frontend that talk through Tauri commands and events.

## Backend (`src-tauri/src`)
One folder per business scope under `domains/` (directory browsing, file operations, file transfer, file clipboard, file preview, folder search, folder watching, places, settings, app updates, and a shared kernel). Each scope has `domain/`, `application/` (ports and use cases) and `infrastructure/` (adapters). Tauri commands live in `interface/tauri/<scope>/` and `lib.rs` wires everything together.

Dependencies point inward: commands depend on inbound ports, use cases depend on outbound ports, the domain depends on nothing. A scope never imports another scope's infrastructure.

## Frontend (`src`)
One folder per feature (browsing, navigation, workspace with tabs and panes, undo history, preview, search, palette, settings and so on). Each feature has `domain/`, `application/` (gateways and stores), `infrastructure/` and `presentation/`, and exposes a public API through `index.ts`. `src/app` creates the stores, one browsing session per tab, and the bindings between features.

## Where state lives
- Global: settings, clipboard, transfers, undo history, preview, command palette, updates.
- Per tab: folder listing, history, sort, selection and search.
- The tab layout is saved in the webview's local storage; settings are saved in `settings.json` in the OS config folder.

## Locations
The backend names files and folders with `Location` (`domains/shared_kernel/location`): a local path, or an absolute path on a saved connection. The window sees text: local paths as they are, and remote ones as `remote://<connection id>/<path>`. Commands parse that text, and the shared path rules of the frontend live in `src/shared/locations`. `RoutingFileSystem` sends each listing to the disk or to the server session. File operations and transfers accept remote locations for create, rename, delete, copy and move. The preview reads text and images from a server, and opening a server file goes through a private copy. Trash, search, watching, the system clipboard and native drag still reject them. The names a person sees come from `describeLocation`, `describePath` and `describeLocationsIn` in `src/shared/locations`: a server folder is shown as "<connection name>/path", never as `remote://` text or the connection id. Server paths never reach the trash (`withoutServerTrash`) and never enter the undo history.

Themes are blocks of design tokens in `src/shared/styles` (`tokens.css` for light and dark, `themes.css` for the rest), chosen with `data-theme`. A test checks that every theme has the same tokens and readable contrast. To add one, write its block and add its id to the list in `src/settings`, and to the Rust enum, model, mapper and DTO of the settings.

The selection rules (ranges, anchor and cursor) are pure functions in `src/shared/selection`, used by the folder list and the trash. The last selected item is the cursor: preview, keyboard and scroll follow it.

## Checks
See the commands in the README and in `AGENTS.md`. CI runs them on Linux, Windows and macOS.
