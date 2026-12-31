# Opening folders from other applications

Fithuner opens a folder when another application asks for it: `fithuner <path>` on the command line, or "Show in folder" in a browser or another file manager. The folder opens in the window that is already running, in a new tab or in a tab that shows it already.

## How it works
- `fithuner <path>` opens a folder. A file opens its parent folder with the file selected. A file is never opened or run.
- "Show in folder" opens the parent folder with the item selected. This also works for folders.
- Paths can be absolute, relative to the folder the command runs in, or `file://` addresses such as `file:///home/me/a%20b.txt`. Other addresses, such as `https://` or servers, are refused.
- A path that does not exist shows a message and creates nothing.
- Up to 20 paths are read from one call, and up to 100 requests wait for the window. The rest is dropped.
- A second launch hands its paths to the running window and exits. Without paths it only brings the window forward.
- In a tab that already shows the folder, the entries are selected there. Otherwise a new tab opens in the active pane, next to the current one. When the app starts without saved tabs, the first folder uses the start tab.
- The settings view closes so the folder is visible. Open dialogs stay open.

## Configuration
Fithuner takes folder requests from the desktop on Linux only when it is the default application for folders:

```
xdg-mime default fithuner.desktop inode/directory
```

Other file managers keep working until Fithuner is the default. When another file manager already holds the request name, Fithuner waits and takes it when that file manager quits. It never replaces the file manager that runs, but lets another one take the name if it asks for it.

Debug builds (`pnpm tauri dev`) do not use the single window or the desktop service, so they never talk to an installed Fithuner. Set `FITHUNER_SINGLE_INSTANCE=1` to test them.

## Packages and the AppImage
The deb and rpm packages install a launcher with `Exec=fithuner %F` and `MimeType=inode/directory;` (template: `src-tauri/packaging/linux/fithuner.desktop.hbs`). They do not change the default application.

For the AppImage, create the launcher yourself in `~/.local/share/applications/fithuner.desktop`:

```
[Desktop Entry]
Type=Application
Name=Fithuner
Exec=/path/to/Fithuner.AppImage %F
Icon=fithuner
Terminal=false
MimeType=inode/directory;
```

Then run `xdg-mime default fithuner.desktop inode/directory`.

On Windows and macOS, Fithuner takes the paths from the command line only. It does not replace the system file manager.

## Commands and permissions
- `fithuner [--] <path>...`: opens the paths in the running window. Arguments that start with `-` are ignored, except after `--`.
- Service `org.freedesktop.FileManager1` on the session bus, methods `ShowFolders`, `ShowItems` and `ShowItemProperties` (properties show the item in its folder for now). No Tauri permission is added.

## Operating it
- Check the desktop service: `busctl --user list | grep FileManager1` shows the owner of the name while Fithuner holds it.
- If "Show in folder" opens another file manager, Fithuner is not the default application (see Configuration).
- Without a session bus the app starts normally, without the desktop service and the single window. The log tells why.
- Not included yet: ZIP files, the macOS "open file" event, replacing the Windows Explorer, and a properties dialog.
