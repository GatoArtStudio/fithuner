export type PathStyle = "posix" | "windows";

const FILE_URL_PREFIX = "file://";
const WINDOWS_DRIVE_PATH = /^([A-Za-z]):(?:\\(.*))?$/;
const WINDOWS_DRIVE_START = /^[A-Za-z]:([\\/]|$)/;
const WINDOWS_UNC_PATH = /^\\\\([^\\]+)\\([^\\]+)(?:\\(.*))?$/;
const WINDOWS_DRIVE_ROOT = /^[A-Z]:\\$/;
const WINDOWS_UNC_ROOT = /^\\\\[^\\]+\\[^\\]+\\$/;

/** Turns what the user typed into a path: trims it, drops one pair of quotes and decodes a file:// URL. */
export function unwrapTypedPath(text: string): string {
  const trimmed = text.trim();
  const unquoted = removeSurroundingQuotes(trimmed).trim();
  return fileUrlToPath(unquoted) ?? unquoted;
}

function removeSurroundingQuotes(text: string): string {
  const isQuoted = text.length >= 2 && (text[0] === '"' || text[0] === "'") && text[0] === text[text.length - 1];
  return isQuoted ? text.slice(1, -1) : text;
}

function fileUrlToPath(text: string): string | null {
  if (!text.toLowerCase().startsWith(FILE_URL_PREFIX)) return null;

  const rest = text.slice(FILE_URL_PREFIX.length);
  if (!rest.startsWith("/")) return null;

  const decoded = safeDecode(rest);
  return /^\/[A-Za-z]:/.test(decoded) ? decoded.slice(1) : decoded;
}

function safeDecode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** A path is Windows style when the text is a drive or UNC path, or when the home folder is one. */
export function pathStyleOf(text: string, homePath: string | null): PathStyle {
  if (WINDOWS_DRIVE_START.test(text) || text.startsWith("\\\\")) return "windows";
  if (homePath !== null && (WINDOWS_DRIVE_START.test(homePath) || homePath.startsWith("\\\\"))) return "windows";
  return "posix";
}

/** Lexically cleans an absolute path. Returns null when the text is not absolute in its style. */
export function normalizeAbsolutePath(text: string, style: PathStyle): string | null {
  return style === "windows" ? normalizeWindowsPath(text) : normalizePosixPath(text);
}

function normalizePosixPath(path: string): string | null {
  if (!path.startsWith("/")) return null;
  return `/${resolveSegments(path.split("/")).join("/")}`;
}

function normalizeWindowsPath(path: string): string | null {
  const backslashed = path.replace(/\//g, "\\");

  const uncMatch = WINDOWS_UNC_PATH.exec(backslashed);
  if (uncMatch) {
    const [, server, share, rest = ""] = uncMatch;
    return joinWindowsRoot(`\\\\${server}\\${share}\\`, rest);
  }

  const driveMatch = WINDOWS_DRIVE_PATH.exec(backslashed);
  if (driveMatch) {
    const [, drive, rest = ""] = driveMatch;
    return joinWindowsRoot(`${drive.toUpperCase()}:\\`, rest);
  }

  return null;
}

function joinWindowsRoot(root: string, rest: string): string {
  return `${root}${resolveSegments(rest.split("\\")).join("\\")}`;
}

/** Drops empty and "." parts and resolves ".." without ever going above the root. */
function resolveSegments(parts: string[]): string[] {
  const resolved: string[] = [];
  for (const part of parts) {
    if (part === "" || part === ".") continue;
    if (part === "..") resolved.pop();
    else resolved.push(part);
  }
  return resolved;
}

/** The folder that contains a normalized path, or null for a root. */
export function parentPathOf(path: string, style: PathStyle): string | null {
  if (style === "posix") {
    if (path === "/") return null;
    const separatorIndex = path.lastIndexOf("/");
    return separatorIndex === 0 ? "/" : path.slice(0, separatorIndex);
  }

  if (WINDOWS_DRIVE_ROOT.test(path) || WINDOWS_UNC_ROOT.test(path)) return null;
  const separatorIndex = path.lastIndexOf("\\");
  if (separatorIndex < 0) return null;
  const withSeparator = path.slice(0, separatorIndex + 1);
  if (WINDOWS_DRIVE_ROOT.test(withSeparator) || WINDOWS_UNC_ROOT.test(withSeparator)) return withSeparator;
  return path.slice(0, separatorIndex);
}

/** The last name of a normalized path, such as "notes.txt" for "/home/notes.txt". */
export function nameOfPath(path: string, style: PathStyle): string {
  const separator = style === "windows" ? "\\" : "/";
  return path.slice(path.lastIndexOf(separator) + 1);
}

/** Finds an entry by exact name, or by case-insensitive name on Windows paths. */
export function findEntryByName<Entry extends { name: string }>(
  entries: Entry[],
  name: string,
  style: PathStyle,
): Entry | undefined {
  const exact = entries.find((entry) => entry.name === name);
  if (exact || style === "posix") return exact;

  const lowerName = name.toLowerCase();
  return entries.find((entry) => entry.name.toLowerCase() === lowerName);
}
