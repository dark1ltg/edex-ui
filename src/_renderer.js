// Disable eval()
window.eval = global.eval = function () {
    throw new Error("eval() is disabled for security reasons.");
};
// Security helper :)
window._escapeHtml = text => {
    let map = {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#039;'
    };
    return text.replace(/[&<>"']/g, m => {return map[m];});
};
window._encodePathURI = uri => {
    return encodeURI(uri).replace(/#/g, "%23").replace(/\?/g, "%3F");
};
window._purifyCSS = str => {
    if (typeof str === "undefined") return "";
    if (typeof str !== "string") {
        str = str.toString();
    }
    return str.replace(/[<]/g, "");
};
window._delay = ms => {
    return new Promise((resolve, reject) => {
        setTimeout(resolve, ms);
    });
};

// Initiate basic error handling
window.onerror = (msg, path, line, col, error) => {
    document.getElementById("boot_screen").innerHTML += `${error} :  ${msg}<br/>==> at ${path}  ${line}:${col}`;
};

const path = require("path");
const fs = require("fs");
const electron = require("electron");
const ipc = electron.ipcRenderer;
const appInfo = ipc.sendSync("app-info");
const appCommand = (command, arg) => ipc.invoke("app-command", command, arg);

const settingsDir = appInfo.userData;
const themesDir = path.join(settingsDir, "themes");
const keyboardsDir = path.join(settingsDir, "keyboards");
const fontsDir = path.join(settingsDir, "fonts");
const settingsFile = path.join(settingsDir, "settings.json");
const shortcutsFile = path.join(settingsDir, "shortcuts.json");
const lastWindowStateFile = path.join(settingsDir, "lastWindowState.json");

// Load config
const readJSON = file => JSON.parse(fs.readFileSync(file, "utf-8").replace(/^\uFEFF/, ""));
const startupWarning = message => {
    ipc.send("log", "warn", message);
    appInfo.notices.push(message);
};
// A config file can be broken while the app runs; keep the last good copy for reloads
function readConfig(file, valid, fallback) {
    const cacheKey = "config:"+path.basename(file);
    try {
        const value = readJSON(file);
        if (!valid(value)) throw new Error("unexpected content");
        try { sessionStorage.setItem(cacheKey, JSON.stringify(value)); } catch (e) {}
        return value;
    } catch (e) {
        startupWarning(`Could not read ${path.basename(file)}: ${e.message}`);
        try { return JSON.parse(sessionStorage.getItem(cacheKey)) || fallback; } catch (err) { return fallback; }
    }
}
const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value);
window.settings = Object.assign({keyboard: "en-US", theme: "tron"}, readConfig(settingsFile, isObject, {}));
window.shortcuts = readConfig(shortcutsFile, Array.isArray, [])
    .filter(cut => isObject(cut) && typeof cut.trigger === "string" && typeof cut.action === "string");
window.lastWindowState = readConfig(lastWindowStateFile, isObject, {useFullscreen: true});

// Load CLI parameters
if (appInfo.argv.includes("--nointro")) {
    window.settings.nointroOverride = true;
} else {
    window.settings.nointroOverride = false;
}
if (appInfo.argv.includes("--nocursor")) {
    window.settings.nocursorOverride = true;
} else {
    window.settings.nocursorOverride = false;
}

function readTheme(file) {
    const theme = readJSON(file);
    if (!isObject(theme) || !["colors", "cssvars", "terminal"].every(key => isObject(theme[key]))) {
        throw new Error("missing colors, cssvars or terminal section");
    }
    if ([theme.cssvars.font_main, theme.cssvars.font_main_light, theme.terminal.fontFamily].some(font => typeof font !== "string")) {
        throw new Error("missing font names");
    }
    if (["r", "g", "b"].some(key => theme.colors[key] == null || theme.colors[key] === "" || isNaN(theme.colors[key]))) {
        throw new Error("invalid colors");
    }
    if (!isObject(theme.globe)) theme.globe = {};
    return theme;
}
function loadFallbackTheme(error) {
    startupWarning(`Could not load theme "${window.settings.theme}" (${error.message || error}), using tron instead.`);
    window.settings.theme = "tron";
    window.isTermFilterValidated = false;
    ipc.send("setThemeOverride", null);
    _loadTheme(readTheme(path.join(__dirname, "assets/themes/tron.json")));
}

// Retrieve theme override (hotswitch)
ipc.once("getThemeOverride", (e, theme) => {
    if (theme !== null) {
        window.settings.theme = theme;
        window.settings.nointroOverride = true;
    }
    try {
        _loadTheme(readTheme(path.join(themesDir, window.settings.theme+".json")));
    } catch (err) {
        loadFallbackTheme(err);
    }
});
ipc.send("getThemeOverride");
// Same for keyboard override/hotswitch
ipc.once("getKbOverride", (e, layout) => {
    if (layout !== null) {
        window.settings.keyboard = layout;
        window.settings.nointroOverride = true;
    }
});
ipc.send("getKbOverride");

// Load UI theme
window._loadTheme = theme => {

    if (document.querySelector("style.theming")) {
        document.querySelector("style.theming").remove();
    }

    // Load fonts
    const loadFont = family => {
        const base = path.join(fontsDir, family.toLowerCase().replace(/ /g, '_'));
        // Ubuntu Sans Mono ships as its original variable TrueType file, since converting it would require renaming under its licence
        if (!fs.existsSync(base+'.woff2') && fs.existsSync(base+'.ttf')) {
            return new FontFace(family, `url("${(base+'.ttf').replace(/\\/g, '/')}")`, {weight: "100 700"});
        }
        return new FontFace(family, `url("${(base+'.woff2').replace(/\\/g, '/')}")`);
    };
    let mainFont = loadFont(theme.cssvars.font_main);
    let lightFont = loadFont(theme.cssvars.font_main_light);
    let termFont = loadFont(theme.terminal.fontFamily);

    document.fonts.add(mainFont);
    document.fonts.load("12px "+theme.cssvars.font_main).catch(() => {});
    document.fonts.add(lightFont);
    document.fonts.load("12px "+theme.cssvars.font_main_light).catch(() => {});
    document.fonts.add(termFont);
    document.fonts.load("12px "+theme.terminal.fontFamily).catch(() => {});

    document.querySelector("head").innerHTML += `<style class="theming">
    :root {
        --font_main: "${window._purifyCSS(theme.cssvars.font_main)}";
        --font_main_light: "${window._purifyCSS(theme.cssvars.font_main_light)}";
        --font_mono: "${window._purifyCSS(theme.terminal.fontFamily)}";
        --color_r: ${window._purifyCSS(theme.colors.r)};
        --color_g: ${window._purifyCSS(theme.colors.g)};
        --color_b: ${window._purifyCSS(theme.colors.b)};
        --color_black: ${window._purifyCSS(theme.colors.black)};
        --color_light_black: ${window._purifyCSS(theme.colors.light_black)};
        --color_grey: ${window._purifyCSS(theme.colors.grey)};

        /* Used for error and warning modals */
        --color_red: ${window._purifyCSS(theme.colors.red) || "red"};
        --color_yellow: ${window._purifyCSS(theme.colors.yellow) || "yellow"};
    }

    body {
        font-family: var(--font_main), sans-serif;
        cursor: ${(window.settings.nocursorOverride || window.settings.nocursor) ? "none" : "default"} !important;
    }

    * {
   	   ${(window.settings.nocursorOverride || window.settings.nocursor) ? "cursor: none !important;" : ""}
	}

    ${window._purifyCSS(theme.injectCSS || "")}
    </style>`;

    window.theme = theme;
    window.theme.r = theme.colors.r;
    window.theme.g = theme.colors.g;
    window.theme.b = theme.colors.b;
};

function initGraphicalErrorHandling() {
    window.edexErrorsModals = [];
    window.onerror = (msg, path, line, col, error) => {
        let errorModal = new Modal({
            type: "error",
            title: error,
            message: `${msg}<br/>        at ${path}  ${line}:${col}`
        });
        window.edexErrorsModals.push(errorModal);

        ipc.send("log", "error", `${error}: ${msg}`);
        ipc.send("log", "debug", `at ${path} ${line}:${col}`);
    };
}

async function waitForFonts() {
    if (document.readyState !== "complete") {
        await new Promise(resolve => window.addEventListener("load", resolve, {once: true}));
    }
    // The theme is loaded asynchronously over IPC
    while (!window.theme) await _delay(10);
    await document.fonts.ready;
}

// A proxy function used to add multithreading to systeminformation calls - see backend process manager @ _multithread.js
function initSystemInformationProxy() {
    let nextId = 0;
    // How long a reading may be reused, so panels asking for the same data share one scan
    const reuseFor = {processes: 900, system: Infinity, chassis: Infinity};
    const shared = {};

    const call = (prop, args) => new Promise((resolve, reject) => {
        let id = nextId++;
        const channel = "systeminformation-reply-"+id;
        const onReply = (e, res, error) => {
            clearTimeout(timer);
            if (error) reject(new Error(`${prop}: ${error}`));
            else resolve(res);
        };
        // A stuck call must not block its panel forever
        const timer = setTimeout(() => {
            ipc.removeListener(channel, onReply);
            reject(new Error(`${prop}: timed out`));
        }, 60000);
        ipc.once(channel, onReply);
        ipc.send("systeminformation-call", prop, id, ...args);
    });

    window.si = new Proxy({}, {
        apply: () => {throw new Error("Cannot use sysinfo proxy directly as a function")},
        set: () => {throw new Error("Cannot set a property on the sysinfo proxy")},
        get: (target, prop, receiver) => {
            return function(...args) {
                let callback = (typeof args[args.length - 1] === "function") ? args.pop() : null;
                let result;

                if (reuseFor[prop] && args.length === 0) {
                    let entry = shared[prop];
                    if (!entry || Date.now() - entry.done > reuseFor[prop]) {
                        entry = shared[prop] = {done: Infinity};
                        entry.result = call(prop, args).then(res => {
                            entry.done = Date.now();
                            return res;
                        }, err => {
                            if (shared[prop] === entry) delete shared[prop];
                            throw err;
                        });
                    }
                    // Callers may sort or modify their copy
                    result = entry.result.then(res => structuredClone(res));
                } else {
                    result = call(prop, args);
                }
                // The backend logs failures; callers that don't handle them simply skip this reading
                result.catch(() => {});
                if (callback) result.then(callback, () => {});
                return result;
            };
        }
    });
}

// Periodic work that stops while the window is hidden and catches up when it returns
window.isHidden = false;
const pollers = new Set();
window.pollEvery = (fn, ms) => {
    const poller = {fn, missed: false};
    poller.id = setInterval(() => {
        if (window.isHidden) poller.missed = true;
        else fn();
    }, ms);
    poller.stop = () => {
        clearInterval(poller.id);
        pollers.delete(poller);
    };
    pollers.add(poller);
    return poller;
};
function setWindowHidden(hidden) {
    if (hidden === window.isHidden) return;
    window.isHidden = hidden;
    Object.values(window.mods || {}).forEach(mod => {
        (mod.charts || []).forEach(chart => hidden ? chart.stop() : chart.start());
    });
    if (hidden) return;
    pollers.forEach(poller => {
        if (poller.missed) {
            poller.missed = false;
            poller.fn();
        }
    });
    if (window.mods && window.mods.globe) window.mods.globe.resume();
}

let mainHidden = false, framesStalled = false;
const updateHidden = () => {
    const hidden = mainHidden || framesStalled;
    if (appInfo.wayland && hidden !== window.isHidden) appCommand("setPaused", hidden);
    setWindowHidden(hidden);
};
ipc.on("window-hidden", (e, hidden) => {
    mainHidden = hidden;
    updateHidden();
});

// Wayland compositors don't report minimized or off-screen windows, but they stop
// delivering frames to them. Watch for that while the window is unfocused.
if (appInfo.wayland) {
    let watch = null, pending = false, requestedAt = 0;
    const setStalled = stalled => {
        framesStalled = stalled;
        updateHidden();
    };
    const probe = () => {
        if (document.hasFocus()) return stopWatch();
        if (pending) {
            if (Date.now() - requestedAt >= 2000) setStalled(true);
            return;
        }
        pending = true;
        requestedAt = Date.now();
        requestAnimationFrame(() => {
            pending = false;
            if (framesStalled) setStalled(false);
        });
    };
    const stopWatch = () => {
        clearInterval(watch);
        watch = null;
        setStalled(false);
    };
    window.addEventListener("blur", () => {
        if (!watch) {
            watch = setInterval(probe, 1000);
            probe();
        }
    });
    window.addEventListener("focus", stopWatch);
}

// Init audio
window.audioManager = new AudioManager();

// See #223
appCommand("focus");

let i = 0;
if (window.settings.nointro || window.settings.nointroOverride) {
    initGraphicalErrorHandling();
    initSystemInformationProxy();
    document.getElementById("boot_screen").remove();
    document.body.setAttribute("class", "");
    waitForFonts().then(initUI);
} else {
    displayLine();
}

// Startup boot log
function displayLine() {
    let bootScreen = document.getElementById("boot_screen");
    let log = fs.readFileSync(path.join(__dirname, "assets", "misc", "boot_log.txt")).toString().split('\n');

    function isArchUser() {
        return require("os").platform() === "linux"
                && fs.existsSync("/etc/os-release")
                && fs.readFileSync("/etc/os-release").toString().includes("arch");
    }

    if (typeof log[i] === "undefined") {
        setTimeout(displayTitleScreen, 300);
        return;
    }

    if (log[i] === "Boot Complete") {
        window.audioManager.granted.play();
    } else {
        window.audioManager.stdout.play();
    }
    bootScreen.innerHTML += log[i]+"<br/>";
    i++;

    switch(true) {
        case i === 2:
            bootScreen.innerHTML += `eDEX-UI Kernel version ${appInfo.version} boot at ${Date().toString()}; root:xnu-1699.22.73~1/RELEASE_X86_64`;
        case i === 4:
            setTimeout(displayLine, 500);
            break;
        case i > 4 && i < 25:
            setTimeout(displayLine, 30);
            break;
        case i === 25:
            setTimeout(displayLine, 400);
            break;
        case i === 42:
            setTimeout(displayLine, 300);
            break;
        case i > 42 && i < 82:
            setTimeout(displayLine, 25);
            break;
        case i === 83:
            if (isArchUser())
                bootScreen.innerHTML += "btw i use arch<br/>";
            setTimeout(displayLine, 25);
            break;
        case i >= log.length-2 && i < log.length:
            setTimeout(displayLine, 300);
            break;
        default:
            setTimeout(displayLine, Math.pow(1 - (i/1000), 3)*25);
    }
}

// Show "logo" and background grid
async function displayTitleScreen() {
    let bootScreen = document.getElementById("boot_screen");
    if (bootScreen === null) {
        bootScreen = document.createElement("section");
        bootScreen.setAttribute("id", "boot_screen");
        bootScreen.setAttribute("style", "z-index: 9999999");
        document.body.appendChild(bootScreen);
    }
    bootScreen.innerHTML = "";
    window.audioManager.theme.play();

    await _delay(400);

    document.body.setAttribute("class", "");
    bootScreen.setAttribute("class", "center");
    bootScreen.innerHTML = "<h1>eDEX-UI</h1>";
    let title = document.querySelector("section > h1");

    await _delay(200);

    document.body.setAttribute("class", "solidBackground");

    await _delay(100);

    title.setAttribute("style", `background-color: rgb(${window.theme.r}, ${window.theme.g}, ${window.theme.b});border-bottom: 5px solid rgb(${window.theme.r}, ${window.theme.g}, ${window.theme.b});`);

    await _delay(300);

    title.setAttribute("style", `border: 5px solid rgb(${window.theme.r}, ${window.theme.g}, ${window.theme.b});`);

    await _delay(100);

    title.setAttribute("style", "");
    title.setAttribute("class", "glitch");

    await _delay(500);

    document.body.setAttribute("class", "");
    title.setAttribute("class", "");
    title.setAttribute("style", `border: 5px solid rgb(${window.theme.r}, ${window.theme.g}, ${window.theme.b});`);

    await _delay(1000);
    if (window.term) {
        bootScreen.remove();
        return true;
    }
    initGraphicalErrorHandling();
    initSystemInformationProxy();
    waitForFonts().then(() => {
        bootScreen.remove();
        initUI();
    });
}

// Returns the user's desired display name
async function getDisplayName() {
    let user = settings.username || null;
    if (user)
        return user;

    try {
        user = require("os").userInfo().username;
    } catch (e) {}

    return user;
}

// Create the UI's html structure and initialize the terminal client and the keyboard
async function initUI() {
    document.body.innerHTML += `<section class="mod_column" id="mod_column_left">
        <h3 class="title"><p>PANEL</p><p>SYSTEM</p></h3>
    </section>
    <section id="main_shell" style="height:0%;width:0%;opacity:0;margin-bottom:30vh;" data-augmented-ui="bl-clip tr-clip border">
        <h3 class="title" style="opacity:0;"><p>TERMINAL</p><p>MAIN SHELL</p></h3>
        <h1 id="main_shell_greeting"></h1>
    </section>
    <section class="mod_column" id="mod_column_right">
        <h3 class="title"><p>PANEL</p><p>NETWORK</p></h3>
    </section>`;

    await _delay(10);

    window.audioManager.expand.play();
    document.getElementById("main_shell").setAttribute("style", "height:0%;margin-bottom:30vh;");

    await _delay(500);

    document.getElementById("main_shell").setAttribute("style", "margin-bottom: 30vh;");
    document.querySelector("#main_shell > h3.title").setAttribute("style", "");

    await _delay(700);

    document.getElementById("main_shell").setAttribute("style", "opacity: 0;");
    document.body.innerHTML += `
    <section id="filesystem" style="width: 0px;" class="${window.settings.hideDotfiles ? "hideDotfiles" : ""} ${window.settings.fsListView ? "list-view" : ""}">
    </section>
    <section id="keyboard" style="opacity:0;">
    </section>`;
    try {
        window.keyboard = new Keyboard({
            layout: path.join(keyboardsDir, settings.keyboard+".json"),
            container: "keyboard"
        });
    } catch (err) {
        startupWarning(`Could not load keyboard layout "${settings.keyboard}" (${err.message || err}), using en-US instead.`);
        settings.keyboard = "en-US";
        ipc.send("setKbOverride", null);
        document.getElementById("keyboard").innerHTML = "";
        window.keyboard = new Keyboard({
            layout: path.join(__dirname, "assets/kb_layouts/en-US.json"),
            container: "keyboard"
        });
    }

    await _delay(10);

    document.getElementById("main_shell").setAttribute("style", "");

    await _delay(270);

    let greeter = document.getElementById("main_shell_greeting");

    getDisplayName().then(user => {
        if (user) {
            greeter.innerHTML += `Welcome back, <em>${user}</em>`;
        } else {
            greeter.innerHTML += "Welcome back";
        }
    });

    greeter.setAttribute("style", "opacity: 1;");

    document.getElementById("filesystem").setAttribute("style", "");
    document.getElementById("keyboard").setAttribute("style", "");
    document.getElementById("keyboard").setAttribute("class", "animation_state_1");
    window.audioManager.keyboard.play();

    await _delay(100);

    document.getElementById("keyboard").setAttribute("class", "animation_state_1 animation_state_2");

    await _delay(1000);

    greeter.setAttribute("style", "opacity: 0;");

    await _delay(100);

    document.getElementById("keyboard").setAttribute("class", "");

    await _delay(400);

    greeter.remove();

    // Initialize modules. A panel that fails to start is left out so the terminal still loads.
    window.mods = {};
    const startModule = (name, Module, column) => {
        const parent = document.getElementById(column);
        const before = parent.children.length;
        const pollersBefore = new Set(pollers);
        try {
            window.mods[name] = new Module(column);
        } catch (err) {
            startupWarning(`The ${name} panel failed to start: ${err.message || err}`);
            Array.from(parent.children).slice(before).forEach(el => el.remove());
            pollers.forEach(poller => { if (!pollersBefore.has(poller)) poller.stop(); });
        }
    };

    // Left column
    startModule("clock", Clock, "mod_column_left");
    startModule("sysinfo", Sysinfo, "mod_column_left");
    startModule("hardwareInspector", HardwareInspector, "mod_column_left");
    startModule("cpuinfo", Cpuinfo, "mod_column_left");
    startModule("ramwatcher", RAMwatcher, "mod_column_left");
    startModule("toplist", Toplist, "mod_column_left");

    // Right column
    startModule("netstat", Netstat, "mod_column_right");
    // These two depend on the network status
    if (window.mods.netstat) {
        if (!window.settings.disableGlobe) startModule("globe", LocationGlobe, "mod_column_right");
        startModule("conninfo", Conninfo, "mod_column_right");
    }

    // Fade-in animations
    document.querySelectorAll(".mod_column").forEach(e => {
        e.setAttribute("class", "mod_column activated");
    });
    let i = 0;
    let left = document.querySelectorAll("#mod_column_left > div");
    let right = document.querySelectorAll("#mod_column_right > div");
    let x = setInterval(() => {
        if (!left[i] && !right[i]) {
            clearInterval(x);
        } else {
            window.audioManager.panels.play();
            if (left[i]) {
                left[i].setAttribute("style", "animation-play-state: running;");
            }
            if (right[i]) {
                right[i].setAttribute("style", "animation-play-state: running;");
            }
            i++;
        }
    }, 500);

    await _delay(100);

    // Initialize the terminal
    let shellContainer = document.getElementById("main_shell");
    shellContainer.innerHTML += `
        <ul id="main_shell_tabs">
            <li id="shell_tab0" onclick="window.focusShellTab(0);" class="active"><p>MAIN SHELL</p></li>
            <li id="shell_tab1" onclick="window.focusShellTab(1);"><p>EMPTY</p></li>
            <li id="shell_tab2" onclick="window.focusShellTab(2);"><p>EMPTY</p></li>
            <li id="shell_tab3" onclick="window.focusShellTab(3);"><p>EMPTY</p></li>
            <li id="shell_tab4" onclick="window.focusShellTab(4);"><p>EMPTY</p></li>
        </ul>
        <div id="main_shell_innercontainer">
            <pre id="terminal0" class="active"></pre>
            <pre id="terminal1"></pre>
            <pre id="terminal2"></pre>
            <pre id="terminal3"></pre>
            <pre id="terminal4"></pre>
        </div>`;
    const mainTerm = {
        role: "client",
        parentId: "terminal0",
        port: appInfo.ttyPort,
        token: appInfo.ttyToken
    };
    try {
        window.term = {0: new Terminal(mainTerm)};
    } catch (err) {
        // Most likely a theme value the terminal can't use
        if (window.settings.theme === "tron") throw err;
        loadFallbackTheme(err);
        document.getElementById("terminal0").innerHTML = "";
        window.term = {0: new Terminal(mainTerm)};
    }
    window.currentTerm = 0;
    window.term[0].onprocesschange = p => {
        document.getElementById("shell_tab0").innerHTML = `<p>MAIN - ${p}</p>`;
    };
    // Prevent losing hardware keyboard focus on the terminal when using touch keyboard
    window.onmouseup = e => {
        if (window.activeTerminalSearch && Object.keys(window.modals).length === 0) {
            // The search bar stays open, but clicking the terminal hands typing back to it
            if (window.activeTerminalSearch.bar.contains(e.target)) {
                window.keyboard.detach();
                window.activeTerminalSearch.input.focus();
                return;
            }
            window.keyboard.attach();
        }
        if (window.keyboard.linkedToTerm) window.term[window.currentTerm].term.focus();
    };
    window.term[0].term.writeln("\033[1m"+`Welcome to eDEX-UI v${appInfo.version} - Electron v${process.versions.electron}`+"\033[0m");
    appInfo.notices.forEach(notice => window.term[0].term.writeln("\033[33m"+notice+"\033[0m"));

    await _delay(100);

    try {
        window.fsDisp = new FilesystemDisplay({
            parentId: "filesystem"
        });
    } catch (err) {
        ipc.send("log", "error", `File browser failed to start: ${err.message || err}`);
        window.term[0].term.writeln("\033[33m"+`The file browser failed to start: ${err.message || err}`+"\033[0m");
        const noop = () => {};
        window.fsDisp = {cwd: [], dirpath: "", followTab: noop, toggleListview: noop, toggleHidedotfiles: noop, quote: p => p};
    }

    await _delay(200);

    document.getElementById("filesystem").setAttribute("style", "opacity: 1;");

    // Resend terminal CWD to fsDisp if we're hot reloading
    if (performance.getEntriesByType("navigation")[0].type === "reload") {
        window.term[window.currentTerm].resendCWD();
    }

    await _delay(200);

    window.updateCheck = new UpdateChecker();
}

window.themeChanger = theme => {
    ipc.send("setThemeOverride", theme);
    setTimeout(() => {
        window.location.reload(true);
    }, 100);
};

window.remakeKeyboard = layout => {
    const container = document.getElementById("keyboard");
    container.innerHTML = "";
    try {
        window.keyboard = new Keyboard({
            layout: path.join(keyboardsDir, layout+".json"),
            container: "keyboard"
        });
    } catch (err) {
        container.innerHTML = "";
        window.keyboard = new Keyboard({
            layout: path.join(keyboardsDir, settings.keyboard+".json"),
            container: "keyboard"
        });
        new Modal({
            type: "warning",
            title: "Could not load keyboard layout",
            message: _escapeHtml(`${layout}: ${err.message || err}`)
        });
        return;
    }
    settings.keyboard = layout;
    ipc.send("setKbOverride", layout);
};

window.focusShellTab = number => {
    window.audioManager.folder.play();

    if (number !== window.currentTerm && window.term[number]) {
        window.currentTerm = number;

        document.querySelectorAll(`ul#main_shell_tabs > li:not(:nth-child(${number+1}))`).forEach(e => {
            e.setAttribute("class", "");
        });
        document.getElementById("shell_tab"+number).setAttribute("class", "active");

        document.querySelectorAll(`div#main_shell_innercontainer > pre:not(:nth-child(${number+1}))`).forEach(e => {
            e.setAttribute("class", "");
        });
        document.getElementById("terminal"+number).setAttribute("class", "active");

        window.term[number].fit();
        window.term[number].term.focus();
        window.term[number].resendCWD();
        if (window.activeTerminalSearch) {
            window.activeTerminalSearch.retarget();
            window.keyboard.attach();
        }

        window.fsDisp.followTab();
    } else if (number > 0 && number <= 4 && window.term[number] !== null && typeof window.term[number] !== "object") {
        window.term[number] = null;

        document.getElementById("shell_tab"+number).innerHTML = "<p>LOADING...</p>";
        ipc.send("ttyspawn", number, window.term[window.currentTerm] && window.term[window.currentTerm].cwd);
        ipc.once("ttyspawn-reply-"+number, (e, r, token) => {
            if (r.startsWith("ERROR")) {
                document.getElementById("shell_tab"+number).innerHTML = "<p>ERROR</p>";
            } else if (r.startsWith("SUCCESS")) {
                let port = Number(r.slice(9));

                window.term[number] = new Terminal({
                    role: "client",
                    parentId: "terminal"+number,
                    port,
                    token
                });

                window.term[number].onclose = e => {
                    delete window.term[number].onprocesschange;
                    document.getElementById("shell_tab"+number).innerHTML = "<p>EMPTY</p>";
                    document.getElementById("terminal"+number).innerHTML = "";
                    ipc.removeAllListeners("terminal_channel-"+port);
                    const closing = window.term[number];
                    delete window.term[number];
                    if (window.activeTerminalSearch && window.activeTerminalSearch.target === closing) window.activeTerminalSearch.clear();
                    closing.term.dispose();
                    if (window.currentTerm === number) window.useAppShortcut("PREVIOUS_TAB");
                };

                window.term[number].onprocesschange = p => {
                    document.getElementById("shell_tab"+number).innerHTML = `<p>#${number+1} - ${p}</p>`;
                };

                document.getElementById("shell_tab"+number).innerHTML = `<p>::${port}</p>`;
                setTimeout(() => {
                    if (window.term[number]) window.focusShellTab(number);
                }, 500);
            }
        });
    }
};

// Settings editor
window.openSettings = async () => {
    if (document.getElementById("settingsEditor")) return;

    // Build lists of available keyboards, themes, monitors
    let keyboards = "", themes = "", monitors = "", ifaces = "";
    fs.readdirSync(keyboardsDir).forEach(kb => {
        if (!kb.endsWith(".json")) return;
        kb = kb.replace(".json", "");
        if (kb === window.settings.keyboard) return;
        keyboards += `<option>${kb}</option>`;
    });
    fs.readdirSync(themesDir).forEach(th => {
        if (!th.endsWith(".json")) return;
        th = th.replace(".json", "");
        if (th === window.settings.theme) return;
        themes += `<option>${th}</option>`;
    });
    const displayCount = await appCommand("displayCount");
    for (let i = 0; i < displayCount; i++) {
        if (i !== window.settings.monitor) monitors += `<option>${i}</option>`;
    }
    let nets = await window.si.networkInterfaces().catch(() => []);
    nets.forEach(net => {
        if (net.iface !== window.settings.iface) ifaces += `<option>${net.iface}</option>`;
    });
    if (document.getElementById("settingsEditor")) return;
    const envValue = (window.settings.env && typeof window.settings.env === "object") ? JSON.stringify(window.settings.env) : "";
    const field = key => window._escapeHtml(String(window.settings[key] ?? ""));

    // Unlink the tactile keyboard from the terminal emulator to allow filling in the settings fields
    window.keyboard.detach();

    new Modal({
        type: "custom",
        title: `Settings <i>(v${appInfo.version})</i>`,
        html: `<table id="settingsEditor">
                    <tr>
                        <th>Key</th>
                        <th>Description</th>
                        <th>Value</th>
                    </tr>
                    <tr>
                        <td>shell</td>
                        <td>The program to run as a terminal emulator</td>
                        <td><input type="text" id="settingsEditor-shell" value="${field("shell")}"></td>
                    </tr>
                    <tr>
                        <td>shellArgs</td>
                        <td>Arguments to pass to the shell</td>
                        <td><input type="text" id="settingsEditor-shellArgs" value="${field("shellArgs")}"></td>
                    </tr>
                    <tr>
                        <td>cwd</td>
                        <td>Working Directory to start in</td>
                        <td><input type="text" id="settingsEditor-cwd" value="${field("cwd")}"></td>
                    </tr>
                    <tr>
                        <td>env</td>
                        <td>Custom shell environment override, as JSON</td>
                        <td><input type="text" id="settingsEditor-env" placeholder='{"NAME": "value"}' spellcheck="false" value="${window._escapeHtml(envValue)}"></td>
                    </tr>
                    <tr>
                        <td>username</td>
                        <td>Custom username to display at boot</td>
                        <td><input type="text" id="settingsEditor-username" value="${field("username")}"></td>
                    </tr>
                    <tr>
                        <td>keyboard</td>
                        <td>On-screen keyboard layout code</td>
                        <td><select id="settingsEditor-keyboard">
                            <option>${window.settings.keyboard}</option>
                            ${keyboards}
                        </select></td>
                    </tr>
                    <tr>
                        <td>theme</td>
                        <td>Name of the theme to load</td>
                        <td><select id="settingsEditor-theme">
                            <option>${window.settings.theme}</option>
                            ${themes}
                        </select></td>
                    </tr>
                    <tr>
                        <td>termFontSize</td>
                        <td>Size of the terminal text in pixels</td>
                        <td><input type="number" id="settingsEditor-termFontSize" value="${window.settings.termFontSize}"></td>
                    </tr>
                    <tr>
                        <td>termScrollback</td>
                        <td>Lines of terminal output kept for scrolling (0 - 100000)</td>
                        <td><input type="number" id="settingsEditor-termScrollback" min="0" max="100000" value="${window.settings.termScrollback ?? 1500}"></td>
                    </tr>
                    <tr>
                        <td>audio</td>
                        <td>Activate audio sound effects</td>
                        <td><select id="settingsEditor-audio">
                            <option>${window.settings.audio === true}</option>
                            <option>${!window.settings.audio}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>audioVolume</td>
                        <td>Set default volume for sound effects (0.0 - 1.0)</td>
                        <td><input type="number" id="settingsEditor-audioVolume" value="${window.settings.audioVolume ?? '1.0'}"></td>
                    </tr>
                    <tr>
                        <td>disableFeedbackAudio</td>
                        <td>Disable recurring feedback sound FX (input/output, mostly)</td>
                        <td><select id="settingsEditor-disableFeedbackAudio">
                            <option>${window.settings.disableFeedbackAudio === true}</option>
                            <option>${!window.settings.disableFeedbackAudio}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>port</td>
                        <td>Local port to use for UI-shell connection</td>
                        <td><input type="number" id="settingsEditor-port" value="${window.settings.port || 3000}"></td>
                    </tr>
                    <tr>
                        <td>pingAddr</td>
                        <td>IPv4 address to test Internet connectivity</td>
                        <td><input type="text" id="settingsEditor-pingAddr" value="${window.settings.pingAddr || "1.1.1.1"}"></td>
                    </tr>
                    <tr>
                        <td>clockHours</td>
                        <td>Clock format (12/24 hours)</td>
                        <td><select id="settingsEditor-clockHours">
                            <option>${(window.settings.clockHours === 12) ? "12" : "24"}</option>
                            <option>${(window.settings.clockHours === 12) ? "24" : "12"}</option>
                        </select></td>
                    <tr>
                        <td>monitor</td>
                        <td>Which monitor to spawn the UI in (defaults to primary display)</td>
                        <td><select id="settingsEditor-monitor">
                            ${(typeof window.settings.monitor !== "undefined") ? "<option>"+window.settings.monitor+"</option>" : '<option value="">Default</option>'}
                            ${monitors}
                        </select></td>
                    </tr>
                    <tr>
                        <td>nointro</td>
                        <td>Skip the intro boot log and logo${(window.settings.nointroOverride) ? " (Currently overridden by CLI flag)" : ""}</td>
                        <td><select id="settingsEditor-nointro">
                            <option>${window.settings.nointro === true}</option>
                            <option>${!window.settings.nointro}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>nocursor</td>
                        <td>Hide the mouse cursor${(window.settings.nocursorOverride) ? " (Currently overridden by CLI flag)" : ""}</td>
                        <td><select id="settingsEditor-nocursor">
                            <option>${window.settings.nocursor === true}</option>
                            <option>${!window.settings.nocursor}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>iface</td>
                        <td>Override the interface used for network monitoring</td>
                        <td><select id="settingsEditor-iface">
                            ${(typeof window.settings.iface === "string") ? "<option>"+field("iface")+"</option>" : ''}<option value="">Auto</option>
                            ${ifaces}
                        </select></td>
                    </tr>
                    <tr>
                        <td>allowWindowed</td>
                        <td>Allow using F11 key to set the UI in windowed mode</td>
                        <td><select id="settingsEditor-allowWindowed">
                            <option>${window.settings.allowWindowed === true}</option>
                            <option>${!window.settings.allowWindowed}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>keepGeometry</td>
                        <td>Try to keep a 16:9 aspect ratio in windowed mode</td>
                        <td><select id="settingsEditor-keepGeometry">
                            <option>${(window.settings.keepGeometry === false) ? 'false' : 'true'}</option>
                            <option>${(window.settings.keepGeometry === false) ? 'true' : 'false'}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>excludeThreadsFromToplist</td>
                        <td>Display threads in the top processes list</td>
                        <td><select id="settingsEditor-excludeThreadsFromToplist">
                            <option>${window.settings.excludeThreadsFromToplist === true}</option>
                            <option>${!window.settings.excludeThreadsFromToplist}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>hideDotfiles</td>
                        <td>Hide files and directories starting with a dot in file display</td>
                        <td><select id="settingsEditor-hideDotfiles">
                            <option>${window.settings.hideDotfiles === true}</option>
                            <option>${!window.settings.hideDotfiles}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>fsListView</td>
                        <td>Show files in a more detailed list instead of an icon grid</td>
                        <td><select id="settingsEditor-fsListView">
                            <option>${window.settings.fsListView === true}</option>
                            <option>${!window.settings.fsListView}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>disableGlobe</td>
                        <td>Turn off the network globe</td>
                        <td><select id="settingsEditor-disableGlobe">
                            <option>${window.settings.disableGlobe === true}</option>
                            <option>${window.settings.disableGlobe !== true}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>experimentalGlobeFeatures</td>
                        <td>Toggle experimental features for the network globe</td>
                        <td><select id="settingsEditor-experimentalGlobeFeatures">
                            <option>${window.settings.experimentalGlobeFeatures === true}</option>
                            <option>${!window.settings.experimentalGlobeFeatures}</option>
                        </select></td>
                    </tr>
                    <tr>
                        <td>experimentalFeatures</td>
                        <td>Toggle Chrome's experimental web features (DANGEROUS)</td>
                        <td><select id="settingsEditor-experimentalFeatures">
                            <option>${window.settings.experimentalFeatures === true}</option>
                            <option>${!window.settings.experimentalFeatures}</option>
                        </select></td>
                    </tr>
                </table>
                <h6 id="settingsEditorStatus">Loaded values from memory</h6>
                <br>`,
        buttons: [
            {label: "Open in External Editor", action:`appCommand('openPath', settingsFile);appCommand('minimize');`},
            {label: "Save to Disk", action: "window.writeSettingsFile()"},
            {label: "Reload UI", action: "window.location.reload(true);"},
            {label: "Restart eDEX", action: "appCommand('relaunch');"}
        ]
    }, () => {
        // Link the keyboard back to the terminal
        window.keyboard.attach();

        // Focus back on the term
        window.term[window.currentTerm].term.focus();
    });
};

window.writeSettingsFile = () => {
    const status = document.getElementById("settingsEditorStatus");
    const envText = document.getElementById("settingsEditor-env").value.trim();
    let env;
    if (envText) {
        try {
            env = JSON.parse(envText);
            if (!env || typeof env !== "object" || Array.isArray(env)) throw new Error();
            Object.keys(env).forEach(key => {
                if (env[key] === null || typeof env[key] === "object") throw new Error();
                env[key] = String(env[key]);
            });
        } catch (e) {
            status.innerText = 'Not saved: env must be a JSON object such as {"NAME": "value"}';
            return;
        }
    }
    const scrollbackText = document.getElementById("settingsEditor-termScrollback").value;
    const monitor = document.getElementById("settingsEditor-monitor").value;
    const iface = document.getElementById("settingsEditor-iface").value;

    // Keep any settings the editor doesn't show
    let saved = {};
    try { saved = JSON.parse(fs.readFileSync(settingsFile, "utf-8")); } catch (e) {}
    const overrides = {nointroOverride: window.settings.nointroOverride, nocursorOverride: window.settings.nocursorOverride};
    window.settings = Object.assign(saved, {
        shell: document.getElementById("settingsEditor-shell").value,
        shellArgs: document.getElementById("settingsEditor-shellArgs").value,
        cwd: document.getElementById("settingsEditor-cwd").value,
        env,
        username: document.getElementById("settingsEditor-username").value,
        keyboard: document.getElementById("settingsEditor-keyboard").value,
        theme: document.getElementById("settingsEditor-theme").value,
        termFontSize: Number(document.getElementById("settingsEditor-termFontSize").value),
        termScrollback: scrollbackText === "" ? 1500 : Math.min(100000, Math.max(0, Math.floor(Number(scrollbackText)))),
        audio: (document.getElementById("settingsEditor-audio").value === "true"),
        audioVolume: Number(document.getElementById("settingsEditor-audioVolume").value),
        disableFeedbackAudio: (document.getElementById("settingsEditor-disableFeedbackAudio").value === "true"),
        pingAddr: document.getElementById("settingsEditor-pingAddr").value,
        clockHours: Number(document.getElementById("settingsEditor-clockHours").value),
        port: Number(document.getElementById("settingsEditor-port").value),
        monitor: monitor === "" ? undefined : Number(monitor),
        nointro: (document.getElementById("settingsEditor-nointro").value === "true"),
        nocursor: (document.getElementById("settingsEditor-nocursor").value === "true"),
        iface: iface || undefined,
        allowWindowed: (document.getElementById("settingsEditor-allowWindowed").value === "true"),
        forceFullscreen: window.settings.forceFullscreen,
        keepGeometry: (document.getElementById("settingsEditor-keepGeometry").value === "true"),
        excludeThreadsFromToplist: (document.getElementById("settingsEditor-excludeThreadsFromToplist").value === "true"),
        hideDotfiles: (document.getElementById("settingsEditor-hideDotfiles").value === "true"),
        fsListView: (document.getElementById("settingsEditor-fsListView").value === "true"),
        disableGlobe: (document.getElementById("settingsEditor-disableGlobe").value === "true"),
        experimentalGlobeFeatures: (document.getElementById("settingsEditor-experimentalGlobeFeatures").value === "true"),
        experimentalFeatures: (document.getElementById("settingsEditor-experimentalFeatures").value === "true")
    });

    Object.keys(window.settings).forEach(key => {
        if (window.settings[key] === "undefined" || typeof window.settings[key] === "undefined") {
            delete window.settings[key];
        }
    });

    fs.writeFileSync(settingsFile, JSON.stringify(window.settings, "", 4));
    Object.assign(window.settings, overrides);
    document.getElementById("settingsEditorStatus").innerText = "New values written to settings.json file at "+new Date().toTimeString();
};

window.toggleFullScreen = async () => {
    let useFullscreen = await appCommand("toggleFullScreen");

    //Update settings
    window.lastWindowState["useFullscreen"] = useFullscreen;

    fs.writeFileSync(lastWindowStateFile, JSON.stringify(window.lastWindowState, "", 4));
};

// Display available keyboard shortcuts and custom shortcuts helper
window.openShortcutsHelp = () => {
    if (document.getElementById("settingsEditor")) return;

    const shortcutsDefinition = {
        "COPY": "Copy selected buffer from the terminal.",
        "PASTE": "Paste system clipboard to the terminal.",
        "NEXT_TAB": "Switch to the next opened terminal tab (left to right order).",
        "PREVIOUS_TAB": "Switch to the previous opened terminal tab (right to left order).",
        "TAB_X": "Switch to terminal tab <strong>X</strong>, or create it if it hasn't been opened yet.",
        "SETTINGS": "Open the settings editor.",
        "SHORTCUTS": "List and edit available keyboard shortcuts.",
        "FUZZY_SEARCH": "Search for entries in the current working directory.",
        "TERM_SEARCH": "Search the output of the current terminal.",
        "ZOOM_IN": "Increase the terminal text size.",
        "ZOOM_OUT": "Decrease the terminal text size.",
        "ZOOM_RESET": "Reset the terminal text size.",
        "FS_LIST_VIEW": "Toggle between list and grid view in the file browser.",
        "FS_DOTFILES": "Toggle hidden files and directories in the file browser.",
        "KB_PASSMODE": "Toggle the on-screen keyboard's \"Password Mode\", which allows you to safely<br>type sensitive information even if your screen might be recorded (disable visual input feedback).",
        "DEV_DEBUG": "Open Chromium Dev Tools, for debugging purposes.",
        "DEV_RELOAD": "Trigger front-end hot reload."
    };

    let appList = "";
    window.shortcuts.filter(e => e.type === "app").forEach(cut => {
        let action = (cut.action.startsWith("TAB_")) ? "TAB_X" : cut.action;

        appList += `<tr>
                        <td>${(cut.enabled) ? 'YES' : 'NO'}</td>
                        <td><input disabled type="text" maxlength=25 value="${cut.trigger}"></td>
                        <td>${shortcutsDefinition[action]}</td>
                    </tr>`;
    });

    let customList = "";
    window.shortcuts.filter(e => e.type === "shell").forEach(cut => {
        customList += `<tr>
                            <td>${(cut.enabled) ? 'YES' : 'NO'}</td>
                            <td><input disabled type="text" maxlength=25 value="${cut.trigger}"></td>
                            <td>
                                <input disabled type="text" placeholder="Run terminal command..." value="${cut.action}">
                                <input disabled type="checkbox" name="shortcutsHelpNew_Enter" ${(cut.linebreak) ? 'checked' : ''}>
                                <label for="shortcutsHelpNew_Enter">Enter</label>
                            </td>
                        </tr>`;
    });

    window.keyboard.detach();
    new Modal({
        type: "custom",
        title: `Available Keyboard Shortcuts <i>(v${appInfo.version})</i>`,
        html: `<h5>Using either the on-screen or a physical keyboard, you can use the following shortcuts:</h5>
                <details open id="shortcutsHelpAccordeon1">
                    <summary>Emulator shortcuts</summary>
                    <table class="shortcutsHelp">
                        <tr>
                            <th>Enabled</th>
                            <th>Trigger</th>
                            <th>Action</th>
                        </tr>
                        ${appList}
                    </table>
                </details>
                <br>
                <details id="shortcutsHelpAccordeon2">
                    <summary>Custom command shortcuts</summary>
                    <table class="shortcutsHelp">
                        <tr>
                            <th>Enabled</th>
                            <th>Trigger</th>
                            <th>Command</th>
                        <tr>
                       ${customList}
                    </table>
                </details>
                <br>`,
        buttons: [
            {label: "Open Shortcuts File", action:`appCommand('openPath', shortcutsFile);appCommand('minimize');`},
            {label: "Reload UI", action: "window.location.reload(true);"},
        ]
    }, () => {
        window.keyboard.attach();
        window.term[window.currentTerm].term.focus();
    });

    let wrap1 = document.getElementById('shortcutsHelpAccordeon1');
    let wrap2 = document.getElementById('shortcutsHelpAccordeon2');

    wrap1.addEventListener('toggle', e => {
        wrap2.open = !wrap1.open;
    });

    wrap2.addEventListener('toggle', e => {
        wrap1.open = !wrap2.open;
    });
};

// A text field other than the terminal's own hidden one
function isTextField(el) {
    if (!el || el.classList.contains("xterm-helper-textarea")) return false;
    if (el.tagName === "TEXTAREA" || el.isContentEditable) return true;
    return el.tagName === "INPUT" && !["checkbox", "radio", "button", "submit", "range"].includes(el.type);
}

window.useAppShortcut = action => {
    switch(action) {
        case "COPY":
            if (isTextField(document.activeElement) || (Object.keys(window.modals).length > 0 && String(window.getSelection()))) appCommand("copy");
            else window.term[window.currentTerm].clipboard.copy();
            return true;
        case "PASTE":
            if (isTextField(document.activeElement)) appCommand("paste");
            else if (document.activeElement === window.term[window.currentTerm].term.textarea || Object.keys(window.modals).length === 0) window.term[window.currentTerm].clipboard.paste();
            return true;
        case "NEXT_TAB":
                if (window.term[window.currentTerm+1]) {
                    window.focusShellTab(window.currentTerm+1);
                } else if (window.term[window.currentTerm+2]) {
                    window.focusShellTab(window.currentTerm+2);
                } else if (window.term[window.currentTerm+3]) {
                    window.focusShellTab(window.currentTerm+3);
                } else if (window.term[window.currentTerm+4]) {
                    window.focusShellTab(window.currentTerm+4);
                } else {
                    window.focusShellTab(0);
                }
            return true;
        case "PREVIOUS_TAB":
                let i = window.currentTerm || 4;
                if (window.term[i] && i !== window.currentTerm) {
                    window.focusShellTab(i);
                } else if (window.term[i-1]) {
                    window.focusShellTab(i-1);
                } else if (window.term[i-2]) {
                    window.focusShellTab(i-2);
                } else if (window.term[i-3]) {
                    window.focusShellTab(i-3);
                } else if (window.term[i-4]) {
                    window.focusShellTab(i-4);
                }
            return true;
        case "TAB_1":
            window.focusShellTab(0);
            return true;
        case "TAB_2":
            window.focusShellTab(1);
            return true;
        case "TAB_3":
            window.focusShellTab(2);
            return true;
        case "TAB_4":
            window.focusShellTab(3);
            return true;
        case "TAB_5":
            window.focusShellTab(4);
            return true;
        case "SETTINGS":
            window.openSettings();
            return true;
        case "SHORTCUTS":
            window.openShortcutsHelp();
            return true;
        case "FUZZY_SEARCH":
            if (window.activeFuzzyFinder) {
                window.activeFuzzyFinder.input.focus();
            } else if (!document.getElementById("fuzzyFinder") && !document.getElementById("settingsEditor")) {
                window.activeFuzzyFinder = new FuzzyFinder();
            }
            return true;
        case "TERM_SEARCH":
            if (window.activeTerminalSearch) window.activeTerminalSearch.focus();
            else window.activeTerminalSearch = new TerminalSearch();
            return true;
        case "ZOOM_IN":
        case "ZOOM_OUT":
        case "ZOOM_RESET": {
            const base = window.term[0].defaultFontSize;
            const step = {"ZOOM_IN": 1, "ZOOM_OUT": -1}[action];
            Terminal.zoom = step ? Terminal.clampFontSize(base + Terminal.zoom + step) - base : 0;
            Object.values(window.term).forEach(t => { if (t) t.applyZoom(); });
            return true;
        }
        case "FS_LIST_VIEW":
            window.fsDisp.toggleListview();
            return true;
        case "FS_DOTFILES":
            window.fsDisp.toggleHidedotfiles();
            return true;
        case "KB_PASSMODE":
            window.keyboard.togglePasswordMode();
            return true;
        case "DEV_DEBUG":
            appCommand("toggleDevTools");
            return true;
        case "DEV_RELOAD":
            window.location.reload(true);
            return true;
        default:
            console.warn(`Unknown "${action}" app shortcut action`);
            return false;
    }
};

// Keyboard shortcuts, handled inside the window so they also work on Wayland.
// Triggers keep the Electron accelerator syntax used in shortcuts.json.
let shortcutHandlers = [];

function parseShortcut(trigger) {
    const parts = String(trigger).trim().split("+");
    let key = parts.pop().toLowerCase();
    if (key === "" && parts[parts.length - 1] === "") { parts.pop(); key = "+"; }
    const combo = {ctrl: false, alt: false, shift: false, meta: false, key};
    for (const part of parts) {
        switch (part.trim().toLowerCase()) {
            case "ctrl": case "control": combo.ctrl = true; break;
            case "alt": case "option": combo.alt = true; break;
            case "shift": combo.shift = true; break;
            case "cmd": case "command": case "super": case "meta": combo.meta = true; break;
            case "cmdorctrl": case "commandorcontrol":
                if (process.platform === "darwin") combo.meta = true; else combo.ctrl = true;
                break;
            default: return null;
        }
    }
    const aliases = {
        plus: "+", return: "enter", esc: "escape", space: " ", del: "delete", ins: "insert",
        up: "arrowup", down: "arrowdown", left: "arrowleft", right: "arrowright",
        numadd: "+", numsub: "-", nummult: "*", numdiv: "/", numdec: "."
    };
    combo.key = aliases[key] || key.replace(/^num(\d)$/, "$1");
    return combo.key ? combo : null;
}

function matchesShortcut(combo, e, action) {
    if (e.ctrlKey !== combo.ctrl || e.altKey !== combo.alt || e.metaKey !== combo.meta) return false;
    const key = e.key.toLowerCase();

    // Zoom in accepts both Ctrl+= and Ctrl++ on any layout
    if (action === "ZOOM_IN" && (combo.key === "=" || combo.key === "+")) {
        if (key === "+" || e.code === "NumpadAdd") return true;
    }
    if (e.shiftKey !== combo.shift) return false;
    if (key === combo.key) return true;

    // Fall back to the physical key when modifiers or the layout change the character
    if (/^[0-9]$/.test(combo.key)) return e.code === "Digit"+combo.key;
    if (/^[a-z]$/.test(combo.key)) return !/^[a-z]$/.test(key) && e.code === "Key"+combo.key.toUpperCase();
    return false;
}

window.addEventListener("keydown", e => {
    if (!window.term || !window.term[window.currentTerm]) return;
    const hit = shortcutHandlers.find(s => matchesShortcut(s.combo, e, s.action));
    if (!hit) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    hit.handler();
}, true);

window.registerKeyboardShortcuts = () => {
    shortcutHandlers = [];
    const register = (trigger, action, handler) => {
        const combo = parseShortcut(trigger);
        if (combo) shortcutHandlers.push({combo, action, handler});
        else ipc.send("log", "warn", `Invalid shortcut "${trigger}"`);
    };

    window.shortcuts.forEach(cut => {
        if (!cut.enabled) return;

        if (cut.type === "app") {
            if (cut.action === "TAB_X") {
                for (let i = 1; i <= 5; i++) {
                    register(cut.trigger.replace(/X$/i, i), cut.action, () => { window.useAppShortcut(`TAB_${i}`) });
                }
            } else {
                register(cut.trigger, cut.action, () => {
                    window.useAppShortcut(cut.action);
                });
            }
        } else if (cut.type === "shell") {
            register(cut.trigger, null, () => {
                let fn = (cut.linebreak) ? "writelr" : "write";
                window.term[window.currentTerm][fn](cut.action);
            });
        } else {
            console.warn(`Shortcuts: ${cut.trigger} has unknown type`);
        }
    });
};
window.registerKeyboardShortcuts();

// Prevent showing menu, exiting fullscreen or app with keyboard shortcuts
document.addEventListener("keydown", e => {
    if (e.key === "Alt") {
        e.preventDefault();
    }
    if (e.code.startsWith("Alt") && e.ctrlKey && e.shiftKey) {
        e.preventDefault();
    }
    if (e.key === "F11" && !settings.allowWindowed) {
        e.preventDefault();
    } else if (e.key === "F11" && process.platform === "linux") {
        // There is no application menu on Linux to handle this
        e.preventDefault();
        window.toggleFullScreen();
    }
    if (e.code === "KeyD" && e.ctrlKey) {
        e.preventDefault();
    }
    if (e.code === "KeyA" && e.ctrlKey && !isTextField(e.target)) {
        e.preventDefault();
    }
});

// Fix #265
window.addEventListener("keyup", e => {
    if (require("os").platform() === "win32" && e.key === "F4" && e.altKey === true) {
        appCommand("quit");
    }
});

// Fix double-tap zoom on touchscreens
electron.webFrame.setVisualZoomLevelLimits(1, 1);

// Resize terminal with window
window.onresize = () => {
    if (typeof window.currentTerm !== "undefined") {
        if (typeof window.term[window.currentTerm] !== "undefined") {
            window.term[window.currentTerm].fit();
        }
    }
};
