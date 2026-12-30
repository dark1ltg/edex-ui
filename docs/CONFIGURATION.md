# Configuration

Most options can be changed in the settings window (`Ctrl+Shift+S`). Use **Reload UI** to apply interface changes and **Restart eDEX** for changes to the shell, window, or port.

## Files

eDEX-UI stores its configuration in `~/.config/eDEX-UI/`, or `$XDG_CONFIG_HOME/eDEX-UI/` if that variable is set.

| Path | Contents |
| --- | --- |
| `settings.json` | Application settings |
| `shortcuts.json` | Keyboard shortcuts |
| `lastWindowState.json` | Whether the window was last fullscreen |
| `themes/` | Theme files |
| `keyboards/` | On-screen keyboard layouts |
| `fonts/` | Fonts available to themes |
| `geoIPcache/` | Downloaded GeoIP database |

Bundled themes, layouts, and fonts are copied here again on every start. Give your own versions a new file name so they aren't overwritten.

## Settings

| Key | Default | Description |
| --- | --- | --- |
| `shell` | `bash` | Program to run in each terminal |
| `shellArgs` | `""` | Arguments for the shell. When empty, common shells start as login shells |
| `cwd` | home directory | Starting directory |
| `env` | none | Extra environment variables, such as `{"EDITOR": "vim"}` |
| `username` | system user | Name shown in the startup greeting |
| `theme` | `tron` | Theme name |
| `keyboard` | `en-US` | On-screen keyboard layout |
| `termFontSize` | `15` | Terminal font size in pixels (6–60) |
| `termScrollback` | `1500` | Lines of output kept per tab (0–100000). Large values use a lot of memory |
| `audio` | `true` | Enable sound effects |
| `audioVolume` | `1.0` | Sound volume from 0.0 to 1.0 |
| `disableFeedbackAudio` | `false` | Turn off the frequent typing and output sounds |
| `clockHours` | `24` | Clock format, `12` or `24` |
| `pingAddr` | `1.1.1.1` | IPv4 address used to test connectivity on port 80 |
| `iface` | automatic | Network interface to monitor |
| `port` | `3000` | Local port for the internal terminal connection |
| `monitor` | primary | Index of the display to open on |
| `nointro` | `false` | Skip the startup animation |
| `nocursor` | `false` | Hide the mouse pointer |
| `forceFullscreen` | `true` | Start in fullscreen. Only editable in `settings.json` |
| `allowWindowed` | `false` | Add a window frame and let `F11` toggle fullscreen |
| `keepGeometry` | `true` | Keep a 16:9 ratio in windowed mode |
| `excludeThreadsFromToplist` | `true` | Combine processes with the same name in the process list |
| `hideDotfiles` | `false` | Hide files whose names start with a dot |
| `fsListView` | `false` | Show files as a list |
| `disableGlobe` | `false` | Turn off the globe and skip loading GeoIP data |
| `experimentalGlobeFeatures` | `false` | Mark IP addresses that appear in terminal output on the globe |
| `experimentalFeatures` | `false` | Enable Chromium's experimental web features |

## Shortcuts

`shortcuts.json` is a list of entries. `Ctrl+Shift+K` shows the current ones.

```json
{ "type": "app", "trigger": "Ctrl+Shift+G", "action": "TERM_SEARCH", "enabled": true }
```

A trigger needs at least one of `Ctrl`, `Alt`, and `Shift`, followed by a key that exists on the on-screen keyboard layout, for example `Ctrl+Alt+T`, `Ctrl+F2`, or `Alt+Space`.

`DEV_DEBUG` (`Ctrl+Shift+I`) opens the developer tools and is off by default.

Available actions: `COPY`, `PASTE`, `NEXT_TAB`, `PREVIOUS_TAB`, `TAB_1` to `TAB_5`, `TAB_X` (expands a trailing `X` in the trigger to 1–5), `SETTINGS`, `SHORTCUTS`, `FUZZY_SEARCH`, `TERM_SEARCH`, `ZOOM_IN`, `ZOOM_OUT`, `ZOOM_RESET`, `FS_LIST_VIEW`, `FS_DOTFILES`, `KB_PASSMODE`, `DEV_DEBUG`, `DEV_RELOAD`.

A `shell` entry types text into the terminal. Set `linebreak` to run it immediately:

```json
{ "type": "shell", "trigger": "Ctrl+Alt+L", "action": "ls -la", "linebreak": true, "enabled": true }
```

## Themes

Copy an existing theme, such as [`tron.json`](../src/assets/themes/tron.json), to a new name in `themes/`. Clicking a theme in that folder from the file browser previews it.

- `colors` (required): the accent color as `r`, `g`, `b` numbers from 0 to 255, plus `black`, `light_black`, and `grey`. You can also set the terminal palette: `red`, `green`, `yellow`, `blue`, `magenta`, `cyan`, `white`, and their `bright*` variants.
- `cssvars` (required): `font_main` and `font_main_light`.
- `terminal` (required): `fontFamily`, `foreground`, `background`, `cursor`, `cursorAccent`, `selection`, and `cursorStyle`. Optional keys are `fontSize`, `fontWeight`, `fontWeightBold`, `letterSpacing`, `lineHeight`, `allowTransparency`, and `colorFilter`.
- `globe`: `base`, `marker`, `pin`, and `satellite` colors.
- `injectCSS`: extra CSS applied to the interface.

`colorFilter` is a list of steps that tint the default terminal palette, for example `["rotate(180)", "saturate(0.5)", "mix(0.7)"]`. Supported steps are `negate`, `grayscale`, `lighten`, `darken`, `saturate`, `desaturate`, `whiten`, `blacken`, `fade`, `opaquer`, `rotate`, and `mix`. `mix` blends toward the accent color.

To use a custom font, put a `.woff2` or `.ttf` file in `fonts/` named after the family in lowercase with underscores, such as `my_font.woff2` for `My Font`.

## File browser

The built-in editor opens UTF-8 text files up to 1 MB. Larger files and files in other encodings open read-only. Clicking a file that no viewer handles inserts its path into the terminal.

## Troubleshooting

**A warning appears in the terminal at startup.** eDEX-UI fell back to a default because a setting couldn't be used. Fix the value it names in settings.

**My settings were reset.** The file wasn't valid JSON or had the wrong structure. Your original is saved next to it as `settings.json.broken-<timestamp>`.

**Startup takes about 8 seconds.** Something in your shell's startup files, such as `~/.bash_profile`, is waiting for input or running a long-lived program.

**The network panel says OFFLINE.** eDEX-UI tests connectivity with a connection to `pingAddr` on port 80. If that is blocked on your network, choose another address.

**The AppImage won't start.** Install FUSE 2 or run it with `--appimage-extract-and-run`. Starting it from another terminal shows any error output.

**I want to force X11 on a Wayland session.** Start eDEX-UI with `--ozone-platform=x11`.
