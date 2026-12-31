# Remote connections

Open a folder on a server over SFTP as if it were another folder, with the same tabs, panes and path bar. Files on a server can be created, renamed, copied, moved and deleted, previewed and opened. Search comes later.

## How it works
- "Add connection" under Network in the sidebar opens the form. Click a saved server to connect. Right click it (or press `Shift+F10`) to edit, disconnect, forget its identity or remove it.
- The path bar shows the name of the connection first. Typing in it goes to a path on that server.
- If the server cuts the connection, its tabs stay where they were with a "Connect" button. The same happens after a restart: nothing connects on its own.
- Search, the trash, folder watching and dragging files out to other applications do not work on servers yet. Press `F5` to refresh.

## Preview and opening
- **Preview.** Text, code, Markdown, JSON and CSV files are read from the server, and images are downloaded, for the preview panel and Quick Look. Arrow keys move through files without a download for each one: a file is read once it stays selected for a moment.
- **Markdown** shows only images embedded in the file. Other images show their alternative text, because their address could reach files on this computer or another server.
- **Images** over 20 MB are not downloaded for a preview; they show a message with "Open". Video, audio, PDF and other files are not previewed on a server: they show their name, size and date with "Open". A folder shows its name and date only.
- **Stale answers.** A file that is no longer selected when its content arrives is ignored, and the downloaded image is released when another file is selected.
- **Open.** `Enter`, a double click, the context menu and "Open" download the file to a new private folder on this computer, show its progress and can be cancelled. The copy is then opened with the default app. A cancelled or failed download opens nothing.
- **Changes are not uploaded.** Fithuner shows "Opened a copy of <name>. Changes are not uploaded to the server". Saving the copy does not change the file on the server.
- **Programs are not downloaded.** Files that the system would run are refused before any download: programs, installers and libraries on every system, and scripts (`.bat`, `.ps1`, `.vbs`, `.js`, `.sh`, `.py` and similar) on Windows only, where opening them runs them. On Linux and macOS, scripts open in an editor.
- **Not in undo.** An open is a copy, so it is not in the undo history, shows no "Copied" message and does not reload the server folders.

## Changing files on a server
- **Deleting is permanent.** A server has no trash. `Delete`, `Shift+Delete`, the context menu and the palette ask "Delete permanently from <connection name>?" every time, even when the trash confirmation is off. The context menu of a server file has no "Move to trash".
- **Copy and cut stay in Fithuner.** Server files are never put on the system clipboard. Pasting uses the files you copied in Fithuner, unless you copy files in another application afterwards: then those are pasted.
- **Drag and drop.** Between the disk and a server, or between two servers, a drop copies. Hold `Shift` to move. Inside one server, and on the disk, a drop moves and `Ctrl` copies, as before. The drag label shows which one happens.
- **Undo.** Changes to server files are not in the undo history. Undo and redo keep working for local files.
- **Refresh.** When a change or a transfer ends, every open tab that shows an affected server folder reloads and keeps its selection.
- **Disconnected.** While a server is disconnected, its tabs allow no change. Connect again to change files.

### Server identity
- The first time, Fithuner shows the fingerprint and connects only if you accept it. Compare it with the one your administrator gives you.
- Accepted keys go to Fithuner's own `known_hosts`. Yours, `~/.ssh/known_hosts`, is read and never changed.
- If a server shows a key other than the recorded one, Fithuner does not connect and there is no button to go on. Check the server first. Then use "Forget server identity", or remove the line from `~/.ssh/known_hosts` if the key was recorded there.
- Nothing secret is sent before the identity has been checked.

### Passwords
- "Remember in the system keychain" saves the password, or the passphrase of the key, in the keychain of the system. Without a keychain, Fithuner says so and asks every time.
- A saved password belongs to that server, port, user and sign in method. Changing any of them means typing it again.
- "Browse…" next to "Key file" opens the system file dialog. Choosing a public key (`.pub`) uses the private key next to it, and a path that starts with `~/` is saved with your home folder.

## Configuration
The files are in the same folder as `settings.json`. Neither holds passwords.
| File | Content |
|------|---------|
| `connections.json` | The saved connections |
| `known_hosts` | The server keys you accepted, in the OpenSSH format |

## Operating it
- **"A known hosts file has a line for this server that cannot be read"**: fix or remove that line in `~/.ssh/known_hosts`.
- **"The connections file is damaged"**: the file is left as it is, with a copy in `connections.damaged.json`. Fix it or move it away to save connections again.
- **SSH agent**: Fithuner uses `SSH_AUTH_SOCK` on Linux and macOS, and the OpenSSH agent or Pageant on Windows. It tries the first five keys.
- **Not supported**: SHA-1 RSA signatures, server certificates, `~/.ssh/config`, jump hosts and sign in with several questions (such as a one time code).
- `known_hosts` lines with wildcards (`*.example.com`) are not taken into account, so those servers are asked about as new. The same applies to a hashed `@revoked` line.
- Links to folders open as folders. In a folder with more than 200 links, or on a very slow server, some may show as files.
