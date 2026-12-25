// The street floor of Minneapolis's shops: its real ones by name (data/shops.json, tools/bake_shops.mjs, from
// OpenStreetMap) and the unnamed ones between them, each its own shopfront: piers, stallriser, panes and transom, a
// door set back between splayed windows, the sign over it, awnings, blade signs and neon; the glazed lobbies of
// towers and flats; and the marquees of theatres. Built with a piece's near detail (mpls-buildings.js dress), in the
// worker, with no three.js. What stands in the windows is js/mpls-shopmat.js's.
import { groundH } from './mpls-geo.js';
import { L, P, pane, block, rod, drum, hungCanopy } from './mpls-buildings.js';
import { hex, mul } from './mpls-walls.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* ------------------------------- Kinds ------------------------------- */
// The rooms drawn in tex/shop-in.webp (tools/make_shop_textures.py ROOMS)
const ROOM = Object.fromEntries(['cafe', 'restaurant', 'bar', 'grocery', 'clothes', 'salon', 'books', 'office', 'studio', 'laundry', 'jewel', 'theatre', 'furniture',
  'hardware', 'vacant', 'lobby'].map((n, i) => [n, i]));
const FONTS = ['Oswald', 'Lobster', 'Playfair Display', 'Bebas Neue', 'Poppins', 'Righteous', 'Alfa Slab One', 'Josefin Sans', 'Abril Fatface', 'Monoton'];
const CAPS = new Set([0, 3, 7, 9]);
// Each kind's room; how likely an awning, a blade sign and neon; its lettering; and its sign colours [board, letters]
const DARK = [['#1c1d1f', '#f4efe2'], ['#23302b', '#e9d9a6'], ['#2a1f1a', '#f0dfb8'], ['#1d2a3a', '#f3f1ea']];
const PALE = [['#f1ede2', '#23282d'], ['#e6ddc8', '#3a2a20'], ['#ffffff', '#1f3a5a'], ['#dfe5e2', '#22423a']];
const LOUD = [['#a3231d', '#fff6e0'], ['#d8a31a', '#231a12'], ['#1e4f8f', '#ffffff'], ['#1f6b3d', '#fff3cf'], ['#c5541a', '#fff4e0']];
const K = (room, awning, blade, glow, fonts, cols) => ({ room: ROOM[room], awning, blade, glow, fonts, cols });
const KIND = {
  cafe: K('cafe', 0.6, 0.6, 0.2, [1, 7, 5, 4], [...DARK, ...PALE]), restaurant: K('restaurant', 0.6, 0.4, 0.45, [1, 2, 8, 5, 0], [...DARK, ...LOUD]),
  fastfood: K('cafe', 0.35, 0.1, 0.6, [6, 0, 4, 5], LOUD), bar: K('bar', 0.25, 0.65, 0.95, [5, 3, 8, 6], DARK), bakery: K('cafe', 0.8, 0.5, 0.1, [1, 2, 7], PALE),
  grocery: K('grocery', 0.55, 0.15, 0.4, [6, 0, 4], LOUD), market: K('grocery', 0.1, 0, 0.7, [4, 0, 6], [...LOUD, ...PALE]), liquor: K('bar', 0.3, 0.3, 0.9, [0, 6, 3], [...LOUD, ...DARK]),
  clothes: K('clothes', 0.4, 0.4, 0.1, [7, 2, 4, 8], [...PALE, ...DARK]), salon: K('salon', 0.4, 0.5, 0.35, [7, 1, 4, 2], [...PALE, ...DARK]), barber: K('salon', 0.4, 0.4, 0.4, [6, 0, 5], [...DARK, ...LOUD]),
  books: K('books', 0.6, 0.6, 0, [2, 8, 6], [...DARK, ...LOUD]), bank: K('office', 0, 0.2, 0.7, [4, 2, 0], [['#1d3f66', '#ffffff'], ['#234234', '#f4efe2'], ['#7a1e22', '#ffffff']]),
  office: K('office', 0.2, 0.1, 0, [4, 7, 2], PALE), studio: K('studio', 0.1, 0.2, 0.3, [3, 5, 4], [...DARK, ...LOUD]), laundry: K('laundry', 0.3, 0.1, 0.5, [4, 5, 0], [['#1e4f8f', '#ffffff'], ['#ffffff', '#1e4f8f'], ['#1f6b6d', '#ffffff']]),
  pharmacy: K('grocery', 0.1, 0.2, 0.7, [4, 0], [['#a3231d', '#ffffff'], ['#1e4f8f', '#ffffff'], ['#ffffff', '#a3231d']]), jewel: K('jewel', 0.5, 0.3, 0.15, [2, 7, 8], [...DARK, ...PALE]),
  theatre: K('theatre', 0, 0, 1, [5, 6, 8], [['#7a1518', '#ffe9b0'], ['#14233a', '#ffe9b0'], ['#1c1d1f', '#ffd98a']]), furniture: K('furniture', 0.3, 0.3, 0, [4, 7, 2], [...PALE, ...DARK]),
  gallery: K('furniture', 0.1, 0.3, 0, [7, 4], PALE), hardware: K('hardware', 0.4, 0.2, 0.1, [6, 0], LOUD), bike: K('hardware', 0.3, 0.5, 0.2, [5, 3, 4], [...LOUD, ...DARK]),
  auto: K('hardware', 0, 0.1, 0.4, [0, 6, 4], LOUD), tattoo: K('salon', 0.1, 0.6, 0.9, [8, 6, 1], DARK), florist: K('furniture', 0.8, 0.5, 0, [1, 2, 7], [...PALE, ['#2f5a3c', '#f4efe2']]),
  phone: K('jewel', 0.1, 0.1, 0.8, [4, 0], [...LOUD, ...PALE]), dept: K('clothes', 0.1, 0, 0.7, [4, 2, 7], [...PALE, ...LOUD]), gift: K('books', 0.5, 0.4, 0.1, [1, 5, 2], [...PALE, ...LOUD]),
  pet: K('grocery', 0.4, 0.3, 0.1, [5, 1, 4], LOUD), tobacco: K('jewel', 0.2, 0.2, 0.95, [6, 0, 5], [...DARK, ...LOUD]), fuel: K('grocery', 0, 0, 0.8, [4, 0], [['#a3231d', '#ffffff'], ['#1e4f8f', '#ffffff'], ['#1f6b3d', '#ffffff']]),
  // the ones with no name: what they are, or nothing at all
  vacant: K('vacant', 0.15, 0, 0, [0], [['#5a5c5e', '#5a5c5e'], ['#8a8374', '#8a8374']]), plain: K('office', 0.3, 0.05, 0, [7, 4, 0], [...PALE, ...DARK]), lobby: K('lobby', 0, 0, 0, [7], DARK),
};
const WORD = { office: ['OFFICES', 'SUITES'], studio: ['STUDIO'], laundry: ['LAUNDRY', 'COIN LAUNDRY'], gallery: ['GALLERY'], furniture: ['FURNITURE'], salon: ['HAIR', 'NAILS'], barber: ['BARBER'], grocery: ['GROCERY'],
  clothes: ['CLOTHING', 'TAILOR'], hardware: ['REPAIRS'], books: ['BOOKS'] };
const FILL = ['vacant', 'office', 'plain', 'studio', 'vacant', 'laundry', 'gallery', 'plain', 'furniture', 'salon', 'office', 'barber', 'grocery', 'clothes', 'hardware', 'plain', 'books'];

const C = { black: hex('#1e2022'), dark: hex('#33363a'), white: hex('#f2f1ec'), bronze: hex('#54453a'), alu: hex('#a9adb0'), conc: hex('#c9c5bc'), tile: hex('#8f8a80'), green: hex('#2e4a3e'), stone: hex('#d9d0bc'), red: hex('#8c3b2c') };
const FRAMES = [C.black, C.black, C.alu, C.bronze, C.white, C.green];

/* ----------------------------- Where they are ----------------------------- */
const CELL = 64;
let SHOPS = new Map();
export function setShops(json) {
  SHOPS = new Map();
  if (!json) return;
  for (const [name, k, x10, z10, a100, w10] of json.s) {
    const s = { name, kind: json.kinds[k], x: x10 / 10, z: z10 / 10, nx: Math.sin(a100 / 100), nz: Math.cos(a100 / 100), w: w10 / 10 };
    const key = Math.floor(s.x / CELL) * 100003 + Math.floor(s.z / CELL);
    if (SHOPS.has(key)) SHOPS.get(key).push(s); else SHOPS.set(key, [s]);
  }
}
/** Each shop onto the wall it was baked on: the one it's within a metre of, facing its way. */
export function assignShops(items) {
  if (!SHOPS.size) return;
  for (const it of items) {
    if (!it.walls) continue;
    const xs = it.rings[0].map((p) => p[0]), zs = it.rings[0].map((p) => p[1]);
    const x0 = Math.min(...xs) - 1 - it.moved, x1 = Math.max(...xs) + 1 + it.moved, z0 = Math.min(...zs) - 1 - it.moved, z1 = Math.max(...zs) + 1 + it.moved;
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
      for (const s of SHOPS.get(i * 100003 + j) || []) {
        if (s.x < x0 || s.x > x1 || s.z < z0 || s.z > z1) continue;
        for (const w of it.walls) {
          if (w.nx * s.nx + w.nz * s.nz < 0.98 || w.len < 3.3 || w.ground) continue;
          const dx = s.x - w.a[0], dz = s.z - w.a[1], t = dx * w.ux + dz * w.uz, o = Math.abs(dx * w.nx + dz * w.nz);
          if (o > 0.9 + it.moved || t < 0.5 || t > w.len - 0.5) continue;
          if (s.on && s.off <= o) continue;                  // (two buildings share this wall line: the nearer one has it)
          if (s.on) s.on.shops = s.on.shops.filter((q) => q.shop !== s);
          s.on = w;
          s.off = o;
          w.shops.push({ shop: s, name: s.name, kind: s.kind, t, w: s.w });
        }
      }
    }
  }
  for (const it of items) if (it.walls) for (const w of it.walls) { w.shops.sort((a, b) => a.t - b.t); for (const q of w.shops) { q.shop.on = null; } }
}

/* ------------------------------ What's drawn ------------------------------ */
/** Sign quads, each showing a cell of the piece's sign atlas (packed and lettered once they're all known). */
class Signs {
  constructor(D) { this.D = D; this.cells = []; this.q = []; this.keys = new Map(); }
  cell(c) {
    const key = JSON.stringify(c);
    let i = this.keys.get(key);
    if (i === undefined) { this.keys.set(key, (i = this.cells.length)); this.cells.push(c); }
    return i;
  }
  /** Four corners (absolute), anticlockwise from the reader's bottom left; lit: how it glows after dark. */
  quad(a, b, c, d, cell, lit) { this.q.push([a, b, c, d, this.cell(cell), lit]); }
  put(w, t0, t1, y0, y1, o, cell, lit) {
    const up = (p) => [p[0], p[1] + this.D.y0, p[2]];
    this.quad(up(P(w, t0, y0, o)), up(P(w, t1, y0, o)), up(P(w, t1, y1, o)), up(P(w, t0, y1, o)), cell, lit);
  }
  /** A lamp lying flat, facing down. */
  floor(x, y, z, ux, uz, r, cell) {
    const at = (u, v) => [x + ux * u * r - uz * v * r, y + this.D.y0, z + uz * u * r + ux * v * r];
    this.quad(at(-1, -1), at(1, -1), at(1, 1), at(-1, 1), cell, 2.2);
  }
  /** { position, normal, uv, lit } and the atlas's { cells, w, h }, or null. */
  arrays(res) {
    if (!this.q.length) return null;
    const A = pack(this.cells, res), n = this.q.length, position = new Float32Array(n * 18), normal = new Float32Array(n * 18), uv = new Float32Array(n * 12), lit = new Float32Array(n * 6);
    this.q.forEach(([a, b, c, d, cell, l], i) => {
      const e = A.at[cell], u0 = e.x / A.w, u1 = (e.x + e.w) / A.w, v0 = (e.y + e.h) / A.h, v1 = e.y / A.h;   // (uploaded unflipped)
      const ax = b[0] - a[0], ay = b[1] - a[1], az = b[2] - a[2], bx = c[0] - a[0], by = c[1] - a[1], bz = c[2] - a[2];
      let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;
      [[a, u0, v0], [b, u1, v0], [c, u1, v1], [a, u0, v0], [c, u1, v1], [d, u0, v1]].forEach(([p, u, v], k) => {
        position.set(p, i * 18 + k * 3);
        normal.set([nx, ny, nz], i * 18 + k * 3);
        uv.set([u, v], i * 12 + k * 2);
        lit[i * 6 + k] = l;
      });
    });
    return { position, normal, uv, lit, atlas: A };
  }
}
/** Shop windows: uv in metres across the shop and up from its floor, room: [width, height, kind, seed]. */
class Glass {
  constructor(D) { this.D = D; this.p = []; this.uv = []; this.room = []; }
  quad(a, b, c, d, u0, u1, v0, v1, room) {
    const y = this.D.y0;
    for (const [p, u, v] of [[a, u0, v0], [b, u1, v0], [c, u1, v1], [a, u0, v0], [c, u1, v1], [d, u0, v1]]) {
      this.p.push(p[0], p[1] + y, p[2]);
      this.uv.push(u, v);
      this.room.push(...room);
    }
  }
  arrays() { return this.p.length ? { position: Float32Array.from(this.p), normal: normals(this.p), uv: Float32Array.from(this.uv), room: Float32Array.from(this.room) } : null; }
}
/** Glass you see through: balcony fronts, bus shelters. */
class Clear {
  constructor(D) { this.D = D; this.p = []; }
  quad(a, b, c, d) { const y = this.D.y0; for (const p of [a, b, c, a, c, d]) this.p.push(p[0], p[1] + y, p[2]); }
  wall(w, t0, t1, y0, y1, o) { this.quad(P(w, t0, y0, o), P(w, t1, y0, o), P(w, t1, y1, o), P(w, t0, y1, o)); }
  side(w, t, o0, o1, y0, y1) { this.quad(P(w, t, y0, o0), P(w, t, y0, o1), P(w, t, y1, o1), P(w, t, y1, o0)); }
  arrays() { return this.p.length ? { position: Float32Array.from(this.p), normal: normals(this.p) } : null; }
}
function normals(p) {
  const n = new Float32Array(p.length);
  for (let i = 0; i < p.length; i += 9) {
    const ax = p[i + 3] - p[i], ay = p[i + 4] - p[i + 1], az = p[i + 5] - p[i + 2], bx = p[i + 6] - p[i], by = p[i + 7] - p[i + 1], bz = p[i + 8] - p[i + 2];
    const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx, l = Math.hypot(x, y, z) || 1;
    for (let k = 0; k < 9; k += 3) { n[i + k] = x / l; n[i + k + 1] = y / l; n[i + k + 2] = z / l; }
  }
  return n;
}
/** What a piece's near detail is drawn into. */
export function nearSet(G, small = false) {
  const D = { G, y0: 0, small };                          // (small: a phone, spared the finest of it)
  D.signs = new Signs(D);
  D.glass = new Glass(D);
  D.clear = new Clear(D);
  return D;
}

/* ------------------------------ Shopfronts ------------------------------ */
/** A street wall's ground floor: its real shops where they are, and others in the gaps (or the lobby's glazing). */
export function shopLine(D, it, w, R) {
  const S = it.st, L0 = 0.05, L1 = w.len - 0.05, slots = [];
  const fill = (a, b) => {
    const len = b - a;
    if (len < 0.05) return;
    if (len < 2.6 || (S.ground === 'shops' && !(it.flags & 1))) { slots.push({ t0: a, t1: b, wall: true }); return; }
    if (S.ground === 'lobby') { slots.push({ t0: a, t1: b, kind: 'lobby' }); return; }
    const n = Math.max(1, Math.round(len / (5 + R() * 3.4)));
    let t = a;
    for (let k = 0; k < n; k++) {
      const e = k === n - 1 ? b : t + len / n * (0.85 + R() * 0.3);
      slots.push({ t0: t, t1: e, kind: FILL[Math.floor(R() * FILL.length)], unnamed: true });
      t = e;
    }
  };
  let t = L0;
  for (const q of w.shops) {
    const a = Math.max(t, q.t - q.w / 2), b = Math.min(L1, q.t + q.w / 2);
    if (b - a < 2.4) continue;
    fill(t, a);
    slots.push({ t0: a, t1: b, kind: q.kind, name: q.name });
    t = b;
  }
  fill(t, L1);
  // (the few centimetres at the corners)
  pane(D.G, w, 0, L0, 0, S.gf, 0, S.plain, S.col, null, [0.55, 1]);
  pane(D.G, w, L1, w.len, 0, S.gf, 0, S.plain, S.col, null, [0.55, 1]);
  for (const s of slots) {
    if (s.wall) pane(D.G, w, s.t0, s.t1, 0, S.gf, 0, S.plain, S.col, null, [0.55, 1]);
    else if (s.kind === 'lobby') lobby(D, it, w, s.t0, s.t1, R);
    else front(D, it, w, s, R);
  }
}
const walkAt = (it, w, t) => { const p = P(w, t, 0, 1.3); return groundH(p[0], p[2]) + 0.12 - it.y0; };

/** One shopfront between t0 and t1, standing on the sidewalk in front of it. */
function front(D, it, w, s, R) {
  const { G, glass, signs } = D, S = it.st, T = S.gf, { t0, t1 } = s, m = (t0 + t1) / 2, W = t1 - t0;
  const f = Math.max(walkAt(it, w, t0 + 0.4), walkAt(it, w, t1 - 0.4), walkAt(it, w, m));
  const lo = Math.min(walkAt(it, w, t0), walkAt(it, w, t1), f) - 0.35;
  if (T - f < 2.7 || f < -3.2) {                            // the hill has the street up near its sign: plain wall
    pane(G, w, t0, t1, Math.min(0, lo), T, 0, S.plain, S.col, null, [0.55, 1]);
    if (s.name && T - f > 0.9) board(D, it, w, t0 + 0.4, t1 - 0.4, T - 0.85, T - 0.15, { text: s.name, ...KIND[s.kind], R }, s, R);
    return;
  }
  const k = KIND[s.kind], seed = Math.floor(R() * 1e6), pick = (a) => a[Math.floor(R() * a.length)];
  const cols = pick(k.cols), font = pick(k.fonts), frame = s.kind === 'vacant' ? C.dark : pick(FRAMES), room = [W, 3.5, k.room, seed % 997];
  const painted = R() < 0.45, body = painted ? hex(cols[0]) : S.col;
  // piers, standing a little proud, and the wall over the opening
  const pw = W > 5 ? 0.42 : 0.28, a = t0 + pw, b = t1 - pw, hood = Math.min(T, f + 5.2);
  const sh = clamp(T - f - 3.35, 0.55, 0.95), signY = T - 0.22 - sh;
  const yh = Math.min(signY - 0.12, f + 3.5);               // the head of the glass
  const blk = f + (['cafe', 'restaurant', 'clothes', 'studio', 'gallery', 'furniture', 'dept', 'market', 'bank'].includes(s.kind) ? 0.28 : 0.58);
  for (const [p, q] of [[t0, a], [b, t1]]) {
    block(G, w, p, q, lo, T, -0.18, 0.05, S.plain, S.col, 'fe');
    block(G, w, p - 0.02, q + 0.02, f - 0.05, f + 0.45, 0, 0.09, L.limestone, S.trim, 'fet');
  }
  pane(G, w, a, b, yh, T, 0, painted ? L.shopPanel : S.plain, painted ? body : S.col, painted ? [0, Math.max(1, Math.round((b - a) / 1.6)), 0, 1] : null);
  // the pane line sits back in the wall; the entrance further back still
  const back = -0.16, big = s.kind === 'market' || s.kind === 'dept' || s.kind === 'pharmacy', dw = big ? 2.1 : 1.05;
  const deep = big || W < 3.6 ? 0.25 : R() < 0.65 ? 1.0 : 0.3, splay = deep > 0.6 ? 0.5 : 0.04;
  let d = W > 6.5 ? pick([0.5, 0.5, 0.22, 0.78]) : pick([0.24, 0.76, 0.5]);
  d = a + dw / 2 + splay + 0.12 + (b - a - dw - splay * 2 - 0.24) * d;
  const d0 = d - dw / 2, d1 = d + dw / 2;
  const tr = yh - f > 2.75 ? f + 2.35 : yh;                 // the transom bar
  const u = (t) => t - t0;
  const light = (p, q) => {                                 // a run of show window: stallriser, panes, transom
    if (q - p < 0.15) return;
    pane(G, w, p, q, lo, blk, back + 0.04, L.shopPanel, painted ? body : frame, [0, Math.max(1, Math.round((q - p) / 1.2)), 0, 1], [0.6, 1]);
    block(G, w, p, q, blk - 0.05, blk + 0.03, back, back + 0.13, L.metal, frame, 'ft');
    glass.quad(P(w, p, blk, back), P(w, q, blk, back), P(w, q, yh, back), P(w, p, yh, back), u(p), u(q), blk - f, yh - f, room);
    const n = Math.max(1, Math.round((q - p) / 2.1));
    for (let i = 0; i <= n; i++) { const t = p + (q - p) * i / n; block(G, w, t - 0.03, t + 0.03, blk, yh, back, back + 0.06, L.metal, frame, 'fe'); }
    if (tr < yh) block(G, w, p, q, tr - 0.03, tr + 0.03, back, back + 0.06, L.metal, frame, 'ftb');
    block(G, w, p, q, yh - 0.07, yh, back, back + 0.07, L.metal, frame, 'fb');
  };
  light(a, d0 - splay);
  light(d1 + splay, b);
  pane(G, w, a, b, yh - 0.001, yh, 0, L.metal, frame);
  G.quad(P(w, a, yh, back), P(w, b, yh, back), P(w, b, yh, 0), P(w, a, yh, 0), [0, 0], [W, 0], [W, 0.2], [0, 0.2], L.metal, mul(frame, 0.6));
  // the entrance: splayed sides, a floor of tile, a door with its frame and a light over it
  const z = back - deep;
  for (const [p, q, x, y] of [[d0 - splay, back, d0, z], [d1, z, d1 + splay, back]]) {
    const A = P(w, p, 0, q), B = P(w, x, 0, y), at = (e, h) => [e[0], h, e[2]];
    if (deep > 0.6) {
      glass.quad(at(A, blk), at(B, blk), at(B, yh), at(A, yh), u(p), u(x), blk - f, yh - f, room);
      G.quad(at(A, lo), at(B, lo), at(B, blk), at(A, blk), [0, 0], [1, 0], [1, 1], [0, 1], L.shopPanel, painted ? body : frame);
    } else G.quad(at(A, f), at(B, f), at(B, yh), at(A, yh), [0, 0], [0.3, 0], [0.3, 3], [0, 3], L.metal, frame);
  }
  G.quad(P(w, d0 - splay, f, 0), P(w, d1 + splay, f, 0), P(w, d1, f + 0.02, z), P(w, d0, f + 0.02, z), [0, 0], [1, 0], [1, 1], [0, 1], L.concrete, C.tile, [0.8, 0.8, 0.55, 0.55]);
  block(G, w, d0 - splay, d1 + splay, lo, f, back, 0, L.concrete, C.conc, 'f');
  G.quad(P(w, d0, yh, z), P(w, d1, yh, z), P(w, d1 + splay, yh, back), P(w, d0 - splay, yh, back), [0, 0], [1, 0], [1, 1], [0, 1], L.metal, mul(C.white, 0.6));
  const dh = Math.min(f + 2.2, yh - 0.05), leaves = big ? 2 : 1, wood = !big && R() < 0.4, dc = wood ? hex(cols[0]) : frame;
  glass.quad(P(w, d0, f + (wood ? 0.8 : 0.25), z), P(w, d1, f + (wood ? 0.8 : 0.25), z), P(w, d1, yh, z), P(w, d0, yh, z), u(d0), u(d1), wood ? 0.8 : 0.25, yh - f, room);
  if (wood) pane(G, w, d0, d1, f, f + 0.8, z + 0.02, L.shopPanel, dc, [0, 1, 0, 1]);
  for (let i = 0; i < leaves; i++) {
    const p = d0 + dw * i / leaves, q = d0 + dw * (i + 1) / leaves, g = wood ? 0.12 : 0.07;
    block(G, w, p, p + g, f, yh, z, z + 0.06, L.metal, dc, 'fe');
    block(G, w, q - g, q, f, yh, z, z + 0.06, L.metal, dc, 'fe');
    if (!wood) block(G, w, p, q, f, f + 0.25, z, z + 0.05, L.metal, dc, 'ft');
    block(G, w, p, q, dh - 0.08, dh + 0.04, z, z + 0.06, L.metal, dc, 'fb');
    const hx = i ? p + 0.12 : q - 0.12;
    block(G, w, hx - 0.02, hx + 0.02, f + 0.85, f + 1.25, z + 0.06, z + 0.12, L.metal, C.alu, 'fe');
  }
  // the sign, and what hangs off the front
  const text = s.name || (s.unnamed && WORD[s.kind] && R() < 0.75 ? pick(WORD[s.kind]) : '');
  const info = { text, cols, font, glow: k.glow, R };
  if (s.kind === 'theatre' && W > 6 && T - f > 3.2) { marquee(D, it, w, m, W, f, T, info); return; }
  const awn = R() < k.awning && signY - f > 2.75;
  if (text || painted || s.unnamed) board(D, it, w, a - 0.1, b + 0.1, signY, signY + sh, info, s, R);
  if (awn) awning(D, w, a - 0.12, b + 0.12, signY - 0.04, f, cols, R, s.unnamed ? '' : text, font);
  if (text && s.name && R() < k.blade && hood - f > 3) blade(D, it, w, R() < 0.5 ? t0 + pw / 2 : t1 - pw / 2, Math.max(f + 2.75, Math.min(T + 0.1, f + 4.0)), info);
  if (s.kind === 'barber' || (s.kind === 'salon' && seed % 5 === 0 && s.name && /barb/i.test(s.name))) pole(D, w, a - 0.12, f + 1.9);
}
/** The sign over a shop: a board with a moulding, a lit box, or letters standing on the wall. */
function board(D, it, w, t0, t1, y0, y1, info, s, R) {
  const { G, signs } = D, { cols = ['#26282b', '#f4efe2'], text, font = 0, glow = 0 } = info, h = y1 - y0, W = t1 - t0, r = R();
  const lit = glow > 0.55 ? 0.95 : 0.4;
  if (!text) { block(G, w, t0, t1, y0, y1, 0, 0.07, L.metal, mul(hex(cols[0]), 1.0), 'fetb'); return; }
  const span = Math.min(W, Math.max(2.2, h * 0.62 * text.length + h * 1.2)), m = (t0 + t1) / 2;
  if (r < 0.3 && it.st.kind !== 'commercial') {              // cut letters on the wall
    const fg = Math.max(...it.st.col) > 0.5 && it.st.plain !== L.brickDark && it.st.plain !== L.brickOld && it.st.plain !== L.brickBrown ? '#1f2225' : '#f4efe2';
    signs.put(w, m - span / 2, m + span / 2, y0 + 0.02, y1 - 0.02, 0.07, { text, style: 'letters', w: +span.toFixed(1), h: +h.toFixed(2), fg, font }, lit);
    return;
  }
  const full = r < 0.75, p = full ? t0 : m - span / 2, q = full ? t1 : m + span / 2, out = glow > 0.55 ? 0.2 : 0.09;
  block(G, w, p, q, y0, y1, 0, out, L.metal, mul(hex(cols[0]), 0.8), 'etb');
  signs.put(w, p, q, y0, y1, out, { text, style: glow > 0.8 && R() < 0.5 ? 'neon' : 'board', w: +(q - p).toFixed(1), h: +h.toFixed(2), bg: cols[0], fg: cols[1], font }, lit);
  if (full) block(G, w, p - 0.05, q + 0.05, y1, y1 + 0.09, 0, out + 0.1, L.metal, mul(hex(cols[0]), 0.9), 'fetb');
  if (glow <= 0.55 && R() < 0.6) {                          // gooseneck lamps over it
    const n = Math.max(2, Math.round((q - p) / 1.7));
    for (let i = 0; i < n; i++) {
      const t = p + (q - p) * (i + 0.5) / n;
      rod(G, P(w, t, y1 + 0.18, 0), P(w, t, y1 + 0.36, 0.42), 0.018, L.metal, C.black);
      const e = P(w, t, 0, 0.5);
      drum(G, e[0], e[2], y1 + 0.16, y1 + 0.36, 0.14, 0.04, 6, L.metal, C.black, false);
    }
  }
}
/** A canvas awning: a slope in breadths, plain or striped, its ends, and a valance. */
function awning(D, w, t0, t1, top, f, cols, R, text, font) {
  const { G } = D, out = 1.15, foot = Math.max(top - 0.85, f + 2.35), stripe = R() < 0.45;
  const c0 = hex(R() < 0.3 ? ['#7a1e22', '#1f3a5a', '#234234', '#26282b'][Math.floor(R() * 4)] : cols[0]), c1 = stripe ? hex('#efe9da') : c0;
  const n = Math.max(1, Math.round((t1 - t0) / (stripe ? 0.42 : 1.6)));
  for (let i = 0; i < n; i++) {
    const a = t0 + (t1 - t0) * i / n, b = t0 + (t1 - t0) * (i + 1) / n, c = i % 2 ? c1 : c0;
    G.quad(P(w, a, foot, out), P(w, b, foot, out), P(w, b, top, 0.03), P(w, a, top, 0.03), [0, 0], [1, 0], [1, 1.2], [0, 1.2], L.canvas, c);
    G.quad(P(w, a, foot - 0.24, out + 0.01), P(w, b, foot - 0.24, out + 0.01), P(w, b, foot, out), P(w, a, foot, out), [0, 0], [1, 0], [1, 0.2], [0, 0.2], L.canvas, mul(c, 0.92));
  }
  for (const t of [t0, t1]) {
    G.tri(P(w, t, foot, out), P(w, t, top, 0.03), P(w, t, foot, 0.03), [0, 0], [1, 1], [1, 0], L.canvas, c0);
    rod(G, P(w, t, foot, 0.02), P(w, t, foot, out), 0.018, L.metal, C.alu);
  }
  if (text && !stripe && t1 - t0 > 2.4) {
    const W = Math.min(t1 - t0 - 0.4, 0.32 * text.length * 0.62 + 0.6), m = (t0 + t1) / 2, up = (p) => [p[0], p[1] + D.y0, p[2]], k = 0.22, e = 0.62;
    const S = (t, q) => up(P(w, t, foot + (top - foot) * q + 0.02, out + (0.03 - out) * q + 0.02));
    D.signs.quad(S(m - W / 2, k), S(m + W / 2, k), S(m + W / 2, e), S(m - W / 2, e), { text, style: 'letters', w: +W.toFixed(1), h: 0.5, fg: '#f4efe2', font }, 0.1);
  }
}
/** A sign hung out over the sidewalk, read from either side; neon for the ones that stay up late. */
function blade(D, it, w, t, y, info) {
  const { G } = D, tall = info.text.length < 9 && info.R() < 0.35 && it.H - y > 3.2, W = tall ? 0.62 : 0.95, h = tall ? 2.3 : info.R() < 0.5 ? 0.95 : 0.66, o0 = 0.22, o1 = o0 + W;
  const cell = { text: info.text, style: tall ? 'upright' : info.glow > 0.5 ? 'neon' : 'blade', w: +W.toFixed(2), h, bg: info.cols[0], fg: info.cols[1], font: info.font }, lit = info.glow > 0.4 ? 1.1 : 0.3;
  const y1 = y + h;
  rod(G, P(w, t, y1 + 0.06, 0), P(w, t, y1 + 0.06, o1), 0.025, L.metal, C.black);
  for (const o of [o0 + 0.08, o1 - 0.08]) rod(G, P(w, t, y1, o), P(w, t, y1 + 0.06, o), 0.012, L.metal, C.black);
  const e = 0.045, up = (p) => [p[0], p[1] + D.y0, p[2]], Q = (o, yy, s) => up(P(w, t + s * e, yy, o));
  // (seen from t's far side, out from the wall runs to the left)
  D.signs.quad(Q(o1, y, 1), Q(o0, y, 1), Q(o0, y1, 1), Q(o1, y1, 1), cell, lit);
  D.signs.quad(Q(o0, y, -1), Q(o1, y, -1), Q(o1, y1, -1), Q(o0, y1, -1), cell, lit);
  const edge = mul(hex(info.cols[0]), 0.7);
  pane(G, w, t - e, t + e, y, y1, o1, L.metal, edge);
  for (const yy of [y, y1]) G.quad(P(w, t - e, yy, o0), P(w, t + e, yy, o0), P(w, t + e, yy, o1), P(w, t - e, yy, o1), [0, 0], [0.1, 0], [0.1, 1], [0, 1], L.metal, edge);
}
function pole(D, w, t, y) {
  const p = P(w, t, 0, 0.2), G = D.G;
  for (let k = 0; k < 6; k++) drum(G, p[0], p[2], y + k * 0.1, y + (k + 1) * 0.1, 0.075, 0.075, 8, L.metal, [C.red, C.white, hex('#23457a')][k % 3], false);
  drum(G, p[0], p[2], y - 0.08, y, 0.05, 0.1, 8, L.metal, C.alu);
  drum(G, p[0], p[2], y + 0.6, y + 0.7, 0.1, 0.03, 8, L.metal, C.alu);
}
/** A theatre's marquee over the sidewalk, chasing bulbs under it, and the house's name up the front. */
function marquee(D, it, w, m, W, f, T, info) {
  const { G, signs } = D, half = Math.min(W * 0.42, 5.5), out = 2.6, y0 = Math.max(f + 3.1, T - 1.3), y1 = y0 + 1.35, bg = hex(info.cols[0]);
  const a = m - half, b = m + half, up = (p) => [p[0], p[1] + D.y0, p[2]], text = info.text;
  block(G, w, a, b, y0, y1, 0, out, L.metal, bg, 'fet');
  const face = { text, style: 'marquee', w: +(half * 2).toFixed(1), h: 1.35, bg: info.cols[0], fg: info.cols[1], font: info.font }, side = { ...face, w: out };
  signs.put(w, a, b, y0, y1, out + 0.02, face, 1);
  signs.quad(up(P(w, a - 0.02, y0, 0)), up(P(w, a - 0.02, y0, out)), up(P(w, a - 0.02, y1, out)), up(P(w, a - 0.02, y1, 0)), side, 1);
  signs.quad(up(P(w, b + 0.02, y0, out)), up(P(w, b + 0.02, y0, 0)), up(P(w, b + 0.02, y1, 0)), up(P(w, b + 0.02, y1, out)), side, 1);
  signs.quad(up(P(w, a, y0 - 0.01, 0)), up(P(w, b, y0 - 0.01, 0)), up(P(w, b, y0 - 0.01, out)), up(P(w, a, y0 - 0.01, out)), { style: 'bulbs', text: '', w: 4, h: 1.6 }, 1.6);
  for (const y of [y0, y1 - 0.06]) block(G, w, a - 0.06, b + 0.06, y, y + 0.08, 0, out + 0.07, L.metal, mul(hex(info.cols[1]), 0.8), 'fetb');
  const h = Math.min(7, it.H + 1.5 - y1), up1 = text.replace(/^the /i, '').split(/\s+/)[0].slice(0, 10);
  if (h > 3) {                                              // the upright sign
    const e = 0.18, o0 = 0.3, o1 = 1.35, Q = (o, y, s) => up(P(w, m + s * e, y, o)), cell = { text: up1, style: 'upright', w: 1.05, h: +(h - 0.6).toFixed(1), bg: info.cols[0], fg: info.cols[1], font: info.font };
    signs.quad(Q(o1, y1 + 0.4, 1), Q(o0, y1 + 0.4, 1), Q(o0, y1 + h - 0.2, 1), Q(o1, y1 + h - 0.2, 1), cell, 1.2);
    signs.quad(Q(o0, y1 + 0.4, -1), Q(o1, y1 + 0.4, -1), Q(o1, y1 + h - 0.2, -1), Q(o0, y1 + h - 0.2, -1), cell, 1.2);
    pane(G, w, m - e, m + e, y1 + 0.4, y1 + h - 0.2, o1, L.metal, bg);
    for (const y of [y1 + 0.9, y1 + h - 0.7]) rod(G, P(w, m, y, 0), P(w, m, y, o0), 0.05, L.metal, C.black);
  }
}
/** The glazed street floor of a tower or a block of flats: stone or metal piers, tall lights, a canopy at the door. */
function lobby(D, it, w, t0, t1, R) {
  const { G, glass } = D, S = it.st, T = S.gf, W = t1 - t0, n = Math.max(1, Math.round(W / (S.kind === 'tower' ? 5.4 : 6))), bw = W / n, door = Math.floor(n / 2);
  const stone = S.kind === 'tower' || S.kind === 'concrete', pl = stone ? L.limestone : S.kind === 'modern' ? L.fibre : L.metal, pc = stone ? S.trim : S.kind === 'modern' ? S.alt : C.dark, fr = S.kind === 'glass' ? C.alu : C.black;
  for (let k = 0; k < n; k++) {
    const a0 = t0 + k * bw, b0 = a0 + bw, p = stone ? 0.55 : 0.28, a = a0 + p, b = b0 - p, m = (a + b) / 2;
    const f = Math.max(walkAt(it, w, a0 + 0.3), walkAt(it, w, b0 - 0.3)), lo = Math.min(walkAt(it, w, a0), walkAt(it, w, b0)) - 0.35;
    if (T - f < 2.4) { pane(G, w, a0, b0, Math.min(0, lo), T, 0, S.plain, S.col, null, [0.55, 1]); continue; }
    for (const [x, y] of [[a0, a], [b, b0]]) block(G, w, x, y, lo, T, -0.25, 0.06, pl, pc, 'fe');
    const yh = T - (stone ? 0.75 : 0.45), z = -0.2, room = [bw, T - f > 4.6 ? 5 : 3.6, k === door || S.kind !== 'modern' ? 15 : R() < 0.3 ? 8 : 15, Math.floor(R() * 997)];
    pane(G, w, a, b, yh, T, 0.03, pl, pc);
    G.quad(P(w, a, yh, z), P(w, b, yh, z), P(w, b, yh, 0.03), P(w, a, yh, 0.03), [0, 0], [bw, 0], [bw, 0.2], [0, 0.2], L.metal, mul(fr, 0.8));
    pane(G, w, a, b, lo, f + 0.14, z + 0.05, L.metal, fr);
    glass.quad(P(w, a, f + 0.14, z), P(w, b, f + 0.14, z), P(w, b, yh, z), P(w, a, yh, z), a - a0, b - a0, 0.14, yh - f, room);
    const c = Math.max(2, Math.round((b - a) / 1.5));
    for (let i = 0; i <= c; i++) { const t = a + (b - a) * i / c; block(G, w, t - 0.03, t + 0.03, f, yh, z, z + 0.08, L.metal, fr, 'fe'); }
    block(G, w, a, b, f + 2.5, f + 2.56, z, z + 0.08, L.metal, fr, 'ftb');
    if (k === door) {
      for (const s of [-0.95, 0, 0.95]) block(G, w, m + s - 0.05, m + s + 0.05, f, f + 2.5, z, z + 0.12, L.metal, fr, 'fe');
      for (const s of [-0.2, 0.2]) block(G, w, m + s - 0.02, m + s + 0.02, f + 0.8, f + 1.4, z + 0.12, z + 0.17, L.metal, C.alu, 'fe');
      const y = Math.min(yh, f + 3.1);
      if (S.kind === 'modern' || !stone) hungCanopy(G, w, m - 2.1, m + 2.1, y, 1.9); else block(G, w, m - 1.9, m + 1.9, y, y + 0.35, 0, 1.6, L.metal, C.bronze);
      if (w.front && w.front.x) D.signs.floor(...(() => { const q = P(w, m, 0, 0.9); return [q[0], y - 0.08, q[2]]; })(), w.ux, w.uz, 0.4, neon('lamp'));
    }
  }
}
export const neon = (style) => ({ style, text: '', w: 0.5, h: 0.5 });

/* ------------------------------ The sign atlas ------------------------------ */
/** Cells ({ w, h } in metres) laid out in rows on one sheet, res pixels to the metre. */
export function pack(cells, res = 84) {
  const W = 2048, order = cells.map((c, i) => [i, clamp(Math.round(c.w * res), 32, W - 4), clamp(Math.round(c.h * res), 24, 512)]).sort((a, b) => b[2] - a[2] || b[1] - a[1]);
  const at = [], rows = [];
  let H = 0;
  for (const [i, w, h] of order) {
    let r = rows.find((q) => q.x + w + 4 <= W && q.h >= h && q.h < h * 1.6 + 8);
    if (!r) { r = { x: 2, y: H + 2, h }; H += h + 4; rows.push(r); }
    at[i] = { x: r.x, y: r.y, w, h };
    r.x += w + 4;
  }
  const h = Math.max(64, Math.ceil((H + 2) / 64) * 64);
  if (h > 4096 && res > 30) return pack(cells, res * 0.7);
  return { at, w: W, h, cells };
}
let fontsReady = null;
/** The lettering (tex/fonts: Google Fonts, SIL Open Font License), into the worker. */
export function loadSignFonts(base) {
  fontsReady ||= typeof FontFace === 'undefined' ? Promise.resolve() : Promise.all(FONTS.map((f) => new FontFace(f, `url(${base}fonts/${f.replace(/ /g, '')}.woff2)`).load()
    .then((face) => self.fonts.add(face)).catch(() => {})));
  return fontsReady;
}
/** The atlas, lettered: an ImageBitmap. */
export function drawSigns(A) {
  if (typeof OffscreenCanvas === 'undefined') return null;
  const cv = new OffscreenCanvas(A.w, A.h), g = cv.getContext('2d');
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  A.cells.forEach((c, i) => {
    const e = A.at[i];
    g.save();
    g.beginPath();
    g.rect(e.x - 1, e.y - 1, e.w + 2, e.h + 2);
    g.clip();
    g.translate(e.x, e.y);
    paint(g, c, e.w, e.h);
    g.restore();
  });
  return cv.transferToImageBitmap();
}
function paint(g, c, W, H) {
  const fam = FONTS[c.font || 0], st = c.style;
  const fit = (text, w, h, face = fam) => {                  // the biggest it can be set, drawn in a little if it's long
    const T = CAPS.has(FONTS.indexOf(face)) ? text.toUpperCase() : text;
    let size = h;
    g.font = `600 ${size}px "${face}", "Arial Narrow", Arial, sans-serif`;
    const len = g.measureText(T).width, k = Math.min(1, w / len);
    if (k < 0.78) { size *= k / 0.78; g.font = `600 ${size}px "${face}", "Arial Narrow", Arial, sans-serif`; }
    return [T, Math.min(1, Math.max(k, 0.78))];
  };
  const line = (text, x, y, w, h, stroke) => {
    const [T, k] = fit(text, w, h);
    g.save();
    g.translate(x, y);
    g.scale(k, 1);
    if (stroke) g.strokeText(T, 0, 0);
    g.fillText(T, 0, 0);
    g.restore();
  };
  // a long name goes on two lines where there's the height for it
  const halves = (t) => { const s = t.split(' '); if (s.length < 2) return [t]; let b = 1, bd = Infinity; for (let i = 1; i < s.length; i++) { const d = Math.abs(s.slice(0, i).join(' ').length - s.slice(i).join(' ').length); if (d < bd) { bd = d; b = i; } } return [s.slice(0, b).join(' '), s.slice(b).join(' ')]; };
  const set = (text, w, h, stroke) => {
    const two = text.length * h * 0.3 > w * 1.05 && h > 40 ? halves(text) : [text];
    if (two.length === 1) line(two[0], W / 2, H / 2 + h * 0.03, w, h * 0.68, stroke);
    else two.forEach((t, i) => line(t, W / 2, H / 2 + (i - 0.5) * h * 0.46, w, h * 0.42, stroke));
  };
  if (st === 'lamp') { const r = g.createRadialGradient(W / 2, H / 2, 1, W / 2, H / 2, W / 2); r.addColorStop(0, '#fffaf0'); r.addColorStop(1, '#e8e2d2'); g.fillStyle = r; g.fillRect(0, 0, W, H); return; }
  if (st === 'bulbs') {
    g.fillStyle = '#7a5a26'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#fff0c4';
    for (let y = 8; y < H; y += 17) for (let x = 8; x < W; x += 17) { g.beginPath(); g.arc(x, y, 4.2, 0, 7); g.fill(); }
    return;
  }
  if (st === 'busstop') {                                    // a white bus on blue, and BUS STOP under it
    g.fillStyle = '#1d4f91'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#ffffff';
    g.beginPath(); g.roundRect(W * 0.2, H * 0.14, W * 0.6, H * 0.46, W * 0.07); g.fill();
    g.fillRect(W * 0.27, H * 0.58, W * 0.1, H * 0.08); g.fillRect(W * 0.63, H * 0.58, W * 0.1, H * 0.08);
    g.fillStyle = '#1d4f91'; g.fillRect(W * 0.26, H * 0.2, W * 0.48, H * 0.2);
    for (const x of [0.3, 0.7]) { g.beginPath(); g.arc(W * x, H * 0.51, W * 0.045, 0, 7); g.fill(); }
    g.fillStyle = '#ffffff'; g.font = `600 ${H * 0.2}px "Oswald", Arial, sans-serif`; g.fillText('BUS STOP', W / 2, H * 0.83, W * 0.9);
    return;
  }
  if (st === 'routes' || st === 'map') {                     // a timetable panel: a heading and lines of small print
    g.fillStyle = '#f4f4f0'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#1d4f91'; g.fillRect(0, 0, W, H * 0.18);
    if (st === 'map') { g.strokeStyle = '#c03a2b'; g.lineWidth = 2; g.beginPath(); g.moveTo(W * 0.1, H * 0.8); g.lineTo(W * 0.4, H * 0.5); g.lineTo(W * 0.85, H * 0.45); g.stroke(); g.strokeStyle = '#2f7d4a'; g.beginPath(); g.moveTo(W * 0.5, H * 0.25); g.lineTo(W * 0.5, H * 0.9); g.stroke(); }
    else { g.fillStyle = '#8a8d90'; for (let y = 0.28; y < 0.9; y += 0.14) g.fillRect(W * 0.08, H * y, W * 0.84, H * 0.05); }
    return;
  }
  if (st === 'letters') {
    g.fillStyle = c.fg;
    g.shadowColor = 'rgba(0,0,0,0.55)'; g.shadowBlur = 2; g.shadowOffsetX = 1; g.shadowOffsetY = 2;
    set(c.text, W * 0.97, H);
    return;
  }
  if (st === 'carved') {
    g.fillStyle = 'rgba(255,255,255,0.35)'; line(c.text, W / 2 + 1, H / 2 + 2, W * 0.9, H * 0.86);
    g.fillStyle = '#5c5445'; line(c.text, W / 2, H / 2 + 1, W * 0.9, H * 0.86);
    return;
  }
  if (st === 'ghost') {                                      // painted on the brick, and mostly gone
    g.globalAlpha = 0.5; g.fillStyle = c.bg; g.fillRect(0, 0, W, H);
    g.globalAlpha = 0.72; g.strokeStyle = c.fg; g.lineWidth = Math.max(2, H * 0.025); g.strokeRect(H * 0.06, H * 0.06, W - H * 0.12, H - H * 0.12);
    g.fillStyle = c.fg; set(c.text, W * 0.88, H * 0.86);
    g.globalAlpha = 1; g.globalCompositeOperation = 'destination-out';
    let s = c.text.length * 7919 + 1;
    const r = () => (s = s * 16807 % 2147483647) / 2147483647;
    for (let k = 0; k < 900; k++) { g.fillStyle = `rgba(0,0,0,${r() * 0.55})`; g.fillRect(r() * W, r() * H, 2 + r() * 26, 1 + r() * 5); }
    for (let y = 0; y < H; y += 5.6) { g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(0, y, W, 1.2); }
    return;
  }
  g.fillStyle = c.bg;
  g.fillRect(-2, -2, W + 4, H + 4);
  const sh = g.createLinearGradient(0, 0, 0, H);
  sh.addColorStop(0, 'rgba(255,255,255,0.10)'); sh.addColorStop(0.5, 'rgba(255,255,255,0)'); sh.addColorStop(1, 'rgba(0,0,0,0.16)');
  g.fillStyle = sh; g.fillRect(-2, -2, W + 4, H + 4);
  if (st === 'upright') {
    const T = c.text.toUpperCase(), n = T.length, s = Math.min(W * 0.82, (H - 10) / n * 0.95);
    g.strokeStyle = c.fg; g.lineWidth = 2; g.strokeRect(4, 4, W - 8, H - 8);
    g.fillStyle = c.fg; g.font = `600 ${s}px "${fam}", Arial, sans-serif`;
    [...T].forEach((ch, i) => g.fillText(ch, W / 2, 6 + (H - 12) * (i + 0.5) / n));
    return;
  }
  if (st === 'neon') {
    g.strokeStyle = c.fg; g.lineWidth = 2; g.shadowColor = c.fg; g.shadowBlur = 8;
    g.strokeRect(6, 6, W - 12, H - 12);
    g.fillStyle = c.fg; set(c.text, W * 0.84, H * 0.86);
    return;
  }
  if (st === 'marquee') {
    g.fillStyle = '#f7f1df'; g.fillRect(H * 0.1, H * 0.42, W - H * 0.2, H * 0.48);
    g.fillStyle = c.fg; g.save(); g.translate(0, -H * 0.26); set(c.text, W * 0.8, H * 0.42); g.restore();
    g.fillStyle = '#1c1c1e'; g.font = `600 ${H * 0.17}px "Oswald", Arial, sans-serif`; g.fillText('NOW SHOWING', W / 2, H * 0.56); g.fillText('TONIGHT', W / 2, H * 0.77);
    g.fillStyle = '#fff0c4';
    for (let x = 6; x < W; x += 14) for (const y of [5, H - 5]) { g.beginPath(); g.arc(x, y, 3, 0, 7); g.fill(); }
    return;
  }
  g.strokeStyle = c.fg; g.globalAlpha = 0.55; g.lineWidth = Math.max(1.5, H * 0.022);
  if ((c.text.length + (c.font || 0)) % 3) g.strokeRect(H * 0.09, H * 0.09, W - H * 0.18, H - H * 0.18);
  g.globalAlpha = 1; g.fillStyle = c.fg;
  set(c.text, W - H * 0.5, H * (st === 'blade' ? 0.8 : 0.9));
}
