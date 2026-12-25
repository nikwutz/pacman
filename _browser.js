// Plays pacman.html in headless Google Chrome and saves pictures of it.
// Usage: node _browser.js [name ...] [--out=dir] [--file=path] [--url=address] [--scale=3] [--dsf=2] [--page]
//        [--keys] [--perf] [--sound] [--spotify] [--eval=file.js]
// The game clock is under the control of the tool, so every picture is the same on every run.
// --keys sends real keys, --perf measures the cost of a frame, --sound tests the sound effects,
// --spotify tests the music panel, --dsf=2 uses the real pixel ratio of the screen instead of an emulated one.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const argv = process.argv.slice(2);
const flag = name => { const f = argv.find(a => a.startsWith('--' + name + '=')); return f ? f.slice(name.length + 3) : null; };
const has = name => argv.includes('--' + name);
const wanted = argv.filter(a => !a.startsWith('--'));
const outDir = flag('out') || path.join(__dirname, 'chrome');
const file = flag('file') || path.join(__dirname, 'pacman.html');
const SCALE = Number(flag('scale') || 3); // the pixel ratio of the pictures
// --dsf=2 uses the real pixel ratio of the screen instead of an emulated one. An emulated pixel ratio makes the page in the Spotify frame too narrow, so the music test uses the real one.
const REAL_DSF = flag('dsf') || (has('spotify') && !flag('scale') ? '2' : null);
const url = flag('url') || 'file://' + file.split(path.sep).map(encodeURIComponent).join('/');

// ---- The page is loaded with its own frame clock, so the tool can step it ----
const PRELUDE = `(() => {
  const real = window.requestAnimationFrame.bind(window);
  let queue = [], clock = 0, frozen = true;
  window.requestAnimationFrame = cb => { if (frozen) { queue.push(cb); return queue.length; } return real(cb); };
  window.__clock = {
    real,
    tick(dt) { clock += dt * 1000; const cbs = queue; queue = []; for (const cb of cbs) cb(clock); return cbs.length; },
    release() { frozen = false; const cbs = queue; queue = []; for (const cb of cbs) real(cb); }
  };
  window.__tones = 0; // counts the tones the game plays
  const AC = window.AudioContext;
  if (AC) {
    const make = AC.prototype.createOscillator;
    AC.prototype.createOscillator = function () { window.__tones++; return make.call(this); };
  }
  let spotifyHandler = null; // keeps the Spotify player script of the game, so the tool can see it
  Object.defineProperty(window, 'onSpotifyIframeApiReady', {
    configurable: true,
    get() { return spotifyHandler; },
    set(fn) { spotifyHandler = api => { window.__spotifyApi = api; fn(api); }; }
  });
})();`;

const HELPERS = `(() => {
  const hooks = window.__hooks;
  window.__g = {
    hooks,
    run(seconds) { const n = Math.round(seconds * 60); for (let i = 0; i < n; i++) hooks.step(1 / 60); },
    frames(n) { for (let i = 0; i < (n || 1); i++) window.__clock.tick(1 / 60); },
    put(m, x, y, dir) { m.x = x; m.y = y; m.dir = hooks.DIRS[dir]; m.state = 'out'; m.decided = null; m.started = true; },
    place(x, y, dir) { const c = hooks.G.cow; c.x = x; c.y = y; c.dir = hooks.DIRS[dir]; c.want = null; c.started = true; },
    catchCow() {
      this.place(13.5, 23.5, 'left');
      const m = hooks.G.monkeys[0];
      this.put(m, 13.0, 23.5, 'right');
      m.fright = false;
      hooks.step(1 / 60);
    }
  };
})();`;

// ---- The pictures. Each one sets the game up. crop is the part of the canvas to save, in canvas units. ----
const PICTURES = {
  title: { make: () => {} },
  ready: { make: g => { g.hooks.newGame('solo', 5); g.run(0.8); } },
  play: { make: g => { g.hooks.newGame('solo', 5); g.hooks.startNow(); g.hooks.key('KeyA', true); g.run(2.2); }, crop: [0, 420, 720, 480] },
  play2: { make: g => { g.hooks.newGame('solo', 5); g.hooks.startNow(); g.hooks.key('KeyW', true); g.run(1.0); g.hooks.key('KeyD', true); g.run(2.6); } },
  house: { make: g => { g.hooks.newGame('solo', 5); g.hooks.startNow(); g.hooks.key('KeyW', true); g.run(1.0); g.hooks.key('KeyD', true); g.run(2.6); }, crop: [190, 330, 340, 170] },
  cow: { make: g => { g.hooks.newGame('solo', 5); g.hooks.startNow(); g.hooks.key('KeyA', true); g.run(1.2); }, crop: [160, 600, 280, 110] },
  fright: {
    make: g => { g.hooks.newGame('solo', 5); g.hooks.startNow(); g.hooks.key('KeyW', true); g.run(1.2); g.hooks.eatPellet(); g.run(0.5); },
    crop: [0, 300, 720, 300]
  },
  eyes: {
    make: g => {
      g.hooks.newGame('solo', 5); g.hooks.startNow(); g.run(1.0); g.hooks.eatPellet();
      g.place(13.5, 23.5, 'left'); g.put(g.hooks.G.monkeys[0], 13.0, 23.5, 'right'); g.run(0.3);
    },
    crop: [180, 600, 360, 130]
  },
  dying: { make: g => { g.hooks.newGame('solo', 5); g.hooks.startNow(); g.run(1.0); g.catchCow(); g.run(0.6); }, crop: [180, 600, 360, 130] },
  clear: {
    make: g => {
      const h = g.hooks;
      h.newGame('solo', 5); h.startNow();
      g.place(13.5, 14.5, 'left');
      h.eatDots(243);
      let i = -1;
      for (let k = 0; k < h.G.dots.length; k++) if (h.G.dots[k]) i = k;
      g.place((i % 28) + 0.5, Math.floor(i / 28) + 0.5, 'left');
      h.step(1 / 60);
      g.run(0.3);
    }
  },
  over: { make: g => { g.hooks.newGame('solo', 5); g.hooks.startNow(); for (let i = 0; i < 3; i++) { g.catchCow(); g.run(1.7); if (i < 2) g.run(2.5); } g.run(0.5); } },
  paused: { make: g => { g.hooks.newGame('solo', 5); g.hooks.startNow(); g.hooks.key('KeyA', true); g.run(1.0); g.hooks.key('KeyP', true); g.run(0.2); } },
  duelready: { make: g => { g.hooks.newGame('duel', 3); g.run(0.8); } },
  duelplay: { make: g => { g.hooks.newGame('duel', 3); g.hooks.startNow(); g.hooks.key('KeyA', true); g.hooks.key('ArrowLeft', true); g.run(1.6); } },
  duelover: { make: g => { g.hooks.newGame('duel', 3); g.hooks.startNow(); for (let i = 0; i < 3; i++) { g.catchCow(); g.run(1.7); if (i < 2) g.run(2.5); } g.run(0.5); } },
  cast: { make: g => { g.hooks.newGame('solo', 5); g.hooks.startNow(); g.run(0.1); }, sheet: true },
  castcow: { make: g => { g.hooks.newGame('solo', 5); g.hooks.startNow(); g.run(0.1); }, sheet: true, crop: [480, 0, 220, 180] },
  castmonkeys: { make: g => { g.hooks.newGame('solo', 5); g.hooks.startNow(); g.run(0.1); }, sheet: true, crop: [10, 165, 360, 210] },
  caststates: { make: g => { g.hooks.newGame('solo', 5); g.hooks.startNow(); g.run(0.1); }, sheet: true, crop: [0, 470, 720, 150] }
};

// The icon of the app: the cow on a dark blue tile. It returns the picture as a data address.
const ICON = `(() => {
  const h = window.__hooks;
  const board = document.getElementById('board');
  const c = board.getContext('2d');
  const dpr = c.getTransform().a;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, h.W, h.H);
  const r = 112, x = 16, y = 16, s = 688;
  const tile = () => { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + s, y, x + s, y + s, r); c.arcTo(x + s, y + s, x, y + s, r); c.arcTo(x, y + s, x, y, r); c.arcTo(x, y, x + s, y, r); c.closePath(); };
  const g = c.createLinearGradient(0, y, 0, y + s);
  g.addColorStop(0, '#16205a');
  g.addColorStop(1, '#070a1c');
  c.fillStyle = g;
  tile();
  c.fill();
  c.lineJoin = 'round';
  c.strokeStyle = '#3b6cff';
  c.lineWidth = 12;
  c.shadowColor = 'rgba(59,108,255,0.7)';
  c.shadowBlur = 8 * dpr;
  tile();
  c.stroke();
  c.shadowBlur = 0;
  c.shadowColor = 'rgba(0,0,0,0)';
  c.strokeStyle = '#c3d4ff';
  c.lineWidth = 4;
  tile();
  c.stroke();
  h.drawCow(360, 372, 520, h.DIRS.left, 0.3, 0);
  const tmp = document.createElement('canvas');
  tmp.width = tmp.height = 1024;
  tmp.getContext('2d').drawImage(board, 0, 0, 720 * dpr, 720 * dpr, 0, 0, 1024, 1024);
  return tmp.toDataURL('image/png');
})()`;
PICTURES.icon = { make: g => { g.hooks.newGame('solo', 5); g.hooks.startNow(); g.run(0.1); }, code: ICON, file: 'icon_1024.png' };

// The characters at a large size, on a plain floor
const SHEET = `(() => {
  const h = window.__hooks, D = h.DIRS;
  const c = document.getElementById('board').getContext('2d');
  const dpr = c.getTransform().a;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.globalAlpha = 1;
  c.fillStyle = '#04050d';
  c.fillRect(0, 0, h.W, h.H);
  const t = h.G.time;
  const monkey = (i, x, y, s, extra) => h.drawMonkey(Object.assign({ id: i, flame: ['red', 'pink', 'cyan', 'orange'][i], dir: D.left, state: 'out', fright: false }, extra || {}), x, y, s, t);
  // the cow, at four sizes and in four directions
  h.drawCow(60, 80, 36, D.left, 0.1, 0);
  h.drawCow(140, 80, 56, D.right, 0.5, 0);
  h.drawCow(260, 80, 96, D.up, 1, 0);
  h.drawCow(410, 80, 96, D.down, 0, 0);
  h.drawCow(590, 80, 120, D.left, 0.3, 0);
  // the four monkeys, large
  for (let i = 0; i < 4; i++) monkey(i, 100 + i * 172, 270, 150);
  // the four monkeys, at the size of the title and at the size of the game
  for (let i = 0; i < 4; i++) monkey(i, 60 + i * 76, 430, 60);
  for (let i = 0; i < 4; i++) monkey(i, 400 + i * 44, 430, 36, { dir: D.right });
  // the other states
  monkey(0, 70, 540, 96, { fright: true });
  monkey(1, 200, 540, 96, { state: 'eyes' });
  h.drawCow(330, 540, 96, D.left, 1, 0.35);
  h.drawCow(460, 540, 96, D.left, 1, 0.7);
  h.drawCow(590, 540, 96, D.left, 1, 0.95);
  // the four monkeys, large, a moment later
  for (let i = 0; i < 4; i++) monkey(i, 100 + i * 172, 750, 140, { dir: D.right });
  return true;
})()`;

// ---- Chrome, driven through the developer pipe ----
class Pipe {
  constructor(write, read) {
    this.write = write;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = [];
    let buf = Buffer.alloc(0);
    read.on('data', chunk => {
      buf = Buffer.concat([buf, chunk]);
      for (;;) {
        const end = buf.indexOf(0);
        if (end < 0) break;
        const text = buf.subarray(0, end).toString('utf8');
        buf = buf.subarray(end + 1);
        let msg;
        try { msg = JSON.parse(text); } catch (e) { continue; }
        if (msg.id && this.pending.has(msg.id)) {
          const p = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) p.reject(new Error(msg.error.message)); else p.resolve(msg.result);
        } else if (msg.method) {
          for (const fn of this.listeners.slice()) fn(msg);
        }
      }
    });
    read.on('end', () => { for (const p of this.pending.values()) p.reject(new Error('Chrome closed the pipe')); });
  }
  send(method, params, sessionId) {
    const id = this.nextId++;
    const msg = { id, method, params: params || {} };
    if (sessionId) msg.sessionId = sessionId;
    this.write.write(JSON.stringify(msg) + '\0');
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  once(method, sessionId) {
    return new Promise(resolve => {
      const fn = msg => {
        if (msg.method === method && (!sessionId || msg.sessionId === sessionId)) {
          this.listeners.splice(this.listeners.indexOf(fn), 1);
          resolve(msg.params);
        }
      };
      this.listeners.push(fn);
    });
  }
}

async function main() {
  if (!fs.existsSync(CHROME)) { console.log('Google Chrome is not installed at ' + CHROME); process.exit(2); }
  fs.mkdirSync(outDir, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pacman-chrome-'));
  const child = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--mute-audio',
    '--remote-debugging-pipe', '--user-data-dir=' + profile, '--window-size=1400,1000',
    ...(REAL_DSF ? ['--force-device-scale-factor=' + REAL_DSF] : []), 'about:blank'
  ], { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });
  let chromeErrors = '';
  child.stderr.on('data', d => { chromeErrors += d.toString(); });
  const cdp = new Pipe(child.stdio[3], child.stdio[4]);
  const problems = [];
  const notes = [];
  let session = null;
  cdp.listeners.push(msg => {
    if (msg.sessionId !== session) return;
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      problems.push('script error: ' + (d.exception && d.exception.description ? d.exception.description : d.text));
    } else if (msg.method === 'Runtime.consoleAPICalled') {
      const text = msg.params.args.map(a => a.value !== undefined ? String(a.value) : (a.description || a.type)).join(' ');
      if (msg.params.type === 'error') problems.push('console error: ' + text); else notes.push('console ' + msg.params.type + ': ' + text);
    } else if (msg.method === 'Log.entryAdded') {
      const e = msg.params.entry;
      if (e.level === 'error') notes.push('page log: ' + e.text + ' ' + (e.url || '')); else notes.push('page ' + e.level + ': ' + e.text);
    }
  });

  async function evaluate(expression) {
    const r = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, session);
    if (r.exceptionDetails) {
      const d = r.exceptionDetails;
      throw new Error('in the page: ' + (d.exception && d.exception.description ? d.exception.description : d.text));
    }
    return r.result.value;
  }
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  async function shot(name, crop, scale, whole) {
    const rect = await evaluate(`(() => { const r = document.getElementById('board').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
    const k = rect.w / 720;
    const clip = whole ? { x: 0, y: 0, width: 1400, height: 1000, scale: 1 }
      : crop ? { x: rect.x + crop[0] * k, y: rect.y + crop[1] * k, width: crop[2] * k, height: crop[3] * k, scale: scale || 1 }
        : { x: rect.x, y: rect.y, width: rect.w, height: rect.h, scale: scale || 1 };
    const r = await cdp.send('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: true }, session);
    const out = path.join(outDir, 'chrome_' + name + '.png');
    fs.writeFileSync(out, Buffer.from(r.data, 'base64'));
    return out;
  }

  try {
    const { targetInfos } = await cdp.send('Target.getTargets');
    const page = targetInfos.find(t => t.type === 'page');
    if (!page) throw new Error('Chrome has no page');
    const attached = await cdp.send('Target.attachToTarget', { targetId: page.targetId, flatten: true });
    session = attached.sessionId;
    await cdp.send('Page.enable', {}, session);
    await cdp.send('Runtime.enable', {}, session);
    await cdp.send('Log.enable', {}, session);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1000, deviceScaleFactor: REAL_DSF ? 0 : SCALE, mobile: false }, session);
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: PRELUDE }, session);
    const loaded = cdp.once('Page.loadEventFired', session);
    await cdp.send('Page.navigate', { url }, session);
    await loaded;
    await evaluate(HELPERS);
    await evaluate('window.__clock.tick(1 / 60)');
    const title = await evaluate('document.title');
    console.log('page: ' + title + '  (' + url + ')');

    // ---- The pictures ----
    const names = wanted.filter(n => PICTURES[n]);
    for (const name of (names.length ? names : Object.keys(PICTURES))) {
      const pic = PICTURES[name];
      try {
        await evaluate(`(${pic.make.toString()})(window.__g)`);
        await evaluate('window.__g.frames(2)');
        if (pic.sheet) await evaluate(SHEET);
        if (pic.code) { // the picture comes back as a data address
          const data = await evaluate(pic.code);
          const file = path.join(outDir, pic.file);
          fs.writeFileSync(file, Buffer.from(data.slice(data.indexOf(',') + 1), 'base64'));
          console.log(name + ': ' + file);
          continue;
        }
        const whole = has('page');
        const out = await shot(name, pic.crop, pic.crop ? 1 : 2 / SCALE, whole);
        console.log(name + ': ' + out);
      } catch (e) { problems.push(name + ': ' + e.message); }
    }

    // ---- A probe: run a script file in the page and print what it returns ----
    const probe = flag('eval');
    if (probe) {
      try { console.log('probe: ' + JSON.stringify(await evaluate(fs.readFileSync(probe, 'utf8')))); }
      catch (e) { problems.push('probe: ' + e.message); }
    }

    // ---- Real keys ----
    const key = async (type, code, keyName, vk) => cdp.send('Input.dispatchKeyEvent', { type, code, key: keyName, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk }, session);
    if (has('keys')) {
      try {
        await evaluate('window.__g.hooks.newGame("solo", 5)');
        await evaluate('window.__clock.release()');
        await key('keyDown', 'Space', ' ', 32); await key('keyUp', 'Space', ' ', 32);
        await sleep(2700); // the ready time
        const before = await evaluate('({ phase: window.__hooks.G.phase, x: window.__hooks.G.cow.x })');
        await key('keyDown', 'ArrowLeft', 'ArrowLeft', 37);
        await sleep(500);
        await key('keyUp', 'ArrowLeft', 'ArrowLeft', 37);
        const after = await evaluate('({ phase: window.__hooks.G.phase, x: window.__hooks.G.cow.x, score: window.__hooks.G.score })');
        await evaluate('document.getElementById("twoPlayers").click()');
        const mode = await evaluate('window.__hooks.G.mode');
        await evaluate('document.getElementById("level-pro").click()');
        const level = await evaluate('window.__hooks.G.difficulty');
        console.log('keys: phase after Space ' + before.phase + ', cow x ' + before.x.toFixed(2) + ' -> ' + after.x.toFixed(2) + ', score ' + after.score + ', mode after the button ' + mode + ', level after the button ' + level);
        if (before.phase !== 'play') problems.push('keys: the game is not in play after Space and the ready time');
        if (!(after.x < before.x - 2)) problems.push('keys: the cow did not move left');
        if (mode !== 'duel') problems.push('keys: the 2 players button did not start a duel');
        if (level !== 'pro') problems.push('keys: the Pro button did not set the level');
      } catch (e) { problems.push('keys: ' + e.message); }
    }

    // ---- Sound ----
    if (has('sound')) {
      try {
        await evaluate('window.__clock.release()');
        const start = 'window.__g.hooks.newGame("solo", 5); window.__g.hooks.startNow(); window.__g.hooks.G.monkeys = [];';
        await evaluate(start);
        const before = await evaluate('window.__tones');
        await key('keyDown', 'ArrowLeft', 'ArrowLeft', 37);
        await sleep(600);
        await key('keyUp', 'ArrowLeft', 'ArrowLeft', 37);
        const after = await evaluate('window.__tones');
        await evaluate('document.getElementById("sound").click()'); // the switch goes off
        await evaluate(start);
        const quiet = await evaluate('window.__tones');
        await key('keyDown', 'ArrowLeft', 'ArrowLeft', 37);
        await sleep(600);
        await key('keyUp', 'ArrowLeft', 'ArrowLeft', 37);
        const still = await evaluate('window.__tones');
        console.log('sound: tones ' + before + ' -> ' + after + ' with the switch on, ' + quiet + ' -> ' + still + ' with the switch off');
        if (!(after > before)) problems.push('sound: no tone with the switch on');
        if (still !== quiet) problems.push('sound: a tone with the switch off');
      } catch (e) { problems.push('sound: ' + e.message); }
    }

    // ---- The Spotify panel ----
    if (has('spotify')) {
      // what is inside the Spotify frame, and does it fit
      const insideFrames = async label => {
        const inside = `(() => {
          const de = document.documentElement, b = document.body;
          const wide = Array.from(document.querySelectorAll('body *')).map(e => { const r = e.getBoundingClientRect(); return { tag: e.tagName, cls: String(e.className && e.className.baseVal !== undefined ? e.className.baseVal : e.className).slice(0, 40), x: Math.round(r.x), w: Math.round(r.width) }; }).filter(o => o.x + o.w > window.innerWidth + 1 && !/Marquee_inner/.test(o.cls)).slice(0, 8);
          return { url: location.href.slice(0, 90), innerWidth: window.innerWidth, scrollWidth: de.scrollWidth, dpr: window.devicePixelRatio, wide };
        })()`;
        const targets = await cdp.send('Target.getTargets');
        const frames = targets.targetInfos.filter(t => t.type === 'iframe' && /open\.spotify\.com\/embed/.test(t.url));
        for (const f of frames) {
          try {
            const a = await cdp.send('Target.attachToTarget', { targetId: f.targetId, flatten: true });
            const r = await cdp.send('Runtime.evaluate', { expression: inside, returnByValue: true }, a.sessionId);
            const v = r.result.value;
            console.log('inside the frame (' + label + '): width ' + v.innerWidth + ', scroll width ' + v.scrollWidth + ', pixel ratio ' + v.dpr + ', elements past the right edge ' + v.wide.length + (v.wide.length ? ' ' + JSON.stringify(v.wide) : ''));
            if (v.innerWidth < 300) problems.push('spotify (' + label + '): the page in the frame is only ' + v.innerWidth + ' px wide');
            if (v.scrollWidth > v.innerWidth) problems.push('spotify (' + label + '): the page in the frame is wider than the frame');
          } catch (e) { console.log('inside the frame (' + label + '): could not read: ' + e.message); }
        }
        const rects = await evaluate(`(() => { const r = e => { const b = e.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }; }; const f = document.getElementById('spotifyPlayer').children[0]; return { player: r(document.getElementById('spotifyPlayer')), frame: f ? r(f) : null }; })()`);
        console.log('rects (' + label + '): ' + JSON.stringify(rects));
        if (!rects.frame || rects.frame.w > rects.player.w) problems.push('spotify (' + label + '): the frame is wider than its box');
      };
      // a list of the boxes inside the Spotify frame, and the grid rules of its style sheets
      const dumpFrame = async () => {
        const dump = `(() => {
          const out = { boxes: [], rules: [] };
          const name = e => String(e.className && e.className.baseVal !== undefined ? e.className.baseVal : e.className).replace(/[A-Za-z0-9_]{6,}$/g, '').slice(0, 44);
          const walk = (el, depth) => {
            if (depth > 7) return;
            for (const c of el.children) {
              const r = c.getBoundingClientRect();
              if (r.y < 400 && r.width > 0 && r.height > 0) {
                const cs = getComputedStyle(c);
                out.boxes.push(' '.repeat(depth) + c.tagName + '.' + name(c) + ' x' + Math.round(r.x) + ' y' + Math.round(r.y) + ' w' + Math.round(r.width) + ' h' + Math.round(r.height) + (cs.overflow !== 'visible' ? ' ' + cs.overflow : '') + (cs.display === 'grid' ? ' grid:' + cs.gridTemplateColumns : '') + (c.childElementCount === 0 ? ' "' + c.textContent.trim().slice(0, 24) + '"' : ''));
              }
              walk(c, depth + 1);
            }
          };
          walk(document.body, 0);
          for (const sheet of document.styleSheets) {
            let rules;
            try { rules = sheet.cssRules; } catch (e) { continue; }
            const scan = (list, prefix) => {
              for (const rule of list) {
                if (rule.type === CSSRule.MEDIA_RULE) { out.rules.push(prefix + '@media ' + rule.conditionText); scan(rule.cssRules, prefix + '  '); }
                else if (rule.type === CSSRule.STYLE_RULE && /grid-template-columns|min-width/.test(rule.cssText) && /TrackListWidget|CondensedMetadata|Marquee|Widget|Embed|main|body|html/i.test(rule.selectorText)) out.rules.push(prefix + rule.cssText.slice(0, 200));
              }
            };
            scan(rules, '');
          }
          return out;
        })()`;
        const targets = await cdp.send('Target.getTargets');
        const frames = targets.targetInfos.filter(t => t.type === 'iframe' && /open\.spotify\.com\/embed/.test(t.url));
        for (const f of frames) {
          const a = await cdp.send('Target.attachToTarget', { targetId: f.targetId, flatten: true });
          const r = await cdp.send('Runtime.evaluate', { expression: dump, returnByValue: true }, a.sessionId);
          const v = r.result.value;
          console.log('frame boxes:\n' + v.boxes.join('\n'));
          console.log('frame rules:\n' + v.rules.slice(0, 60).join('\n'));
        }
      };
      const panelShot = async name => {
        const p = await cdp.send('Page.captureScreenshot', { format: 'png', clip: { x: 984, y: 0, width: 376, height: 1000, scale: 2 }, captureBeyondViewport: true }, session);
        fs.writeFileSync(path.join(outDir, 'chrome_' + name + '.png'), Buffer.from(p.data, 'base64'));
      };
      try {
        const r = await evaluate(`(() => {
          const out = {};
          const sw = document.getElementById('marioKart'), box = document.getElementById('spotifyBox'), input = document.getElementById('spotifyLink'), player = document.getElementById('spotifyPlayer'), pick = document.getElementById('spotifyPick');
          out.hiddenBefore = box.hidden;
          out.pickEntries = pick.children.length;
          out.pickNames = Array.from(pick.children).map(o => o.textContent);
          sw.click();
          out.hiddenOn = box.hidden;
          out.playersOn = player.children.length;
          out.srcOn = player.children[0] ? player.children[0].src : '';
          out.pickOn = pick.value;
          out.linkOn = input.value;
          out.noteOn = document.getElementById('spotifyNote').textContent;
          input.value = 'https://open.spotify.com/playlist/37i9dQZF1DX8Uebhn9wzrS';
          document.getElementById('spotifyLoad').click();
          out.players = player.children.length;
          out.tag = player.children[0] ? player.children[0].tagName : '';
          out.src = player.children[0] ? player.children[0].src : '';
          out.saved = localStorage.getItem('vinecow.spotify');
          out.note = document.getElementById('spotifyNote').textContent;
          out.pickAfterPaste = pick.value;
          const h = window.__hooks;
          h.newGame('solo', 5); h.startNow();
          const ev = new KeyboardEvent('keydown', { code: 'KeyA', key: 'a', bubbles: true, cancelable: true });
          input.dispatchEvent(ev);
          out.cowWantWhileTyping = h.G.cow.want ? h.G.cow.want.name : null;
          out.keyTaken = ev.defaultPrevented;
          // the list: choose the second soundtrack with the keyboard, as a player does
          pick.value = '1';
          pick.dispatchEvent(new Event('change', { bubbles: true }));
          out.srcAfterPick = player.children[0] ? player.children[0].src : '';
          out.activeAfterPick = document.activeElement === pick;
          out.savedAfterPick = localStorage.getItem('vinecow.spotify');
          return out;
        })()`);
        console.log('spotify: ' + JSON.stringify(r));
        if (r.hiddenBefore !== true) problems.push('spotify: the box is shown before the switch is on');
        if (r.hiddenOn !== false) problems.push('spotify: the box is hidden after the switch is on');
        if (r.playersOn !== 1 || !r.srcOn.startsWith('https://open.spotify.com/embed/playlist/6MgZ8RoolOF4duymsA3Lq1')) problems.push('spotify: the switch does not play Mario Kart World');
        if (r.pickOn !== '0' || r.linkOn !== 'https://open.spotify.com/playlist/6MgZ8RoolOF4duymsA3Lq1') problems.push('spotify: the list or the link box is wrong after the switch');
        if (r.players !== 1 || r.tag !== 'IFRAME') problems.push('spotify: no player after Load');
        if (!r.src.startsWith('https://open.spotify.com/embed/playlist/37i9dQZF1DX8Uebhn9wzrS')) problems.push('spotify: the player shows the wrong link');
        if (r.saved !== '{"v":2,"link":"https://open.spotify.com/playlist/37i9dQZF1DX8Uebhn9wzrS"}') problems.push('spotify: the link was not saved');
        if (r.pickAfterPaste !== '') problems.push('spotify: the list shows an entry for a pasted link');
        if (r.cowWantWhileTyping !== null || r.keyTaken) problems.push('spotify: a key in the link box went to the game');
        if (!r.srcAfterPick.startsWith('https://open.spotify.com/embed/album/6ow6o79McNABQlaZnIRNUD')) problems.push('spotify: the list does not change the music');
        if (r.activeAfterPick) problems.push('spotify: the list still has the keys after a choice');
        if (r.savedAfterPick !== '{"v":2,"link":"https://open.spotify.com/album/6ow6o79McNABQlaZnIRNUD"}') problems.push('spotify: the choice of the list was not saved');
        await sleep(4000); // the frame of the game itself, before the player script is used
        await panelShot('panel_fallback');
        await insideFrames('own frame');
        if (has('framedump')) { console.log('--- own frame'); await dumpFrame(); }
        // the official player script
        const api = await evaluate(`(async () => {
          for (let i = 0; i < 80 && !window.__spotifyApi; i++) await new Promise(r => setTimeout(r, 100));
          if (!window.__spotifyApi) return { ready: false };
          const api = window.__spotifyApi;
          const out = { ready: true, members: Object.keys(api) };
          if (typeof api.createController !== 'function') { out.noController = true; return out; }
          const make = api.createController.bind(api);
          api.createController = (target, opts, handlers) => {
            window.__made = { uri: opts.uri, opts };
            return make(target, opts, {
              onCreateCallback: c => {
                const play = c.play.bind(c);
                c.play = () => { window.__plays = (window.__plays || 0) + 1; return play(); };
                window.__controller = c;
                handlers.onCreateCallback(c);
              },
              events: {
                onReady: (...a) => { window.__ready = (window.__ready || 0) + 1; return handlers.events.onReady(...a); },
                onError: (...a) => { window.__errors = (window.__errors || 0) + 1; return handlers.events.onError ? handlers.events.onError(...a) : undefined; }
              }
            });
          };
          const measure = () => {
            const player = document.getElementById('spotifyPlayer');
            const el = player.children[0];
            if (!el) return {};
            const rect = el.getBoundingClientRect(), box = player.getBoundingClientRect();
            return { tag: el.tagName, src: el.src || '', frameW: Math.round(rect.width), frameH: Math.round(rect.height), boxW: Math.round(box.width), widthAttr: el.getAttribute('width'), allow: el.getAttribute('allow') };
          };
          document.getElementById('spotifyLink').value = 'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT';
          document.getElementById('spotifyLoad').click(); // this clears the saved link in the test browser only
          const player = document.getElementById('spotifyPlayer');
          out.made = window.__made;
          out.children = player.children.length;
          out.note = document.getElementById('spotifyNote').textContent;
          for (let i = 0; i < 100 && !window.__ready; i++) await new Promise(r => setTimeout(r, 100));
          out.readyEvents = window.__ready || 0;
          out.plays = window.__plays || 0;
          out.errors = window.__errors || 0;
          Object.assign(out, measure());
          // the list, with the official player: Mario Kart World
          window.__ready = 0; window.__plays = 0;
          const pick = document.getElementById('spotifyPick');
          pick.value = '0';
          pick.dispatchEvent(new Event('change', { bubbles: true }));
          out.madeWorld = window.__made;
          out.childrenWorld = player.children.length;
          for (let i = 0; i < 100 && !window.__ready; i++) await new Promise(r => setTimeout(r, 100));
          out.readyWorld = window.__ready || 0;
          out.playsWorld = window.__plays || 0;
          out.noteWorld = document.getElementById('spotifyNote').textContent;
          const m = measure();
          out.frameW2 = m.frameW; out.frameH2 = m.frameH; out.boxW2 = m.boxW; out.src2 = m.src;
          return out;
        })()`);
        console.log('spotify api: ' + JSON.stringify(api));
        if (!api.ready) notes.push('the Spotify player script did not load');
        else if (api.noController) problems.push('spotify api: the script has no createController: ' + api.members.join(','));
        else {
          if (api.children !== 1 || api.tag !== 'IFRAME') problems.push('spotify api: no player in the box');
          if (!api.readyEvents) problems.push('spotify api: the player never became ready');
          if (!api.plays) problems.push('spotify api: the game did not start the music');
          if (api.errors) problems.push('spotify api: the player reported ' + api.errors + ' errors');
          if (api.frameW && api.frameW > api.boxW) problems.push('spotify api: the player is wider than its box');
          if (!api.madeWorld || api.madeWorld.uri !== 'spotify:playlist:6MgZ8RoolOF4duymsA3Lq1') problems.push('spotify api: the list does not make the Mario Kart World player');
          if (api.childrenWorld !== 1) problems.push('spotify api: the Mario Kart World player is not in the box');
          if (!api.readyWorld || !api.playsWorld) problems.push('spotify api: the Mario Kart World music did not start');
          if (api.frameW2 && api.frameW2 > api.boxW2) problems.push('spotify api: the Mario Kart World player is wider than its box');
          if (!api.src2.startsWith('https://open.spotify.com/embed/playlist/6MgZ8RoolOF4duymsA3Lq1')) problems.push('spotify api: the Mario Kart World player shows the wrong address: ' + api.src2);
        }
        await sleep(1500);
        await panelShot('panel');
        await insideFrames('player script');
        if (has('framedump')) { console.log('--- player script'); await dumpFrame(); }
        const off = await evaluate(`(() => { const sw = document.getElementById('marioKart'); sw.click(); return { hidden: document.getElementById('spotifyBox').hidden, players: document.getElementById('spotifyPlayer').children.length }; })()`);
        console.log('spotify off: ' + JSON.stringify(off));
        if (off.hidden !== true || off.players !== 0) problems.push('spotify: the player is still there after the switch is off');
      } catch (e) { problems.push('spotify: ' + e.message); }
    }

    // ---- The cost of a frame ----
    if (has('perf')) {
      try {
        await evaluate('window.__g.hooks.newGame("solo", 5); window.__g.hooks.startNow(); window.__g.hooks.key("KeyA", true)');
        const perf = await evaluate(`(async () => {
          const cost = [], real = window.__clock.real;
          const wrapped = cb => real(now => { const t0 = performance.now(); cb(now); cost.push(performance.now() - t0); });
          window.requestAnimationFrame = wrapped;
          window.__clock.release();
          const t0 = performance.now();
          await new Promise(r => setTimeout(r, 5000));
          const seconds = (performance.now() - t0) / 1000;
          cost.sort((a, b) => a - b);
          const sum = cost.reduce((a, b) => a + b, 0);
          return { frames: cost.length, fps: cost.length / seconds, avgMs: sum / cost.length, p95Ms: cost[Math.floor(cost.length * 0.95)], worstMs: cost[cost.length - 1], phase: window.__hooks.G.phase };
        })()`);
        console.log('frame cost over ' + perf.frames + ' frames: average ' + perf.avgMs.toFixed(2) + ' ms, 95 per cent under ' + perf.p95Ms.toFixed(2) + ' ms, worst ' + perf.worstMs.toFixed(2) + ' ms, ' + perf.fps.toFixed(1) + ' frames per second, phase ' + perf.phase);
        if (perf.avgMs > 8) problems.push('perf: a frame takes ' + perf.avgMs.toFixed(1) + ' ms on average');
      } catch (e) { problems.push('perf: ' + e.message); }
    }
  } catch (e) {
    problems.push(e.message);
  } finally {
    child.kill();
    await sleep(200);
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) { /* the folder goes with the temporary files */ }
  }
  for (const n of notes.slice(0, 20)) console.log('note: ' + n);
  if (problems.length) {
    console.log('PROBLEMS:'); for (const p of problems) console.log('  ' + p);
    process.exit(1);
  }
  console.log('BROWSER RUN OK');
}
main();
