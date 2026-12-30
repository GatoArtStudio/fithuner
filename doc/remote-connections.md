# Remote connections

Open a folder on a server over SFTP as if it were another folder, with the same tabs, panes and path bar. Servers are read only for now.

## How it works
- "Add connection" under Network in the sidebar opens the form. Click a saved server to connect. Right click it (or press `Shift+F10`) to edit, disconnect, forget its identity or remove it.
- The path bar shows the name of the connection first. Typing in it goes to a path on that server.
- If the server cuts the connection, its tabs stay where they were with a "Connect" button. The same happens after a restart: nothing connects on its own.
- There is no preview, search, automatic refresh, drag and drop or file operation on servers yet. Press `F5` to refresh.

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
