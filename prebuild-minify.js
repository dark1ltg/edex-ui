const fs = require("fs");
const path = require("path");
const {execSync} = require("child_process");
const UglifyJS = require("terser");
const CleanCSS = require("clean-css");

const srcDir = path.join(__dirname, "src");
const outDir = path.join(__dirname, "prebuild-src");

async function recursiveMinify(dirPath) {
    for (const entry of fs.readdirSync(dirPath, {withFileTypes: true})) {
        const filePath = path.join(dirPath, entry.name);
        if (entry.isDirectory()) {
            await recursiveMinify(filePath);
            continue;
        }

        const ext = path.extname(entry.name);
        // Do not process grid.json because it's heavy and pre-minified, and themes and keyboard files to leave them in a human-readable state
        if (ext === ".json" && !entry.name.endsWith("icons.json")) continue;
        // See #446
        if (entry.name === "file-icons-match.js") continue;
        if (![".js", ".css", ".json"].includes(ext)) continue;

        const input = fs.readFileSync(filePath, "utf-8");
        let output;
        switch (ext) {
            case ".js":
                output = (await UglifyJS.minify(input, {
                    compress: {
                        dead_code: false,
                        unused: false
                    },
                    format: {
                        beautify: false,
                        ecma: 6
                    }
                })).code;
                break;
            case ".css": {
                const result = new CleanCSS({level: 2}).minify(input);
                if (result.errors.length >= 1) throw new Error(`${filePath}: ${result.errors.join(", ")}`);
                output = result.styles;
                break;
            }
            case ".json":
                output = JSON.stringify(JSON.parse(input));
                break;
        }
        fs.writeFileSync(filePath, output);
        console.log(path.relative(outDir, filePath)+" -  ✓");
    }
}

(async () => {
    fs.rmSync(outDir, {recursive: true, force: true});
    if (process.argv.includes("--clean")) return;

    fs.cpSync(srcDir, outDir, {
        recursive: true,
        filter: src => src !== path.join(srcDir, "node_modules")
    });
    await recursiveMinify(outDir);
    execSync("npm ci --omit=dev", {cwd: outDir, stdio: "inherit"});
})().catch(e => {
    console.error(e);
    process.exit(1);
});
