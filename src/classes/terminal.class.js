class Terminal {
    constructor(opts) {
        if (opts.role === "client") {
            if (!opts.parentId) throw "Missing options";

            this.xTerm = require("@xterm/xterm").Terminal;
            const {AttachAddon} = require("@xterm/addon-attach");
            // The 0.10.0 release ships only the ES module build
            const {LigaturesAddon} = require("@xterm/addon-ligatures/lib/addon-ligatures.mjs");
            const {WebglAddon} = require("@xterm/addon-webgl");
            this.Ipc = require("electron").ipcRenderer;

            this.port = opts.port || 3000;
            this.cwd = "";
            this.oncwdchange = () => {};

            this._sendSizeToServer = () => {
                let cols = this.term.cols.toString();
                let rows = this.term.rows.toString();
                while (cols.length < 3) {
                    cols = "0"+cols;
                }
                while (rows.length < 3) {
                    rows = "0"+rows;
                }
                this.Ipc.send("terminal_channel-"+this.port, "Resize", cols, rows);
            };

            // Support for custom color filters on the terminal - see #483
            let doCustomFilter = (window.isTermFilterValidated) ? true : false;

            // Parse & validate color filter
            if (window.isTermFilterValidated !== true && typeof window.theme.terminal.colorFilter === "object" && window.theme.terminal.colorFilter.length > 0) {
                doCustomFilter = window.theme.terminal.colorFilter.every((step, i, a) => {
                    let func = step.slice(0, step.indexOf("("));

                    switch(func) {
                        case "negate":
                        case "grayscale":
                            a[i] = {
                                func,
                                arg: []
                            };
                            return true;
                        case "lighten":
                        case "darken":
                        case "saturate":
                        case "desaturate":
                        case "whiten":
                        case "blacken":
                        case "fade":
                        case "opaquer":
                        case "rotate":
                        case "mix":
                            break;
                        default:
                            return false;
                    }

                    let arg = step.slice(step.indexOf("(")+1, step.indexOf(")"));

                    if (typeof Number(arg) === "number") {
                        a[i] = {
                            func,
                            arg: [Number(arg)]
                        };
                        window.isTermFilterValidated = true;
                        return true;
                    }

                    return false;
                });
            }

            let color = require("color").default;
            let colorify;
            if (doCustomFilter) {
                colorify = (base, target) => {
                    let newColor = color(base);
                    target = color(target);

                    for (let i = 0; i < window.theme.terminal.colorFilter.length; i++) {
                        if (window.theme.terminal.colorFilter[i].func === "mix") {
                            newColor = newColor[window.theme.terminal.colorFilter[i].func](target, ...window.theme.terminal.colorFilter[i].arg);
                        } else {
                            newColor = newColor[window.theme.terminal.colorFilter[i].func](...window.theme.terminal.colorFilter[i].arg);
                        }
                    }

                    return newColor.hex();
                };
            } else {
                colorify = (base, target) => {
                    return color(base).grayscale().mix(color(target), 0.3).hex();
                };
            }

            let themeColor = `rgb(${window.theme.r}, ${window.theme.g}, ${window.theme.b})`;

            this.defaultFontSize = Number(window.theme.terminal.fontSize || window.settings.termFontSize) || 15;
            const scrollback = Number(window.settings.termScrollback ?? 1500);
            const openLink = (e, uri) => {
                if (this.term.hasSelection() || !/^https?:\/\//i.test(uri)) return;
                appCommand("openExternal", uri);
            };

            this.term = new this.xTerm({
                cols: 80,
                rows: 24,
                cursorBlink: window.theme.terminal.cursorBlink || true,
                cursorStyle: window.theme.terminal.cursorStyle || "block",
                allowTransparency: window.theme.terminal.allowTransparency || false,
                fontFamily: window.theme.terminal.fontFamily || "Ubuntu Sans Mono",
                fontSize: Terminal.clampFontSize(this.defaultFontSize + Terminal.zoom),
                fontWeight: window.theme.terminal.fontWeight || "normal",
                fontWeightBold: window.theme.terminal.fontWeightBold || "bold",
                letterSpacing: window.theme.terminal.letterSpacing || 0,
                lineHeight: window.theme.terminal.lineHeight || 1,
                scrollback: Number.isFinite(scrollback) ? Math.min(100000, Math.max(0, Math.floor(scrollback))) : 1500,
                linkHandler: {activate: openLink},
                allowProposedApi: true, // Required by the ligatures addon
                theme: {
                    foreground: window.theme.terminal.foreground,
                    background: window.theme.terminal.background,
                    cursor: window.theme.terminal.cursor,
                    cursorAccent: window.theme.terminal.cursorAccent,
                    selectionBackground: window.theme.terminal.selection,
                    selectionInactiveBackground: window.theme.terminal.selection,
                    black: window.theme.colors.black || colorify("#2e3436", themeColor),
                    red: window.theme.colors.red || colorify("#cc0000", themeColor),
                    green: window.theme.colors.green || colorify("#4e9a06", themeColor),
                    yellow: window.theme.colors.yellow || colorify("#c4a000", themeColor),
                    blue: window.theme.colors.blue || colorify("#3465a4", themeColor),
                    magenta: window.theme.colors.magenta || colorify("#75507b", themeColor),
                    cyan: window.theme.colors.cyan || colorify("#06989a", themeColor),
                    white: window.theme.colors.white || colorify("#d3d7cf", themeColor),
                    brightBlack: window.theme.colors.brightBlack || colorify("#555753", themeColor),
                    brightRed: window.theme.colors.brightRed || colorify("#ef2929", themeColor),
                    brightGreen: window.theme.colors.brightGreen || colorify("#8ae234", themeColor),
                    brightYellow: window.theme.colors.brightYellow || colorify("#fce94f", themeColor),
                    brightBlue: window.theme.colors.brightBlue || colorify("#729fcf", themeColor),
                    brightMagenta: window.theme.colors.brightMagenta || colorify("#ad7fa8", themeColor),
                    brightCyan: window.theme.colors.brightCyan || colorify("#34e2e2", themeColor),
                    brightWhite: window.theme.colors.brightWhite || colorify("#eeeeec", themeColor)
                }
            });
            this.term.loadAddon(new (require("@xterm/addon-web-links").WebLinksAddon)(openLink));
            let parent = document.getElementById(opts.parentId);
            this.term.open(parent);
            let ligaturesAddon = new LigaturesAddon();
            this.term.loadAddon(ligaturesAddon);
            try {
                let webglAddon = new WebglAddon();
                // Disposing the addon falls back to the DOM renderer
                webglAddon.onContextLoss(() => webglAddon.dispose());
                this.term.loadAddon(webglAddon);
            } catch (e) {
                console.warn("WebGL renderer unavailable, using DOM renderer:", e);
            }
            this.term.attachCustomKeyEventHandler(e => {
                window.keyboard.keydownHandler(e);
                return true;
            });
            // Prevent soft-keyboard on touch devices #733
            document.querySelectorAll('.xterm-helper-textarea').forEach(textarea => textarea.setAttribute('readonly', 'readonly'))
            this.term.focus();

            this.Ipc.send("terminal_channel-"+this.port, "Renderer startup");
            this.Ipc.removeAllListeners("terminal_channel-"+this.port);
            this.Ipc.on("terminal_channel-"+this.port, (e, ...args) => {
                switch(args[0]) {
                    case "New cwd":
                        this.cwd = args[1];
                        this.oncwdchange(this.cwd);
                        break;
                    case "Fallback cwd":
                        this.cwd = "FALLBACK |-- "+args[1];
                        this.oncwdchange(this.cwd);
                        break;
                    case "New process":
                        if (this.onprocesschange) {
                            this.onprocesschange(args[1]);
                        }
                        break;
                    default:
                        return;
                }
            });
            this.resendCWD = () => {
                this.oncwdchange(this.cwd || null);
            };

            let sockHost = opts.host || "127.0.0.1";
            let sockPort = this.port;

            this.socket = new WebSocket("ws://"+sockHost+":"+sockPort, opts.token);
            this.socket.onopen = () => {
                let attachAddon = new AttachAddon(this.socket);
                this.term.loadAddon(attachAddon);
                // Tell the backend how much output has been drawn, so it can slow the shell down
                let drawn = 0;
                this.socket.addEventListener("message", e => {
                    const size = e.data.length;
                    this.term.write("", () => {
                        drawn += size;
                        if (drawn >= Terminal.ackEvery) {
                            this.Ipc.send("terminal_channel-"+this.port, "Ack", drawn);
                            drawn = 0;
                        }
                    });
                });
                this.fit();
            };
            this.socket.onerror = e => {throw JSON.stringify(e)};
            this.socket.onclose = e => {
                if (this.onclose) {
                    this.onclose(e);
                }
            };

            this.lastSoundFX = Date.now();
            this.socket.addEventListener("message", e => {
                let d = Date.now();

                if (d - this.lastSoundFX > 30) {
                    if(window.passwordMode == "false")
                        window.audioManager.stdout.play();
                    this.lastSoundFX = d;
                }
                if (d - this.lastRefit > 10000) {
                    this.fit();
                }

                // See #397
                if (!window.settings.experimentalGlobeFeatures || !window.mods.globe || window.isHidden) return;
                let ips = e.data.match(/((25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)/g);
                if (ips !== null && ips.length >= 1) {
                    ips = ips.filter((val, index, self) => { return self.indexOf(val) === index; });
                    ips.forEach(ip => {
                        window.mods.globe.addTemporaryConnectedMarker(ip);
                    });
                }
            });

            parent.addEventListener("wheel", e => {
                this.term.scrollLines(Math.round(e.deltaY/10));
            });
            this._lastTouchY = null;
            parent.addEventListener("touchstart", e => {
                this._lastTouchY = e.targetTouches[0].screenY;
            });
            parent.addEventListener("touchmove", e => {
                if (this._lastTouchY) {
                    let y = e.changedTouches[0].screenY;
                    let deltaY = y - this._lastTouchY;
                    this._lastTouchY = y;
                    this.term.scrollLines(-Math.round(deltaY/10));
                }
            });
            parent.addEventListener("touchend", e => {
                this._lastTouchY = null;
            });
            parent.addEventListener("touchcancel", e => {
                this._lastTouchY = null;
            });

            this.term.textarea.addEventListener("keydown", e => {
                if (e.key === "F11" && window.settings.allowWindowed && process.platform !== "linux") {
                    e.preventDefault();
                    window.toggleFullScreen();
                }
            });

            this.fit = () => {
                this.lastRefit = Date.now();
                const cell = this.term._core && this.term._core._renderService.dimensions.css.cell;
                if (!cell || !cell.width || !cell.height) return;
                const style = getComputedStyle(parent), inner = getComputedStyle(this.term.element);
                const width = parseFloat(style.width) - parseFloat(inner.paddingLeft) - parseFloat(inner.paddingRight);
                const height = parseFloat(style.height) - parseFloat(inner.paddingTop) - parseFloat(inner.paddingBottom);
                if (!(width > 0 && height > 0)) return;
                // The scrollbar is hidden, so the grid may use the whole area
                const cols = Math.max(2, Math.floor(width / cell.width));
                const rows = Math.max(1, Math.floor(height / cell.height));

                if (this.term.cols !== cols || this.term.rows !== rows) {
                    this.resize(cols, rows);
                }
            };

            this.applyZoom = () => {
                this.term.options.fontSize = Terminal.clampFontSize(this.defaultFontSize + Terminal.zoom);
                this.fit();
            };

            // Loaded on first use
            this.getSearch = () => {
                if (!this.search) {
                    this.search = new (require("@xterm/addon-search").SearchAddon)({highlightLimit: 1000});
                    this.term.loadAddon(this.search);
                    const hex = (c, fallback) => { try { return color(c).hex(); } catch (e) { return fallback; } };
                    const accent = hex(themeColor, "#aacfd1");
                    const bg = hex(window.theme.terminal.background, "#000000");
                    this.searchOptions = {
                        decorations: {
                            matchBackground: color(bg).mix(color(accent), 0.3).hex(),
                            matchBorder: accent,
                            matchOverviewRuler: accent,
                            activeMatchBackground: color(bg).mix(color(accent), 0.55).hex(),
                            activeMatchBorder: accent,
                            activeMatchColorOverviewRuler: accent
                        }
                    };
                }
                return this.search;
            };

            this.resize = (cols, rows) => {
                this.term.resize(cols, rows);
                this._sendSizeToServer();
            };

            this.write = cmd => {
                this.socket.send(cmd);
            };

            this.writelr = cmd => {
                this.socket.send(cmd+"\r");
            };

            // Changes directory, unless another program would receive the keystrokes
            this.changeDir = async target => {
                let busy = this.term.buffer.active.type === "alternate" ? "a full-screen program" : null;
                if (!busy) busy = await appCommand("foregroundProgram", this.port).catch(() => null);
                if (busy) {
                    new Modal({
                        type: "info",
                        title: "Terminal is busy",
                        message: _escapeHtml(`Can't change directory while ${busy} is running in this terminal.`)
                    });
                    return;
                }
                this.writelr("cd "+target);
            };

            this.clipboard = {
                copy: () => {
                    if (!this.term.hasSelection()) return false;
                    appCommand("writeClipboard", this.term.getSelection());
                    this.term.clearSelection();
                    this.clipboard.didCopy = true;
                },
                paste: async () => {
                    this.term.paste(await appCommand("readClipboard"));
                    this.clipboard.didCopy = false;
                },
                didCopy: false
            };

        } else if (opts.role === "server") {

            this.Pty = require("node-pty");
            this.Websocket = require("ws").WebSocketServer;
            this.Ipc = require("electron").ipcMain;

            this.renderer = null;
            this.port = opts.server.address().port;
            this.token = require("crypto").randomBytes(24).toString("hex");

            this._closed = false;
            this.onclosed = () => {};
            this.onopened = () => {};
            this.onresized = () => {};
            this.ondisconnected = () => {};

            this._disableCWDtracking = false;
            this._getTtyCWD = tty => {
                return new Promise((resolve, reject) => {
                    let pid = tty.pid;
                    switch(require("os").type()) {
                        case "Linux":
                            require("fs").readlink(`/proc/${pid}/cwd`, (e, cwd) => {
                                if (e !== null) {
                                    reject(e);
                                } else {
                                    resolve(cwd);
                                }
                            });
                            break;
                        case "Darwin":
                            require("child_process").exec(`lsof -a -d cwd -p ${pid} | tail -1 | awk '{ for (i=9; i<=NF; i++) printf "%s ", $i }'`, (e, cwd) => {
                                if (e !== null) {
                                    reject(e);
                                } else {
                                    resolve(cwd.trim());
                                }
                            });
                            break;
                        default:
                            reject("Unsupported OS");
                    }
                });
            };
            this._getTtyProcess = tty => {
                return new Promise((resolve, reject) => {
                    let pid = tty.pid;
                    switch(require("os").type()) {
                        case "Linux":
                        case "Darwin":
                            let psCmd = (process.platform === "darwin")
                                ? `ps -o comm= -g ${pid} | tail -1 | awk -F/ '{print $NF}'`
                                : `ps -o comm --no-headers --sort=+pid -g ${pid} | tail -1`;
                            require("child_process").exec(psCmd, (e, proc) => {
                                if (e !== null) {
                                    reject(e);
                                } else {
                                    resolve(proc.trim());
                                }
                            });
                            break;
                        default:
                            reject("Unsupported OS");
                    }
                });
            };
            this._nextTickUpdateTtyCWD = false;
            this._nextTickUpdateProcess = false;
            this._tick = setInterval(() => {
                if (Terminal.paused) return;
                if (this._nextTickUpdateTtyCWD && this._disableCWDtracking === false) {
                    this._nextTickUpdateTtyCWD = false;
                    this._getTtyCWD(this.tty).then(cwd => {
                        if (this.tty._cwd === cwd) return;
                        this.tty._cwd = cwd;
                        if (this.renderer) {
                            this.renderer.send("terminal_channel-"+this.port, "New cwd", cwd);
                        }
                    }).catch(e => {
                        if (!this._closed) {
                            console.log("Error while tracking TTY working directory: ", e);
                            this._disableCWDtracking = true;
                            try {
                                this.renderer.send("terminal_channel-"+this.port, "Fallback cwd", opts.cwd || process.env.PWD);
                            } catch(e) {
                                // renderer closed
                            }
                        }
                    });
                }

                if (this.renderer && this._nextTickUpdateProcess) {
                    this._nextTickUpdateProcess = false;
                    this._getTtyProcess(this.tty).then(process => {
                        if (this.tty._process === process) return;
                        this.tty._process = process;
                        if (this.renderer) {
                            this.renderer.send("terminal_channel-"+this.port, "New process", process);
                        }
                    }).catch(e => {
                        if (!this._closed) {
                            console.log("Error while retrieving TTY subprocess: ", e);
                            try {
                                this.renderer.send("terminal_channel-"+this.port, "New process", "");
                            } catch(e) {
                                // renderer closed
                            }
                        }
                    });
                }
            }, 1000);

            let params = opts.params.length > 0 ? opts.params : Terminal.loginArgs(opts.shell || "bash");
            // node-pty only accepts an array of arguments on Unix
            if (typeof params === "string" && process.platform !== "win32") {
                params = (params.match(/"[^"]*"|'[^']*'|\S+/g) || []).map(arg => arg.replace(/^(["'])(.*)\1$/, "$2"));
            }

            this.shell = opts.shell || "bash";
            const [file, args, env] = Terminal.withoutInheritedFds(this.shell, params, opts.env || process.env);
            this.startedAt = Date.now();
            this.tty = this.Pty.spawn(file, args, {
                name: opts.env.TERM || "xterm-256color",
                cols: 80,
                rows: 24,
                cwd: opts.cwd || process.env.PWD,
                env
            });

            // Keep the first output, to explain an early exit
            this.earlyOutput = "";
            const earlyListener = this.tty.onData(data => {
                this.earlyOutput = (this.earlyOutput + data).slice(-2000);
            });
            setTimeout(() => earlyListener.dispose(), Terminal.earlyExitMs).unref();

            // Name of the program running in front of the shell, if any
            this.foregroundProgram = () => {
                if (process.platform !== "linux" || this._closed) return null;
                const fs = require("fs"), path = require("path");
                const shells = /^-?(ba|z|fi|da|k|mk|tc|c|a|ya|rba)?sh$|^-?(nu|elvish|xonsh|ion|pwsh)$/;
                if (!shells.test(path.basename(this.shell))) return null;
                try {
                    const stat = fs.readFileSync(`/proc/${this.tty.pid}/stat`, "utf-8");
                    const group = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[5]);
                    if (!(group > 0) || group === this.tty.pid) return null;
                    const name = fs.readFileSync(`/proc/${group}/comm`, "utf-8").trim();
                    // A nested shell can take the command
                    return shells.test(name) ? null : name;
                } catch (e) {
                    return null;
                }
            };

            // Flow control: stop reading from the shell while too much output is waiting to be drawn
            let pending = 0, flowPaused = false;
            const resumeFlow = () => {
                if (!flowPaused) return;
                flowPaused = false;
                this.tty.resume();
            };

            this.tty.onExit(({exitCode: code, signal}) => {
                this._closed = true;
                clearInterval(this._tick);
                this.onclosed(code, signal);
            });

            this.wss = new this.Websocket({
                server: opts.server,
                clientTracking: true,
                verifyClient: info => {
                    if (info.req.headers["sec-websocket-protocol"] !== this.token || this.wss.clients.size >= 1) {
                        return false;
                    } else {
                        return true;
                    }
                }
            });
            this.Ipc.removeAllListeners("terminal_channel-"+this.port);
            this.Ipc.on("terminal_channel-"+this.port, (e, ...args) => {
                switch(args[0]) {
                    case "Renderer startup":
                        this.renderer = e.sender;
                        if (!this._disableCWDtracking && this.tty._cwd) {
                            this.renderer.send("terminal_channel-"+this.port, "New cwd", this.tty._cwd);
                        }
                        if (this._disableCWDtracking) {
                            this.renderer.send("terminal_channel-"+this.port, "Fallback cwd", opts.cwd || process.env.PWD);
                        }
                        break;
                    case "Ack":
                        pending = Math.max(0, pending - (Number(args[1]) || 0));
                        if (pending < Terminal.flowLow) resumeFlow();
                        break;
                    case "Resize":
                        let cols = args[1];
                        let rows = args[2];
                        try {
                            this.tty.resize(Number(cols), Number(rows));
                        } catch (error) {
                            //Keep going, it'll work anyways.
                        }
                        this.onresized(cols, rows);
                        break;
                    default:
                        return;
                }
            });
            this.wss.on("connection", ws => {
                this.onopened(this.tty.pid);
                pending = 0;
                ws.on("error", () => {});
                ws.on("close", (code, reason) => {
                    dataListener.dispose();
                    pending = 0;
                    resumeFlow();
                    this.ondisconnected(code, reason);
                });
                ws.on("message", (msg, isBinary) => {
                    if (this._closed) return;
                    // Ignore automatic replies to terminal queries, which start with Escape
                    if (msg[0] !== 0x1b) this.hadInput = true;
                    this.tty.write(isBinary ? msg : msg.toString());
                });
                let dataListener = this.tty.onData(data => {
                    this._nextTickUpdateTtyCWD = true;
                    this._nextTickUpdateProcess = true;
                    pending += data.length;
                    if (!flowPaused && pending > Terminal.flowHigh) {
                        flowPaused = true;
                        this.tty.pause();
                    }
                    try {
                        ws.send(data);
                    } catch (e) {
                        // Websocket closed
                    }
                });
            });

            this.closeServer = () => {
                this.wss.clients.forEach(client => client.close());
                this.wss.close();
                opts.server.close();
                opts.server.closeAllConnections();
            };

            this.close = () => {
                clearInterval(this._tick);
                resumeFlow();
                if (!this._closed) this.tty.kill();
                this._closed = true;
            };
        } else {
            throw "Unknown purpose";
        }
    }
}

Terminal.ackEvery = 5000;
Terminal.flowHigh = 200000;
Terminal.flowLow = 20000;
Terminal.earlyExitMs = 3000;

// Arguments that start a shell as a login shell
Terminal.loginArgs = shell => {
    if (process.platform === "win32") return [];
    const name = require("path").basename(shell);
    if (["bash", "rbash", "zsh", "fish"].includes(name)) return ["--login"];
    if (["sh", "dash", "ash", "ksh", "mksh", "csh", "tcsh", "yash", "nu"].includes(name)) return ["-l"];
    return [];
};

// node-pty passes on every descriptor Electron left open. On Linux, close them in a
// short-lived bash that then replaces itself with the real shell, keeping the same PID.
Terminal.withoutInheritedFds = (shell, args, env) => {
    if (process.platform !== "linux" || !Array.isArray(args)) return [shell, args, env];
    const fs = require("fs");
    const wrapper = ["/bin/bash", "/usr/bin/bash"].find(p => fs.existsSync(p));
    if (!wrapper || !fs.existsSync("/proc/self/fd")) return [shell, args, env];
    try { fs.accessSync(shell, fs.constants.X_OK); } catch (e) { return [shell, args, env]; }

    const wrapped = Object.assign({}, env);
    let script = 'for f in /proc/$$/fd/*; do n=${f##*/}; [ "$n" -gt 2 ] && eval "exec $n>&-"; done; ';
    if (wrapped.BASH_ENV !== undefined) {
        wrapped.EDEX_BASH_ENV = wrapped.BASH_ENV;
        delete wrapped.BASH_ENV;
        script += 'export BASH_ENV="$EDEX_BASH_ENV"; unset EDEX_BASH_ENV; ';
    }
    script += 'exec "$@"';
    return [wrapper, ["--norc", "--noprofile", "-c", script, "bash", shell, ...args], wrapped];
};

Terminal.zoom = 0;
Terminal.paused = false;
Terminal.clampFontSize = size => Math.min(60, Math.max(6, size));

module.exports = {
    Terminal
};
