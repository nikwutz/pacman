// THROWAWAY mockup for the Pac-Man look. This is not the game.
// It draws one picture of a game in play, and a small tool draws it as a PNG.
// Usage: node THROWAWAY-mockup.js <replay binary> <out.png> [outScale] [--map] [--cols=N] [--rgb=x,y;x,y]
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const argv = process.argv.slice(2);
const flags = argv.filter(a => a.startsWith('--'));
const args = argv.filter(a => !a.startsWith('--'));
if (args.length < 2) {
  console.log('usage: node THROWAWAY-mockup.js <replay binary> <out.png> [outScale] [--map] [--cols=N] [--rgb=x,y;x,y]');
  process.exit(2);
}
const bin = args[0];
const outPng = args[1];
const outScale = args.length > 2 ? Number(args[2]) : 1;
const SB = outScale; // The tool draws a blur of this many pixels in the picture

// ---- A canvas that records its drawing calls ----
function makeRecorder(w, h, dpr) {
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
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, calls, w: Math.round(w * dpr), h: Math.round(h * dpr) };
}

// ---- The maze ----
// # wall, . dot, o power pellet, - ghost door, space = corridor without a dot
const MAP = [
  '############################',
  '#............##............#',
  '#.####.#####.##.#####.####.#',
  '#o####.#####.##.#####.####o#',
  '#.####.#####.##.#####.####.#',
  '#..........................#',
  '#.####.##.########.##.####.#',
  '#.####.##.########.##.####.#',
  '#......##....##....##......#',
  '######.##### ## #####.######',
  '     #.##### ## #####.#     ',
  '     #.##          ##.#     ',
  '     #.## ###--### ##.#     ',
  '######.## #      # ##.######',
  '      .   #      #   .      ',
  '######.## #      # ##.######',
  '     #.## ######## ##.#     ',
  '     #.##          ##.#     ',
  '     #.## ######## ##.#     ',
  '######.## ######## ##.######',
  '#............##............#',
  '#.####.#####.##.#####.####.#',
  '#.####.#####.##.#####.####.#',
  '#o..##.......  .......##..o#',
  '###.##.##.########.##.##.###',
  '###.##.##.########.##.##.###',
  '#......##....##....##......#',
  '#.##########.##.##########.#',
  '#.##########.##.##########.#',
  '#..........................#',
  '############################'
];
const ROWS = MAP.length, COLS = 28;
MAP.forEach((row, i) => { if (row.length !== COLS) throw new Error('row ' + i + ' has ' + row.length + ' cells'); });

function isWall(c, r) {
  if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return false;
  const ch = MAP[r][c];
  if (ch === '#') return true;
  // The six boxes outside the playfield, next to the tunnels, are wall too
  if (ch === ' ') return (r >= 10 && r <= 12 || r >= 16 && r <= 18) && (c <= 4 || c >= 23);
  return false;
}

// ---- The outline of the wall area ----
// Every loop goes clockwise on the screen.
function traceLoops() {
  const edges = new Map();
  const add = (x1, y1, x2, y2) => {
    const k = x1 + ',' + y1;
    if (!edges.has(k)) edges.set(k, []);
    edges.get(k).push({ x: x2, y: y2 });
  };
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    if (!isWall(c, r)) continue;
    if (!isWall(c, r - 1)) add(c, r, c + 1, r);
    if (!isWall(c + 1, r)) add(c + 1, r, c + 1, r + 1);
    if (!isWall(c, r + 1)) add(c + 1, r + 1, c, r + 1);
    if (!isWall(c - 1, r)) add(c, r + 1, c, r);
  }
  const loops = [];
  while (edges.size) {
    const startKey = edges.keys().next().value;
    const [sx, sy] = startKey.split(',').map(Number);
    const loop = [];
    let x = sx, y = sy, px = null, py = null;
    for (;;) {
      loop.push([x, y]);
      const list = edges.get(x + ',' + y);
      if (!list || !list.length) throw new Error('broken loop at ' + x + ',' + y);
      let idx = 0;
      if (list.length > 1 && px !== null) {
        const rx = -(y - py), ry = x - px; // the direction of a right turn
        idx = list.findIndex(e => e.x - x === rx && e.y - y === ry);
        if (idx < 0) idx = 0;
      }
      const e = list.splice(idx, 1)[0];
      if (!list.length) edges.delete(x + ',' + y);
      px = x; py = y; x = e.x; y = e.y;
      if (x === sx && y === sy) break;
    }
    loops.push(loop);
  }
  return loops;
}

// Keep the corners only
function corners(loop) {
  const out = [];
  const n = loop.length;
  for (let i = 0; i < n; i++) {
    const a = loop[(i + n - 1) % n], b = loop[i], c = loop[(i + 1) % n];
    const d1x = b[0] - a[0], d1y = b[1] - a[1], d2x = c[0] - b[0], d2y = c[1] - b[1];
    if (d1x * d2y - d1y * d2x !== 0) out.push(b);
  }
  return out;
}

const INSET = 5.5, R_OUT = 6, R_IN = 4, R_FIELD = 14, R_DOOR = 2;
function wallPath(ctx, loops) {
  ctx.beginPath();
  for (const raw of loops) {
    const tiles = corners(raw);
    const pts = tiles.map(p => [OX + p[0] * T, OY + p[1] * T]); // tile corners in pixels
    const n = pts.length;
    const P = [], A = [], B = [], rad = [];
    for (let i = 0; i < n; i++) {
      const a = pts[(i + n - 1) % n], b = pts[i], c = pts[(i + 1) % n];
      const l1 = Math.hypot(b[0] - a[0], b[1] - a[1]), l2 = Math.hypot(c[0] - b[0], c[1] - b[1]);
      const d1 = [(b[0] - a[0]) / l1, (b[1] - a[1]) / l1], d2 = [(c[0] - b[0]) / l2, (c[1] - b[1]) / l2];
      const n1 = [-d1[1], d1[0]], n2 = [-d2[1], d2[0]]; // the wall is on the right of the direction
      const cross = d1[0] * d2[1] - d1[1] * d2[0];
      const tb = tiles[i];
      const fieldCorner = (tb[0] === 0 || tb[0] === COLS) && (tb[1] === 0 || tb[1] === ROWS);
      const doorEnd = (tb[0] === 13 || tb[0] === 15) && (tb[1] === 12 || tb[1] === 13);
      const rr = cross > 0 ? (fieldCorner ? R_FIELD : doorEnd ? R_DOOR : R_OUT) : R_IN;
      const px = b[0] + INSET * (n1[0] + n2[0]), py = b[1] + INSET * (n1[1] + n2[1]);
      P.push([px, py]);
      A.push([px - rr * d1[0], py - rr * d1[1]]);
      B.push([px + rr * d2[0], py + rr * d2[1]]);
      rad.push(rr);
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const len = Math.hypot(P[j][0] - P[i][0], P[j][1] - P[i][1]);
      if (len < rad[i] + rad[j] - 0.001) throw new Error('a wall edge is too short for its corners: ' + len);
    }
    ctx.moveTo(A[0][0], A[0][1]);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      ctx.quadraticCurveTo(P[i][0], P[i][1], B[i][0], B[i][1]);
      ctx.lineTo(A[j][0], A[j][1]);
    }
    ctx.closePath();
  }
}

// ---- The letters ----
const FONT = {
  '0': '.###./#...#/#..##/#.#.#/##..#/#...#/.###.',
  '1': '..#../.##../..#../..#../..#../..#../.###.',
  '2': '.###./#...#/....#/...#./..#../.#.../#####',
  '3': '.###./#...#/....#/..##./....#/#...#/.###.',
  '4': '...#./..##./.#.#./#..#./#####/...#./...#.',
  '5': '#####/#..../####./....#/....#/#...#/.###.',
  '6': '..##./.#.../#..../####./#...#/#...#/.###.',
  '7': '#####/....#/...#./..#../.#.../.#.../.#...',
  '8': '.###./#...#/#...#/.###./#...#/#...#/.###.',
  '9': '.###./#...#/#...#/.####/....#/...#./.##..',
  'A': '.###./#...#/#...#/#####/#...#/#...#/#...#',
  'B': '####./#...#/#...#/####./#...#/#...#/####.',
  'C': '.###./#...#/#..../#..../#..../#...#/.###.',
  'D': '####./#...#/#...#/#...#/#...#/#...#/####.',
  'E': '#####/#..../#..../####./#..../#..../#####',
  'F': '#####/#..../#..../####./#..../#..../#....',
  'G': '.###./#...#/#..../#.###/#...#/#...#/.####',
  'H': '#...#/#...#/#...#/#####/#...#/#...#/#...#',
  'I': '.###./..#../..#../..#../..#../..#../.###.',
  'J': '..###/...#./...#./...#./...#./#..#./.##..',
  'K': '#...#/#..#./#.#../##.../#.#../#..#./#...#',
  'L': '#..../#..../#..../#..../#..../#..../#####',
  'M': '#...#/##.##/#.#.#/#.#.#/#...#/#...#/#...#',
  'N': '#...#/##..#/#.#.#/#..##/#...#/#...#/#...#',
  'O': '.###./#...#/#...#/#...#/#...#/#...#/.###.',
  'P': '####./#...#/#...#/####./#..../#..../#....',
  'Q': '.###./#...#/#...#/#...#/#.#.#/#..#./.##.#',
  'R': '####./#...#/#...#/####./#.#../#..#./#...#',
  'S': '.####/#..../#..../.###./....#/....#/####.',
  'T': '#####/..#../..#../..#../..#../..#../..#..',
  'U': '#...#/#...#/#...#/#...#/#...#/#...#/.###.',
  'V': '#...#/#...#/#...#/#...#/#...#/.#.#./..#..',
  'W': '#...#/#...#/#...#/#.#.#/#.#.#/##.##/#...#',
  'X': '#...#/#...#/.#.#./..#../.#.#./#...#/#...#',
  'Y': '#...#/#...#/.#.#./..#../..#../..#../..#..',
  'Z': '#####/....#/...#./..#../.#.../#..../#####',
  ' ': '...../...../...../...../...../...../.....',
  '-': '...../...../...../#####/...../...../.....',
  '!': '..#../..#../..#../..#../..#../...../..#..',
  ':': '...../.##../.##../...../.##../.##../.....',
  '.': '...../...../...../...../...../.##../.##..'
};
function textWidth(str, s) { return str.length * 6 * s - s; }
function text(ctx, str, x, y, s, color, align) {
  const adv = 6 * s;
  if (align === 'center') x -= textWidth(str, s) / 2;
  else if (align === 'right') x -= textWidth(str, s);
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < str.length; i++) {
    const rows = (FONT[str[i]] || FONT[' ']).split('/');
    for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++) {
      if (rows[r][c] === '#') ctx.rect(x + i * adv + c * s, y + r * s, s, s);
    }
  }
  ctx.fill();
}

// ---- The picture ----
const T = 24, OX = 24, OY = 84, W = 720, H = 900, DPR = 2;
const TAU = Math.PI * 2;
const cx = c => OX + (c + 0.5) * T;
const cy = r => OY + (r + 0.5) * T;

function disc(ctx, x, y, r) { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, TAU); }

function pacman(ctx, x, y, r, dir, mouth) {
  const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.35, r * 0.1, x, y, r);
  g.addColorStop(0, '#fff3a0');
  g.addColorStop(0.6, '#ffd21f');
  g.addColorStop(1, '#f0a400');
  ctx.fillStyle = g;
  ctx.shadowColor = 'rgba(255,190,0,0.3)';
  ctx.shadowBlur = 3 * SB;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.arc(x, y, r, dir + mouth, dir - mouth + TAU, false);
  ctx.closePath();
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.shadowColor = 'rgba(0,0,0,0)';
}

function ghost(ctx, x, y, w, h, base, light, glow, look) {
  const hw = w / 2, top = y - h / 2, bot = y + h / 2, r = hw, d = h * 0.14;
  const g = ctx.createLinearGradient(0, top, 0, bot);
  g.addColorStop(0, light);
  g.addColorStop(1, base);
  ctx.fillStyle = g;
  ctx.shadowColor = glow;
  ctx.shadowBlur = 3 * SB;
  ctx.beginPath();
  ctx.moveTo(x - hw, bot - d);
  ctx.lineTo(x - hw, top + r);
  ctx.arc(x, top + r, r, Math.PI, TAU, false);
  ctx.lineTo(x + hw, bot - d);
  ctx.quadraticCurveTo(x + hw / 2, bot + d, x + hw / 3, bot - d);
  ctx.quadraticCurveTo(x, bot + d, x - hw / 3, bot - d);
  ctx.quadraticCurveTo(x - hw / 2, bot + d, x - hw, bot - d);
  ctx.closePath();
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.shadowColor = 'rgba(0,0,0,0)';
  const ex = w * 0.21, ey = y - h * 0.08, erx = w * 0.17, ery = h * 0.22;
  const px = look[0] * w * 0.075, py = look[1] * h * 0.075;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(x - ex + erx, ey);
  ctx.ellipse(x - ex, ey, erx, ery, 0, 0, TAU);
  ctx.moveTo(x + ex + erx, ey);
  ctx.ellipse(x + ex, ey, erx, ery, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#1b2a9a';
  ctx.beginPath();
  disc(ctx, x - ex + px, ey + py, w * 0.09);
  disc(ctx, x + ex + px, ey + py, w * 0.09);
  ctx.fill();
}

function cherry(ctx, x, y, s) {
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#8fd14f';
  ctx.lineWidth = s * 0.09;
  ctx.beginPath();
  ctx.moveTo(x - s * 0.26, y + s * 0.1);
  ctx.quadraticCurveTo(x - s * 0.12, y - s * 0.3, x + s * 0.16, y - s * 0.46);
  ctx.moveTo(x + s * 0.28, y + s * 0.18);
  ctx.quadraticCurveTo(x + s * 0.3, y - s * 0.18, x + s * 0.16, y - s * 0.46);
  ctx.stroke();
  for (const [bx, by] of [[x - s * 0.26, y + s * 0.2], [x + s * 0.26, y + s * 0.28]]) {
    const r = s * 0.24;
    const g = ctx.createRadialGradient(bx - r * 0.35, by - r * 0.4, r * 0.1, bx, by, r);
    g.addColorStop(0, '#ff8f8f');
    g.addColorStop(0.45, '#e8152c');
    g.addColorStop(1, '#9c0a1c');
    ctx.fillStyle = g;
    ctx.shadowColor = 'rgba(232,21,44,0.4)';
    ctx.shadowBlur = 6 * SB;
    ctx.beginPath();
    disc(ctx, bx, by, r);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowColor = 'rgba(0,0,0,0)';
  }
}

// The dots that Pac-Man has already eaten on his way
const EATEN = new Set();
for (let c = 9; c <= 21; c++) EATEN.add(c + ',' + 23);

function scene(ctx) {
  // The floor
  ctx.fillStyle = '#04050d';
  ctx.fillRect(0, 0, W, H);

  // The walls
  const loops = traceLoops();
  const px = x => OX + x * T, py = y => OY + y * T;
  const build = () => wallPath(ctx, loops);
  build();
  ctx.fillStyle = '#080c20';
  ctx.fill();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // The line with a tight glow, so the paths stay dark
  build();
  ctx.strokeStyle = '#3b6cff';
  ctx.lineWidth = 3;
  ctx.shadowColor = 'rgba(59,108,255,0.5)';
  ctx.shadowBlur = 5 * SB;
  ctx.stroke();
  // The bright core of the line
  ctx.shadowBlur = 0;
  ctx.shadowColor = 'rgba(0,0,0,0)';
  build();
  ctx.strokeStyle = '#c3d4ff';
  ctx.lineWidth = 1.1;
  ctx.stroke();

  // The ghost house door
  ctx.strokeStyle = '#ff8fe0';
  ctx.lineWidth = 3;
  ctx.shadowColor = 'rgba(255,120,220,0.5)';
  ctx.shadowBlur = 5 * SB;
  ctx.beginPath();
  ctx.moveTo(px(13) - 4, py(12.5));
  ctx.lineTo(px(15) + 4, py(12.5));
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.shadowColor = 'rgba(0,0,0,0)';
  ctx.strokeStyle = '#ffd9f6';
  ctx.lineWidth = 1.1;
  ctx.stroke();

  // The dots
  ctx.fillStyle = '#ffe8c4';
  ctx.shadowColor = 'rgba(255,220,170,0.3)';
  ctx.shadowBlur = 3 * SB;
  ctx.beginPath();
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    if (MAP[r][c] === '.' && !EATEN.has(c + ',' + r)) disc(ctx, cx(c), cy(r), 3);
  }
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.shadowColor = 'rgba(0,0,0,0)';

  // The power pellets
  ctx.fillStyle = '#ffd9c8';
  ctx.shadowColor = 'rgba(255,170,140,0.75)';
  ctx.shadowBlur = 10 * SB;
  ctx.beginPath();
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    if (MAP[r][c] === 'o') disc(ctx, cx(c), cy(r), 7);
  }
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.shadowColor = 'rgba(0,0,0,0)';

  // The fruit
  cherry(ctx, cx(13.5), cy(17) - 1, 24);

  // Pac-Man
  pacman(ctx, cx(8), cy(23), 13, Math.PI, 0.42);

  // The four ghosts
  ghost(ctx, cx(13), cy(23), 26, 26, '#ff2b2b', '#ff7a66', 'rgba(255,43,43,0.3)', [-1, 0]);
  ghost(ctx, cx(6), cy(20), 26, 26, '#ff8fcf', '#ffc6e8', 'rgba(255,143,207,0.3)', [0, 1]);
  ghost(ctx, cx(21), cy(26), 26, 26, '#16d9ff', '#9af3ff', 'rgba(22,217,255,0.3)', [-1, 0]);
  ghost(ctx, cx(12), cy(11), 26, 26, '#ff9d14', '#ffc66e', 'rgba(255,157,20,0.3)', [1, 0]);

  // The score
  text(ctx, '1UP', 72, 20, 3, '#ffffff', 'left');
  text(ctx, '02480', 72 + textWidth('1UP', 3) / 2, 50, 3, '#ffffff', 'center');
  text(ctx, 'HIGH SCORE', W / 2, 20, 3, '#ffffff', 'center');
  text(ctx, '05000', W / 2, 50, 3, '#ffffff', 'center');

  // The lives and the fruit of the level
  pacman(ctx, 80, 864, 11, Math.PI, 0.5);
  pacman(ctx, 112, 864, 11, Math.PI, 0.5);
  cherry(ctx, 664, 862, 26);
}

// ---- Draw the picture ----
const rec = makeRecorder(W, H, DPR);
scene(rec.ctx);
const json = path.join(os.tmpdir(), 'pacman_mockup.json');
fs.writeFileSync(json, JSON.stringify({ width: rec.w, height: rec.h, surfaces: [{ id: 0, main: true, w: rec.w, h: rec.h, calls: rec.calls }] }));
const cropArg = flags.find(f => f.startsWith('--crop='));
const crop = cropArg ? cropArg.slice(7).split(',').map(Number) : null; // x, y, w, h in picture units
const replayArgs = [json, outPng, String(outScale)];
if (crop) replayArgs.push(...crop.map(v => String(v * DPR)));
const run = spawnSync(bin, replayArgs, { encoding: 'utf8' });
console.log((run.stdout || '').trim() + (run.stderr ? ' | ' + run.stderr.trim() : ''));
if (run.status !== 0) process.exit(1);

// ---- Read the picture back as text, for a check without eyes ----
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

function letter(r, g, b) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  if (r > 200 && g > 190 && b < 110) return 'Y';        // Pac-Man
  if (r > 200 && g > 120 && g <= 190 && b < 110) return 'O'; // the orange ghost
  if (r > 200 && g < 120 && b < 120) return 'R';        // the red ghost
  if (r > 215 && g > 110 && g < 200 && b > 170) return 'K'; // the pink ghost
  if (b > 190 && g > 150 && r < 150) return 'C';        // the cyan ghost
  if (b > 140 && b > r + 45 && b > g + 25) return 'B';  // the walls
  if (min > 215) return 'W';                            // white
  if (r > 200 && g > 180 && b > 140) return 'd';        // the dots
  if (g > r + 20 && g > b + 20) return 'G';             // the stem of the cherry
  if (r > 110 && g < 70 && b < 90) return 'r';          // the cherry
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

const img = readPng(outPng);
if (flags.includes('--map')) {
  const cols = Number((flags.find(f => f.startsWith('--cols=')) || '--cols=100').slice(7));
  console.log(textMap(img, cols));
}
const rgbArg = flags.find(f => f.startsWith('--rgb='));
if (rgbArg) {
  const k = outScale * DPR;
  const x0 = crop ? crop[0] : 0, y0 = crop ? crop[1] : 0;
  console.log('   ' + rgbArg.slice(6).split(';').map(pair => {
    const [x, y] = pair.split(',').map(Number);
    return pair + ' = ' + img.px((x - x0) * k, (y - y0) * k).join(',');
  }).join('   '));
}
