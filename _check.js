// Runs pacman.html in a small fake page and checks the game.
// Usage: node _check.js [name filter]
'use strict';
const fs = require('fs');
const path = require('path');

const file = path.join(__dirname, 'pacman.html');
const html = fs.readFileSync(file, 'utf8');
const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
if (!scriptMatch) { console.log('NO SCRIPT FOUND'); process.exit(1); }
const src = scriptMatch[1];

// ---- The checks ----
const results = [];
function test(name, fn) {
  try { fn(); results.push([true, name, '']); }
  catch (e) { results.push([false, name, e && e.message ? e.message : String(e)]); }
}
function ok(cond, msg) { if (!cond) throw new Error(msg || 'the check failed'); }
function eq(got, want, msg) {
  if (got !== want) throw new Error((msg || 'not equal') + ': got ' + JSON.stringify(got) + ', want ' + JSON.stringify(want));
}
function near(got, want, tol, msg) {
  if (!(Math.abs(got - want) <= tol)) throw new Error((msg || 'not near') + ': got ' + got + ', want ' + want + ' plus or minus ' + tol);
}

// ---- A small fake page ----
function makeContext() {
  const calls = [];
  function encode(v) {
    if (v && typeof v === 'object') {
      if (Array.isArray(v)) return v.map(encode);
      if (v.__grad) return { grad: { type: v.__grad.type, p: v.__grad.p, stops: v.__grad.stops } };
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
  const ctx = new Proxy({}, {
    get(t, key) {
      if (key === 'createLinearGradient') return (x0, y0, x1, y1) => gradient('linear', [x0, y0, x1, y1]);
      if (key === 'createRadialGradient') return (x0, y0, r0, x1, y1, r1) => gradient('radial', [x0, y0, r0, x1, y1, r1]);
      if (typeof key !== 'string') return undefined;
      return (...a) => { calls.push([key, ...a.map(encode)]); };
    },
    set(t, key, value) { calls.push([key, encode(value)]); return true; }
  });
  return { ctx, calls };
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
    this.disabled = false;
    this.style = {};
    this.dataset = {};
    this.width = 720;
    this.height = 900;
  }
  addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
  removeEventListener(type, fn) {
    const list = this.listeners[type] || [];
    const i = list.indexOf(fn);
    if (i >= 0) list.splice(i, 1);
  }
  fire(type, ev) {
    const event = Object.assign({ target: this, preventDefault() {}, stopPropagation() {} }, ev || {});
    (this.listeners[type] || []).slice().forEach(fn => fn(event));
  }
  appendChild(child) { this.children.push(child); return child; }
  removeChild(child) { const i = this.children.indexOf(child); if (i >= 0) this.children.splice(i, 1); return child; }
  replaceChildren() { this.children = []; }
  remove() {}
  setAttribute(k, v) { this[k] = v; }
  getAttribute(k) { return this[k]; }
  querySelector() { return null; }
  focus() {}
  blur() {}
  getBoundingClientRect() { return { x: 0, y: 0, width: 720, height: 900 }; }
}

class FakeAudioContext {
  constructor() { FakeAudioContext.made++; this.state = 'running'; this.currentTime = 0; this.destination = {}; }
  resume() { this.state = 'running'; }
  createOscillator() {
    FakeAudioContext.oscillators++;
    return {
      type: '',
      frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {}, linearRampToValueAtTime() {} },
      connect() {}, start() {}, stop() {}
    };
  }
  createGain() {
    return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {}, linearRampToValueAtTime() {} }, connect() {} };
  }
}
FakeAudioContext.made = 0;
FakeAudioContext.oscillators = 0;

const pageIds = new Set();
for (const m of html.matchAll(/\bid="([^"]+)"/g)) pageIds.add(m[1]);

function boot() {
  const els = {};
  const missing = [];
  const surface = makeContext();
  const store = {};
  const winListeners = {};
  const docListeners = {};
  const env = {
    window: {
      addEventListener(type, fn) { (winListeners[type] = winListeners[type] || []).push(fn); },
      removeEventListener() {},
      devicePixelRatio: 2,
      innerWidth: 1200,
      innerHeight: 1000,
      AudioContext: FakeAudioContext,
      open() { env.opened = (env.opened || 0) + 1; },
      location: { href: '' }
    },
    document: {
      getElementById(id) {
        if (!pageIds.has(id)) { missing.push(id); return null; }
        if (!els[id]) {
          els[id] = new FakeEl(id === 'board' ? 'canvas' : 'div', id);
          if (id === 'board') els[id].getContext = () => surface.ctx;
        }
        return els[id];
      },
      createElement(tag) { return new FakeEl(tag); },
      addEventListener(type, fn) { (docListeners[type] = docListeners[type] || []).push(fn); },
      body: new FakeEl('body')
    },
    localStorage: {
      getItem(k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
      setItem(k, v) { store[k] = String(v); }
    },
    requestAnimationFrame() { return 0; },
    cancelAnimationFrame() {},
    console
  };
  const names = Object.keys(env);
  const hooks = new Function(...names, src + '\nreturn globalThis.__hooks;')(...names.map(n => env[n]));
  return { hooks, els, env, store, surface, missing, winListeners, docListeners };
}

function fresh() {
  const b = boot();
  ok(b.hooks, 'the script does not expose __hooks');
  ok(b.missing.length === 0, 'the script asks for page elements that do not exist: ' + b.missing.join(', '));
  return b;
}

// ---- Step 1: the scaffold and the maze ----
test('the page loads nothing from outside', () => {
  ok(!/<script[^>]+src=/i.test(html), 'the page has a script with a source');
  ok(!/<link[^>]+href=/i.test(html), 'the page has a link to a file');
  ok(!/@import|url\(\s*['"]?https?:/i.test(html), 'the page loads a style or picture from the web');
});

test('the map has 31 rows of 28 tiles', () => {
  const { hooks } = fresh();
  eq(hooks.MAP.length, 31, 'rows');
  hooks.MAP.forEach((row, i) => eq(row.length, 28, 'row ' + i + ' length'));
});

test('the map has 240 dots and 4 power pellets', () => {
  const { hooks } = fresh();
  let dots = 0, pellets = 0;
  for (const row of hooks.MAP) for (const ch of row) { if (ch === '.') dots++; if (ch === 'o') pellets++; }
  eq(dots, 240, 'dots');
  eq(pellets, 4, 'pellets');
});

test('the map is the same on the left and on the right', () => {
  const { hooks } = fresh();
  hooks.MAP.forEach((row, r) => {
    for (let c = 0; c < 14; c++) {
      const a = row[c] === '#', b = row[27 - c] === '#';
      eq(a, b, 'row ' + r + ' column ' + c + ' wall mirror');
    }
  });
});

test('every corridor tile is reachable from the start', () => {
  const { hooks } = fresh();
  const seen = new Set();
  const queue = [[13, 23]];
  seen.add('13,23');
  while (queue.length) {
    const [c, r] = queue.shift();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nc = c + dx, nr = r + dy;
      const key = nc + ',' + nr;
      if (nc < 0 || nc >= 28 || nr < 0 || nr >= 31) continue; // the tunnel outside the map is not counted
      if (seen.has(key) || !hooks.canWalk(nc, nr)) continue;
      seen.add(key);
      queue.push([nc, nr]);
    }
  }
  let corridor = 0;
  for (let r = 0; r < 31; r++) for (let c = 0; c < 28; c++) if (hooks.canWalk(c, r)) corridor++;
  eq(seen.size, corridor, 'reachable tiles');
});

test('the corridors have no dead ends', () => {
  const { hooks } = fresh();
  for (let r = 0; r < 31; r++) for (let c = 0; c < 28; c++) {
    if (!hooks.canWalk(c, r)) continue;
    let open = 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (hooks.canWalk(c + dx, r + dy)) open++;
    ok(open >= 2, 'tile ' + c + ',' + r + ' has only ' + open + ' exits');
  }
});

test('the wall outline is drawn without a broken loop', () => {
  const { hooks } = fresh();
  const loops = hooks.traceLoops();
  ok(loops.length > 20, 'only ' + loops.length + ' wall loops');
  for (const loop of loops) ok(loop.length >= 4, 'a wall loop has ' + loop.length + ' points');
});

// ---- Step 2: the cow moves ----
function lcg(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
function playing(seed = 7) {
  const h = fresh().hooks;
  h.newGame('solo', seed);
  h.startNow();
  h.G.monkeys = []; // this step looks at the cow alone
  return h;
}
function run(h, seconds) { const n = Math.round(seconds * 60); for (let i = 0; i < n; i++) h.step(1 / 60); }
function place(h, x, y, dir) { const c = h.G.cow; c.x = x; c.y = y; c.dir = h.DIRS[dir]; c.want = null; }

test('the cow starts in the middle of row 23', () => {
  const h = playing();
  eq(h.G.cow.x, 13.5, 'x');
  eq(h.G.cow.y, 23.5, 'y');
});

test('the cow moves left when the left key is down', () => {
  const h = playing();
  h.key('ArrowLeft', true);
  run(h, 0.5);
  near(h.G.cow.x, 9.5, 0.05, 'x');
  eq(h.G.cow.y, 23.5, 'y');
});

test('the cow stops in front of a wall', () => {
  const h = playing();
  h.key('KeyA', true);
  run(h, 3);
  eq(h.G.cow.x, 6.5, 'x');
  eq(h.G.cow.y, 23.5, 'y');
});

test('the cow turns up at a corner', () => {
  const h = playing();
  h.key('KeyA', true);
  run(h, 3);
  h.key('KeyA', false);
  h.key('KeyW', true);
  run(h, 0.5);
  eq(h.G.cow.x, 6.5, 'x');
  near(h.G.cow.y, 19.5, 0.05, 'y');
});

test('the cow keeps going and takes the first open turn', () => {
  const h = playing();
  h.key('KeyA', true);
  run(h, 0.5);
  h.key('KeyW', true); // up is closed for a while, so the cow must go on
  run(h, 1);
  eq(h.G.cow.x, 6.5, 'x');
  near(h.G.cow.y, 18.4, 0.15, 'y'); // a little higher than a centre to centre path, because the cow cuts the corner
});

test('the cow turns a corner slightly early', () => {
  const h = playing();
  place(h, 6.6, 23.5, 'left');
  h.key('KeyW', true);
  h.step(1 / 60);
  eq(h.G.cow.x, 6.5, 'x');
  ok(h.G.cow.y < 23.5, 'the cow has not turned up yet');
});

test('the cow turns round at once', () => {
  const h = playing();
  h.key('ArrowRight', true);
  run(h, 0.25);
  const x1 = h.G.cow.x;
  h.key('ArrowLeft', true);
  h.step(1 / 60);
  ok(h.G.cow.x < x1, 'the cow is still moving right');
});

test('the cow wraps in the tunnel', () => {
  const h = playing();
  place(h, 1.5, 14.5, 'left');
  h.key('ArrowLeft', true);
  run(h, 0.4);
  ok(h.G.cow.x > 27, 'x is ' + h.G.cow.x);
});

test('the cow never enters a wall in a long random run', () => {
  const h = playing(11);
  const r = lcg(99);
  const names = ['KeyW', 'KeyA', 'KeyS', 'KeyD'];
  for (let i = 0; i < 3600; i++) {
    if (i % 18 === 0) h.key(names[Math.floor(r() * 4)], true);
    h.step(1 / 60);
    const c = h.G.cow;
    ok(Number.isFinite(c.x) && Number.isFinite(c.y), 'the position is not a number at frame ' + i);
    ok(h.canWalk(Math.floor(c.x), Math.floor(c.y)), 'in a wall at ' + c.x + ',' + c.y + ' frame ' + i);
    const off = c.dir.x !== 0 ? Math.abs(c.y - Math.floor(c.y) - 0.5) : Math.abs(c.x - Math.floor(c.x) - 0.5);
    ok(off < 1e-9, 'off the centre line at ' + c.x + ',' + c.y + ' frame ' + i);
  }
});

// ---- Step 3: dots, pellets, fruit and score ----
test('a dot gives 10 points', () => {
  const h = playing();
  eq(h.G.dotsLeft, 244, 'dots at the start');
  h.key('KeyA', true);
  run(h, 0.25); // through the dots in columns 12 and 11
  eq(h.G.score, 20, 'score');
  eq(h.G.dotsLeft, 242, 'dots left');
});

test('a power pellet gives 50 points and starts the fright time', () => {
  const h = playing();
  place(h, 1.5, 5.5, 'up');
  h.key('KeyW', true);
  run(h, 0.25); // two dots and then the pellet
  eq(h.G.cow.y, 3.5, 'y');
  eq(h.G.score, 70, 'score');
  ok(h.G.frightT > 0, 'the fright time has not started');
});

test('fruit appears after 70 and 170 dots and then fades', () => {
  const h = playing();
  h.eatDots(69);
  h.step(1 / 60);
  eq(h.G.fruit, null, 'fruit after 69 dots');
  h.eatDots(70);
  h.step(1 / 60);
  ok(h.G.fruit, 'no fruit after 70 dots');
  eq(h.G.fruit.x, 14, 'fruit x');
  eq(h.G.fruit.y, 17.5, 'fruit y');
  run(h, 10);
  eq(h.G.fruit, null, 'the fruit is still there after 10 seconds');
  h.eatDots(170);
  h.step(1 / 60);
  ok(h.G.fruit, 'no second fruit after 170 dots');
  eq(h.G.fruitCount, 2, 'fruit count');
  run(h, 10);
  h.eatDots(171);
  h.step(1 / 60);
  eq(h.G.fruit, null, 'a third fruit appeared');
});

test('the fruit gives 100 points on level 1', () => {
  const h = playing();
  h.eatDots(70);
  h.step(1 / 60);
  place(h, 14.5, 17.5, 'left');
  h.step(1 / 60);
  eq(h.G.fruit, null, 'the fruit is still there');
  eq(h.G.score, 100, 'score');
});

test('an extra life comes at 10,000 points', () => {
  const h = playing();
  h.G.score = 9990;
  h.key('KeyA', true);
  run(h, 0.25);
  eq(h.G.score, 10010, 'score');
  eq(h.G.lives, 4, 'lives');
});

test('the level ends when every dot is eaten', () => {
  const h = playing();
  h.eatDots(243);
  let i = -1;
  for (let k = 0; k < h.G.dots.length; k++) if (h.G.dots[k]) i = k;
  place(h, (i % 28) + 0.5, Math.floor(i / 28) + 0.5, 'left');
  h.step(1 / 60);
  eq(h.G.phase, 'clear', 'phase');
});

// ---- The report ----
const filter = process.argv[2];
let failed = 0;
for (const [good, name, msg] of results) {
  if (filter && !name.includes(filter)) continue;
  if (!good) failed++;
  console.log((good ? 'ok   ' : 'FAIL ') + name + (good ? '' : '\n       ' + msg));
}
console.log(failed ? failed + ' FAILED' : 'ALL CHECKS PASSED');
process.exit(failed ? 1 : 0);
