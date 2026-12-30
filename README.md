> [!IMPORTANT]
> **This is an unofficial continuation of eDEX-UI.** Development picks up where the [original project](https://github.com/GitSquared/edex-ui) stopped when it was archived in October 2021. New releases and updates are published here.

<p align="center">
  <br>
  <img alt="eDEX-UI logo" src="media/logo.png">
  <br>
  <b>The community continuation of eDEX-UI</b>
  <br><br>
  <a href="https://github.com/dark1ltg/edex-ui/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/dark1ltg/edex-ui.svg?style=popout"></a>
  <a href="LICENSE"><img alt="License: GPL v3" src="https://img.shields.io/badge/License-GPL%20v3-blue.svg?style=popout"></a>
  <br><br>
</p>

eDEX-UI is a fullscreen terminal emulator and system monitor that looks and feels like a sci-fi computer interface.

This continuation project carries on the work of [Gabriel "Squared" Saillard](https://github.com/GitSquared) and the original contributors. It builds on eDEX-UI 2.2.8, the last upstream version, and keeps the original look and features while bringing the app up to date for current Linux desktops, including Wayland. Existing settings from eDEX-UI 2.2 carry over.

<p align="center">
  <em><a href="#download">Download</a> — <a href="#whats-new">What's new</a> — <a href="#features">Features</a> — <a href="#controls">Controls</a> — <a href="docs/CONFIGURATION.md">Configuration</a> — <a href="CHANGELOG.md">Changelog</a> — <a href="#building-from-source">Building</a></em>
</p>

## Download

Get the latest x86_64 AppImage from the [Releases](https://github.com/dark1ltg/edex-ui/releases/latest) page, make it executable, and run it:

```sh
chmod +x eDEX-UI-Linux-x86_64.AppImage
./eDEX-UI-Linux-x86_64.AppImage
```

The AppImage needs FUSE 2. On Debian and Ubuntu, install `libfuse2` (`libfuse2t64` on Ubuntu 24.04 and later). Without FUSE, run it with `--appimage-extract-and-run`.

Add `--nointro` to skip the startup animation or `--nocursor` to hide the mouse pointer.

## What's new

- **Current foundations:** Electron 45, xterm.js 6, node-pty 1.1, systeminformation 6, and pdf.js 6.
- **Wayland support:** runs natively on Wayland, with working shortcuts and window sizing. Tested on Sway, KWin, and Mutter.
- **Lighter on resources:** a small WebGL globe replaces three.js, GeoIP data is read from disk, and background work pauses while the window is hidden.
- **Everyday terminal features:** clickable links, output search, zoom, and adjustable scrollback.
- **Ubuntu Sans Mono** is the default terminal font.
- **More robust:** eDEX-UI recovers from broken config files, missing themes, failing shells, and interface crashes.

See the [changelog](CHANGELOG.md) for the full list.

## Features

- Terminal emulator with up to five tabs, colors, mouse support, and support for `curses`-style applications.
- Real-time monitoring of CPU, memory, swap, processes, network traffic, and the location of active connections.
- File browser that follows the terminal's working directory, with a built-in text editor and viewers for images, audio, video, and PDFs.
- Touchscreen support with an on-screen keyboard and 20 layouts.
- 21 bundled themes, plus custom themes, fonts, and CSS.
- Optional sound effects.

## Screenshots

These screenshots are from the original eDEX-UI 2.2. The interface keeps the same design.

![Default screenshot](media/screenshot_default.png)

_The default "tron" theme_

![Blade screenshot](media/screenshot_blade.png)

_The "blade" theme_

## Controls

| Shortcut | Action |
| --- | --- |
| `Ctrl+Shift+C` / `Ctrl+Shift+V` | Copy / paste |
| `Ctrl+Shift+G` | Search terminal output |
| `Ctrl+=` / `Ctrl+-` / `Ctrl+0` | Zoom in / out / reset |
| `Ctrl+1` … `Ctrl+5` | Open or switch to a tab |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | Next / previous tab |
| `Ctrl+Shift+S` | Open settings |
| `Ctrl+Shift+K` | Show shortcuts |
| `Ctrl+Shift+F` | Find a file in the current directory |
| `Ctrl+Shift+L` | Switch the file browser between grid and list |
| `Ctrl+Shift+H` | Show or hide dotfiles |
| `Ctrl+Shift+P` | Toggle password mode on the on-screen keyboard |
| `Ctrl+Shift+F5` | Reload the interface |
| `F11` | Toggle fullscreen, when `allowWindowed` is on |

In the file browser, click to open, `Shift`+click to insert a path, and `Ctrl`+click to open with the default application. Exiting the main shell closes eDEX-UI.

Settings live in `~/.config/eDEX-UI/`. The [configuration guide](docs/CONFIGURATION.md) covers every option, custom shortcuts, and themes.

## Questions

#### Which platforms are supported?
Development and testing focus on Linux, on both Wayland and X11. The macOS and Windows code and build scripts are still included, but they aren't actively tested.

#### Can this run on a Raspberry Pi or another ARM device?
Releases currently include only an x86_64 AppImage. On arm64, [build from source](#building-from-source) on the device. Current Electron versions no longer support 32-bit ARM.

#### Can I hide the on-screen keyboard?
Use one of the `*-notype` themes, such as `tron-notype`.

#### How do I reduce resource use?
Turn on `disableGlobe` in settings and keep `termScrollback` modest.

#### What does eDEX-UI connect to?
It checks for new releases on GitHub, downloads the GeoLite2 database, looks up your public IP through myexternalip.com, and tests connectivity to `pingAddr` on port 80.

#### I have a problem.
Check the [troubleshooting section](docs/CONFIGURATION.md#troubleshooting) or search the [original project's issues](https://github.com/GitSquared/edex-ui/issues).

## Building from source

You need Node.js 22.12 or newer, a C/C++ toolchain, and Python 3. On Debian and Ubuntu, install `build-essential` and `python3`.

```sh
git clone https://github.com/dark1ltg/edex-ui.git
cd edex-ui
npm run install-linux
npm start
```

To build an AppImage in `dist/`:

```sh
npm run build-linux
```

`npm run build-darwin` and `npm run build-windows` build for those systems on a matching host.

## Credits

eDEX-UI was created by [Gabriel "Squared" Saillard](https://github.com/GitSquared). This continuation is maintained independently by [dark1ltg](https://github.com/dark1ltg). It was inspired by the [TRON: Legacy interface effects](https://gmunk.com/TRON-Board-Room) and by [Seena Burns' DEX-UI](https://github.com/seenaburns/dex-ui).

- [PixelyIon](https://github.com/PixelyIon) helped with the original Windows support.
- [IceWolf](https://soundcloud.com/iamicewolf) composed the sound effects.
- The globe reproduces the look of [Rob Scanlon's ENCOM Globe](https://github.com/arscan/encom-globe).
- Thanks to the developers of [xterm.js](https://github.com/xtermjs/xterm.js), [systeminformation](https://github.com/sebhildebrandt/systeminformation), and [Smoothie](https://github.com/joewalnes/smoothie).

This product includes GeoLite2 data created by MaxMind, available from [maxmind.com](https://www.maxmind.com).

## License

eDEX-UI is licensed under the [GPL 3.0](LICENSE).

Ubuntu Sans Mono is Copyright 2011, 2022, 2023 Canonical Ltd. and is distributed under the [Ubuntu Font Licence 1.0](src/assets/fonts/ubuntu_sans_mono.LICENSE.txt).
