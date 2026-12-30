const signale = require("signale");
const {app, BrowserWindow, dialog, shell} = require("electron");

process.on("uncaughtException", e => {
    signale.fatal(e);
    dialog.showErrorBox("eDEX-UI crashed", e.message || "Cannot retrieve error message.");
    if (tty) {
        tty.close();
    }
    if (extraTtys) {
        Object.keys(extraTtys).forEach(key => {
            if (extraTtys[key] !== null) {
                extraTtys[key].close();
            }
        });
    }
    process.exit(1);
});

signale.start(`Starting eDEX-UI v${app.getVersion()}`);
signale.info(`With Node ${process.versions.node} and Electron ${process.versions.electron}`);
signale.info(`Renderer is Chrome ${process.versions.chrome}`);

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
    signale.fatal("Error: Another instance of eDEX is already running. Cannot proceed.");
    app.exit(1);
}

signale.time("Startup");

const electron = require("electron");
const ipc = electron.ipcMain;
const path = require("path");
const fs = require("fs");
const which = require("which");
const Terminal = require("./classes/terminal.class.js").Terminal;

ipc.on("log", (e, type, content) => {
    signale[type](content);
});

// IPC bridge replacing the removed Electron `remote` module
ipc.on("app-info", e => {
    e.returnValue = {
        userData: app.getPath("userData"),
        version: app.getVersion(),
        argv: process.argv,
        ttyToken: tty ? tty.token : null,
        ttyPort: tty ? tty.port : null,
        cwd: startup.cwd,
        notices: startup.notices,
        wayland: isWayland()
    };
});
ipc.handle("app-command", async (e, command, arg) => {
    const target = BrowserWindow.fromWebContents(e.sender);
    switch (command) {
        case "focus": return app.focus();
        case "quit": return app.quit();
        case "relaunch": app.relaunch(); return app.quit();
        case "minimize":
            // Some Wayland compositors ignore this, leaving a visible window that no longer takes input
            if (isWayland()) return;
            return target.minimize();
        case "setPaused": Terminal.paused = arg === true; return;
        case "foregroundProgram": {
            const target = [tty, ...Object.values(extraTtys || {})].find(t => t && t.port === arg);
            return target ? target.foregroundProgram() : null;
        }
        case "copy": return e.sender.copy();
        case "paste": return e.sender.paste();
        case "toggleDevTools": return e.sender.toggleDevTools();
        case "toggleFullScreen": {
            const useFullscreen = !target.isFullScreen();
            target.setFullScreen(useFullscreen);
            return useFullscreen;
        }
        case "displayCount": return electron.screen.getAllDisplays().length;
        case "readClipboard": return electron.clipboard.readText();
        case "writeClipboard": return electron.clipboard.writeText(arg);
        case "openPath": return shell.openPath(arg);
        case "openExternal":
            if (/^https?:\/\//i.test(arg)) return shell.openExternal(arg);
            return;
    }
});

var win, tty, extraTtys;
// Effective startup values after any fallbacks; settings.json is left untouched
const startup = {cwd: null, notices: []};
const defaultShell = (process.platform === "win32") ? "powershell.exe" : "bash";

function startupNotice(message) {
    signale.warn(message);
    startup.notices.push(message);
}

// Binds the preferred port, or any free one if it is taken or invalid
function listenLocal(port) {
    const http = require("http");
    const attempt = p => new Promise((resolve, reject) => {
        const server = http.createServer();
        server.once("error", reject);
        try {
            server.listen(p, "127.0.0.1", () => {
                server.removeListener("error", reject);
                resolve(server);
            });
        } catch (e) {
            reject(e);
        }
    });
    return attempt(Number(port)).catch(e => {
        startupNotice(`Port ${port} is unavailable (${e.code || e.message}), using a free port instead.`);
        return attempt(0);
    });
}

function isWayland() {
    return process.platform === "linux" && app.commandLine.getSwitchValue("ozone-platform") === "wayland";
}

function isDirectory(dir) {
    try {
        return fs.statSync(dir).isDirectory();
    } catch (e) {
        return false;
    }
}
const settingsFile = path.join(electron.app.getPath("userData"), "settings.json");
const shortcutsFile = path.join(electron.app.getPath("userData"), "shortcuts.json");
const lastWindowStateFile = path.join(electron.app.getPath("userData"), "lastWindowState.json");
const themesDir = path.join(electron.app.getPath("userData"), "themes");
const innerThemesDir = path.join(__dirname, "assets/themes");
const kblayoutsDir = path.join(electron.app.getPath("userData"), "keyboards");
const innerKblayoutsDir = path.join(__dirname, "assets/kb_layouts");
const fontsDir = path.join(electron.app.getPath("userData"), "fonts");
const innerFontsDir = path.join(__dirname, "assets/fonts");

// Unset proxy env variables to avoid connection problems on the internal websockets
// See #222
if (process.env.http_proxy) delete process.env.http_proxy;
if (process.env.https_proxy) delete process.env.https_proxy;

// Bypass GPU acceleration blocklist, trading a bit of stability for a great deal of performance, mostly on Linux
app.commandLine.appendSwitch("ignore-gpu-blocklist");
app.commandLine.appendSwitch("enable-gpu-rasterization");
app.commandLine.appendSwitch("enable-video-decode");

// Fix userData folder not setup on Windows
try {
    fs.mkdirSync(electron.app.getPath("userData"));
    signale.info(`Created config dir at ${electron.app.getPath("userData")}`);
} catch(e) {
    signale.info(`Base config dir is ${electron.app.getPath("userData")}`);
}
const readJSON = file => JSON.parse(fs.readFileSync(file, "utf-8").replace(/^\uFEFF/, ""));

// Move unreadable config files aside so they get recreated and the user can recover their contents
function setAsideInvalidConfig(file, valid) {
    if (!fs.existsSync(file)) return;
    try {
        if (valid(readJSON(file))) return;
    } catch (e) {
        if (!(e instanceof SyntaxError)) throw e;
    }
    const backup = `${file}.broken-${Date.now()}`;
    fs.renameSync(file, backup);
    startupNotice(`${path.basename(file)} was unreadable and has been reset. The old file was saved as ${backup}`);
}
const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value);
setAsideInvalidConfig(settingsFile, isObject);
setAsideInvalidConfig(shortcutsFile, Array.isArray);
setAsideInvalidConfig(lastWindowStateFile, isObject);

// Create default settings file
if (!fs.existsSync(settingsFile)) {
    fs.writeFileSync(settingsFile, JSON.stringify({
        shell: defaultShell,
        shellArgs: '',
        cwd: app.getPath("home"),
        keyboard: "en-US",
        theme: "tron",
        termFontSize: 15,
        termScrollback: 1500,
        audio: true,
        audioVolume: 1.0,
        disableFeedbackAudio: false,
        clockHours: 24,
        pingAddr: "1.1.1.1",
        port: 3000,
        nointro: false,
        nocursor: false,
        forceFullscreen: true,
        allowWindowed: false,
        excludeThreadsFromToplist: true,
        hideDotfiles: false,
        fsListView: false,
        disableGlobe: false,
        experimentalGlobeFeatures: false,
        experimentalFeatures: false
    }, "", 4));
    signale.info(`Default settings written to ${settingsFile}`);
}
const terminalShortcuts = [
    { type: "app", trigger: "Ctrl+Shift+G", action: "TERM_SEARCH", enabled: true },
    { type: "app", trigger: "Ctrl+=", action: "ZOOM_IN", enabled: true },
    { type: "app", trigger: "Ctrl+-", action: "ZOOM_OUT", enabled: true },
    { type: "app", trigger: "Ctrl+0", action: "ZOOM_RESET", enabled: true }
];
// Create default shortcuts file
if (!fs.existsSync(shortcutsFile)) {
    fs.writeFileSync(shortcutsFile, JSON.stringify([
        { type: "app", trigger: "Ctrl+Shift+C", action: "COPY", enabled: true },
        { type: "app", trigger: "Ctrl+Shift+V", action: "PASTE", enabled: true },
        { type: "app", trigger: "Ctrl+Tab", action: "NEXT_TAB", enabled: true },
        { type: "app", trigger: "Ctrl+Shift+Tab", action: "PREVIOUS_TAB", enabled: true },
        { type: "app", trigger: "Ctrl+X", action: "TAB_X", enabled: true },
        { type: "app", trigger: "Ctrl+Shift+S", action: "SETTINGS", enabled: true },
        { type: "app", trigger: "Ctrl+Shift+K", action: "SHORTCUTS", enabled: true },
        { type: "app", trigger: "Ctrl+Shift+F", action: "FUZZY_SEARCH", enabled: true },
        ...terminalShortcuts,
        { type: "app", trigger: "Ctrl+Shift+L", action: "FS_LIST_VIEW", enabled: true },
        { type: "app", trigger: "Ctrl+Shift+H", action: "FS_DOTFILES", enabled: true },
        { type: "app", trigger: "Ctrl+Shift+P", action: "KB_PASSMODE", enabled: true },
        { type: "app", trigger: "Ctrl+Shift+I", action: "DEV_DEBUG", enabled: false },
        { type: "app", trigger: "Ctrl+Shift+F5", action: "DEV_RELOAD", enabled: true },
        { type: "shell", trigger: "Ctrl+Shift+Alt+Space", action: "fastfetch", linebreak: true, enabled: false }
    ], "", 4));
    signale.info(`Default keymap written to ${shortcutsFile}`);
} else {
    // Add shortcuts introduced after this keymap was created, without taking over keys already in use
    try {
        const keymap = readJSON(shortcutsFile);
        const missing = terminalShortcuts.filter(cut => !keymap.some(k => k.action === cut.action));
        if (missing.length > 0) {
            missing.forEach(cut => {
                const taken = keymap.some(k => String(k.trigger).toLowerCase() === cut.trigger.toLowerCase());
                keymap.push(Object.assign({}, cut, {enabled: !taken}));
            });
            fs.writeFileSync(shortcutsFile, JSON.stringify(keymap, "", 4));
        }
    } catch (e) {
        signale.warn(`Could not update ${shortcutsFile}: ${e.message}`);
    }
}
//Create default window state file
if(!fs.existsSync(lastWindowStateFile)) {
    fs.writeFileSync(lastWindowStateFile, JSON.stringify({
        useFullscreen: true
    }, "", 4));
    signale.info(`Default last window state written to ${lastWindowStateFile}`);
}

// Copy default themes & keyboard layouts & fonts
signale.pending("Mirroring internal assets...");
try {
    fs.mkdirSync(themesDir);
} catch(e) {
    // Folder already exists
}
fs.readdirSync(innerThemesDir).forEach(e => {
    fs.writeFileSync(path.join(themesDir, e), fs.readFileSync(path.join(innerThemesDir, e), {encoding:"utf-8"}));
});
try {
    fs.mkdirSync(kblayoutsDir);
} catch(e) {
    // Folder already exists
}
fs.readdirSync(innerKblayoutsDir).forEach(e => {
    fs.writeFileSync(path.join(kblayoutsDir, e), fs.readFileSync(path.join(innerKblayoutsDir, e), {encoding:"utf-8"}));
});
try {
    fs.mkdirSync(fontsDir);
} catch(e) {
    // Folder already exists
}
fs.readdirSync(innerFontsDir).forEach(e => {
    fs.writeFileSync(path.join(fontsDir, e), fs.readFileSync(path.join(innerFontsDir, e)));
});

// Version history logging
const versionHistoryPath = path.join(electron.app.getPath("userData"), "versions_log.json");
var versionHistory = {};
try {
    versionHistory = JSON.parse(fs.readFileSync(versionHistoryPath, "utf-8"));
} catch (e) {
    // Missing or damaged: start a new history
}
if (!isObject(versionHistory)) versionHistory = {};
var version = app.getVersion();
if (!isObject(versionHistory[version])) {
	versionHistory[version] = {
		firstSeen: Date.now(),
		lastSeen: Date.now()
	};
} else {
	versionHistory[version].lastSeen = Date.now();
}
fs.writeFileSync(versionHistoryPath, JSON.stringify(versionHistory, 0, 2), {encoding:"utf-8"});

function createWindow(settings) {
    signale.info("Creating window...");

    let display;
    if (!isNaN(settings.monitor)) {
        display = electron.screen.getAllDisplays()[settings.monitor] || electron.screen.getPrimaryDisplay();
    } else {
        display = electron.screen.getPrimaryDisplay();
    }
    let {x, y, width, height} = display.bounds;
    width++; height++;
    // Decide before creating the window: some compositors ignore leaving fullscreen right after it opens
    const startWindowed = settings.allowWindowed && !readJSON(lastWindowStateFile)["useFullscreen"];
    if (startWindowed && process.platform === "linux") {
        x += Math.round((width - 960) / 2); y += Math.round((height - 540) / 2);
        width = 960; height = 540;
    }
    win = new BrowserWindow({
        title: "eDEX-UI",
        x,
        y,
        width,
        height,
        show: false,
        resizable: true,
        movable: settings.allowWindowed || false,
        fullscreen: (startWindowed && process.platform === "linux") ? false : (settings.forceFullscreen || false),
        autoHideMenuBar: true,
        frame: settings.allowWindowed || false,
        backgroundColor: '#000000',
        webPreferences: {
            devTools: true,
            contextIsolation: false,
            backgroundThrottling: false,
            webSecurity: true,
            nodeIntegration: true,
            sandbox: false,
            nodeIntegrationInSubFrames: false,
            allowRunningInsecureContent: false,
            experimentalFeatures: settings.experimentalFeatures || false
        }
    });

    let resizeTimeout;
    win.on("resize", () => {
        if (settings.keepGeometry === false) return;
        clearTimeout(resizeTimeout);
        resizeTimeout = setTimeout(() => {
            if (win.isDestroyed() || win.isFullScreen()) return;
            if (win.isMaximized()) {
                win.unmaximize();
                win.setFullScreen(true);
                return;
            }

            let size = win.getSize();
            if (size[0] >= size[1]) {
                win.setSize(size[0], parseInt(size[0] * 9 / 16));
            } else {
                win.setSize(parseInt(size[1] * 16 / 9), size[1]);
            }
        }, 100);
    });

    win.on("leave-full-screen", () => {
        if (isWayland()) {
            // Wayland ignores a resize requested before the transition has finished
            setTimeout(() => {
                if (!win.isDestroyed() && !win.isFullScreen()) win.setSize(960, 540);
            }, 300);
        } else {
            win.setSize(960, 540);
        }
    });

    // Let the frontend pause its work while the window can't be seen
    const setHidden = hidden => {
        Terminal.paused = hidden;
        if (!win.isDestroyed()) win.webContents.send("window-hidden", hidden);
    };
    win.on("minimize", () => setHidden(true));
    win.on("hide", () => setHidden(true));
    win.on("restore", () => setHidden(false));
    win.on("show", () => setHidden(false));
    win.on("focus", () => { if (Terminal.paused) setHidden(false); });
    win.webContents.on("did-finish-load", () => setHidden(win.isMinimized()));

    // Bring the interface back if its process dies; the main shell keeps running
    let crashes = [];
    win.webContents.on("render-process-gone", (e, details) => {
        if (details.reason === "clean-exit" || win.isDestroyed()) return;
        signale.error(`Interface process gone (${details.reason}, exit code ${details.exitCode})`);
        const now = Date.now();
        crashes = crashes.filter(t => now - t < 60000);
        crashes.push(now);
        if (crashes.length > 3) {
            dialog.showErrorBox("eDEX-UI crashed", `The interface keeps crashing (${details.reason}).`);
            app.quit();
            return;
        }
        if (crashes.length === 1) startupNotice(`The interface stopped unexpectedly (${details.reason}) and was reloaded.`);
        win.webContents.reload();
    });

    win.loadFile(path.join(__dirname, 'ui.html'));

    signale.complete("Frontend window created!");
    win.show();
    if (!settings.allowWindowed) {
        // Locking the size on Wayland makes the window larger than the screen
        if (!isWayland()) win.setResizable(false);
    } else if (startWindowed && process.platform !== "linux") {
        win.setFullScreen(false);
    }

    signale.watch("Waiting for frontend connection...");
}

app.on('ready', () => {
    start().catch(e => {
        // Without a window this process would otherwise linger and block later launches
        signale.fatal(e);
        dialog.showErrorBox("eDEX-UI could not start", (e && e.message) || String(e));
        if (tty) tty.close();
        app.exit(1);
    });
});

async function start() {
    // Electron's default menu binds keys such as Ctrl+Shift+R that would reload or close the app
    if (process.platform === "linux") electron.Menu.setApplicationMenu(null);

    signale.pending(`Loading settings file...`);
    let settings = Object.assign({}, readJSON(settingsFile));
    signale.pending(`Resolving shell path...`);
    const configuredShell = settings.shell;
    settings.shell = configuredShell ? await which(configuredShell, {nothrow: true}) : null;
    if (!settings.shell) {
        const fallbacks = (process.platform === "win32")
            ? [defaultShell, process.env.COMSPEC, "cmd.exe"]
            : [defaultShell, process.env.SHELL, "/bin/sh"];
        for (const candidate of fallbacks.filter(Boolean)) {
            settings.shell = await which(candidate, {nothrow: true});
            if (settings.shell) break;
        }
        if (!settings.shell) throw new Error(`Could not find shell "${configuredShell}" or a default shell.`);
        // Arguments meant for the missing shell may not suit the fallback
        settings.shellArgs = '';
        startupNotice(`Shell "${configuredShell}" was not found, using ${settings.shell} instead.`);
    }
    signale.info(`Shell found at ${settings.shell}`);
    signale.success(`Settings loaded!`);

    if (!isDirectory(settings.cwd)) {
        startupNotice(`Start folder "${settings.cwd}" does not exist, using ${app.getPath("home")} instead.`);
        settings.cwd = app.getPath("home");
    }
    startup.cwd = settings.cwd;

    // See #366
    const {launchEnv, shellEnv} = require("./classes/shellEnv.js");
    const baseEnv = launchEnv();
    let cleanEnv = await shellEnv(settings.shell, baseEnv).catch(e => {
        if (e.code === "ETIMEDOUT") {
            startupNotice(`${e.message}. Check its startup files; using the environment eDEX-UI was launched with.`);
        } else {
            signale.warn(`Could not read the shell environment, using the current one: ${e.message || e}`);
        }
        return Object.assign({}, baseEnv);
    });

    Object.assign(cleanEnv, {
        TERM: "xterm-256color",
        COLORTERM: "truecolor",
        TERM_PROGRAM: "eDEX-UI",
        TERM_PROGRAM_VERSION: app.getVersion()
    }, (settings.env && typeof settings.env === "object") ? settings.env : {});

    let fellBack = false;
    const startMainTerminal = async () => {
        const mainServer = await listenLocal(settings.port || 3000);
        signale.pending(`Creating new terminal process on port ${mainServer.address().port}`);
        tty = new Terminal({
            role: "server",
            shell: settings.shell,
            params: settings.shellArgs || '',
            cwd: settings.cwd,
            env: cleanEnv,
            server: mainServer
        });
        signale.success(`Terminal back-end initialized!`);
        tty.onclosed = (code, signal) => {
            tty.ondisconnected = () => {};
            signale.complete("Terminal exited", code, signal);
            const failedEarly = (code || signal) && !tty.hadInput && Date.now() - tty.startedAt < Terminal.earlyExitMs;
            if (!failedEarly) return app.quit();
            recoverMainTerminal(code, signal).catch(e => {
                dialog.showErrorBox("eDEX-UI could not start a shell", e.message || String(e));
                app.quit();
            });
        };
        watchMainTerminal();
    };
    // A shell that dies right away usually has bad arguments; start a plain one so settings stay reachable
    const recoverMainTerminal = async (code, signal) => {
        const command = [settings.shell, settings.shellArgs].filter(Boolean).join(" ");
        const reason = signal ? `signal ${signal}` : `code ${code}`;
        const output = tty.earlyOutput.replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, "").trim();
        const fallback = !fellBack && (await which(defaultShell, {nothrow: true}) || await which("/bin/sh", {nothrow: true}));
        if (!fallback || (fallback === settings.shell && !settings.shellArgs)) {
            dialog.showErrorBox("eDEX-UI: the shell exited", `"${command}" exited immediately with ${reason}.\n\n${output}\n\nCheck ${settingsFile}`);
            return app.quit();
        }
        fellBack = true;
        startupNotice(`"${command}" exited immediately with ${reason}${output ? ` (${output.split(/\r?\n/)[0].trim()})` : ""}. Started ${fallback} without arguments; check shell and shellArgs in settings.`);
        settings.shell = fallback;
        settings.shellArgs = '';
        tty.closeServer();
        await startMainTerminal();
        if (win && !win.isDestroyed()) win.webContents.reload();
    };
    const watchMainTerminal = () => {
        tty.onopened = () => {
            signale.success("Connected to frontend!");
            signale.timeEnd("Startup");
        };
        tty.onresized = (cols, rows) => {
            signale.info("Resized TTY to ", cols, rows);
        };
        tty.ondisconnected = () => {
            signale.error("Lost connection to frontend");
            signale.watch("Waiting for frontend connection...");
        };
    };
    await startMainTerminal();

    // Support for multithreaded systeminformation calls
    signale.pending("Starting multithreaded calls controller...");
    require("./_multithread.js");

    createWindow(settings);

    // Support for more terminals, used for creating tabs (currently limited to 4 extra terms)
    extraTtys = {};
    let basePort = Number(settings.port || 3000) + 2;

    for (let i = 0; i < 4; i++) {
        extraTtys[basePort+i] = null;
    }

    ipc.on("ttyspawn", async (e, arg, cwd) => {
        const replyChannel = "ttyspawn-reply-"+arg;
        let port = null;
        Object.keys(extraTtys).forEach(key => {
            if (extraTtys[key] === null && port === null) {
                extraTtys[key] = {};
                port = key;
            }
        });

        if (port === null) {
            signale.error("TTY spawn denied (Reason: exceeded max TTYs number)");
            if (!e.sender.isDestroyed()) e.sender.send(replyChannel, "ERROR: max number of ttys reached");
        } else {
            const slot = port;
            let term, server;
            try {
                server = await listenLocal(slot);
                port = server.address().port;
                signale.pending(`Creating new TTY process on port ${port}`);
                term = new Terminal({
                    role: "server",
                    shell: settings.shell,
                    params: settings.shellArgs || '',
                    cwd: [cwd, tty.tty._cwd].find(dir => typeof dir === "string" && isDirectory(dir)) || settings.cwd,
                    env: cleanEnv,
                    server
                });
            } catch (err) {
                if (server) server.close();
                extraTtys[slot] = null;
                signale.error(`TTY spawn failed: ${err.message || err}`);
                if (!e.sender.isDestroyed()) e.sender.send(replyChannel, "ERROR: could not start terminal");
                return;
            }
            signale.success(`New terminal back-end initialized at ${port}`);
            term.onclosed = (code, signal) => {
                term.ondisconnected = () => {};
                term.closeServer();
                signale.complete(`TTY exited at ${port}`, code, signal);
                extraTtys[slot] = null;
                term = null;
            };
            term.onopened = pid => {
                signale.success(`TTY ${port} connected to frontend (process PID ${pid})`);
            };
            term.onresized = () => {};
            term.ondisconnected = () => {
                term.onclosed = () => {};
                term.close();
                term.closeServer();
                extraTtys[slot] = null;
                term = null;
            };

            extraTtys[slot] = term;
            if (!e.sender.isDestroyed()) e.sender.send(replyChannel, "SUCCESS: "+port, term.token);
        }
    });

    // Backend support for theme and keyboard hotswitch
    let themeOverride = null;
    let kbOverride = null;
    ipc.on("getThemeOverride", (e, arg) => {
        e.sender.send("getThemeOverride", themeOverride);
    });
    ipc.on("getKbOverride", (e, arg) => {
        e.sender.send("getKbOverride", kbOverride);
    });
    ipc.on("setThemeOverride", (e, arg) => {
        themeOverride = arg;
    });
    ipc.on("setKbOverride", (e, arg) => {
        kbOverride = arg;
    });
}

app.on('web-contents-created', (e, contents) => {
    // Prevent creating more than one window
    contents.setWindowOpenHandler(({url}) => {
        if (/^https?:\/\//i.test(url)) shell.openExternal(url);
        return {action: "deny"};
    });

    // Prevent loading something else than the UI
    contents.on('will-navigate', e => {
        if (e.url !== contents.getURL()) e.preventDefault();
    });
});

app.on('window-all-closed', () => {
    signale.info("All windows closed");
    app.quit();
});

app.on('before-quit', () => {
    if (tty) tty.close();
    Object.keys(extraTtys || {}).forEach(key => {
        if (extraTtys[key] !== null) {
            extraTtys[key].close();
        }
    });
    signale.complete("Shutting down...");
});
