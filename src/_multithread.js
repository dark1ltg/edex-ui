const cluster = require("cluster");

// Only the calls used by the frontend are exposed
const allowedCalls = new Set([
    "battery", "blockDevices", "chassis", "cpu", "cpuCurrentLoad", "cpuTemperature",
    "fsSize", "mem", "networkConnections", "networkInterfaces", "networkStats", "processes", "system"
]);

// Reads established IPv4 connections from /proc when neither netstat nor ss is usable
function procConnections() {
    const fs = require("fs");
    let lines;
    try {
        lines = fs.readFileSync("/proc/net/tcp", "utf8").trim().split("\n").slice(1);
    } catch (e) {
        return [];
    }
    return lines.map(line => line.trim().split(/\s+/)).filter(cols => cols[3] === "01").map(cols => {
        const hex = cols[2].split(":")[0];
        const bytes = hex.match(/../g).map(b => parseInt(b, 16));
        if (require("os").endianness() === "LE") bytes.reverse();
        return {peerAddress: bytes.join("."), state: "ESTABLISHED"};
    });
}

async function run(si, type, args) {
    if (type === "networkConnections") {
        let conns = await si.networkConnections();
        if (conns.length === 0 && process.platform === "linux") return procConnections();
        return conns.filter(c => c.state === "ESTABLISHED").map(({peerAddress, state}) => ({peerAddress, state}));
    }
    if (type === "processes") {
        let data = await si.processes();
        return {
            all: data.all,
            list: data.list.map(({pid, name, user, cpu, mem, state, started}) => ({pid, name, user, cpu, mem, state, started}))
        };
    }
    return si[type](...args);
}

if (cluster.isPrimary) {
    const electron = require("electron");
    const ipc = electron.ipcMain;
    const signale = require("signale");

    // A single worker keeps blocking calls off the main process and keeps
    // rate-based readings (CPU load, network throughput) consistent.
    let worker = null;
    let queue = {};
    let nextKey = 0;
    let quitting = false;
    let fallbackSi = null;

    const reply = (sender, id, res, error) => {
        if (!sender.isDestroyed()) sender.send("systeminformation-reply-"+id, res, error);
    };
    const fail = (sender, type, id, error) => {
        signale.warn(`systeminformation ${type} failed: ${error}`);
        reply(sender, id, null, String(error) || "failed");
    };

    const runLocally = (sender, type, id, args) => {
        fallbackSi = fallbackSi || require("systeminformation");
        run(fallbackSi, type, args).then(res => reply(sender, id, res)).catch(e => fail(sender, type, id, e));
    };

    if (require("os").cpus().length > 1) {
        cluster.setupPrimary({
            exec: require("path").join(__dirname, "_multithread.js"),
            args: []
        });

        const spawnWorker = () => {
            worker = cluster.fork();
            worker.on("message", msg => {
                const job = queue[msg.id];
                if (!job) return;
                delete queue[msg.id];
                if (msg.error) {
                    fail(job.sender, job.type, job.id, msg.error);
                } else {
                    reply(job.sender, job.id, msg.res);
                }
            });
            worker.on("exit", () => {
                worker = null;
                if (quitting) return;
                signale.warn("System information worker exited, falling back to the main process");
                Object.values(queue).forEach(job => runLocally(job.sender, job.type, job.id, job.args));
                queue = {};
            });
        };
        spawnWorker();

        electron.app.on("will-quit", () => {
            quitting = true;
            if (worker) worker.kill();
        });
    }

    signale.success("Multithreaded controller ready");

    ipc.on("systeminformation-call", (e, type, id, ...args) => {
        if (!allowedCalls.has(type)) {
            fail(e.sender, type, id, "Illegal request for systeminformation");
            return;
        }

        if (!worker) {
            runLocally(e.sender, type, id, args);
            return;
        }
        // IDs restart when the frontend reloads, so key jobs uniquely here
        const key = nextKey++;
        queue[key] = {sender: e.sender, type, id, args};
        try {
            worker.send({id: key, type, args}, err => {
                if (!err || !queue[key]) return;
                delete queue[key];
                runLocally(e.sender, type, id, args);
            });
        } catch (err) {
            delete queue[key];
            runLocally(e.sender, type, id, args);
        }
    });
} else if (cluster.isWorker) {
    const signale = require("signale");
    const si = require("systeminformation");

    signale.info("Multithread worker started at "+process.pid);

    process.on("disconnect", () => process.exit(0));
    process.on("message", msg => {
        run(si, msg.type, msg.args).then(res => {
            if (process.connected) process.send({id: msg.id, res});
        }).catch(e => {
            if (process.connected) process.send({id: msg.id, error: String(e)});
        });
    });
}
