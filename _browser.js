// Plays pacman.html in headless Google Chrome and saves pictures of it.
// Usage: node _browser.js [name ...] [--out=dir] [--file=path] [--scale=3] [--page] [--perf] [--keys]
// The game clock is under the control of the tool, so every picture is the same on every run.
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
const url = 'file://' + file.split(path.sep).map(encodeURIComponent).join('/');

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
    '--remote-debugging-pipe', '--user-data-dir=' + profile, '--window-size=1400,1000', 'about:blank'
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
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1000, deviceScaleFactor: SCALE, mobile: false }, session);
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
      try {
        const r = await evaluate(`(() => {
          const out = {};
          const sw = document.getElementById('marioKart'), box = document.getElementById('spotifyBox'), input = document.getElementById('spotifyLink'), player = document.getElementById('spotifyPlayer');
          out.hiddenBefore = box.hidden;
          sw.click();
          out.hiddenOn = box.hidden;
          out.playersWithoutLink = player.children.length;
          input.value = 'https://open.spotify.com/playlist/37i9dQZF1DX8Uebhn9wzrS';
          document.getElementById('spotifyLoad').click();
          out.players = player.children.length;
          out.tag = player.children[0] ? player.children[0].tagName : '';
          out.src = player.children[0] ? player.children[0].src : '';
          out.saved = localStorage.getItem('vinecow.spotify');
          out.note = document.getElementById('spotifyNote').textContent;
          const h = window.__hooks;
          h.newGame('solo', 5); h.startNow();
          const ev = new KeyboardEvent('keydown', { code: 'KeyA', key: 'a', bubbles: true, cancelable: true });
          input.dispatchEvent(ev);
          out.cowWantWhileTyping = h.G.cow.want ? h.G.cow.want.name : null;
          out.keyTaken = ev.defaultPrevented;
          return out;
        })()`);
        console.log('spotify: ' + JSON.stringify(r));
        if (r.hiddenBefore !== true) problems.push('spotify: the box is shown before the switch is on');
        if (r.hiddenOn !== false) problems.push('spotify: the box is hidden after the switch is on');
        if (r.players !== 1 || r.tag !== 'IFRAME') problems.push('spotify: no player after Load');
        if (!r.src.startsWith('https://open.spotify.com/embed/playlist/37i9dQZF1DX8Uebhn9wzrS')) problems.push('spotify: the player shows the wrong link');
        if (r.saved !== 'https://open.spotify.com/playlist/37i9dQZF1DX8Uebhn9wzrS') problems.push('spotify: the link was not saved');
        if (r.cowWantWhileTyping !== null || r.keyTaken) problems.push('spotify: a key in the link box went to the game');
        await sleep(1500);
        const pic = await cdp.send('Page.captureScreenshot', { format: 'png', clip: { x: 1062, y: 0, width: 338, height: 1000, scale: 1 }, captureBeyondViewport: true }, session);
        fs.writeFileSync(path.join(outDir, 'chrome_panel.png'), Buffer.from(pic.data, 'base64'));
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
