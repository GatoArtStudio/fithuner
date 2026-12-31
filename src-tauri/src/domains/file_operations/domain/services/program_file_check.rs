/// Bytes read from the start of a downloaded file, enough to recognise a program or script by its header.
pub const HEADER_PROBE_BYTES: usize = 8;

/// Never opened: programs, installers, libraries and launchers, whatever the system.
const PROGRAM_EXTENSIONS: &[&str] = &[
    "exe",
    "com",
    "scr",
    "msi",
    "msp",
    "msix",
    "appx",
    "cpl",
    "msc",
    "pif",
    "dll",
    "sys",
    "ocx",
    "gadget",
    "lnk",
    "url",
    "scf",
    "reg",
    "hta",
    "jar",
    "desktop",
    "run",
    "appimage",
    "command",
    "tool",
    "app",
    "pkg",
    "dmg",
    "deb",
    "rpm",
    "so",
    "dylib",
    "terminal",
    "fileloc",
    "inetloc",
    "webloc",
    "workflow",
    "action",
    "scpt",
    "scptd",
    "applescript",
    "osax",
    "prefpane",
    "mobileconfig",
    "chm",
    "hlp",
    "application",
    "appref-ms",
    "jnlp",
    "wsc",
    "sct",
    "diagcab",
    "diagcfg",
    "settingcontent-ms",
    "library-ms",
    "search-ms",
    "searchconnector-ms",
    "theme",
    "themepack",
    "iso",
    "img",
    "vhd",
    "vhdx",
    "msu",
    "mst",
    "gpd",
    "xll",
    "wll",
];

/// Opening one of these runs it on Windows. Elsewhere it opens in an editor, as the copy cannot be executed.
const WINDOWS_SCRIPT_EXTENSIONS: &[&str] = &[
    "bat", "cmd", "ps1", "psm1", "vbs", "vbe", "vb", "ws", "wsf", "wsh", "js", "jse", "mjs", "cjs",
    "sh", "bash", "py", "pyw", "pl", "rb", "pyz", "pyzw", "pyc", "pyo", "psd1", "ps1xml", "tcl",
    "lua",
];

const ELF_HEADER: &[u8] = &[0x7F, b'E', b'L', b'F'];
const DOS_HEADER: &[u8] = b"MZ";
const MACH_O_HEADERS: &[&[u8]] = &[
    &[0xFE, 0xED, 0xFA, 0xCE],
    &[0xFE, 0xED, 0xFA, 0xCF],
    &[0xCE, 0xFA, 0xED, 0xFE],
    &[0xCF, 0xFA, 0xED, 0xFE],
    &[0xCA, 0xFE, 0xBA, 0xBE],
];

/// True when the file would run if the system opened it. Scripts only count when `opening_runs_scripts`. Windows ignores trailing
/// dots and spaces in names and compares extensions without case, so both are ignored here too. A file
/// without an extension is checked by its header instead.
pub fn is_program_file(file_name: &str, header: &[u8], opening_runs_scripts: bool) -> bool {
    match extension_of(file_name) {
        Some(extension) => {
            PROGRAM_EXTENSIONS.contains(&extension.as_str())
                || (opening_runs_scripts && WINDOWS_SCRIPT_EXTENSIONS.contains(&extension.as_str()))
        }
        None => has_program_header(header),
    }
}

fn extension_of(file_name: &str) -> Option<String> {
    let significant = file_name.trim_end_matches(['.', ' ']);
    let (_, extension) = significant.rsplit_once('.')?;
    Some(extension.to_ascii_lowercase())
}

fn has_program_header(header: &[u8]) -> bool {
    header.starts_with(ELF_HEADER)
        || header.starts_with(DOS_HEADER)
        || MACH_O_HEADERS.iter().any(|magic| header.starts_with(magic))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_program_extension_is_refused_whatever_its_case() {
        assert!(is_program_file("setup.exe", b"", true));
        assert!(is_program_file("SETUP.EXE", b"", true));
        assert!(is_program_file("Tool.Ps1", b"", true));
    }

    #[test]
    fn trailing_dots_and_spaces_do_not_hide_the_extension() {
        assert!(is_program_file("a.exe. ", b"", true));
        assert!(is_program_file("a.exe...", b"", true));
        assert!(is_program_file("a.bat  ", b"", true));
    }

    #[test]
    fn a_dotfile_named_after_a_script_extension_is_refused() {
        assert!(is_program_file(".sh", b"", true));
    }

    #[test]
    fn a_script_is_refused_only_where_opening_it_runs_it() {
        for name in ["deploy.sh", "app.js", "main.py", "BUILD.BAT"] {
            assert!(is_program_file(name, b"#!", true), "{name}");
            assert!(!is_program_file(name, b"#!", false), "{name}");
        }
        assert!(!is_program_file("index.php", b"<?php", true));
        assert!(is_program_file("setup.exe", b"MZ", false));
        assert!(is_program_file("app.desktop", b"[Desktop", false));
    }

    #[test]
    fn the_system_bundle_and_disk_image_types_are_refused_whatever_the_system() {
        for name in [
            "site.webloc",
            "Link.FILELOC",
            "setup.iso",
            "Installer.msu",
            "profile.mobileconfig",
            "help.chm",
            "app.appref-ms",
            "theme.themepack",
            "library.library-ms",
            "tool.xll",
            "scheme.sct",
        ] {
            assert!(is_program_file(name, b"", false), "{name}");
        }
    }

    #[test]
    fn the_windows_script_types_are_refused_only_where_opening_runs_them() {
        for name in [
            "bundle.pyz",
            "compiled.pyc",
            "data.psd1",
            "list.ps1xml",
            "run.tcl",
            "game.lua",
        ] {
            assert!(is_program_file(name, b"", true), "{name}");
            assert!(!is_program_file(name, b"", false), "{name}");
        }
    }

    #[test]
    fn an_ordinary_extension_is_allowed() {
        assert!(!is_program_file("notes.txt", b"", true));
        assert!(!is_program_file("photo.png", b"\x89PNG", true));
        assert!(!is_program_file("archive.exe.zip", b"", true));
    }

    #[test]
    fn a_file_without_extension_is_refused_by_its_header() {
        assert!(is_program_file("run-me", b"\x7fELF", true));
        assert!(is_program_file(
            "binary",
            &[0x7F, b'E', b'L', b'F', 2, 1],
            true
        ));
        assert!(is_program_file("tool", b"MZ\x90\x00", true));
        assert!(is_program_file(
            "mac",
            &[0xCF, 0xFA, 0xED, 0xFE, 7, 0],
            true
        ));
        assert!(is_program_file(
            "fat",
            &[0xCA, 0xFE, 0xBA, 0xBE, 0, 0],
            true
        ));
    }

    #[test]
    fn a_file_without_extension_and_plain_content_is_allowed() {
        assert!(!is_program_file("README", b"hello", true));
        assert!(!is_program_file("empty", b"", true));
    }

    #[test]
    fn a_name_that_ends_in_a_dot_has_no_extension_to_judge() {
        assert!(is_program_file("tool.", b"MZ", true));
        assert!(!is_program_file("tool.", b"text", true));
    }

    #[test]
    fn a_header_is_not_checked_when_the_file_has_an_extension() {
        assert!(!is_program_file("data.dat", b"MZ", true));
    }
}
