// Lightweight WebGL globe. Reproduces the look of the ENCOM Globe by Rob Scanlon
// (https://github.com/arscan/encom-globe) with only the features eDEX-UI uses.

const GLOBE_RADIUS = 500;
const GLOBE_INTRO_ALTITUDE = 1.1;
const GLOBE_FOG_RANGE = 300;
const GLOBE_ARC_TIME = 2000;
const GLOBE_ARC_SEGMENTS = 150;
const GLOBE_SAT_FRAMES = 50;
const GLOBE_SAT_SIZE = 100;
const GLOBE_SAT_COLS = 5;
const GLOBE_SAT_WAVES = 8;
const GLOBE_SAT_WAVE_START = Math.floor(GLOBE_SAT_FRAMES / 8);
const GLOBE_SAT_REPEAT = Math.floor(GLOBE_SAT_FRAMES - 2 * (GLOBE_SAT_FRAMES - GLOBE_SAT_WAVE_START) / GLOBE_SAT_WAVES) + 1;

function globePoint(lat, lon, scale = 1) {
    const phi = (90 - lat) * Math.PI / 180;
    const theta = (180 - lon) * Math.PI / 180;
    const r = GLOBE_RADIUS * scale;
    return [r * Math.sin(phi) * Math.cos(theta), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(theta)];
}

function globeElasticOut(k) {
    if (k <= 0) return 0;
    if (k >= 1) return 1;
    return Math.pow(2, -10 * k) * Math.sin((k - 0.1) * (2 * Math.PI) / 0.4) + 1;
}

function globeCanvas(width, height, draw) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    draw(canvas.getContext("2d"));
    return canvas;
}

// Nine shades of the base hue; grey bases produce grey tiles
function globeTileColors(base) {
    const [r, g, b] = base;
    const max = Math.max(r, g, b), delta = max - Math.min(r, g, b);
    let hue = 0;
    if (delta > 0) {
        if (max === r) hue = ((g - b) / delta + 6) % 6;
        else if (max === g) hue = (b - r) / delta + 2;
        else hue = (r - g) / delta + 4;
    }
    const colors = [];
    for (const sat of [0.99, 0.65, 0.3]) {
        for (const val of [0.99, 0.65, 0.3]) {
            const s = delta > 0 ? sat : 0;
            const shade = 1 - Math.random() / 3;
            colors.push([5, 3, 1].map(n => {
                const k = (n + hue) % 6;
                return (val - val * s * Math.max(0, Math.min(k, 4 - k, 1))) * shade;
            }));
        }
    }
    return colors;
}

function globeSatelliteSheet(coreColor) {
    const px = GLOBE_SAT_SIZE, frames = GLOBE_SAT_FRAMES, waveStart = GLOBE_SAT_WAVE_START, repeatAt = GLOBE_SAT_REPEAT;
    const interval = Math.floor((frames - waveStart) / GLOBE_SAT_WAVES);
    const distPerFrame = (px - 25) / (frames - waveStart);
    const buffer = Math.PI / 16;
    const start = -Math.PI + Math.PI / 4;
    const span = Math.PI / 2 - 2 * buffer;
    const swirlDone = Math.floor((repeatAt - waveStart) / 2) + waveStart;

    return globeCanvas(GLOBE_SAT_COLS * px, frames / GLOBE_SAT_COLS * px, ctx => {
        ctx.lineWidth = 2;
        for (let i = 0; i < frames; i++) {
            const cx = (i % GLOBE_SAT_COLS) * px + 25;
            const cy = Math.floor(i / GLOBE_SAT_COLS) * px + px / 2;
            const grow = i < waveStart ? i / waveStart : 1;

            ctx.strokeStyle = "#FFF";
            for (let n = 0; n < 4; n++) {
                const base = n * Math.PI / 2 + start;
                let from = base + buffer, to = base + span;
                if (i > waveStart && i < swirlDone) {
                    const angle = start + buffer + (i - waveStart) * (3 * Math.PI / 2) / (swirlDone - waveStart);
                    from = Math.max(base, angle);
                    to = Math.max(base + span, angle + span);
                } else if (i >= swirlDone && i < repeatAt) {
                    from = Math.PI * 0.75 + buffer + (i - swirlDone) * (n * Math.PI / 2) / (repeatAt - swirlDone);
                    to = from + span;
                } else if (i >= repeatAt && i < (frames - repeatAt) / 2 + repeatAt) {
                    from = base + 2 * Math.PI + buffer + (i - repeatAt) * (Math.PI / 2) / ((frames - repeatAt) / 2);
                    to = from + span;
                }
                ctx.beginPath();
                ctx.arc(cx, cy, 8 * grow, from, to);
                ctx.stroke();
            }

            for (let w = 0; w < GLOBE_SAT_WAVES; w++) {
                const dist = (i - interval * w - waveStart) * distPerFrame;
                if (dist > 0 && dist < px - 25) {
                    ctx.strokeStyle = `rgba(255,255,255,${0.9 - dist / (px - 25)})`;
                    ctx.beginPath();
                    ctx.arc(cx, cy, dist, -Math.PI / 12, Math.PI / 12);
                    ctx.stroke();
                }
            }

            ctx.fillStyle = "#000";
            ctx.beginPath();
            ctx.arc(cx, cy, 3, 0, 2 * Math.PI);
            ctx.fill();
            ctx.strokeStyle = coreColor;
            ctx.beginPath();
            ctx.arc(cx, cy, 3 * grow, 0, 2 * Math.PI);
            ctx.stroke();
        }
    });
}

class GlobeRenderer {
    constructor(width, height, opts) {
        const Color = require("color").default;
        const parse = c => Color(c).rgb().array().slice(0, 3).map(v => v / 255);
        // Lines were drawn through a gamma step in the original renderer
        const lineColor = c => parse(c).map(Math.sqrt);

        this.opts = opts;
        this.cameraDistance = 1700 / opts.scale;
        this.cameraAngle = Math.PI;
        this.pins = [];
        this.markers = [];
        this.satellites = [];
        this._tileColors = globeTileColors(parse(opts.baseColor));
        this._pinColor = lineColor(opts.pinColor);
        this._lineColor = lineColor(opts.markerColor);
        this._introColor = lineColor(opts.introLinesColor);
        this._fogColor = [0, 0, 0];
        this._parse = parse;
        this._ready = false;

        this.domElement = document.createElement("canvas");
        this.setSize(width, height);
        this.gl = this.domElement.getContext("webgl", {antialias: true, alpha: true});
        if (!this.gl) throw new Error("WebGL is unavailable");

        this.domElement.addEventListener("webglcontextlost", e => {
            e.preventDefault();
            this._ready = false;
        });
        this.domElement.addEventListener("webglcontextrestored", () => this._setup());

        this._introLines = [];
        for (let i = 0; i < 60; i++) {
            const lat = Math.random() * 180 + 90;
            let lon = Math.random() * 5;
            let len = 4 + Math.floor(Math.random() * 5);
            if (Math.random() < 0.3) {
                lon = Math.random() * 30 - 50;
                len = 3 + Math.floor(Math.random() * 3);
            }
            for (let j = 0; j < len - 1; j++) {
                this._introLines.push(globePoint(lat, lon - j * 5, GLOBE_INTRO_ALTITUDE), globePoint(lat, lon - (j + 1) * 5, GLOBE_INTRO_ALTITUDE));
            }
        }
    }

    setSize(width, height) {
        this.domElement.width = Math.max(1, width);
        this.domElement.height = Math.max(1, height);
    }

    init(fogColor, cb) {
        if (fogColor) this._fogColor = this._parse(fogColor);
        this._setup();
        setTimeout(cb, 500);
    }

    _program(vertex, fragment, attributes, uniforms) {
        const gl = this.gl;
        const program = gl.createProgram();
        [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]].forEach(([type, src]) => {
            const shader = gl.createShader(type);
            gl.shaderSource(shader, "precision highp float;\n" + src);
            gl.compileShader(shader);
            if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
            gl.attachShader(program, shader);
        });
        attributes.forEach((name, i) => gl.bindAttribLocation(program, i, name));
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
        const loc = {};
        uniforms.forEach(name => loc[name] = gl.getUniformLocation(program, name));
        return {program, loc};
    }

    _texture(canvas) {
        const gl = this.gl;
        const tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        return tex;
    }

    _setup() {
        const gl = this.gl;
        const fog = `uniform float uFog; uniform vec3 uFogColor;
            vec3 fog(vec3 c) { return mix(c, uFogColor, smoothstep(uFog, uFog + ${GLOBE_FOG_RANGE}.0, gl_FragCoord.z / gl_FragCoord.w)); }`;

        this._tileProg = this._program(`
            attribute vec3 aPos; attribute vec3 aColor; attribute float aLon;
            uniform mat4 uMvp; uniform float uTime; uniform float uIntro;
            varying vec4 vColor;
            void main() {
                float t = uTime - uIntro * ((180.0 + aLon) / 360.0);
                float hold = uIntro / 8.0;
                float scale = 1.0, alpha = t > 0.0 ? 1.0 : 0.0;
                if (t > 0.0 && t < hold) { scale = ${GLOBE_INTRO_ALTITUDE}; alpha = 0.3; }
                else if (t >= hold && t < hold + 200.0) scale = 1.0 + ${GLOBE_INTRO_ALTITUDE - 1} * (1.0 - (t - hold) / 200.0);
                vColor = vec4(aColor, alpha);
                gl_Position = uMvp * vec4(aPos * scale, 1.0);
            }`, `
            varying vec4 vColor;
            uniform float uFog;
            void main() {
                if (vColor.a <= 0.0) discard;
                float f = smoothstep(uFog, uFog + ${GLOBE_FOG_RANGE}.0, gl_FragCoord.z / gl_FragCoord.w);
                gl_FragColor = vec4(vColor.rgb * (1.0 - f), vColor.a);
            }`, ["aPos", "aColor", "aLon"], ["uMvp", "uTime", "uIntro", "uFog"]);

        this._lineProg = this._program(`
            attribute vec3 aPos; attribute vec4 aColor;
            uniform mat4 uMvp; varying vec4 vColor;
            void main() { vColor = aColor; gl_Position = uMvp * vec4(aPos, 1.0); }`,
            fog + `varying vec4 vColor;
            void main() { gl_FragColor = vec4(fog(vColor.rgb), vColor.a); }`,
            ["aPos", "aColor"], ["uMvp", "uFog", "uFogColor"]);

        this._spriteProg = this._program(`
            attribute vec3 aPos; attribute vec2 aUv;
            uniform mat4 uMvp; varying vec2 vUv;
            void main() { vUv = aUv; gl_Position = uMvp * vec4(aPos, 1.0); }`,
            fog + `varying vec2 vUv; uniform sampler2D uTex; uniform float uAlpha; uniform float uGamma;
            void main() {
                vec4 c = texture2D(uTex, vUv);
                if (uGamma > 0.5) gl_FragColor = vec4(sqrt(c.rgb), c.a * uAlpha);
                else gl_FragColor = vec4(fog(c.rgb), c.a * uAlpha);
            }`, ["aPos", "aUv"], ["uMvp", "uFog", "uFogColor", "uAlpha", "uGamma"]);

        // Static tile geometry: x, y, z, r, g, b, lon
        const tiles = this.opts.tiles;
        const data = new Float32Array(tiles.length * 12 * 7);
        let o = 0;
        tiles.forEach(t => {
            const c = this._tileColors[Math.floor(Math.random() * this._tileColors.length)];
            for (let i = 1; i < t.b.length - 1 && i < 5; i++) {
                for (const v of [t.b[0], t.b[i], t.b[i + 1]]) {
                    data[o++] = v.x; data[o++] = v.y; data[o++] = v.z;
                    data[o++] = c[0]; data[o++] = c[1]; data[o++] = c[2];
                    data[o++] = t.lon;
                }
            }
        });
        this._tileCount = o / 7;
        this._tileBuffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, this._tileBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, o), gl.STATIC_DRAW);
        this._dynBuffer = gl.createBuffer();

        this._markerTex = this._texture(globeCanvas(60, 60, ctx => {
            ctx.fillStyle = ctx.strokeStyle = this.opts.markerColor;
            ctx.lineWidth = 6;
            ctx.beginPath(); ctx.arc(30, 30, 20, 0, 2 * Math.PI); ctx.stroke();
            ctx.beginPath(); ctx.arc(30, 30, 12, 0, 2 * Math.PI); ctx.fill();
        }));
        this._satTex = this._texture(globeSatelliteSheet(this.opts.satelliteColor));

        gl.clearColor(0, 0, 0, 0);
        gl.enable(gl.BLEND);
        gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthFunc(gl.LEQUAL);
        this._ready = true;
    }

    _add(list, max, item) {
        item.created = Date.now();
        item.removed = false;
        item.remove = () => {
            if (item.removed) return;
            item.removed = true;
            const i = list.indexOf(item);
            if (i !== -1) list.splice(i, 1);
        };
        list.push(item);
        if (list.length > max) list[0].remove();
        return item;
    }

    addPin(lat, lon, text, altitude) {
        return this._add(this.pins, this.opts.maxPins, {lat: parseFloat(lat), lon: parseFloat(lon), altitude: altitude || 1.2});
    }

    addMarker(lat, lon, text, connected, altitude) {
        const prev = connected ? this.markers[this.markers.length - 1] : null;
        const marker = {lat: parseFloat(lat), lon: parseFloat(lon), altitude: altitude || 1.2, arc: null};
        if (prev) {
            const n = GLOBE_ARC_SEGMENTS, solid = [], dotted = [];
            for (let j = 0; j <= n; j++) {
                const a = (((90 + prev.lat + j * (marker.lat - prev.lat) / n) % 180) - 90) * (0.5 + Math.cos(j * (5 * Math.PI / 2) / n) / 2) + (j * marker.lat / n / 2);
                const b = ((180 + prev.lon + j * (marker.lon - prev.lon) / n) % 360) - 180;
                solid.push(globePoint(a, b, 1.2));
                dotted.push(globePoint((j === 0 || j === n) ? a : a + 1, b, 1.19));
            }
            marker.arc = {solid, dotted};
        }
        return this._add(this.markers, this.opts.maxMarkers, marker);
    }

    addConstellation(sats) {
        this.satellites = sats.map(s => ({
            pos: globePoint(s.lat, s.lon, s.altitude),
            lon: s.lon * Math.PI / 180,
            tilt: Math.PI / 2 * (1 - Math.abs(s.lat / 90)),
            dir: s.lat > 0 ? -1 : 1
        }));
    }

    _updateCamera() {
        const d = this.cameraDistance, a = this.cameraAngle, v = this.opts.viewAngle;
        const eye = [d * Math.cos(a) * Math.cos(v), d * Math.sin(v), d * Math.sin(a) * Math.cos(v)];
        const z = eye.map(c => c / d);
        const xl = Math.hypot(z[2], z[0]);
        const x = [z[2] / xl, 0, -z[0] / xl];
        const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
        this._eye = eye; this._right = x; this._up = y;

        const f = 1 / Math.tan(25 * Math.PI / 180);
        const fx = f * this.domElement.height / this.domElement.width;
        const near = 1, far = d + 900;
        const A = (far + near) / (near - far), B = 2 * far * near / (near - far);
        const m = new Float32Array(16);
        for (let i = 0; i < 3; i++) {
            m[i * 4] = fx * x[i];
            m[i * 4 + 1] = f * y[i];
            m[i * 4 + 2] = A * z[i];
            m[i * 4 + 3] = -z[i];
        }
        m[14] = -A * d + B;
        m[15] = d;
        this._mvp = m;
    }

    _use(prog, buffer, sizes) {
        const gl = this.gl;
        gl.useProgram(prog.program);
        gl.uniformMatrix4fv(prog.loc.uMvp, false, this._mvp);
        gl.uniform1f(prog.loc.uFog, Math.floor(this.cameraDistance));
        if (prog.loc.uFogColor) gl.uniform3fv(prog.loc.uFogColor, this._fogColor);
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        const stride = sizes.reduce((s, n) => s + n, 0) * 4;
        let offset = 0;
        for (let i = 0; i < 3; i++) {
            if (i < sizes.length) {
                gl.enableVertexAttribArray(i);
                gl.vertexAttribPointer(i, sizes[i], gl.FLOAT, false, stride, offset);
                offset += sizes[i] * 4;
            } else {
                gl.disableVertexAttribArray(i);
            }
        }
        return prog.loc;
    }

    _quad(out, center, right, up, half, u0, v0, u1, v1) {
        for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
            for (let i = 0; i < 3; i++) out.push(center[i] + (right[i] * sx + up[i] * sy) * half);
            out.push(sx < 0 ? u0 : u1, sy < 0 ? v1 : v0);
        }
    }

    _drawDynamic(mode, data, stride = mode === this.gl.LINES ? 7 : 5) {
        if (!data.length) return;
        const gl = this.gl;
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STREAM_DRAW);
        gl.drawArrays(mode, 0, data.length / stride);
    }

    tick() {
        if (!this._ready) return;
        const gl = this.gl, now = Date.now();
        if (!this._start) this._start = this._last = now;
        const elapsed = now - this._start, dt = now - this._last;
        this._last = now;
        this.cameraAngle += 2 * Math.PI * dt / this.opts.dayLength;
        this._updateCamera();

        gl.viewport(0, 0, this.domElement.width, this.domElement.height);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.enable(gl.DEPTH_TEST);

        const intro = this.opts.introLinesDuration;
        let loc = this._use(this._tileProg, this._tileBuffer, [3, 3, 1]);
        gl.uniform1f(loc.uTime, Math.min(elapsed, intro * 2));
        gl.uniform1f(loc.uIntro, intro);
        gl.drawArrays(gl.TRIANGLES, 0, this._tileCount);

        const lines = [], ribbons = [];
        // WebGL lines are one pixel wide, so the thicker arcs are drawn as camera-facing strips
        const halfWidth = 1.5 * this.cameraDistance * Math.tan(25 * Math.PI / 180) / this.domElement.height;
        const ribbon = (p, q, c, alpha) => {
            const dx = q[0] - p[0], dy = q[1] - p[1], dz = q[2] - p[2];
            const ex = this._eye[0] - p[0], ey = this._eye[1] - p[1], ez = this._eye[2] - p[2];
            let nx = dy * ez - dz * ey, ny = dz * ex - dx * ez, nz = dx * ey - dy * ex;
            const len = Math.hypot(nx, ny, nz) / halfWidth || 1;
            nx /= len; ny /= len; nz /= len;
            for (const [v, s] of [[p, -1], [p, 1], [q, 1], [p, -1], [q, 1], [q, -1]]) {
                ribbons.push(v[0] + nx * s, v[1] + ny * s, v[2] + nz * s, c[0], c[1], c[2], alpha);
            }
        };
        const line = (p, q, c, alpha) => lines.push(p[0], p[1], p[2], c[0], c[1], c[2], alpha, q[0], q[1], q[2], c[0], c[1], c[2], alpha);

        if (elapsed < intro) {
            const k = elapsed / intro;
            const alpha = Math.max(0, k < 0.1 ? k * 10 - 0.2 : k > 0.8 ? (1 - k) * 5 : 1);
            const cos = Math.cos(2 * Math.PI * k), sin = Math.sin(2 * Math.PI * k);
            const rot = p => [p[0] * cos + p[2] * sin, p[1], -p[0] * sin + p[2] * cos];
            for (let i = 0; i < this._introLines.length; i += 2) {
                line(rot(this._introLines[i]), rot(this._introLines[i + 1]), this._introColor, alpha);
            }
        }

        for (const pin of this.pins) {
            const grow = globeElasticOut((now - pin.created) / 1500);
            line(globePoint(pin.lat, pin.lon), globePoint(pin.lat, pin.lon, 1 + (pin.altitude - 1) * grow), this._pinColor, 1);
        }

        const sprites = [];
        for (const m of this.markers) {
            let age = now - m.created;
            if (m.arc) {
                const shown = Math.min(GLOBE_ARC_SEGMENTS, Math.floor(age / GLOBE_ARC_TIME * GLOBE_ARC_SEGMENTS));
                for (let j = 0; j < shown; j++) {
                    ribbon(m.arc.solid[j], m.arc.solid[j + 1], this._lineColor, 0.5);
                    if (j % 2 === 0) line(m.arc.dotted[j], m.arc.dotted[j + 1], this._lineColor, 0.5);
                }
                age -= GLOBE_ARC_TIME;
            }
            const half = 25 * globeElasticOut(age / 2000);
            if (half > 0) this._quad(sprites, globePoint(m.lat, m.lon, m.altitude), this._right, this._up, half, 0, 0, 1, 1);
        }

        this._use(this._lineProg, this._dynBuffer, [3, 4]);
        this._drawDynamic(gl.LINES, lines);
        this._drawDynamic(gl.TRIANGLES, ribbons, 7);

        loc = this._use(this._spriteProg, this._dynBuffer, [3, 2]);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this._markerTex);
        gl.uniform1f(loc.uAlpha, 0.7);
        gl.uniform1f(loc.uGamma, 0);
        this._drawDynamic(gl.TRIANGLES, sprites);

        // Satellites are drawn on top of everything
        let frame = Math.floor(elapsed / 80);
        if (frame >= GLOBE_SAT_FRAMES) frame = GLOBE_SAT_REPEAT + (frame - GLOBE_SAT_FRAMES) % (GLOBE_SAT_FRAMES - GLOBE_SAT_REPEAT);
        const rows = GLOBE_SAT_FRAMES / GLOBE_SAT_COLS;
        const u = (frame % GLOBE_SAT_COLS) / GLOBE_SAT_COLS, v = Math.floor(frame / GLOBE_SAT_COLS) / rows;
        const sats = [];
        for (const s of this.satellites) {
            const angle = s.dir * Math.PI / 2 - Math.sin(this.cameraAngle + s.lon) * s.tilt * s.dir;
            const cos = Math.cos(angle), sin = Math.sin(angle);
            const right = [0, 1, 2].map(i => this._right[i] * cos + this._up[i] * sin);
            const up = [0, 1, 2].map(i => this._up[i] * cos - this._right[i] * sin);
            this._quad(sats, s.pos, right, up, 75, u, v, u + 1 / GLOBE_SAT_COLS, v + 1 / rows);
        }
        gl.disable(gl.DEPTH_TEST);
        gl.bindTexture(gl.TEXTURE_2D, this._satTex);
        gl.uniform1f(loc.uAlpha, 1);
        gl.uniform1f(loc.uGamma, 1);
        this._drawDynamic(gl.TRIANGLES, sats);
    }
}

module.exports = {
    GlobeRenderer
};
