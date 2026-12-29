// Builds the environment handed to the shells running inside eDEX-UI

const DELIMITER = "_SHELL_ENV_DELIMITER_";
// Variables Electron may add to its own environment
const ELECTRON_VARS = ["EGL_PLATFORM", "CHROME_DESKTOP", "FC_FONTATIONS", "NO_AT_BRIDGE", "ELECTRON_PA_APP_NAME"];

function parseEnv(text, separator) {
    const env = {};
    text.split(separator).forEach(entry => {
        const eq = entry.indexOf("=");
        if (eq > 0 && /^[^=\s]+$/.test(entry.slice(0, eq))) env[entry.slice(0, eq)] = entry.slice(eq + 1);
    });
    return env;
}

// The environment eDEX-UI was launched with, without what Electron or the AppImage launcher added
function launchEnv() {
    let env = Object.assign({}, process.env);
    if (process.platform !== "linux") return env;

    let original = {};
    try {
        original = parseEnv(require("fs").readFileSync("/proc/self/environ", "utf-8"), "\0");
    } catch (e) {}
    if (original.PATH || original.HOME) {
        env = original;
        // Removed on purpose at startup, see _boot.js
        delete env.http_proxy;
        delete env.https_proxy;
    } else {
        ELECTRON_VARS.forEach(key => delete env[key]);
    }

    const appDir = (env.APPDIR || "").replace(/\/+$/, "");
    if (appDir && (process.execPath + "/").startsWith(appDir + "/")) {
        ["PATH", "LD_LIBRARY_PATH", "XDG_DATA_DIRS", "GSETTINGS_SCHEMA_DIR"].forEach(key => {
            if (typeof env[key] !== "string") return;
            const kept = env[key].split(":").filter(dir => dir !== appDir && !dir.startsWith(appDir + "/"));
            if (kept.length > 0) env[key] = kept.join(":");
            else delete env[key];
        });
        ["APPDIR", "APPIMAGE", "ARGV0", "OWD"].forEach(key => delete env[key]);
    }
    return env;
}

// Reads the environment of a login shell. Gives up after `timeout` ms, in case a
// startup script waits for input or starts something that never exits.
function shellEnv(shell, baseEnv, timeout = 8000) {
    if (process.platform === "win32") return Promise.resolve(Object.assign({}, baseEnv));

    return new Promise((resolve, reject) => {
        const script = `echo -n "${DELIMITER}"; command env; echo -n "${DELIMITER}"; exit`;
        const child = require("child_process").spawn(shell, ["-ilc", script], {
            // Own process group, so anything the startup scripts launched can be stopped too
            detached: true,
            stdio: ["ignore", "pipe", "ignore"],
            env: Object.assign({}, baseEnv, {
                // Keep Oh My Zsh from updating or starting tmux here
                DISABLE_AUTO_UPDATE: "true",
                ZSH_TMUX_AUTOSTARTED: "true",
                ZSH_TMUX_AUTOSTART: "false"
            })
        });

        let output = "";
        let done = false;
        const finish = (error, env) => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            child.stdout.destroy();
            if (error) reject(error);
            else resolve(env);
        };
        const timer = setTimeout(() => {
            try { process.kill(-child.pid, "SIGKILL"); } catch (e) {}
            const error = new Error(`${shell} did not finish starting within ${timeout / 1000}s`);
            error.code = "ETIMEDOUT";
            finish(error);
        }, timeout);

        child.stdout.setEncoding("utf-8");
        child.stdout.on("data", chunk => {
            output += chunk;
            const parts = output.split(DELIMITER);
            // Don't wait for the shell to exit: a background job may hold the pipe open
            if (parts.length < 3) return;
            const env = parseEnv(parts[1], "\n");
            if (Object.keys(env).length === 0) return finish(new Error("The shell returned no environment"));
            finish(null, env);
        });
        child.on("error", finish);
        child.on("close", code => finish(new Error(`${shell} exited with code ${code} before printing its environment`)));
    });
}

module.exports = {launchEnv, shellEnv};
