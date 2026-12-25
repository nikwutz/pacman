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
  appendChild(child) { child.parentElement = this; this.children.push(child); return child; }
  removeChild(child) { const i = this.children.indexOf(child); if (i >= 0) this.children.splice(i, 1); child.parentElement = null; return child; }
  replaceChild(next, old) { const i = this.children.indexOf(old); if (i >= 0) { this.children[i] = next; next.parentElement = this; old.parentElement = null; } return old; }
  replaceChildren() { for (const c of this.children) c.parentElement = null; this.children = []; }
  remove() {}
  setAttribute(k, v) { this[k] = v; }
  getAttribute(k) { return this[k]; }
  querySelector() { return null; }
  focus() { this.focused = true; }
  blur() { this.focused = false; }
  getBoundingClientRect() { return { x: 0, y: 0, width: 720, height: 900 }; }
  getContext() { // a helper canvas of the game
    if (!this.surface) this.surface = makeContext();
    return this.surface.ctx;
  }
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

function boot(saved) {
  const els = {};
  const missing = [];
  const surface = makeContext();
  const store = saved || {}; // pass a store to act like a second visit to the page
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
      open(u) { env.opened = (env.opened || 0) + 1; env.openedUrl = u; },
      location: { href: '' }
    },
    document: {
      getElementById(id) {
        if (!pageIds.has(id)) { missing.push(id); return null; }
        if (!els[id]) {
          els[id] = new FakeEl(id === 'board' ? 'canvas' : 'div', id);
          if (id === 'board') els[id].getContext = () => surface.ctx;
          const tag = new RegExp('<[a-zA-Z]+[^>]*\\bid="' + id + '"[^>]*>').exec(html); // the start tag in the page
          if (tag && /\shidden(\s|>)/.test(tag[0])) els[id].hidden = true;
          if (tag && /\schecked(\s|>)/.test(tag[0])) els[id].checked = true;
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

function fresh(saved) {
  const b = boot(saved);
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
function place(h, x, y, dir) { const c = h.G.cow; c.x = x; c.y = y; c.dir = h.DIRS[dir]; c.want = null; c.started = true; }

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

// ---- Step 4: the monkeys ----
function withMonkeys(seed = 7) {
  const h = fresh().hooks;
  h.newGame('solo', seed);
  h.startNow();
  return h;
}
function parkCow(h) { // in the ghost house, where no monkey can reach it
  const c = h.G.cow;
  c.x = 13.5; c.y = 14.5; c.dir = h.DIRS.left; c.want = null;
}
function put(h, m, x, y, dir) { m.x = x; m.y = y; m.dir = h.DIRS[dir]; m.state = 'out'; m.decided = null; m.started = true; }

test('the monkeys start in their places', () => {
  const m = withMonkeys().G.monkeys;
  eq(m.length, 4, 'monkeys');
  eq(m[0].name, 'Blinky', 'name 0');
  eq(m[0].state, 'out', 'Blinky state');
  eq(m[0].x, 14, 'Blinky x');
  eq(m[0].y, 11.5, 'Blinky y');
  eq(m[1].name, 'Pinky', 'name 1');
  eq(m[1].state, 'house', 'Pinky state');
  eq(m[1].x, 14, 'Pinky x');
  eq(m[2].name, 'Inky', 'name 2');
  eq(m[2].state, 'house', 'Inky state');
  eq(m[2].x, 12, 'Inky x');
  eq(m[3].name, 'Clyde', 'name 3');
  eq(m[3].state, 'house', 'Clyde state');
  eq(m[3].x, 16, 'Clyde x');
});

test('the monkeys leave the house one after the other', () => {
  const h = withMonkeys();
  parkCow(h);
  run(h, 1.5);
  eq(h.G.monkeys[1].state, 'out', 'Pinky after 1.5 s');
  eq(h.G.monkeys[2].state, 'house', 'Inky after 1.5 s');
  eq(h.G.monkeys[3].state, 'house', 'Clyde after 1.5 s');
  run(h, 4.5);
  eq(h.G.monkeys[2].state, 'out', 'Inky after 6 s');
  eq(h.G.monkeys[3].state, 'house', 'Clyde after 6 s');
  run(h, 4);
  eq(h.G.monkeys[3].state, 'out', 'Clyde after 10 s');
});

test('Blinky aims at the cow', () => {
  const h = withMonkeys();
  parkCow(h);
  h.G.cow.x = 6.5; h.G.cow.y = 23.5;
  h.G.modeIndex = 1; // chase
  const t = h.monkeyTarget(h.G.monkeys[0]);
  eq(t.x, 6, 'x');
  eq(t.y, 23, 'y');
});

test('Pinky aims four tiles ahead of the cow', () => {
  const h = withMonkeys();
  parkCow(h);
  h.G.cow.x = 13.5; h.G.cow.y = 23.5;
  h.G.modeIndex = 1;
  const pinky = h.G.monkeys[1];
  h.G.cow.dir = h.DIRS.left;
  let t = h.monkeyTarget(pinky);
  eq(t.x, 9, 'left x'); eq(t.y, 23, 'left y');
  h.G.cow.dir = h.DIRS.right;
  t = h.monkeyTarget(pinky);
  eq(t.x, 17, 'right x'); eq(t.y, 23, 'right y');
  h.G.cow.dir = h.DIRS.up; // the classic slip: four up and four left
  t = h.monkeyTarget(pinky);
  eq(t.x, 9, 'up x'); eq(t.y, 19, 'up y');
});

test('Inky doubles the line from Blinky to two tiles ahead of the cow', () => {
  const h = withMonkeys();
  parkCow(h);
  h.G.cow.x = 13.5; h.G.cow.y = 23.5; h.G.cow.dir = h.DIRS.left;
  h.G.modeIndex = 1;
  put(h, h.G.monkeys[0], 13.5, 11.5, 'left');
  const t = h.monkeyTarget(h.G.monkeys[2]);
  eq(t.x, 9, 'x');
  eq(t.y, 35, 'y');
});

test('Clyde runs to his corner when the cow is close', () => {
  const h = withMonkeys();
  parkCow(h);
  h.G.cow.x = 10.5; h.G.cow.y = 23.5;
  h.G.modeIndex = 1;
  const clyde = h.G.monkeys[3];
  put(h, clyde, 11.5, 23.5, 'left');
  let t = h.monkeyTarget(clyde);
  eq(t.x, 0, 'near x'); eq(t.y, 33, 'near y');
  put(h, clyde, 20.5, 5.5, 'left');
  t = h.monkeyTarget(clyde);
  eq(t.x, 10, 'far x'); eq(t.y, 23, 'far y');
});

test('the monkeys aim at their corners in scatter mode', () => {
  const h = withMonkeys();
  parkCow(h);
  const t = h.monkeyTarget(h.G.monkeys[1]);
  eq(t.x, 2, 'x'); eq(t.y, -2, 'y');
});

test('a power pellet frightens the monkeys', () => {
  const h = withMonkeys();
  parkCow(h);
  run(h, 1.5);
  h.eatPellet();
  ok(h.G.monkeys[0].fright, 'Blinky is not frightened');
  ok(h.G.monkeys[1].fright, 'Pinky is not frightened');
  ok(!h.G.monkeys[2].fright, 'Inky is frightened in the house');
  near(h.G.frightT, 7, 0.01, 'fright time');
  run(h, 7.1);
  ok(!h.G.monkeys[0].fright, 'Blinky is still frightened after 7 seconds');
  ok(!h.G.monkeys[1].fright, 'Pinky is still frightened after 7 seconds');
});

test('the cow eats a frightened monkey for 200 points', () => {
  const h = withMonkeys();
  parkCow(h);
  run(h, 1.5);
  h.eatPellet();
  const m = h.G.monkeys[0];
  place(h, 13.5, 23.5, 'left');
  put(h, m, 13.0, 23.5, 'right');
  const before = h.G.score;
  h.step(1 / 60);
  eq(h.G.score - before, 200, 'score');
  eq(m.state, 'eyes', 'state');
  ok(!m.fright, 'the monkey is still frightened');
});

test('the second monkey in one fright gives 400 points', () => {
  const h = withMonkeys();
  parkCow(h);
  run(h, 1.5);
  h.eatPellet();
  place(h, 13.5, 23.5, 'left');
  put(h, h.G.monkeys[0], 13.0, 23.5, 'right');
  h.step(1 / 60);
  put(h, h.G.monkeys[1], 13.0, 23.5, 'right');
  const before = h.G.score;
  h.step(1 / 60);
  eq(h.G.score - before, 400, 'score');
});

test('an eaten monkey goes back to the house and comes out again', () => {
  const h = withMonkeys();
  parkCow(h);
  run(h, 1.5);
  h.eatPellet();
  const m = h.G.monkeys[0];
  place(h, 13.5, 23.5, 'left');
  put(h, m, 13.0, 23.5, 'right');
  h.step(1 / 60);
  eq(m.state, 'eyes', 'state after the catch');
  parkCow(h);
  let sawHome = false;
  for (let i = 0; i < 60 * 8 && m.state !== 'out'; i++) {
    h.step(1 / 60);
    if (m.state === 'home') sawHome = true;
  }
  ok(sawHome, 'the monkey never went into the house');
  eq(m.state, 'out', 'state after 8 s');
  ok(!m.fright, 'the monkey came out frightened');
});

test('a monkey catches the cow', () => {
  const h = withMonkeys();
  parkCow(h);
  run(h, 1.5);
  const m = h.G.monkeys[0];
  place(h, 13.5, 23.5, 'left'); // the cow walks left by itself, so it is put back first
  put(h, m, 13.0, 23.5, 'right');
  m.fright = false;
  h.step(1 / 60);
  eq(h.G.phase, 'dying', 'phase');
});

test('a monkey never turns round on its own and stays in the corridors', () => {
  const h = withMonkeys(3);
  parkCow(h);
  const last = h.G.monkeys.map(m => m.dir);
  for (let i = 0; i < 60 * 90; i++) {
    h.G.events.length = 0;
    h.step(1 / 60);
    const forced = h.G.events.includes('reverse');
    h.G.monkeys.forEach((m, k) => {
      if (!(forced && m.dir.x === -last[k].x && m.dir.y === -last[k].y)) {
        ok(!(m.dir.x === -last[k].x && m.dir.y === -last[k].y), m.name + ' turned round by itself at frame ' + i);
      }
      last[k] = m.dir;
      if (m.state !== 'out') return;
      ok(h.canWalk(Math.floor(m.x), Math.floor(m.y)), m.name + ' is in a wall at ' + m.x + ',' + m.y + ' frame ' + i);
      const off = m.dir.x !== 0 ? Math.abs(m.y - Math.floor(m.y) - 0.5) : Math.abs(m.x - Math.floor(m.x) - 0.5);
      ok(off < 1e-9, m.name + ' is off the centre line at frame ' + i);
    });
  }
});

// ---- Step 5: lives, levels, game over, high score and difficulty ----
function catchCow(h) {
  place(h, 13.5, 23.5, 'left');
  const m = h.G.monkeys[0];
  put(h, m, 13.0, 23.5, 'right');
  m.fright = false;
  h.step(1 / 60);
}

test('the game waits on the title screen until a key starts it', () => {
  const h = fresh().hooks;
  eq(h.G.phase, 'title', 'phase at load');
  h.key('Space', true);
  eq(h.G.phase, 'ready', 'phase after Space');
  eq(h.G.score, 0, 'score');
  eq(h.G.lives, 3, 'lives');
});

test('a caught cow loses a life and the game goes on', () => {
  const h = withMonkeys();
  catchCow(h);
  eq(h.G.phase, 'dying', 'phase');
  run(h, 1.7);
  eq(h.G.lives, 2, 'lives');
  eq(h.G.phase, 'ready', 'phase');
  eq(h.G.cow.x, 13.5, 'cow x');
  eq(h.G.cow.y, 23.5, 'cow y');
  eq(h.G.monkeys[2].state, 'house', 'Inky state');
});

test('the third catch ends the game', () => {
  const h = withMonkeys();
  for (let i = 0; i < 3; i++) {
    catchCow(h);
    run(h, 1.7);
    if (i < 2) {
      eq(h.G.phase, 'ready', 'phase after catch ' + (i + 1));
      run(h, 2.5);
    }
  }
  eq(h.G.lives, 0, 'lives');
  eq(h.G.phase, 'over', 'phase');
});

test('a new game starts after game over', () => {
  const h = withMonkeys();
  for (let i = 0; i < 3; i++) { catchCow(h); run(h, 1.7); if (i < 2) run(h, 2.5); }
  h.addScore(500);
  h.key('Enter', true);
  eq(h.G.phase, 'ready', 'phase');
  eq(h.G.score, 0, 'score');
  eq(h.G.lives, 3, 'lives');
  eq(h.G.level, 1, 'level');
  eq(h.G.dotsLeft, 244, 'dots');
});

test('a cleared level starts the next level', () => {
  const h = withMonkeys();
  parkCow(h);
  h.eatDots(243);
  let i = -1;
  for (let k = 0; k < h.G.dots.length; k++) if (h.G.dots[k]) i = k;
  place(h, (i % 28) + 0.5, Math.floor(i / 28) + 0.5, 'left');
  h.step(1 / 60);
  eq(h.G.phase, 'clear', 'phase');
  run(h, 2.3);
  eq(h.G.level, 2, 'level');
  eq(h.G.phase, 'ready', 'phase');
  eq(h.G.dotsLeft, 244, 'dots');
  eq(h.G.cow.x, 13.5, 'cow x');
});

test('the monkeys get faster on the next level', () => {
  const h = withMonkeys();
  parkCow(h);
  h.G.level = 2;
  put(h, h.G.monkeys[0], 1.5, 5.5, 'right');
  h.G.modeIndex = 1;
  run(h, 0.1); // short, so the monkey does not reach the next tile centre
  near(h.G.monkeys[0].x, 1.5 + 7.8 * 0.1, 0.005, 'x'); // 78 per cent of 10 tiles per second
});

test('the difficulty sets the monkey speed', () => {
  for (const [name, speed] of [['easy', 6.375], ['medium', 7.5], ['hard', 8.25], ['pro', 9.375]]) {
    const h = withMonkeys();
    parkCow(h);
    h.setDifficulty(name);
    put(h, h.G.monkeys[0], 1.5, 5.5, 'right');
    h.G.modeIndex = 1;
    run(h, 0.1);
    near(h.G.monkeys[0].x, 1.5 + speed * 0.1, 0.005, name);
  }
});

test('the fright time is shorter on later levels', () => {
  const h = withMonkeys();
  parkCow(h);
  h.G.level = 5;
  h.eatPellet();
  near(h.G.frightT, 3, 0.01, 'fright time');
});

test('the high score is saved in the browser', () => {
  const b = fresh();
  const h = b.hooks;
  h.newGame('solo', 5);
  h.startNow();
  h.addScore(5000);
  eq(h.G.high, 5000, 'high score in the game');
  for (let i = 0; i < 3; i++) { catchCow(h); run(h, 1.7); if (i < 2) run(h, 2.5); }
  eq(h.G.phase, 'over', 'phase');
  ok(h.G.high >= 5000, 'the high score in the game is ' + h.G.high); // the cow walks on its own between catches and eats a few dots
  eq(b.store['vinecow.high'], String(h.G.high), 'saved value');
  eq(fresh(b.store).hooks.G.high, h.G.high, 'high score in a new visit');
});

test('P pauses and starts the game again', () => {
  const h = playing();
  h.key('KeyA', true);
  run(h, 0.2);
  const x = h.G.cow.x;
  h.key('KeyP', true);
  run(h, 0.5);
  eq(h.G.cow.x, x, 'the cow moved while paused');
  h.key('KeyP', true);
  run(h, 0.2);
  ok(h.G.cow.x < x, 'the cow did not move after the pause');
});

// ---- Step 6: the duel ----
function duel(seed) {
  const h = fresh().hooks;
  h.newGame('duel', seed);
  h.startNow();
  return h;
}
function seedWithCow(player) {
  for (let s = 1; s < 500; s++) if (duel(s).G.duel.cowPlayer === player) return s;
  throw new Error('no seed gives the cow to player ' + player);
}

test('a duel has one cow and one monkey', () => {
  const h = duel(1);
  eq(h.G.mode, 'duel', 'mode');
  eq(h.G.monkeys.length, 1, 'monkeys');
  eq(h.G.monkeys[0].human, true, 'the monkey is played by a person');
  eq(h.G.duel.cowPlayer + h.G.duel.monkeyPlayer, 3, 'the two players');
});

test('the roles are random', () => {
  let p1 = 0;
  for (let s = 1; s <= 200; s++) if (duel(s).G.duel.cowPlayer === 1) p1++;
  ok(p1 > 80 && p1 < 120, 'player 1 is the cow ' + p1 + ' times in 200 games');
});

test('each player steers its own character', () => {
  for (const cowPlayer of [1, 2]) {
    const h = duel(seedWithCow(cowPlayer));
    h.key('KeyA', true); // player 1 wants left
    h.step(1 / 60);
    h.key('ArrowRight', true); // player 2 wants right
    h.step(1 / 60);
    eq(h.G.cow.dir, cowPlayer === 1 ? h.DIRS.left : h.DIRS.right, 'cow direction, cow player ' + cowPlayer);
    eq(h.G.monkeys[0].dir, cowPlayer === 1 ? h.DIRS.right : h.DIRS.left, 'monkey direction, cow player ' + cowPlayer);
  }
});

test('the monkey of a duel can turn round at once', () => {
  const h = duel(1);
  parkCow(h);
  const m = h.G.monkeys[0];
  put(h, m, 5.5, 5.5, 'right');
  m.want = h.DIRS.right;
  run(h, 0.2);
  const x = m.x;
  m.want = h.DIRS.left;
  h.step(1 / 60);
  eq(m.dir, h.DIRS.left, 'direction');
  ok(m.x < x, 'the monkey is still moving right');
});

test('the monkey of a duel cannot enter the ghost house', () => {
  const h = duel(1);
  parkCow(h);
  const m = h.G.monkeys[0];
  put(h, m, 12.5, 11.5, 'down');
  m.want = h.DIRS.down;
  run(h, 0.5);
  eq(m.y, 11.5, 'y');
  eq(m.x, 12.5, 'x');
});

test('the monkey of a duel moves at the set speed', () => {
  const h = duel(1);
  parkCow(h);
  const m = h.G.monkeys[0];
  put(h, m, 1.5, 5.5, 'right');
  m.want = h.DIRS.right;
  run(h, 0.1);
  near(m.x, 1.5 + 8.48 * 0.1, 0.005, 'x'); // 8 tiles per second times 1.06 on Medium
});

test('the cow wins the duel when it eats every dot', () => {
  const h = duel(1);
  parkCow(h);
  h.eatDots(243);
  let i = -1;
  for (let k = 0; k < h.G.dots.length; k++) if (h.G.dots[k]) i = k;
  place(h, (i % 28) + 0.5, Math.floor(i / 28) + 0.5, 'left');
  h.step(1 / 60);
  eq(h.G.phase, 'duelover', 'phase');
  eq(h.G.duel.winner, h.G.duel.cowPlayer, 'winner');
  run(h, 3);
  eq(h.G.phase, 'duelover', 'phase after 3 seconds');
  eq(h.G.level, 1, 'level');
});

test('the monkey wins the duel after three catches', () => {
  const h = duel(1);
  for (let i = 0; i < 3; i++) { catchCow(h); run(h, 1.7); if (i < 2) run(h, 2.5); }
  eq(h.G.phase, 'duelover', 'phase');
  eq(h.G.duel.winner, h.G.duel.monkeyPlayer, 'winner');
  eq(h.G.duel.catches, 3, 'catches');
});

test('a rematch starts a new duel', () => {
  const h = duel(1);
  for (let i = 0; i < 3; i++) { catchCow(h); run(h, 1.7); if (i < 2) run(h, 2.5); }
  h.key('Space', true);
  eq(h.G.phase, 'ready', 'phase');
  eq(h.G.mode, 'duel', 'mode');
  eq(h.G.lives, 3, 'lives');
  eq(h.G.dotsLeft, 244, 'dots');
  ok(h.G.duel.cowPlayer === 1 || h.G.duel.cowPlayer === 2, 'cow player');
  eq(h.G.duel.winner, null, 'winner');
});

test('the cow of a duel can eat a frightened monkey', () => {
  const h = duel(1);
  parkCow(h);
  h.eatPellet();
  const m = h.G.monkeys[0];
  ok(m.fright, 'the monkey is not frightened');
  place(h, 13.5, 23.5, 'left');
  put(h, m, 13.0, 23.5, 'right');
  const before = h.G.score;
  h.step(1 / 60);
  eq(h.G.score - before, 200, 'score');
  eq(m.state, 'eyes', 'state');
  parkCow(h);
  run(h, 5);
  eq(m.state, 'out', 'the monkey is not back in the maze');
});

// ---- The cow waits for the first key ----
test('the cow waits for the first key', () => {
  const h = playing();
  run(h, 1);
  eq(h.G.cow.x, 13.5, 'x without a key');
  eq(h.G.cow.y, 23.5, 'y without a key');
  h.key('KeyA', true);
  run(h, 0.5);
  near(h.G.cow.x, 9.5, 0.05, 'x after the key');
});

test('a key during the ready time starts the cow', () => {
  const h = fresh().hooks;
  h.newGame('solo', 7);
  h.key('KeyD', true);
  run(h, 3); // 2.4 seconds of ready time and 0.6 seconds of play
  near(h.G.cow.x, 13.5 + 8 * 0.6, 0.1, 'x');
});

test('both players of a duel wait for their first key', () => {
  const h = duel(seedWithCow(1));
  run(h, 1);
  eq(h.G.cow.x, 13.5, 'cow x');
  eq(h.G.monkeys[0].x, 14, 'monkey x');
  h.key('KeyA', true);
  h.key('ArrowRight', true);
  run(h, 0.5);
  ok(h.G.cow.x < 13.5, 'the cow did not move');
  ok(h.G.monkeys[0].x > 14, 'the monkey did not move');
});

// ---- Step 8: the panel and Spotify ----
test('the link reader takes playlists, albums and tracks', () => {
  const h = fresh().hooks;
  const good = [
    ['https://open.spotify.com/playlist/37i9dQZF1DX8Uebhn9wzrS?si=abc123', 'playlist', '37i9dQZF1DX8Uebhn9wzrS'],
    ['https://open.spotify.com/album/1DFixLWuPkv3JT3gV5m3oV', 'album', '1DFixLWuPkv3JT3gV5m3oV'],
    ['https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT', 'track', '4cOdK2wGLETKBW3PvgPWqT'],
    ['  https://open.spotify.com/intl-de/playlist/37i9dQZF1DX8Uebhn9wzrS  ', 'playlist', '37i9dQZF1DX8Uebhn9wzrS'],
    ['spotify:track:4cOdK2wGLETKBW3PvgPWqT', 'track', '4cOdK2wGLETKBW3PvgPWqT'],
    ['https://open.spotify.com/user/nikwutz/playlist/37i9dQZF1DX8Uebhn9wzrS', 'playlist', '37i9dQZF1DX8Uebhn9wzrS']
  ];
  for (const [link, kind, id] of good) {
    const got = h.parseSpotifyLink(link);
    ok(got, 'no result for ' + link);
    eq(got.kind, kind, 'kind of ' + link);
    eq(got.id, id, 'id of ' + link);
  }
  const bad = ['https://open.spotify.com/artist/3TVXtAsR1Inumwj472S9r4', 'https://open.spotify.com/playlist/short', 'https://open.spotify.com/playlist/', 'https://example.com/playlist/37i9dQZF1DX8Uebhn9wzrS', 'hello', ''];
  for (const link of bad) eq(h.parseSpotifyLink(link), null, 'accepted ' + link);
});

test('the soundtrack list is Mario Kart World music', () => {
  const list = fresh().hooks.SOUNDTRACKS;
  ok(Array.isArray(list) && list.length >= 2, 'the list has too few soundtracks');
  const eightDeluxe = ['3fnoSdQOmGGsXXe8FfTPwl', '2nVphQJb0Eo1ujpdzdF7Db', '1gfNtJJEsULZb4DQwnElf7'];
  const ids = new Set();
  for (const s of list) {
    ok(/^Mario Kart World/.test(s.name), 'the name is not Mario Kart World: ' + s.name);
    ok(s.kind === 'playlist' || s.kind === 'album', 'the kind of ' + s.name);
    ok(/^[A-Za-z0-9]{22}$/.test(s.id), 'the id of ' + s.name + ': ' + s.id);
    ok(!eightDeluxe.includes(s.id), 'the list has a Mario Kart 8 Deluxe soundtrack: ' + s.id);
    ok(!ids.has(s.id), 'the list has ' + s.id + ' two times');
    ids.add(s.id);
  }
  eq(list[0].id, '6MgZ8RoolOF4duymsA3Lq1', 'the first soundtrack');
});

test('the Mario Kart switch plays Mario Kart World and removes the player', () => {
  const b = fresh();
  const sw = b.env.document.getElementById('marioKart');
  const box = b.env.document.getElementById('spotifyBox');
  const player = b.env.document.getElementById('spotifyPlayer');
  const pick = b.env.document.getElementById('spotifyPick');
  eq(box.hidden, true, 'the box is shown before the switch is on');
  eq(player.children.length, 0, 'a player before the switch is on');
  sw.checked = true;
  sw.fire('change');
  eq(box.hidden, false, 'the box is hidden after the switch is on');
  eq(player.children.length, 1, 'players in the box');
  eq(player.children[0].tagName, 'IFRAME', 'the player is a frame');
  ok(player.children[0].src.startsWith('https://open.spotify.com/embed/playlist/6MgZ8RoolOF4duymsA3Lq1'), 'the frame does not show Mario Kart World: ' + player.children[0].src);
  eq(b.env.document.getElementById('spotifyLink').value, 'https://open.spotify.com/playlist/6MgZ8RoolOF4duymsA3Lq1', 'the link box');
  eq(pick.value, '0', 'the soundtrack list');
  eq(pick.children.length, b.hooks.SOUNDTRACKS.length + 1, 'the entries of the soundtrack list');
  eq(pick.children[0].textContent, 'Your own link', 'the first entry of the list');
  eq(b.env.document.body.children.length, 1, 'the player script was not asked for');
  ok(/iframe-api/.test(b.env.document.body.children[0].src), 'the script is not the Spotify player script');
  sw.checked = false;
  sw.fire('change');
  eq(box.hidden, true, 'the box is shown after the switch is off');
  eq(player.children.length, 0, 'the player is still there after the switch is off');
});

test('a link saved in the old way is not used', () => {
  const old = ['https://open.spotify.com/playlist/3fnoSdQOmGGsXXe8FfTPwl', 'https://open.spotify.com/playlist/37i9dQZF1DX8Uebhn9wzrS', '{"v":1,"link":"https://open.spotify.com/playlist/3fnoSdQOmGGsXXe8FfTPwl"}', 'not json'];
  for (const saved of old) {
    const b = fresh({ 'vinecow.spotify': saved });
    const sw = b.env.document.getElementById('marioKart');
    sw.checked = true;
    sw.fire('change');
    const player = b.env.document.getElementById('spotifyPlayer');
    eq(player.children.length, 1, 'players for ' + saved);
    ok(player.children[0].src.startsWith('https://open.spotify.com/embed/playlist/6MgZ8RoolOF4duymsA3Lq1'), 'the old link was used: ' + saved);
  }
});

test('the soundtrack list changes the music and is kept for the next visit', () => {
  const b = fresh();
  const sw = b.env.document.getElementById('marioKart');
  const pick = b.env.document.getElementById('spotifyPick');
  const player = b.env.document.getElementById('spotifyPlayer');
  const input = b.env.document.getElementById('spotifyLink');
  sw.checked = true;
  sw.fire('change');
  pick.value = '1';
  pick.fire('change');
  eq(pick.focused, false, 'the list still has the keys');
  eq(player.children.length, 1, 'players after the list');
  ok(player.children[0].src.startsWith('https://open.spotify.com/embed/album/6ow6o79McNABQlaZnIRNUD'), 'the frame does not show the second soundtrack: ' + player.children[0].src);
  eq(input.value, 'https://open.spotify.com/album/6ow6o79McNABQlaZnIRNUD', 'the link box');
  eq(pick.value, '1', 'the list after the change');
  const b2 = fresh(b.store); // the next visit
  const sw2 = b2.env.document.getElementById('marioKart');
  sw2.checked = true;
  sw2.fire('change');
  const player2 = b2.env.document.getElementById('spotifyPlayer');
  ok(player2.children[0].src.startsWith('https://open.spotify.com/embed/album/6ow6o79McNABQlaZnIRNUD'), 'the next visit does not show the chosen soundtrack');
  eq(b2.env.document.getElementById('spotifyPick').value, '1', 'the list in the next visit');
  // the entry for a link that is not in the list
  const own = b2.env.document.getElementById('spotifyPick');
  own.value = '';
  own.fire('change');
  ok(/Paste a Spotify link/.test(b2.env.document.getElementById('spotifyNote').textContent), 'the note for your own link');
  eq(b2.env.document.getElementById('spotifyLink').focused, true, 'the link box does not have the keys');
  eq(player2.children.length, 1, 'the music stopped when your own link was chosen');
});

test('a pasted link is loaded and kept for the next visit', () => {
  const b = fresh();
  const sw = b.env.document.getElementById('marioKart');
  const input = b.env.document.getElementById('spotifyLink');
  const load = b.env.document.getElementById('spotifyLoad');
  const player = b.env.document.getElementById('spotifyPlayer');
  const note = b.env.document.getElementById('spotifyNote');
  const pick = b.env.document.getElementById('spotifyPick');
  sw.checked = true;
  sw.fire('change');
  input.value = 'not a link';
  load.fire('click');
  eq(player.children.length, 0, 'a player for a wrong link');
  ok(/not a Spotify link/.test(note.textContent), 'the note for a wrong link: ' + note.textContent);
  eq(pick.value, '', 'the list after a wrong link');
  input.value = 'https://open.spotify.com/album/1DFixLWuPkv3JT3gV5m3oV';
  input.fire('keydown', { key: 'Enter' }); // the Enter key loads the link
  eq(player.children.length, 1, 'players after Enter');
  ok(player.children[0].src.startsWith('https://open.spotify.com/embed/album/1DFixLWuPkv3JT3gV5m3oV'), 'the frame shows the album');
  eq(pick.value, '', 'the list after a link that is not in the list');
  eq(JSON.parse(b.store['vinecow.spotify']).link, 'https://open.spotify.com/album/1DFixLWuPkv3JT3gV5m3oV', 'the saved link');
  eq(JSON.parse(b.store['vinecow.spotify']).v, 2, 'the way of the saved link');
  const b2 = fresh(b.store); // the next visit
  const sw2 = b2.env.document.getElementById('marioKart');
  sw2.checked = true;
  sw2.fire('change');
  const player2 = b2.env.document.getElementById('spotifyPlayer');
  eq(player2.children.length, 1, 'the player in a new visit');
  ok(player2.children[0].src.startsWith('https://open.spotify.com/embed/album/1DFixLWuPkv3JT3gV5m3oV'), 'the new visit does not show the pasted link');
  // a link that is not in the list shows the entry for your own link
  const b3 = fresh();
  const sw3 = b3.env.document.getElementById('marioKart');
  sw3.checked = true;
  sw3.fire('change');
  const input3 = b3.env.document.getElementById('spotifyLink');
  input3.value = 'https://open.spotify.com/playlist/1VUKW9mnY34AL9VsqS4oAb';
  b3.env.document.getElementById('spotifyLoad').fire('click');
  eq(b3.env.document.getElementById('spotifyPick').value, '', 'the list shows an entry for a link that is not in the list');
  // a link that is in the list shows its entry
  input3.value = 'spotify:album:0TYi3GkoDHA2HiSjnHhmeZ';
  b3.env.document.getElementById('spotifyLoad').fire('click');
  eq(b3.env.document.getElementById('spotifyPick').value, '4', 'the list does not show the entry of a pasted soundtrack');
});

test('the official Spotify player starts the music by itself', () => {
  const b = fresh();
  const sw = b.env.document.getElementById('marioKart');
  const player = b.env.document.getElementById('spotifyPlayer');
  const pick = b.env.document.getElementById('spotifyPick');
  sw.checked = true;
  sw.fire('change'); // the script has not loaded yet, so the game shows its own frame
  eq(player.children.length, 1, 'players before the script has loaded');
  eq(player.children[0].tagName, 'IFRAME', 'the player before the script has loaded');
  const made = [];
  b.env.window.onSpotifyIframeApiReady({ // the player script has loaded
    createController(target, options, handlers) {
      const el = b.env.document.createElement('iframe');
      el.options = options;
      el.handlers = handlers;
      el.played = 0;
      el.play = () => { el.played++; };
      el.destroy = () => { el.gone = true; target.parentElement.removeChild(el); };
      target.parentElement.replaceChild(el, target);
      made.push(el);
      handlers.onCreateCallback(el);
    }
  });
  b.env.document.getElementById('spotifyLink').value = 'spotify:track:4cOdK2wGLETKBW3PvgPWqT';
  b.env.document.getElementById('spotifyLoad').fire('click');
  eq(made.length, 1, 'players made by the script');
  eq(player.children.length, 1, 'players in the box');
  eq(player.children[0], made[0], 'the player of the script is not in the box');
  eq(made[0].options.uri, 'spotify:track:4cOdK2wGLETKBW3PvgPWqT', 'the player uri');
  eq(made[0].options.height, 152, 'the height of a track');
  eq(made[0].played, 0, 'the music started before the player was ready');
  made[0].handlers.events.onReady();
  eq(made[0].played, 1, 'the music did not start when the player was ready');
  // another soundtrack: the old player is destroyed, and its late events do nothing
  pick.value = '0';
  pick.fire('change');
  eq(made.length, 2, 'players after the list');
  ok(made[0].gone, 'the old player was not destroyed');
  eq(player.children.length, 1, 'players in the box after the list');
  eq(made[1].options.uri, 'spotify:playlist:6MgZ8RoolOF4duymsA3Lq1', 'the uri of Mario Kart World');
  eq(made[1].options.height, 352, 'the height of a playlist');
  made[0].handlers.events.onReady();
  eq(made[0].played, 1, 'the old player started the music again');
  made[1].handlers.events.onReady();
  eq(made[1].played, 1, 'the new player did not start the music');
  sw.checked = false;
  sw.fire('change');
  eq(player.children.length, 0, 'the player is still in the box');
  ok(made[1].gone, 'the player was not destroyed');
});

test('the Find button opens a Spotify search for Mario Kart World', () => {
  const b = fresh();
  b.env.document.getElementById('spotifyFind').fire('click');
  eq(b.env.opened, 1, 'windows opened');
  ok(/search\/mario%20kart%20world/.test(b.env.openedUrl || ''), 'the search address: ' + b.env.openedUrl);
});

test('typing in the link box does not steer the cow', () => {
  const b = fresh();
  const h = b.hooks;
  h.newGame('solo', 5);
  h.startNow();
  const typing = { code: 'KeyA', target: { tagName: 'INPUT' }, preventDefault() { this.stopped = true; } };
  b.winListeners.keydown[0](typing);
  eq(h.G.cow.want, null, 'the cow got a direction while the player was typing');
  ok(!typing.stopped, 'the key was taken from the link box');
  const playing = { code: 'KeyA', target: { tagName: 'BODY' }, preventDefault() { this.stopped = true; } };
  b.winListeners.keydown[0](playing);
  eq(h.G.cow.want, h.DIRS.left, 'the cow did not get the direction');
  ok(playing.stopped, 'the key was not taken by the game');
});

// ---- Step 9: sound effects ----
test('the sound effects play only when the sound switch is on', () => {
  const b = fresh();
  const h = b.hooks;
  const sound = b.env.document.getElementById('sound');
  eq(sound.checked, true, 'the sound switch is on at the start');
  const asleep = FakeAudioContext.made;
  h.newGame('solo', 5);
  h.startNow();
  h.G.monkeys = [];
  b.winListeners.keydown[0]({ code: 'KeyA', target: { tagName: 'BODY' }, preventDefault() {} });
  eq(FakeAudioContext.made, asleep + 1, 'the sound is not awake after a key');
  h.handleEvents(); // the start sound
  ok(FakeAudioContext.oscillators >= 4, 'no start sound');
  const before = FakeAudioContext.oscillators;
  run(h, 0.5);
  h.handleEvents();
  ok(FakeAudioContext.oscillators > before, 'no sound for the dots');
  sound.checked = false;
  const quiet = FakeAudioContext.oscillators;
  h.key('KeyD', true);
  run(h, 0.5);
  h.handleEvents();
  eq(FakeAudioContext.oscillators, quiet, 'a sound played with the switch off');
});

// ---- Step 10: the screens ----
test('the title screen shows the name and the keys', () => {
  const h = fresh().hooks;
  h.draw();
  ok(h.texts.includes('VINE COW'), 'no title');
  ok(h.texts.includes('AND THE RED MONKEYS'), 'no second line');
  ok(h.texts.includes('PRESS SPACE'), 'no start prompt');
  ok(h.texts.includes('ARROWS OR W A S D TO MOVE'), 'no key help');
});

test('the ready screen names the roles of a duel', () => {
  const h = fresh().hooks;
  h.newGame('duel', 3);
  h.draw();
  const cowIsP1 = h.G.duel.cowPlayer === 1;
  ok(h.texts.includes('PLAYER 1 IS THE ' + (cowIsP1 ? 'COW' : 'MONKEY')), 'no role for player 1: ' + h.texts.join('|'));
  ok(h.texts.includes('PLAYER 2 IS THE ' + (cowIsP1 ? 'MONKEY' : 'COW')), 'no role for player 2');
  ok(h.texts.includes('READY!'), 'no READY');
});

test('the pause screen shows PAUSED', () => {
  const h = playing();
  h.key('KeyP', true);
  h.draw();
  ok(h.texts.includes('PAUSED'), 'no PAUSED');
});

test('the game over screen shows GAME OVER', () => {
  const h = withMonkeys();
  for (let i = 0; i < 3; i++) { catchCow(h); run(h, 1.7); if (i < 2) run(h, 2.5); }
  h.draw();
  ok(h.texts.includes('GAME OVER'), 'no GAME OVER');
});

test('the duel over screen names the winner', () => {
  const h = duel(1);
  for (let i = 0; i < 3; i++) { catchCow(h); run(h, 1.7); if (i < 2) run(h, 2.5); }
  h.draw();
  ok(h.texts.includes('PLAYER ' + h.G.duel.winner + ' WINS!'), 'no winner: ' + h.texts.join('|'));
});

// ---- Step 11: long games ----
function checkFrame(h, label) {
  const G = h.G;
  ok(Number.isFinite(G.cow.x) && Number.isFinite(G.cow.y), label + ': the cow position is not a number');
  ok(h.canWalk(Math.floor(G.cow.x), Math.floor(G.cow.y)), label + ': the cow is in a wall at ' + G.cow.x + ',' + G.cow.y);
  ok(G.score >= 0 && G.dotsLeft >= 0 && G.dotsLeft <= 244, label + ': a count is wrong');
  let dots = 0;
  for (let i = 0; i < G.dots.length; i++) if (G.dots[i]) dots++;
  eq(dots, G.dotsLeft, label + ': the dots on the board do not match the count');
  for (const m of G.monkeys) {
    ok(Number.isFinite(m.x) && Number.isFinite(m.y), label + ': the position of ' + m.name + ' is not a number');
    if (m.state === 'out') ok(h.canWalk(Math.floor(m.x), Math.floor(m.y)), label + ': ' + m.name + ' is in a wall at ' + m.x + ',' + m.y);
    ok(['house', 'leaving', 'out', 'eyes', 'eyesIn', 'home'].includes(m.state), label + ': ' + m.name + ' has the state ' + m.state);
  }
}

// Plays one game with the keys that pickKey returns, and checks after every frame that nothing is stuck.
function playGame(h, pickKey, maxFrames, label) {
  let frames = 0, lastPhase = '', phaseFrames = 0, snap = null, snapFrame = 0;
  while (h.G.phase !== 'over' && frames < maxFrames) {
    const k = pickKey(h, frames);
    if (k) h.key(k, true);
    h.step(1 / 60);
    frames++;
    if (frames % 30 === 0) checkFrame(h, label + ' frame ' + frames);
    if (h.G.phase === lastPhase) phaseFrames++; else { lastPhase = h.G.phase; phaseFrames = 0; }
    if (lastPhase !== 'play' && lastPhase !== 'over') ok(phaseFrames < 60 * 6, label + ': the game is stuck in ' + lastPhase);
    if (lastPhase === 'play' && frames - snapFrame >= 180) { // every 3 seconds of play something must have moved
      const monkeys = h.G.monkeys.map(m => m.x + ',' + m.y).join(' ');
      const cow = h.G.cow.x + ',' + h.G.cow.y;
      if (snap) {
        ok(snap.monkeys !== monkeys, label + ': no monkey moved for 3 seconds at frame ' + frames);
        ok(!h.G.cow.started || h.G.cow.blocked || snap.cow !== cow, label + ': the cow did not move for 3 seconds at frame ' + frames);
      }
      snap = { monkeys, cow };
      snapFrame = frames;
    }
  }
  return frames;
}

test('a long random game ends without a stuck state', () => {
  for (const seed of [1, 2, 3]) {
    const h = fresh().hooks;
    h.newGame('solo', seed);
    const r = lcg(seed * 77);
    const names = ['KeyW', 'KeyA', 'KeyS', 'KeyD'];
    playGame(h, (g, frames) => (frames % 20 === 0 ? names[Math.floor(r() * 4)] : null), 60 * 60 * 20, 'seed ' + seed);
    eq(h.G.phase, 'over', 'seed ' + seed + ': the game did not end in 20 minutes');
  }
});

// A cow that goes for the nearest dot and keeps away from the monkeys
function botKey(h) {
  const G = h.G, cow = G.cow;
  const cx = Math.floor(cow.x), cy = Math.floor(cow.y);
  const danger = new Set();
  const monkeys = G.monkeys.filter(m => m.state === 'out' && !m.fright);
  for (const m of monkeys) {
    const mx = Math.floor(m.x), my = Math.floor(m.y);
    for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) {
      if (Math.abs(dx) + Math.abs(dy) <= 2) danger.add((mx + dx) + ',' + (my + dy));
    }
  }
  const STEPS = [[0, -1, 'KeyW'], [-1, 0, 'KeyA'], [0, 1, 'KeyS'], [1, 0, 'KeyD']];
  const from = new Map();
  const queue = [[cx, cy]];
  from.set(cx + ',' + cy, null);
  let goal = null;
  for (let i = 0; i < queue.length && !goal; i++) {
    const [x, y] = queue[i];
    for (const [dx, dy, name] of STEPS) {
      const nx = x + dx, ny = y + dy, key = nx + ',' + ny;
      if (from.has(key) || !h.canWalk(nx, ny) || danger.has(key)) continue;
      from.set(key, { x, y, name });
      if (G.dots[ny * 28 + nx]) { goal = key; break; }
      queue.push([nx, ny]);
    }
  }
  if (goal) {
    let k = goal, step = null;
    while (from.get(k)) { step = from.get(k); k = step.x + ',' + step.y; }
    return step.name;
  }
  let best = null, bestD = -1; // no safe dot: go away from the monkeys
  for (const [dx, dy, name] of STEPS) {
    const nx = cx + dx, ny = cy + dy;
    if (!h.canWalk(nx, ny)) continue;
    let d = Infinity;
    for (const m of monkeys) d = Math.min(d, Math.hypot(m.x - nx - 0.5, m.y - ny - 0.5));
    if (danger.has(nx + ',' + ny)) d -= 10;
    if (d > bestD) { bestD = d; best = name; }
  }
  return best;
}

test('a careful cow clears levels and the game stays sound', () => {
  let cleared = 0;
  for (const seed of [5, 6, 7]) {
    const h = fresh().hooks;
    h.newGame('solo', seed);
    playGame(h, (g, frames) => (frames % 6 === 0 && g.G.phase === 'play' ? botKey(g) : null), 60 * 60 * 10, 'seed ' + seed);
    if (h.G.level > 1) cleared++;
  }
  ok(cleared >= 2, 'the careful cow cleared a level in only ' + cleared + ' of 3 games');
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
