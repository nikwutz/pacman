// Takes pictures of pacman.html without a browser.
// It runs the game in a small fake page, records every drawing call of the canvases,
// and _replay.swift draws the recording as a PNG picture.
// Usage: node _shots.js [name ...] [--map] [--cols=N] [--crop=x,y,w,h] [--rgb=x,y;x,y] [--out=dir] [--scale=0.5]
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const html = fs.readFileSync(path.join(__dirname, 'pacman.html'), 'utf8');
const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
if (!scriptMatch) { console.log('NO SCRIPT FOUND'); process.exit(1); }
const src = scriptMatch[1];

// ---- Canvases that record their drawing calls ----
let surfaces = [];
function makeSurface(isMain) {
  const surface = { id: surfaces.length, main: !!isMain, w: 300, h: 150, calls: [] };
  surfaces.push(surface);
  let ctx = null;
  const canvas = {
    __surf: surface.id,
    getContext() { return ctx; },
    getBoundingClientRect() { return { x: 0, y: 0, width: 720, height: 900 }; }
  };
  function encode(v) {
    if (v && typeof v === 'object') {
      if (Array.isArray(v)) return v.map(encode);
      if (v.__grad) return { grad: { type: v.__grad.type, p: v.__grad.p, stops: v.__grad.stops } };
      if (v.__surf !== undefined) return { surf: v.__surf };
      return null;
    }
    if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') return v;
    return null;
  }
  function gradient(type, p) {
    const g = { __grad: { type, p, stops: [] } };
    g.addColorStop = (offset, color) => { g.__grad.stops.push([offset, color]); };
    return g;
  }
  ctx = new Proxy({}, {
    get(t, key) {
      if (key === 'createLinearGradient') return (x0, y0, x1, y1) => gradient('linear', [x0, y0, x1, y1]);
      if (key === 'createRadialGradient') return (x0, y0, r0, x1, y1, r1) => gradient('radial', [x0, y0, r0, x1, y1, r1]);
      if (typeof key !== 'string') return undefined;
      return (...a) => { surface.calls.push([key, ...a.map(encode)]); };
    },
    set(t, key, value) { surface.calls.push([key, encode(value)]); return true; }
  });
  Object.defineProperty(canvas, 'width', { get() { return surface.w; }, set(v) { surface.w = Math.round(v); } });
  Object.defineProperty(canvas, 'height', { get() { return surface.h; }, set(v) { surface.h = Math.round(v); } });
  surface.ctx = ctx;
  return canvas;
}

class FakeEl {
  constructor(tag, id) {
    this.tagName = String(tag).toUpperCase();
    this.id = id || '';
    this.children = [];
    this.listeners = {};
    this.textContent = '';
    this.className = '';
    this.value = '';
    this.checked = false;
    this.hidden = false;
    this.style = {};
  }
  addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
  removeEventListener() {}
  fire(type) { (this.listeners[type] || []).forEach(fn => fn({ target: this, preventDefault() {}, stopPropagation() {} })); }
  appendChild(child) { this.children.push(child); return child; }
  removeChild(child) { const i = this.children.indexOf(child); if (i >= 0) this.children.splice(i, 1); return child; }
  replaceChildren() { this.children = []; }
  remove() {}
  setAttribute(k, v) { this[k] = v; }
  querySelector() { return null; }
  focus() {}
  blur() {}
  getBoundingClientRect() { return { x: 0, y: 0, width: 720, height: 900 }; }
}

class FakeAudioContext {
  constructor() { this.state = 'running'; this.currentTime = 0; this.destination = {}; }
  resume() {}
  createOscillator() {
    return { type: '', frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {}, start() {}, stop() {} };
  }
  createGain() {
    return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} };
  }
}

// ---- Run the game ----
function boot() {
  surfaces = [];
  const els = {};
  const store = {};
  const main = makeSurface(true);
  const env = {
    window: {
      addEventListener() {},
      devicePixelRatio: 2,
      innerWidth: 1200,
      innerHeight: 1000,
      AudioContext: FakeAudioContext,
      open() {}
    },
    document: {
      getElementById(id) {
        if (id === 'board') return main;
        if (!els[id]) els[id] = new FakeEl('div', id);
        return els[id];
      },
      createElement(tag) { return String(tag).toLowerCase() === 'canvas' ? makeSurface(false) : new FakeEl(tag); },
      addEventListener() {},
      body: new FakeEl('body')
    },
    localStorage: { getItem: () => null, setItem(k, v) { store[k] = String(v); } },
    requestAnimationFrame() { return 0; },
    console
  };
  const names = Object.keys(env);
  const hooks = new Function(...names, src + '\nreturn globalThis.__hooks;')(...names.map(n => env[n]));
  return {
    hooks,
    els,
    run(seconds) { const n = Math.round(seconds * 60); for (let i = 0; i < n; i++) hooks.step(1 / 60); },
    record() {
      const mainSurface = surfaces.find(s => s.main);
      mainSurface.calls = [];
      let from = 0;
      for (let i = 0; i < 3; i++) { from = mainSurface.calls.length; hooks.draw(); }
      mainSurface.calls = mainSurface.calls.slice(from);
      return {
        width: mainSurface.w, height: mainSurface.h,
        surfaces: surfaces.map(sf => ({ id: sf.id, main: sf.main, w: sf.w, h: sf.h, calls: sf.calls }))
      };
    }
  };
}

// ---- The pictures ----
function put(h, m, x, y, dir) { m.x = x; m.y = y; m.dir = h.DIRS[dir]; m.state = 'out'; m.decided = null; }
function place(h, x, y, dir) { const c = h.G.cow; c.x = x; c.y = y; c.dir = h.DIRS[dir]; c.want = null; }
function catchCow(h) {
  place(h, 13.5, 23.5, 'left');
  const m = h.G.monkeys[0];
  put(h, m, 13.0, 23.5, 'right');
  m.fright = false;
  h.step(1 / 60);
}
const PICTURES = {
  title: () => {},
  ready: g => { g.hooks.newGame('solo', 5); g.run(0.8); },
  play: g => { g.hooks.newGame('solo', 5); g.hooks.startNow(); g.hooks.key('KeyA', true); g.run(2.2); },
  play2: g => { g.hooks.newGame('solo', 5); g.hooks.startNow(); g.hooks.key('KeyW', true); g.run(1.0); g.hooks.key('KeyD', true); g.run(2.6); },
  fright: g => {
    g.hooks.newGame('solo', 5); g.hooks.startNow(); g.hooks.key('KeyW', true); g.run(1.2);
    g.hooks.eatPellet(); g.run(0.5);
  },
  eyes: g => {
    g.hooks.newGame('solo', 5); g.hooks.startNow(); g.run(1.0);
    g.hooks.eatPellet();
    place(g.hooks, 13.5, 23.5, 'left');
    put(g.hooks, g.hooks.G.monkeys[0], 13.0, 23.5, 'right');
    g.run(0.3);
  },
  dying: g => { g.hooks.newGame('solo', 5); g.hooks.startNow(); g.run(1.0); catchCow(g.hooks); g.run(0.6); },
  clear: g => {
    const h = g.hooks;
    h.newGame('solo', 5); h.startNow();
    place(h, 13.5, 14.5, 'left');
    h.eatDots(243);
    let i = -1;
    for (let k = 0; k < h.G.dots.length; k++) if (h.G.dots[k]) i = k;
    place(h, (i % 28) + 0.5, Math.floor(i / 28) + 0.5, 'left');
    h.step(1 / 60);
    g.run(0.3);
  },
  over: g => {
    g.hooks.newGame('solo', 5); g.hooks.startNow();
    for (let i = 0; i < 3; i++) { catchCow(g.hooks); g.run(1.7); if (i < 2) g.run(2.5); }
    g.run(0.5);
  },
  paused: g => { g.hooks.newGame('solo', 5); g.hooks.startNow(); g.hooks.key('KeyA', true); g.run(1.0); g.hooks.key('KeyP', true); g.run(0.2); },
  duelready: g => { g.hooks.newGame('duel', 3); g.run(0.8); },
  duelplay: g => { g.hooks.newGame('duel', 3); g.hooks.startNow(); g.hooks.key('KeyA', true); g.hooks.key('ArrowLeft', true); g.run(1.6); },
  duelover: g => {
    g.hooks.newGame('duel', 3); g.hooks.startNow();
    for (let i = 0; i < 3; i++) { catchCow(g.hooks); g.run(1.7); if (i < 2) g.run(2.5); }
    g.run(0.5);
  }
};

// ---- Read a PNG picture back, for the text map and the pixel checks ----
const zlib = require('zlib');
function readPng(file) {
  const buf = fs.readFileSync(file);
  let pos = 8, width = 0, height = 0, colorType = 6;
  const parts = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('latin1', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') { width = data.readUInt32BE(0); height = data.readUInt32BE(4); colorType = data[9]; }
    else if (type === 'IDAT') parts.push(data);
    pos += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(parts));
  const bpp = colorType === 6 ? 4 : colorType === 2 ? 3 : 1;
  const stride = width * bpp;
  const out = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const row = y * (stride + 1) + 1;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[y * stride + x - bpp] : 0;
      const b = y > 0 ? out[(y - 1) * stride + x] : 0;
      const c = (x >= bpp && y > 0) ? out[(y - 1) * stride + x - bpp] : 0;
      let v = raw[row + x];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v += (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c);
      }
      out[y * stride + x] = v & 255;
    }
  }
  return {
    width, height,
    px(x, y) {
      x = Math.max(0, Math.min(width - 1, Math.round(x)));
      y = Math.max(0, Math.min(height - 1, Math.round(y)));
      const i = (y * width + x) * bpp;
      return [out[i], out[i + 1], out[i + 2]];
    }
  };
}

// One letter for a colour, so that a picture can be seen as text
function letter(r, g, b) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  if (r > 200 && g > 190 && b < 110) return 'Y';        // yellow flames and READY
  if (r > 200 && g > 120 && g <= 190 && b < 110) return 'O'; // orange flames
  if (r > 200 && g < 120 && b < 120) return 'R';        // red flames
  if (r > 215 && g > 110 && g < 200 && b > 170) return 'K'; // pink flames, the door, the lips
  if (b > 190 && g > 150 && r < 150) return 'C';        // cyan flames
  if (b > 140 && b > r + 45 && b > g + 25) return 'B';  // the walls
  if (g > r + 25 && g > b + 25) return max > 150 ? 'G' : 'g'; // the cow
  if (r > 110 && r > g + 25 && r > b + 25 && g > 60 && g < 150 && b < 90) return 'M'; // monkey fur
  if (r > 190 && g > 150 && b > 100 && b < 190 && r > b + 30) return 'T'; // the monkey face
  if (min > 215) return 'W';                            // white
  if (r > 200 && g > 180 && b > 140) return 'd';        // the dots
  if (max < 22) return ' ';                             // the floor
  if (max < 45) return ':';                             // the inside of the walls
  return '?';
}
function textMap(img, cols) {
  const cellW = img.width / cols;
  const cellH = cellW * 2;
  const rows = Math.round(img.height / cellH);
  const lines = [];
  for (let j = 0; j < rows; j++) {
    let line = '';
    for (let i = 0; i < cols; i++) {
      const counts = {};
      let best = ' ', bestN = 0;
      for (let yy = Math.floor(j * cellH); yy < Math.floor((j + 1) * cellH); yy++) {
        for (let xx = Math.floor(i * cellW); xx < Math.floor((i + 1) * cellW); xx++) {
          const l = letter(...img.px(xx, yy));
          const weight = l === ' ' || l === ':' ? 1 : 4;
          counts[l] = (counts[l] || 0) + weight;
        }
      }
      for (const l of Object.keys(counts)) {
        if (counts[l] > bestN) { best = l; bestN = counts[l]; }
      }
      line += best;
    }
    lines.push(line.replace(/\s+$/, ''));
  }
  return lines.join('\n');
}

// ---- Draw ----
function findReplay() {
  const bin = path.join(os.tmpdir(), 'pacman_replay');
  const swift = path.join(__dirname, '_replay.swift');
  if (!fs.existsSync(bin) || fs.statSync(bin).mtimeMs < fs.statSync(swift).mtimeMs) {
    const build = spawnSync('swiftc', ['-O', swift, '-o', bin], { encoding: 'utf8' });
    if (build.status !== 0) {
      console.log('cannot build _replay.swift:\n' + (build.stderr || build.stdout));
      process.exit(1);
    }
  }
  return bin;
}

const argv = process.argv.slice(2);
const flags = argv.filter(a => a.startsWith('--'));
const args = argv.filter(a => !a.startsWith('--'));
const showMap = flags.includes('--map');
const mapCols = Number((flags.find(f => f.startsWith('--cols=')) || '--cols=110').slice(7));
const outDir = (flags.find(f => f.startsWith('--out=')) || '--out=' + os.tmpdir()).slice(6);
const outScale = Number((flags.find(f => f.startsWith('--scale=')) || '--scale=0.5').slice(8));
const cropArg = flags.find(f => f.startsWith('--crop='));
const crop = cropArg ? cropArg.slice(7).split(',').map(Number) : null;
const rgbArg = flags.find(f => f.startsWith('--rgb='));
const names = args.filter(a => PICTURES[a]);
const bin = findReplay();
const problems = [];

for (const name of names.length ? names : Object.keys(PICTURES)) {
  const g = boot();
  g.hooks.setBlurScale(outScale); // the replay tool draws a blur of this many pixels in the picture
  try { PICTURES[name](g); }
  catch (err) { problems.push(name + ': ' + err.message); continue; }
  const rec = g.record();
  const json = path.join(os.tmpdir(), 'pacman_shot_' + name + '.json');
  const png = path.join(outDir, 'pacman_shot_' + name + '.png');
  fs.writeFileSync(json, JSON.stringify(rec));
  const replayArgs = [json, png, String(outScale)];
  if (crop) replayArgs.push(...crop.map(v => String(v * 2)));
  const run = spawnSync(bin, replayArgs, { encoding: 'utf8' });
  if (run.status !== 0) problems.push(name + ': ' + (run.stderr || run.stdout));
  console.log(name + ': ' + (run.stdout || '').trim() + (run.stderr ? ' | ' + run.stderr.trim() : ''));
  if (!fs.existsSync(png)) continue;
  const img = readPng(png);
  if (showMap) console.log(textMap(img, mapCols));
  if (rgbArg) {
    const k = outScale * 2;
    const x0 = crop ? crop[0] : 0, y0 = crop ? crop[1] : 0;
    console.log('   ' + rgbArg.slice(6).split(';').map(pair => {
      const [x, y] = pair.split(',').map(Number);
      return pair + ' = ' + img.px((x - x0) * k, (y - y0) * k).join(',');
    }).join('   '));
  }
  if (rec.width !== 1440 || rec.height !== 1800) problems.push(name + ': the canvas is ' + rec.width + ' x ' + rec.height);
}
console.log(problems.length ? 'PROBLEMS: ' + problems.join('; ') : 'PICTURES READY');
