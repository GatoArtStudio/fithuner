/** Opened by the system as a program or an installer on every platform. */
const NEVER_OPENED_EXTENSIONS = new Set([
  "exe", "com", "scr", "msi", "msp", "msix", "appx", "cpl", "msc", "pif", "dll", "sys", "ocx", "gadget",
  "lnk", "url", "scf", "reg", "hta", "jar", "desktop", "run", "appimage", "command", "tool", "app", "pkg",
  "dmg", "deb", "rpm", "so", "dylib",
  "terminal", "fileloc", "inetloc", "webloc", "workflow", "action", "scpt", "scptd", "applescript", "osax",
  "prefpane", "mobileconfig", "chm", "hlp", "application", "appref-ms", "jnlp", "wsc", "sct", "diagcab",
  "diagcfg", "settingcontent-ms", "library-ms", "search-ms", "searchconnector-ms", "theme", "themepack",
  "iso", "img", "vhd", "vhdx", "msu", "mst", "gpd", "xll", "wll",
]);

/** Scripts run by Windows when opened. On Linux and macOS they open in an editor, which is allowed. */
const SCRIPT_EXTENSIONS_RUN_ON_WINDOWS = new Set([
  "bat", "cmd", "ps1", "psm1", "vbs", "vbe", "vb", "ws", "wsf", "wsh", "js", "jse", "mjs", "cjs",
  "sh", "bash", "py", "pyw", "pl", "rb", "pyz", "pyzw", "pyc", "pyo", "psd1", "ps1xml", "tcl", "lua",
]);

const TRAILING_DOTS_AND_SPACES = /[. ]+$/;

export const PROGRAM_REFUSAL_MESSAGE = "Programs from a server are not opened. Copy the file to this computer first";

/**
 * True for a file that the system would run as a program, or that would run code when opened.
 * The name is judged, not the content. `openingRunsScripts` is true on Windows, where opening a script runs it.
 */
export function isProgramFile(fileName: string, openingRunsScripts: boolean): boolean {
  const name = fileName.replace(TRAILING_DOTS_AND_SPACES, "").toLowerCase();
  const dotIndex = name.lastIndexOf(".");
  if (dotIndex <= 0) return false;
  const extension = name.slice(dotIndex + 1);
  if (NEVER_OPENED_EXTENSIONS.has(extension)) return true;
  return openingRunsScripts && SCRIPT_EXTENSIONS_RUN_ON_WINDOWS.has(extension);
}
