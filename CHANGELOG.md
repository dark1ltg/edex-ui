# Changelog

## 2.3.0 (2026-12-30)

The first release of this fork. Changes are relative to the original eDEX-UI 2.2.8.

### Added

- Clickable links in terminal output.
- Terminal output search (`Ctrl+Shift+G`).
- Terminal zoom (`Ctrl+=`, `Ctrl+-`, `Ctrl+0`).
- Adjustable scrollback with `termScrollback`.
- `disableGlobe` setting to turn off the globe.
- Native Wayland support.
- A [configuration guide](https://github.com/dark1ltg/edex-ui/blob/master/docs/CONFIGURATION.md).

### Changed

- Updated Electron from 12 to 45, and moved to xterm.js 6, node-pty 1.1, systeminformation 6, pdf.js 6, and augmented-ui 2.
- Ubuntu Sans Mono is now the default terminal font.
- New installs start in the home directory.
- The update checker looks for releases from this fork.
- The internal terminal connection only accepts local connections with a per-session token.
- Build scripts and CI workflows were modernized. Building requires Node.js 22.12 or newer.

### Performance

- A small WebGL renderer replaces the three.js globe.
- GeoIP data is read from disk.
- Polling, charts, and the globe pause while the window is hidden.
- System statistics share one worker, CPU stats are polled less often, and process scans are shared.
- Large directories load in batches as you scroll.
- Terminal flow control keeps heavy output from overwhelming the interface.

### Fixed

- Invalid config files are set aside and replaced with defaults.
- Missing or broken themes, keyboard layouts, shells, start directories, and a busy port fall back to working values.
- A shell that exits immediately at startup falls back to a default shell.
- Slow or blocking shell startup scripts no longer hang startup.
- The interface reloads after a crash and keeps the main shell running.
- A failing monitoring panel no longer stops the terminal from loading.
- Shortcuts are handled inside the window, and hidden menu shortcuts no longer reload or close the app on Linux.
- Window sizing, fullscreen toggling, and restoring windowed mode work on Wayland.
- The terminal grid fills the available area.
- Shells no longer inherit Electron and AppImage environment variables or open file descriptors.
- Login shell arguments are chosen for the configured shell.
- Fixed `env` editing and dropdowns in the settings window.
- Fixed Backspace, `Ctrl` combinations, and stuck modifiers on the on-screen keyboard.
- The file browser handles special characters in paths, unreadable entries, and deleted directories.
- Clicking a directory no longer types into a program running in the terminal.
- The text editor opens more source and config files, preserves line endings, and protects large and non-UTF-8 files.
- Fixed mount detection, monitoring of tunnel interfaces such as WireGuard, and the date after suspend.
- Media and PDF viewers release their resources when closed.

## Earlier versions

See the [original eDEX-UI releases](https://github.com/GitSquared/edex-ui/releases).
