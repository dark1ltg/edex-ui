// Reads a MaxMind database from disk in small pages, so the whole file never sits in memory.
// The file is only held open during a lookup, which lets the updater replace it on Windows.

const GEOIP_PAGE_SIZE = 4096;
const GEOIP_MAX_PAGES = 256; // 1 MB of cached pages
const GEOIP_MAX_RESULTS = 500;
const GEOIP_METADATA_WINDOW = 128 * 1024;

class GeoIPReader {
    constructor(dbPath) {
        const Decoder = require("mmdb-lib/lib/decoder.js").default;
        const {parseMetadata} = require("mmdb-lib/lib/metadata.js");
        const walker = require("mmdb-lib/lib/reader/walker.js").default;
        this._ip = require("mmdb-lib/lib/ip.js").default;
        this._fs = require("fs");

        this.dbPath = dbPath;
        this._pages = new Map();
        this._results = new Map();
        this._fd = null;

        this._withFile(() => {
            const stat = this._fs.fstatSync(this._fd);
            this._size = stat.size;
            this._identity = `${stat.ino}:${stat.size}:${stat.mtimeMs}`;

            // Metadata lives in the last 128 KB of the file
            const tailSize = Math.min(this._size, GEOIP_METADATA_WINDOW);
            const tail = this._read(this._size - tailSize, tailSize);
            if (tail.lastIndexOf("MaxMind.com") === -1) throw new Error("Not a MaxMind database");
            this.metadata = parseMetadata(tail);

            const db = this._bufferFacade();
            this._walker = walker(db, this.metadata.recordSize);
            this._decoder = new Decoder(db, this.metadata.searchTreeSize + 16);

            this._ipv4Start = 0;
            if (this.metadata.ipVersion !== 4) {
                for (let i = 0; i < 96 && this._ipv4Start < this.metadata.nodeCount; i++) {
                    this._ipv4Start = this._walker.left(this._ipv4Start * this.metadata.nodeByteSize);
                }
            }
        });
    }

    get(ip) {
        if (typeof ip !== "string" || !this._ip.validate(ip)) return null;
        if (this._results.has(ip)) return this._results.get(ip);

        let result = null;
        try {
            result = this._withFile(() => {
                const stat = this._fs.fstatSync(this._fd);
                if (`${stat.ino}:${stat.size}:${stat.mtimeMs}` !== this._identity) {
                    // The database was replaced on disk
                    Object.assign(this, new GeoIPReader(this.dbPath));
                    return this.get(ip);
                }
                return this._lookup(ip);
            });
        } catch (e) {
            return null;
        }

        if (this._results.size >= GEOIP_MAX_RESULTS) this._results.delete(this._results.keys().next().value);
        this._results.set(ip, result);
        return result;
    }

    _lookup(ip) {
        const raw = this._ip.parse(ip);
        const {nodeCount, nodeByteSize, searchTreeSize} = this.metadata;
        let node = (raw.length === 4) ? this._ipv4Start : 0;
        for (let depth = 0; depth < raw.length * 8 && node < nodeCount; depth++) {
            const offset = node * nodeByteSize;
            node = this._ip.bitAt(raw, depth) ? this._walker.right(offset) : this._walker.left(offset);
        }
        if (node <= nodeCount) return null;

        const record = this._decoder.decode(node - nodeCount + searchTreeSize).value;
        // Only the location is used, so don't keep the rest of the record
        return (record && record.location) ? {location: record.location} : null;
    }

    _withFile(fn) {
        const fd = this._fs.openSync(this.dbPath, "r");
        this._fd = fd;
        try {
            return fn();
        } finally {
            this._fd = null;
            this._fs.closeSync(fd);
        }
    }

    _read(offset, length) {
        const buf = Buffer.allocUnsafe(length);
        const read = this._fs.readSync(this._fd, buf, 0, length, offset);
        if (read !== length) throw new Error("Unexpected end of GeoIP database");
        return buf;
    }

    _page(index) {
        let page = this._pages.get(index);
        if (!page) {
            const start = index * GEOIP_PAGE_SIZE;
            page = this._read(start, Math.min(GEOIP_PAGE_SIZE, this._size - start));
            if (this._pages.size >= GEOIP_MAX_PAGES) this._pages.delete(this._pages.keys().next().value);
            this._pages.set(index, page);
        }
        return page;
    }

    // Returns a real Buffer holding [offset, offset+length) and the offset inside it
    _range(offset, length) {
        if (offset < 0 || offset + length > this._size) throw new RangeError("GeoIP offset out of range");
        const index = Math.floor(offset / GEOIP_PAGE_SIZE);
        const inner = offset - index * GEOIP_PAGE_SIZE;
        if (inner + length <= GEOIP_PAGE_SIZE) return [this._page(index), inner];
        return [this._read(offset, length), 0];
    }

    // The subset of the Buffer API used by mmdb-lib
    _bufferFacade() {
        const facade = {length: this._size};
        ["readUInt8", "readUInt16BE", "readUInt32BE", "readInt32BE", "readDoubleBE", "readFloatBE"].forEach(method => {
            const size = {"readUInt8": 1, "readUInt16BE": 2, "readDoubleBE": 8}[method] || 4;
            facade[method] = offset => {
                const [buf, inner] = this._range(offset, size);
                return buf[method](inner);
            };
        });
        facade.readUIntBE = (offset, size) => {
            const [buf, inner] = this._range(offset, size);
            return buf.readUIntBE(inner, size);
        };
        facade.toString = (encoding, start, end) => {
            const [buf, inner] = this._range(start, end - start);
            return buf.toString(encoding, inner, inner + end - start);
        };
        facade.subarray = (start, end) => {
            const [buf, inner] = this._range(start, end - start);
            return buf.subarray(inner, inner + end - start);
        };
        return new Proxy(facade, {
            get: (target, prop) => {
                if (typeof prop === "string" && prop in target) return target[prop];
                const offset = Number(prop);
                if (!(offset >= 0 && offset < this._size)) return undefined;
                return this._page(Math.floor(offset / GEOIP_PAGE_SIZE))[offset % GEOIP_PAGE_SIZE];
            }
        });
    }
}

// Same update policy as geolite2-redist's open(), but hashes the file as a stream
// because that library reads the whole database into memory to verify it.
async function openGeoIP(dbName, cacheDir) {
    const fs = require("fs");
    const path = require("path");
    const helpers = require(path.join(path.dirname(require.resolve("geolite2-redist")), "download-helpers.js"));
    const dbPath = path.join(cacheDir, `${dbName}.mmdb`);

    const checksum = async () => {
        const hash = require("crypto").createHash("sha384");
        for await (const chunk of fs.createReadStream(dbPath)) hash.update(chunk);
        return hash.digest("hex");
    };
    const update = async () => {
        const remote = (await helpers.fetchChecksums([dbName]))[dbName];
        const local = await checksum().catch(e => {
            if (e.code === "ENOENT") return null;
            throw e;
        });
        if (local === remote) return false;
        await helpers.downloadDatabases([dbName], cacheDir);
        if (await checksum() !== remote) throw new Error(`Checksum mismatch for ${dbName}`);
        return true;
    };

    let reader;
    try {
        await update();
    } catch (e) {
        // Fall back to the copy already on disk
        if (!fs.existsSync(dbPath)) throw e;
        console.warn("GeoLite update check failed; using the cached database.", e);
    }
    reader = new GeoIPReader(dbPath);
    setInterval(() => {
        update().then(changed => {
            if (changed) reader = new GeoIPReader(dbPath);
        }).catch(e => console.warn("GeoLite update check failed; keeping the existing database.", e));
    }, 2 * 24 * 60 * 60 * 1000);

    return {get: ip => reader.get(ip)};
}

module.exports = {
    GeoIPReader,
    openGeoIP
};
