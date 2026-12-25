// [Mpls] Minneapolis's houses and garages, built in the worker (mpls-geo.js buildDetail) from the baked records: every
// house's real place, footprint, heights, roof shape, walls and roof colour (tools/bake_tiles.py), and what those say
// it most likely is: a front- or side-gabled bungalow, a foursquare, a Tudor cottage, a Cape, a rambler, a Queen Anne
// near downtown, a duplex or fourplex with stacked porches, something flat-roofed and new. Its porch, dormers,
// windows, doors, trim and shrubs are made up from its own position, so it's always the same house, and never the one
// next door. Pure JavaScript, no three.js.
//
// Triangles go where the outline shows (eaves, dormers, porches, steps, chimneys); windows and doors are single quads
// with whole units drawn on them (tex/house.jpg, tools/make_house_textures.py), hung a few centimetres off the wall.
// Each piece is one indexed mesh whose core comes first in the index and whose fine parts (steps, railings, soffits,
// shrubs, corner boards) come after, so that a far piece can draw just the core (mpls-house-mat.js).

import { kerbLift } from './mpls-streets.js';

/* Layers of tex/house.jpg and the metres a tile of each covers; from DOOR_A on, sheets of whole units.            */
const L = {
  clap: 0, wide: 1, stucco: 2, brick: 3, buff: 4, shakes: 5, fish: 6, timber: 7, shingle: 8, board: 9, stone: 10,
  concrete: 11, cedar: 12, leaves: 13, lattice: 14, garage: 15, garageLites: 16,
};
const TILE = [2, 2, 2.4, 2.4, 2.4, 2, 1.6, 2.4, 2.4, 1.2, 2.4, 1.5, 1.6, 1.2, 0.8];
// Units: [layer, column, row (from the foot)]
const U = {
  craftsman: [17, 0, 0], storm: [17, 1, 0], plank: [18, 0, 0], modern: [18, 1, 0],
  dh: [19, 0, 0], six: [19, 1, 0], three: [20, 0, 0], lead: [20, 1, 0], picture: [21, 0, 0], triple: [22, 0, 0],
  slider: [23, 0, 1], big: [23, 0, 0], hopper: [24, 0, 1], attic: [24, 1, 1], bath: [24, 0, 0], block: [24, 1, 0],
};

const toLinear = (c) => (c < 0.04045 ? c * 0.0773993808 : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4));
const color = (hex) => { const n = parseInt(hex.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255].map((v) => toLinear(v / 255)); };
const tint = (c, k) => [Math.min(1, c[0] * k), Math.min(1, c[1] * k), Math.min(1, c[2] * k)];
const luma = (c) => c[0] * 0.21 + c[1] * 0.72 + c[2] * 0.07;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const cols = (...h) => h.map(color);

const WHITE = color('#f4f2ec'), CREAM = color('#e9dfc4'), IRON = color('#1d1e20'), CONCRETE = color('#d6d2c8');
const TRIMS_LIGHT = cols('#f4f2ec', '#f4f2ec', '#efe8d6', '#e6dcc0');
const TRIMS_DARK = cols('#4a3626', '#2f4034', '#2a2c2f', '#5b2a24', '#35424f', '#5d4a36', '#6b7059');
const DOORS = cols('#7a1f1c', '#23402f', '#1f3047', '#5b3a22', '#7b4b26', '#26282b', '#b5452c', '#2f6470', '#c79a34', '#6c2f3d', '#8a5a34', '#e8e4da');
const STONES = cols('#c9c2b4', '#b9b4ab', '#d5cfc2', '#a9a59d', '#c4b69c');
const BUSHES = cols('#7f9a62', '#6a8a52', '#93a866', '#567548', '#a3ad72', '#8b7f58', '#6f8a6a');
const DECKS = cols('#8f8b84', '#7c6a58', '#a09684', '#78736b');
const BRICKS = cols('#ffffff', '#e9d9cf', '#f2dfc9', '#dcc9c4');
const DARK_WALLS = cols('#3a3f45', '#50565c', '#2f3338', '#6a5a4c', '#4a5a50');
const SHINGLE_LIFT = 1.2;                 // the shingle layer is darker than white: this brings a roof back to its aerial colour

const UV = 32767 / 64;                     // uvs are kept in 16 bits: 64 tiles either way, to a couple of millimetres

function rand(seed) {
  let s = (Math.abs(Math.floor(seed)) % 2147483646) + 1;
  s = (s * 48271) % 2147483647;
  return () => (s = s * 16807 % 2147483647) / 2147483647;
}

/* ------------------------------------- The mesh -------------------------------------
   Everything is placed in a frame on a wall: s to the right along it, y up from the house's own level (y0), d out of it;
   (s, y, d) is right-handed, so corners given counter-clockwise as seen from outside face out.                    */
class Mesh {
  constructor(groundH, verts) {
    this.groundH = groundH;
    this.cap = verts; this.nv = 0;
    this.p = new Float32Array(this.cap * 3); this.n = new Int8Array(this.cap * 4); this.uv = new Int16Array(this.cap * 2);
    this.la = new Uint8Array(this.cap * 4); this.c = new Uint8Array(this.cap * 4);
    this.idx = [new Uint32Array(this.cap), new Uint32Array(this.cap)]; this.ni = [0, 0];
    this.fine = 0;                          // 1 while drawing what only shows up close
    this.low = false;                       // phones: no railings, shrubs or brackets
    this.y0 = 0; this.ao = 1; this.seed = 0; this.glow = 0; this.v0 = 0;
    this.ox = this.oz = 0; this.tx = 1; this.tz = 0; this.nx = 0; this.nz = 1;
  }
  room(v, i) {
    if (this.nv + v > this.cap) {
      this.cap *= 2;
      const grow = (a, k) => { const b = new a.constructor(this.cap * k); b.set(a); return b; };
      this.p = grow(this.p, 3); this.n = grow(this.n, 4); this.uv = grow(this.uv, 2); this.la = grow(this.la, 4); this.c = grow(this.c, 4);
    }
    const f = this.fine;
    if (this.ni[f] + i > this.idx[f].length) { const b = new Uint32Array(this.idx[f].length * 2); b.set(this.idx[f]); this.idx[f] = b; }
  }
  /** Work on the frame F: { ox, oz, tx, tz, nx, nz }. */
  on(F) { this.ox = F.ox; this.oz = F.oz; this.tx = F.tx; this.tz = F.tz; this.nx = F.nx; this.nz = F.nz; }
  ground(s, d) { return this.groundH(this.ox + this.tx * s + this.nx * d, this.oz + this.tz * s + this.nz * d) - this.y0; }
  vert(s, y, d, ns, ny, nd, u, v, layer, col, ao) {
    const k = this.nv++, a = k * 3, b = k * 4, e = k * 2, { p, n, uv, la, c, tx, tz, nx, nz } = this;
    p[a] = this.ox + tx * s + nx * d; p[a + 1] = y + this.y0; p[a + 2] = this.oz + tz * s + nz * d;
    n[b] = (tx * ns + nx * nd) * 127; n[b + 1] = ny * 127; n[b + 2] = (tz * ns + nz * nd) * 127;
    uv[e] = u * UV; uv[e + 1] = v * UV;
    la[b] = layer; la[b + 1] = ao * 255; la[b + 2] = this.seed; la[b + 3] = this.glow;
    c[b] = col[0] * 255 + 0.5; c[b + 1] = col[1] * 255 + 0.5; c[b + 2] = col[2] * 255 + 0.5; c[b + 3] = 255;
  }
  fan(k0, n) {
    const f = this.fine, I = this.idx[f];
    let i = this.ni[f];
    for (let k = 1; k + 1 < n; k++) { I[i++] = k0; I[i++] = k0 + k; I[i++] = k0 + k + 1; }
    this.ni[f] = i;
  }
  /** A flat convex face, q = [s, y, d, ...] counter-clockwise, its texture laid on in metres along and up the face. */
  face(q, layer, col, ao = 1) {
    const n = q.length / 3;
    this.room(n, n * 3);
    const ax = q[3] - q[0], ay = q[4] - q[1], az = q[5] - q[2], bx = q[6] - q[0], by = q[7] - q[1], bz = q[8] - q[2];
    let ns = ay * bz - az * by, ny = az * bx - ax * bz, nd = ax * by - ay * bx;
    const Ln = Math.sqrt(ns * ns + ny * ny + nd * nd);
    if (Ln < 1e-6) return;
    ns /= Ln; ny /= Ln; nd /= Ln;
    let hs = nd, hd = -ns;                                      // level, across the face
    const Lh = Math.sqrt(hs * hs + hd * hd);
    if (Lh < 1e-3) { hs = 1; hd = 0; } else { hs /= Lh; hd /= Lh; }
    const vs = ny * hd, vy = nd * hs - ns * hd, vd = -ny * hs, k = 1 / TILE[layer], k0 = this.nv, m = this.ao;
    for (let i = 0; i < n; i++) {
      const s = q[i * 3], y = q[i * 3 + 1], d = q[i * 3 + 2];
      this.vert(s, y, d, ns, ny, nd, (s * hs + d * hd) * k, (s * vs + (y - this.v0) * vy + d * vd) * k, layer, col, m * (ao.length ? ao[i] : ao));
    }
    this.fan(k0, n);
  }
  /** An upright rectangle facing out, at d. ao: one value, or [foot, top]. */
  rect(s0, s1, y0, y1, d, layer, col, ao = 1) {
    if (s1 - s0 < 0.01 || y1 - y0 < 0.01) return;
    this.face([s0, y0, d, s1, y0, d, s1, y1, d, s0, y1, d], layer, col, ao.length ? [ao[0], ao[0], ao[1], ao[1]] : ao);
  }
  /** A box, the sides named in f: f(ront) b(ack) l(eft) r(ight) t(op) u(nderside). */
  box(s0, s1, y0, y1, d0, d1, layer, col, f = 'flrt', topLayer = layer, topCol = col, ao = 1) {
    if (f.includes('f')) this.face([s0, y0, d1, s1, y0, d1, s1, y1, d1, s0, y1, d1], layer, col, ao);
    if (f.includes('b')) this.face([s1, y0, d0, s0, y0, d0, s0, y1, d0, s1, y1, d0], layer, col, ao);
    if (f.includes('r')) this.face([s1, y0, d1, s1, y0, d0, s1, y1, d0, s1, y1, d1], layer, col, ao);
    if (f.includes('l')) this.face([s0, y0, d0, s0, y0, d1, s0, y1, d1, s0, y1, d0], layer, col, ao);
    if (f.includes('t')) this.face([s0, y1, d1, s1, y1, d1, s1, y1, d0, s0, y1, d0], topLayer, topCol, ao);
    if (f.includes('u')) this.face([s0, y0, d0, s1, y0, d0, s1, y0, d1, s0, y0, d1], layer, col, 0.6);
  }
  /** A square post, w0 across at its foot and w1 at its top. */
  post(s, d, y0, y1, w0, w1, layer, col) {
    const a = w0 / 2, b = w1 / 2;
    this.face([s - a, y0, d + a, s + a, y0, d + a, s + b, y1, d + b, s - b, y1, d + b], layer, col);
    this.face([s + a, y0, d + a, s + a, y0, d - a, s + b, y1, d - b, s + b, y1, d + b], layer, col);
    this.face([s - a, y0, d - a, s - a, y0, d + a, s - b, y1, d + b, s - b, y1, d - b], layer, col);
    this.face([s + a, y0, d - a, s - a, y0, d - a, s - b, y1, d - b, s + b, y1, d - b], layer, col);
  }
  /** A whole window or door on the wall: its foot in the middle at (s, y), w by h over its casing. lit: its room's light on after dark. */
  unit(u, s, y, w, h, d, col, lit = 0) {
    const [layer, cx, cy] = u, e = 0.006, k0 = this.nv, g = this.glow;
    this.room(4, 6);
    this.glow = lit; this.seed = (Math.floor(Math.abs(s * 37 + y * 91 + this.ox * 13 + this.oz * 7)) * 53) & 255;
    this.vert(s - w / 2, y, d, 0, 0, 1, cx + e, cy + e, layer, col, this.ao); this.vert(s + w / 2, y, d, 0, 0, 1, cx + 1 - e, cy + e, layer, col, this.ao);
    this.vert(s + w / 2, y + h, d, 0, 0, 1, cx + 1 - e, cy + 1 - e, layer, col, this.ao); this.vert(s - w / 2, y + h, d, 0, 0, 1, cx + e, cy + 1 - e, layer, col, this.ao);
    this.fan(k0, 4);
    this.glow = g; this.seed = 0;
  }
  arrays() {
    if (!this.nv) return null;
    const core = this.ni[0], index = new Uint32Array(core + this.ni[1]), n = this.nv;
    index.set(this.idx[0].subarray(0, core)); index.set(this.idx[1].subarray(0, this.ni[1]), core);
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], p = this.p.slice(0, n * 3);
    for (let a = 0; a < 3; a++) {
      let l = Infinity, h = -Infinity;
      for (let i = a; i < p.length; i += 3) { const v = p[i]; if (v < l) l = v; if (v > h) h = v; }
      lo[a] = l; hi[a] = h;
    }
    return {
      position: p, normal: this.n.slice(0, n * 4), uv: this.uv.slice(0, n * 2), la: this.la.slice(0, n * 4), color: this.c.slice(0, n * 4), index, core,
      sphere: [...lo.map((v, a) => (v + hi[a]) / 2), Math.hypot(...lo.map((v, a) => (hi[a] - v) / 2))],
    };
  }
}

/* A house's frames: its middle at (x, z), B the way it faces and A to the right as you face it.                      */
const NORMALS = [[0, 1], [1, 0], [0, -1], [-1, 0]];       // front, right, back, left, in (a, b)
function frames(x, z, Bx, Bz) {
  const Ax = Bz, Az = -Bx;
  const at = (a, b, na, nb) => ({
    ox: x + a * Ax + b * Bx, oz: z + a * Az + b * Bz,
    tx: nb * Ax - na * Bx, tz: nb * Az - na * Bz, nx: na * Ax + nb * Bx, nz: na * Az + nb * Bz,
  });
  return { at, mid: NORMALS.map(([a, b]) => at(0, 0, a, b)) };
}
const wallFrames = (F, W, D) => NORMALS.map(([a, b]) => F.at(a * W / 2, b * D / 2, a, b));
/** Where a box's front looks, as the baked records give its sides (0 +x, 1 -x, 2 +z, 3 -z, along its own axes). */
function facing(ang, side) {
  const cs = Math.cos(ang), sn = Math.sin(ang), [u, w] = [[1, 0], [-1, 0], [0, 1], [0, -1]][side];
  return [u * cs - w * sn, u * sn + w * cs];
}

/* ------------------------------------------ Roofs ------------------------------------------ */
/** Ridge along s, over walls out to X either way along it and Z either way across. o, og: how far the eaves and the gables overhang. */
function gableRoof(m, X, Z, eave, ridge, o, og, H, th = 0.18) {
  const tan = (ridge - eave) / Z, ye = eave - o * tan, Zo = Z + o, Xo = X + og, { roof, trim, soffit } = H;
  for (const e of [1, -1]) {
    // (e: the slope towards +d or -d; its corners run the other way round on the far side)
    m.face([-e * Xo, ye, e * Zo, e * Xo, ye, e * Zo, e * Xo, ridge, 0, -e * Xo, ridge, 0], L.shingle, roof);
    m.face([-e * Xo, ye - th, e * (Zo - 0.05), e * Xo, ye - th, e * (Zo - 0.05), e * Xo, ye, e * (Zo + 0.03), -e * Xo, ye, e * (Zo + 0.03)], L.board, trim, 0.95);
    const rk = th + 0.05;
    m.face([e * Xo, ye - rk, e * Zo, e * Xo, ridge - rk, 0, e * Xo, ridge, 0, e * Xo, ye, e * Zo], L.board, trim);
    m.face([-e * Xo, ridge - rk, 0, -e * Xo, ye - rk, e * Zo, -e * Xo, ye, e * Zo, -e * Xo, ridge, 0], L.board, trim);
    m.fine = 1;
    const u = th - 0.01;
    m.face([e * Xo, ye - u, e * Zo, -e * Xo, ye - u, e * Zo, -e * Xo, eave - u, e * Z, e * Xo, eave - u, e * Z], L.board, soffit, 0.72);
    if (og > 0.12) for (const g of [1, -1]) {
      const a = Math.min(g * X, g * Xo), b = Math.max(g * X, g * Xo), [q, r] = e > 0 ? [a, b] : [b, a];
      m.face([q, ridge - u, 0, r, ridge - u, 0, r, eave - u, e * Z, q, eave - u, e * Z], L.board, soffit, 0.72);
    }
    m.fine = 0;
  }
}
/** Hipped, the ridge along s (X >= Z). */
function hipRoof(m, X, Z, eave, ridge, o, H, th = 0.18) {
  const tan = (ridge - eave) / Z, ye = eave - o * tan, Zo = Z + o, Xo = X + o, r = X - Z, { roof, trim, soffit } = H;
  for (const e of [1, -1]) {
    m.face(r > 0.05 ? [-e * Xo, ye, e * Zo, e * Xo, ye, e * Zo, e * r, ridge, 0, -e * r, ridge, 0] : [-e * Xo, ye, e * Zo, e * Xo, ye, e * Zo, 0, ridge, 0], L.shingle, roof);
    m.face([e * Xo, ye, e * Zo, e * Xo, ye, -e * Zo, e * r, ridge, 0], L.shingle, roof);
    m.face([-e * Xo, ye - th, e * (Zo - 0.05), e * Xo, ye - th, e * (Zo - 0.05), e * Xo, ye, e * (Zo + 0.03), -e * Xo, ye, e * (Zo + 0.03)], L.board, trim, 0.95);
    m.face([e * (Xo - 0.05), ye - th, e * Zo, e * (Xo - 0.05), ye - th, -e * Zo, e * (Xo + 0.03), ye, -e * Zo, e * (Xo + 0.03), ye, e * Zo], L.board, trim, 0.95);
    m.fine = 1;
    m.face([e * Xo, ye - th, e * Zo, -e * Xo, ye - th, e * Zo, -e * X, ye - th, e * Z, e * X, ye - th, e * Z], L.board, soffit, 0.7);
    m.face([e * Xo, ye - th, -e * Zo, e * Xo, ye - th, e * Zo, e * X, ye - th, e * Z, e * X, ye - th, -e * Z], L.board, soffit, 0.7);
    m.fine = 0;
  }
}
/**
 * A gable facing out at d = df, wl to the left of its ridge at s and wr to the right (each side runs down at the same
 * pitch, so the wider side comes lower), its roof running back to meet what's behind it: back(y) is how far out that
 * is at a height. A dormer, a cross gable, a porch.
 */
function gableOut(m, s, wl, wr, ridge, tan, df, back, H, o = 0.25, th = 0.14) {
  const dr = back(ridge), f = df + o;
  for (const [e, w] of [[1, wr], [-1, wl]]) {
    const wo = w + o * 0.9, y = ridge - wo * tan, d = back(y), x = s + e * wo;
    m.face(e > 0 ? [x, y, f, x, y, d, s, ridge, dr, s, ridge, f] : [x, y, d, x, y, f, s, ridge, f, s, ridge, dr], L.shingle, H.roof);
    m.face(e > 0 ? [s, ridge - th - 0.05, f, x, y - th - 0.05, f, x, y, f, s, ridge, f] : [x, y - th - 0.05, f, s, ridge - th - 0.05, f, s, ridge, f, x, y, f], L.board, H.trim);
    if (f - d > 0.3) m.face(e > 0 ? [x, y - th, f, x, y - th, d, x, y, d, x, y, f] : [x, y - th, d, x, y - th, f, x, y, f, x, y, d], L.board, H.trim, 0.95);
    m.fine = 1;
    m.face(e > 0 ? [s, ridge - th, df, s, ridge - th, f, x, y - th, f, x, y - th, df] : [x, y - th, df, x, y - th, f, s, ridge - th, f, s, ridge - th, df], L.board, H.soffit, 0.7);
    m.fine = 0;
  }
}
/** A dormer on the slope that rises behind this frame's wall: y = eave - tan * d. kind: gable, hip or shed; its face stands at df (< 0). */
function dormer(m, s, w, hf, df, kind, eave, tan, top, H, win) {
  const yb = eave - tan * df;
  const pitch = kind === 'shed' ? 0.2 : kind === 'hip' ? Math.min(tan, 0.75) : clamp(tan * 1.05, 0.65, 1.1);
  hf = Math.min(hf, top - 0.2 - yb - (kind === 'shed' ? 0.35 : (w + 0.2) * pitch));
  if (hf < 0.75) return false;
  const yt = yb + hf, back = (y) => (eave - y) / tan, o = 0.28, wall = H.gable, wc = H.gableCol;
  const meet = kind === 'shed' ? (eave - yt - 0.2 * df) / (tan - 0.2) : back(yt);
  const ym = eave - tan * meet;
  m.rect(s - w, s + w, yb - 0.05, yt, df, wall, wc, [0.8, 0.92]);
  m.face([s + w, yb, df, s + w, ym, meet, s + w, yt, df], wall, wc, 0.9);
  m.face([s - w, yb, df, s - w, yt, df, s - w, ym, meet], wall, wc, 0.9);
  if (kind === 'gable') {
    m.face([s - w, yt, df, s + w, yt, df, s, yt + w * pitch, df], wall, wc, 0.92);
    gableOut(m, s, w, w, yt + w * pitch, pitch, df, back, H, 0.22, 0.12);
  } else if (kind === 'hip') {
    const wo = w + o, f = df + o, ye = yt - 0.02, yr = ye + wo * pitch, dh = f - wo, x0 = s - wo, x1 = s + wo, di = back(ye), dr = Math.min(dh, back(yr));
    m.face([x0, ye, f, x1, ye, f, s, yr, dh], L.shingle, H.roof);
    m.face([x1, ye, f, x1, ye, di, s, yr, dr, s, yr, dh], L.shingle, H.roof);
    m.face([x0, ye, di, x0, ye, f, s, yr, dh, s, yr, dr], L.shingle, H.roof);
    m.box(x0, x1, ye - 0.14, ye, di, f, L.board, H.trim, 'flr');
  } else {
    const f = df + o, x0 = s - w - 0.2, x1 = s + w + 0.2, yf = yt - 0.2 * o + 0.08;
    m.face([x0, yf, f, x1, yf, f, x1, ym + 0.08, meet, x0, ym + 0.08, meet], L.shingle, H.roof);
    m.rect(x0, x1, yf - 0.16, yf, f, L.board, H.trim);
    m.face([x1, yf - 0.16, f, x1, ym - 0.08, meet, x1, ym + 0.08, meet, x1, yf, f], L.board, H.trim);
    m.face([x0, ym - 0.08, meet, x0, yf - 0.16, f, x0, yf, f, x0, ym + 0.08, meet], L.board, H.trim);
  }
  win(yb + 0.12, hf - 0.2);
  return true;
}

/* ------------------------------------------ Parts ------------------------------------------ */
/** Count windows in a row at s, each w wide. */
function windowRow(m, H, unit, n, s, y, w, h, lit, d = 0.03) {
  for (let i = 0; i < n; i++) m.unit(unit, s + (i - (n - 1) / 2) * (w - 0.07), y, w, h, d, H.sash, lit);
}
/** The windows that fill a stretch of wall: a picture window or a triple where there's room, down to one small one. */
function windowGroup(m, H, s0, s1, y, h, lit, living = false, d = 0.03) {
  const W = s1 - s0, s = (s0 + s1) / 2, R = H.R;
  if (W < 0.75) return;
  if (W < 1.15) { m.unit(U.bath, s, y + h * 0.3, 0.66, h * 0.7, d, H.sash, lit); return; }
  if (W > 5.4) { const k = s0 + W * 0.58; windowGroup(m, H, s0, k, y, h, lit, living, d); windowGroup(m, H, k, s1, y, h, lit, false, d); return; }
  if (H.fam === U.big || H.fam === U.slider) {
    const w = Math.min(W - 0.2, living ? 2.6 : 1.9);
    if (living && H.fam === U.slider && W > 2.3) m.unit(U.picture, s, y, Math.min(W - 0.2, 2.9), h, d, H.sash, lit);
    else m.unit(H.fam, s, H.fam === U.slider ? y + h * 0.25 : y, w, H.fam === U.slider ? h * 0.75 : h, d, H.sash, lit);
  } else if (living && W > 2.3 && R() < 0.75) {
    const w = Math.min(W - 0.2, 2.7);
    if (H.fam === U.three || H.fam === U.six) m.unit(H.fam === U.three ? U.triple : U.picture, s, y, w, h, d, H.sash, lit);
    else if (R() < 0.5) m.unit(U.picture, s, y, w, h, d, H.sash, lit);
    else windowRow(m, H, H.fam, 3, s, y, w / 3 + 0.05, h, lit, d);
  } else if (W > 2.1 && R() < 0.6) windowRow(m, H, H.fam, 2, s, y, 0.98, h, lit, d);
  else m.unit(H.fam, s, y, 1.0, h, d, H.sash, lit);
}
/** The front (or back) door at s, its casing round it, a light beside it. */
function door(m, H, s, y, d, unit, col, lamp = 1) {
  m.rect(s - 0.62, s + 0.62, y, y + 2.24, d + 0.015, L.board, H.trim, 0.9);
  m.unit(unit, s, y, 0.96, 2.08, d + 0.03, col, H.porchLight ? 170 : 0);
  if (!lamp) return;
  m.fine = 1;
  const g = m.glow;
  m.glow = H.porchLight ? 255 : 0;
  m.box(s + 0.78 * lamp - 0.06, s + 0.78 * lamp + 0.06, y + 1.62, y + 1.86, d, d + 0.13, L.board, H.porchLight ? CREAM : IRON, 'flr');
  m.glow = g; m.fine = 0;
}
/** A railing from (s0, d0) to (s1, d1) at floor height y, k = 1 for square wooden balusters, 2 for wrought iron. */
function railing(m, s0, d0, s1, d1, ya, yb, col, k = 1, h = 0.86) {
  const len = Math.hypot(s1 - s0, d1 - d0);
  if (len < 0.35 || m.low) return;
  const f = m.fine; m.fine = 1;
  const us = (s1 - s0) / len, ud = (d1 - d0) / len, t = k === 2 ? 0.02 : 0.04;   // half its thickness
  const layer = L.board;
  for (const [lo, hi] of k === 2 ? [[h - 0.04, h]] : [[0.08, 0.15], [h - 0.09, h]]) {
    for (const e of [1, -1]) {
      const a = [s0 + ud * t * e, d0 - us * t * e], b = [s1 + ud * t * e, d1 - us * t * e], [p, q, yp, yq] = e > 0 ? [b, a, yb, ya] : [a, b, ya, yb];
      m.face([p[0], yp + lo, p[1], q[0], yq + lo, q[1], q[0], yq + hi, q[1], p[0], yp + hi, p[1]], layer, col);
    }
    if (hi === h) m.face([s0 + ud * t, ya + h, d0 - us * t, s0 - ud * t, ya + h, d0 + us * t, s1 - ud * t, yb + h, d1 + us * t, s1 + ud * t, yb + h, d1 - us * t], layer, col);
  }
  const n = Math.max(1, Math.round(len / (k === 2 ? 0.42 : 0.23))), w = k === 2 ? 0.012 : 0.022;
  for (let i = 0; i < n; i++) {
    const u = (i + 0.5) / n, s = s0 + (s1 - s0) * u, d = d0 + (d1 - d0) * u, y = ya + (yb - ya) * u;
    // (flat strips, one facing each way)
    m.face([s + us * w, y + 0.1, d + ud * w, s - us * w, y + 0.1, d - ud * w, s - us * w, y + h - 0.05, d - ud * w, s + us * w, y + h - 0.05, d + ud * w], layer, col, 0.95);
    m.face([s - us * w, y + 0.1, d - ud * w, s + us * w, y + 0.1, d + ud * w, s + us * w, y + h - 0.05, d + ud * w, s - us * w, y + h - 0.05, d - ud * w], layer, col, 0.95);
  }
  m.fine = f;
}
/** Steps down from (s, d) at height y to the ground, w wide, and the walk on from their foot to the sidewalk. Returns where they end. */
function steps(m, H, s, d, y, w, rail) {
  m.fine = 1;
  let foot = m.ground(s, d + 0.9);
  let n = clamp(Math.round((y - foot) / 0.18), 1, 14);
  foot = Math.min(foot, m.ground(s, d + n * 0.29)) - 0.02;
  n = clamp(Math.round((y - foot) / 0.18), 1, 14);
  const r = (y - foot) / n, t = 0.29, end = d + (n - 1) * t, a = s - w / 2, b = s + w / 2, c = H.stepCol, lay = H.stepLayer;
  for (let i = 0; i < n; i++) {
    const yt = y - r * i, dd = d + t * i;
    m.face([a, yt - r, dd, b, yt - r, dd, b, yt, dd, a, yt, dd], lay, c, 0.75);
    if (i) m.face([a, yt, dd, b, yt, dd, b, yt, dd - t, a, yt, dd - t], L.concrete, CONCRETE);
  }
  if (n > 1) for (const e of [1, -1]) {
    // a cheek wall either side
    const x = s + e * (w / 2 + 0.09), x0 = x - 0.1, x1 = x + 0.1, y1 = foot + 0.22, low = foot - 0.3;
    m.face([x1, low, end + 0.12, x1, low, d, x1, y + 0.05, d, x1, y1, end + 0.12], H.fndLayer, H.fndCol, 0.85);
    m.face([x0, low, d, x0, low, end + 0.12, x0, y1, end + 0.12, x0, y + 0.05, d], H.fndLayer, H.fndCol, 0.85);
    m.face([x0, y1, end + 0.12, x1, y1, end + 0.12, x1, y + 0.05, d, x0, y + 0.05, d], L.concrete, CONCRETE);
    m.face([x0, low, end + 0.12, x1, low, end + 0.12, x1, y1, end + 0.12, x0, y1, end + 0.12], H.fndLayer, H.fndCol, 0.85);
    if (rail && n > 2) railing(m, x, d, x, end + 0.1, y + 0.02, y1 - 0.02, rail === 2 ? IRON : H.trim, 2, 0.84);
  }
  m.fine = 0;
  return end;
}
/** The concrete walk from a door's steps out to the sidewalk (or a driveway to the alley), lying on the lawn. */
function walk(m, s, d, w, sidewalkAt, reach, least = 0) {
  if (!sidewalkAt) return;
  let end = least;                                              // (as far as this if there's nothing to meet)
  const at = (q) => sidewalkAt(m.ox + m.tx * s + m.nx * q, m.oz + m.tz * s + m.nz * q);
  for (let q = d + 0.4; q < d + reach; q += 0.5) {
    if (!at(q)) continue;
    end = q;
    if (q > d + 0.5) for (let k = 0.25; k > 0.03; k /= 2) end += at(end) ? -k : k;   // (its very edge)
    break;
  }
  if (!end) return;
  m.fine = least ? 0 : 1;
  // (its last 1.4 m climbs with the verge to the sidewalk, which stands a kerb's height over the lawns)
  const foot = Math.max(d + 0.1, end - 1.45);
  const n = Math.max(1, Math.round((foot - d) / 4)) + 1, a = s - w / 2, b = s + w / 2, k0 = m.nv;
  m.room(n * 2 + 2, n * 6);
  for (let i = 0; i <= n; i++) {
    const q = i === n ? end + 0.05 : d + (foot - d) * i / (n - 1);
    const up = 0.045 + 1.35 * kerbLift(m.ox + m.tx * s + m.nx * (q + 0.05), m.oz + m.tz * s + m.nz * (q + 0.05));
    for (const x of [a, b]) m.vert(x, Math.max(m.ground(x, q), m.ground(x + (x === a ? 0.3 : -0.3), q)) + up, q, 0, 1, 0, (x - a) / 1.5, -q / 1.3, L.concrete, CONCRETE, 0.95);
  }
  const f = m.fine, I = m.idx[f];
  for (let i = 0; i < n; i++) {
    const k = k0 + i * 2;
    for (const v of [k, k + 2, k + 3, k, k + 3, k + 1]) I[m.ni[f]++] = v;
  }
  m.fine = 0;
}
/** A round bush, or with flat a clipped one. */
function shrub(m, s, d, r, h, col, flat = 0) {
  const g = m.ground(s, d) - 0.08, n = 6, k0 = m.nv, f = m.fine;
  if (m.low) return;
  m.fine = 1;
  m.room(n * 2 + 3, n * 9);
  const turn = (s * 7.3) % 1;
  for (let i = 0; i <= n; i++) {
    const a = (i / n + turn) * Math.PI * 2, c = Math.cos(a), q = Math.sin(a), k = 1 + 0.16 * Math.sin((i % n) * 2.4 + s * 5);
    m.vert(s + c * r * k * 0.95, g, d - q * r * k * 0.95, c * 0.97, 0.1, -q * 0.97, i / n * r * 4.4, 0, L.leaves, col, 0.42);
    m.vert(s + c * r * k * (flat ? 0.94 : 0.74), g + h * (flat ? 0.9 : 0.8), d - q * r * k * (flat ? 0.94 : 0.74), c * 0.66, 0.74, -q * 0.66, i / n * r * 4.4, h * 0.8, L.leaves, col, 0.92);
  }
  m.vert(s, g + h, d, 0, 1, 0, r * 2.2, h * 0.8 + r * 0.8, L.leaves, col, 1);
  const I = m.idx[1], t = m.nv - 1;
  for (let i = 0; i < n; i++) {
    const a = k0 + i * 2;
    for (const v of [a, a + 2, a + 3, a, a + 3, a + 1, a + 1, a + 3, t]) I[m.ni[1]++] = v;
  }
  m.fine = f;
}
/** A chimney up the outside of this wall at s: a wide breast, shoulders, and the stack over the roof. */
function outsideChimney(m, H, s, foot, shoulder, top) {
  const b = 0.62, t = 0.34, D = 0.42, y2 = shoulder + 0.45, lay = H.stackLayer, c = H.stackCol;
  m.box(s - b, s + b, foot, shoulder, 0, D, lay, c, 'flr');
  m.face([s - b, shoulder, D, s + b, shoulder, D, s + t, y2, D, s - t, y2, D], lay, c);
  m.face([s + b, shoulder, D, s + b, shoulder, -0.02, s + t, y2, -0.02, s + t, y2, D], L.concrete, CONCRETE);
  m.face([s - b, shoulder, -0.02, s - b, shoulder, D, s - t, y2, D, s - t, y2, -0.02], L.concrete, CONCRETE);
  m.box(s - t, s + t, y2, top, -0.18, D, lay, c, 'flrb');
  m.box(s - t - 0.06, s + t + 0.06, top, top + 0.13, -0.24, D + 0.06, L.concrete, CONCRETE, 'flrbt');
}
function stack(m, H, s, d, y0, y1, w) {
  m.box(s - w, s + w, y0, y1, d - w * 0.8, d + w * 0.8, H.stackLayer, H.stackCol, 'flrb');
  m.box(s - w - 0.05, s + w + 0.05, y1, y1 + 0.12, d - w * 0.8 - 0.05, d + w * 0.8 + 0.05, L.concrete, CONCRETE, 'flrbt');
}
/** A bay on the wall: slant 0 a box bay with a little lean-to roof, more a Victorian three-sided one. */
function bay(m, H, F, s, w, dep, slant, y0, y1, h, lit) {
  const a = w / 2, b = a - slant, y = y0 + 0.35;
  m.on(F);
  const low = slant ? H.foot : y0 - 0.12;
  if (!slant) {
    m.box(s - a, s + a, low, y1, 0, dep, H.wall, H.wallCol, 'flru');
    windowGroup(m, H, s - a + 0.05, s + a - 0.05, y, Math.min(h, y1 - y - 0.1), lit, true, dep + 0.03);
  } else {
    m.rect(s - b, s + b, low, y1, dep, H.wall, H.wallCol);
    m.face([s + b, low, dep, s + a, low, 0, s + a, y1, 0, s + b, y1, dep], H.wall, H.wallCol);
    m.face([s - a, low, 0, s - b, low, dep, s - b, y1, dep, s - a, y1, 0], H.wall, H.wallCol);
    for (let yw = y0 + 0.6; yw + 1.3 < y1; yw += H.fh) {
      m.on(F); m.unit(H.fam, s, yw, Math.min(1.05, b * 2 - 0.1), h, dep + 0.03, H.sash, lit);
      const len = Math.hypot(slant, dep), c = dep / len, q = slant / len;
      for (const e of [1, -1]) {
        // (a frame on each slanted side, square to it)
        const mx = s + e * (a + b) / 2, md = dep / 2, ns = e * c, nd = q;
        m.on({ ox: F.ox + F.tx * mx + F.nx * md, oz: F.oz + F.tz * mx + F.nz * md, nx: F.tx * ns + F.nx * nd, nz: F.tz * ns + F.nz * nd, tx: F.tx * nd - F.nx * ns, tz: F.tz * nd - F.nz * ns });
        m.unit(H.fam, 0, yw, Math.min(0.85, len - 0.12), h, 0.03, H.sash, lit);
      }
      m.on(F);
    }
  }
  // its roof, leaning on the wall
  const o = 0.16, t = y1 + 0.42, y2 = y1 - 0.02, A = a + o, B = slant ? b + o * 0.6 : A, D = dep + o;
  m.face([s - B, y2, D, s + B, y2, D, s + (slant ? b * 0.5 : A), t, 0, s - (slant ? b * 0.5 : A), t, 0], L.shingle, H.roof);
  m.rect(s - B, s + B, y2 - 0.14, y2, D, L.board, H.trim);
  if (slant) {
    m.face([s + B, y2, D, s + A, y2, 0, s + b * 0.5, t, 0], L.shingle, H.roof);
    m.face([s - A, y2, 0, s - B, y2, D, s - b * 0.5, t, 0], L.shingle, H.roof);
    m.face([s + B, y2 - 0.14, D, s + A, y2 - 0.14, 0, s + A, y2, 0, s + B, y2, D], L.board, H.trim);
    m.face([s - A, y2 - 0.14, 0, s - B, y2 - 0.14, D, s - B, y2, D, s - A, y2, 0], L.board, H.trim);
  } else {
    m.face([s + A, y2 - 0.14, D, s + A, y2 - 0.14, 0, s + A, t, 0, s + A, y2, D], L.board, H.trim);
    m.face([s - A, y2 - 0.14, 0, s - A, y2 - 0.14, D, s - A, y2, D, s - A, t, 0], L.board, H.trim);
  }
}

/**
 * The front porch over s0..s1 and D deep: open on columns, or glazed in (kind). roof: hip, gable, shed, sweep (the
 * house's own roof carried on down over it) or flat. yB the top of its beam; yMax how high its roof may lean on the house.
 */
function porch(m, H, F, P) {
  const { s0, s1, D, kind, sD, yB, yMax } = P, y = H.fnd, sc = (s0 + s1) / 2, R = H.R, W = s1 - s0;
  m.on(F);
  let foot = 0;
  for (const s of [s0, s1]) foot = Math.min(foot, m.ground(s, D));
  foot = Math.min(foot, H.foot) - 0.1;
  const glazed = kind === 'glazed';
  // its base: the house's foundation, a stucco wall, or lattice between piers
  const base = !glazed && H.skirt === L.lattice ? L.lattice : H.skirt === L.lattice ? H.fndLayer : H.skirt, baseCol = base === L.lattice ? H.trim : base === H.fndLayer ? H.fndCol : H.wallCol;
  m.box(s0, s1, foot, y - 0.02, 0, D, base, baseCol, 'flr', L.board, H.deck, [0.55, 0.55, 0.9, 0.9]);
  const cement = H.skirt === H.fndLayer;
  if (!glazed) {
    m.box(s0 - 0.05, s1 + 0.05, y - 0.1, y, 0, D + 0.05, L.board, cement ? CONCRETE : H.trim, 'flr');
    // (its floor in the shade of the roof, darker towards the house)
    m.face([s0 - 0.05, y, D + 0.05, s1 + 0.05, y, D + 0.05, s1 + 0.05, y, 0, s0 - 0.05, y, 0], cement ? L.concrete : L.board, cement ? CONCRETE : H.deck, [0.72, 0.72, 0.36, 0.36]);
  }
  const ds = D - 0.18, step = 0.75;
  if (glazed) {
    // closed in with windows all round over a knee wall: the porch most of these houses ended up with
    const k = y + 0.78, h = yB - 0.3 - k;
    m.box(s0, s1, y - 0.02, k, 0, D, H.wall, H.wallCol, 'flr', H.wall, H.wallCol, 0.95);
    m.box(s0, s1, k, yB, 0, D, L.board, H.trim, 'flr', L.board, H.trim, 0.9);
    const lit = R() < 0.3 ? 150 : 0, u = H.fam === U.slider || H.fam === U.big ? U.dh : H.fam;
    const run = (a, b, d) => { const n = Math.floor((b - a) / 0.78); for (let i = 0; i < n; i++) m.unit(u, a + (b - a) * (i + 0.5) / n, k - 0.03, (b - a) / n + 0.02, h + 0.12, d, H.sash, lit); };
    run(s0 + 0.12, sD - 0.6, D + 0.02); run(sD + 0.6, s1 - 0.12, D + 0.02);
    door(m, H, sD, y, D, U.storm, H.doorCol, 0);
    m.on({ ...H.F[1], ox: F.ox + F.tx * s1, oz: F.oz + F.tz * s1 }); run(-D + 0.12, -0.1, 0.02);
    m.on({ ...H.F[3], ox: F.ox + F.tx * s0, oz: F.oz + F.tz * s0 }); run(0.1, D - 0.12, 0.02);
    m.on(F);
  } else {
    // Posts: at the corners, either side of the steps, and between where it's wide
    const xs = [s0 + 0.2, s1 - 0.2];
    if (W > 4.4) { for (const e of [-1, 1]) { const q = sD + e * step; if (q > s0 + 1.1 && q < s1 - 1.1) xs.push(q); } }
    if (xs.length === 2 && W > 5) xs.push(sc);
    xs.sort((a, b) => a - b);
    const cols2 = H.column, k = y + (cols2 === 'pier' || cols2 === 'taper' ? 0.95 : 0);
    for (const s of xs) {
      if (cols2 === 'taper') { m.box(s - 0.25, s + 0.25, foot, k, ds - 0.25, ds + 0.25, H.pierLayer, H.pierCol, 'flrbt', L.concrete, CONCRETE); m.post(s, ds, k, yB - 0.28, 0.4, 0.26, L.board, H.trim); }
      else if (cols2 === 'pier') m.box(s - 0.22, s + 0.22, foot, yB - 0.28, ds - 0.22, ds + 0.22, H.pierLayer, H.pierCol, 'flrb');
      else if (cols2 === 'square') m.post(s, ds, y, yB - 0.28, 0.24, 0.24, L.board, H.trim);
      else { m.post(s, ds, y, yB - 0.28, 0.13, 0.13, L.board, H.trim); m.fine = 1; m.post(s, ds, yB - 0.55, yB - 0.28, 0.13, 0.42, L.board, H.trim); m.fine = 0; }
    }
    const solid = cols2 === 'pier' || (cols2 === 'taper' && H.kneeWall);
    const rail = (sa, da, sb, db) => {
      if (solid) {
        m.fine = 1;
        const [a, b, c, e] = [Math.min(sa, sb), Math.max(sa, sb), Math.min(da, db), Math.max(da, db)], t = 0.08;
        m.box(a - (sa === sb ? t : 0), b + (sa === sb ? t : 0), y, y + 0.72, c - (da === db ? t : 0), e + (da === db ? t : 0), H.wall, H.wallCol, sa === sb ? 'lrt' : 'fbt', L.concrete, CONCRETE, 0.92);
        m.fine = 0;
      } else railing(m, sa, da, sb, db, y, y, H.trim, H.column === 'iron' ? 2 : 1);
    };
    for (let i = 0; i + 1 < xs.length; i++) {
      if (sD > xs[i] && sD < xs[i + 1]) {                         // the steps come up here
        if (sD - 0.65 - xs[i] > 0.9) rail(xs[i], ds, sD - 0.65, ds);
        if (xs[i + 1] - sD - 0.65 > 0.9) rail(sD + 0.65, ds, xs[i + 1], ds);
      } else rail(xs[i], ds, xs[i + 1], ds);
    }
    rail(s0 + 0.2, 0, s0 + 0.2, ds); rail(s1 - 0.2, 0, s1 - 0.2, ds);
    // the beam, and the ceiling behind it
    m.box(s0, s1, yB - 0.3, yB, D - 0.32, D - 0.04, L.board, H.trim, 'fub', L.board, H.trim, 0.95);
    for (const e of [0, 1]) m.box(e ? s1 - 0.28 : s0, e ? s1 : s0 + 0.28, yB - 0.3, yB, 0, D - 0.04, L.board, H.trim, e ? 'rl' : 'lr', L.board, H.trim, 0.9);
    m.glow = H.porchLight ? 60 : 0;
    m.face([s0, yB - 0.12, 0, s1, yB - 0.12, 0, s1, yB - 0.12, D - 0.2, s0, yB - 0.12, D - 0.2], L.board, H.soffit, 0.55);
    m.glow = 0;
  }
  porchRoof(m, H, s0, s1, D, yB, yMax, P);
  // steps, unless it's all but level with the lawn
  steps(m, H, sD, D + (glazed ? 0 : 0.05), y, 1.25, H.stepRail);
}
function porchRoof(m, H, s0, s1, D, yB, yMax, P) {
  const o = 0.32, sc = (s0 + s1) / 2, w = (s1 - s0) / 2, th = 0.16, a = s0 - o, b = s1 + o, f = D + o, { roof, trim } = H;
  let kind = P.roof;
  if (kind === 'gable') {
    const tan = Math.min(P.tan || 0.6, (yMax - yB) / w);
    if (tan < 0.3) kind = 'hip';
    else {
      m.v0 = yB;
      m.face([s0, yB, D - 0.04, s1, yB, D - 0.04, sc, yB + w * tan, D - 0.04], H.gable, H.gableCol, 0.92);
      m.v0 = 0;
      if (w * tan > 1.3 && w > 1.9) m.unit(U.attic, sc, yB + 0.28, 0.62, 0.55, D - 0.01, H.sash);
      gableOut(m, sc, w, w, yB + w * tan, tan, D - 0.04, P.back || (() => 0), H, o);
      return;
    }
  }
  if (kind === 'sweep') {
    // on from the edge of the house's own roof
    const { d0, y0 } = P.from, yf = yB - 0.04;
    m.face([a, yf, f, b, yf, f, b, y0, d0, a, y0, d0], L.shingle, roof);
    m.rect(a, b, yf - th, yf, f, L.board, trim);
    m.face([b, yf - th, f, b, y0 - th, d0, b, y0, d0, b, yf, f], L.board, trim);
    m.face([a, y0 - th, d0, a, yf - th, f, a, yf, f, a, y0, d0], L.board, trim);
    m.face([s1, yB - 0.01, D - 0.04, s1, yB - 0.01, 0, s1, y0, 0], H.gable, H.gableCol, 0.85);
    m.face([s0, yB - 0.01, 0, s0, yB - 0.01, D - 0.04, s0, y0, 0], H.gable, H.gableCol, 0.85);
    return;
  }
  if (kind === 'flat') {
    m.box(a, b, yB, yB + 0.26, 0, f, L.board, trim, 'flrtu', L.board, H.deck);
    if (P.balcony) { railing(m, s0, D - 0.1, s1, D - 0.1, yB + 0.26, yB + 0.26, trim); railing(m, s0, 0, s0, D - 0.1, yB + 0.26, yB + 0.26, trim); railing(m, s1, 0, s1, D - 0.1, yB + 0.26, yB + 0.26, trim); }
    return;
  }
  const slope = clamp((yMax - yB) / f, 0.12, 0.42), yf = yB - 0.02, yt = yf + slope * f, i = kind === 'hip' ? Math.min(f, w * 0.8) : 0;
  m.face([a, yf, f, b, yf, f, b - i, yt, 0, a + i, yt, 0], L.shingle, roof);
  m.rect(a, b, yf - th, yf, f, L.board, trim);
  if (i) {
    m.face([b, yf, f, b, yf, 0, b - i, yt, 0], L.shingle, roof);
    m.face([a, yf, 0, a, yf, f, a + i, yt, 0], L.shingle, roof);
    m.face([b, yf - th, f, b, yf - th, 0, b, yf, 0, b, yf, f], L.board, trim);
    m.face([a, yf - th, 0, a, yf - th, f, a, yf, f, a, yf, 0], L.board, trim);
  } else {
    m.face([b, yf - th, f, b, yf - th, 0, b, yt, 0, b, yf, f], H.gable, H.gableCol, 0.9);
    m.face([a, yf - th, 0, a, yf - th, f, a, yf, f, a, yt, 0], H.gable, H.gableCol, 0.9);
  }
}
/** No porch: a stoop with a couple of steps, and a small roof over the door (hood: gable, flat or none). */
function stoop(m, H, F, s, hood, yMax) {
  m.on(F);
  const y = H.fnd, foot = Math.min(H.foot, m.ground(s, 1.3) - 0.1), w = 0.85, D = 1.15;
  m.box(s - w, s + w, foot, y, 0, D, H.stepLayer, H.stepCol, 'flrt', L.concrete, CONCRETE, 0.85);
  if (H.stepRail) for (const e of [-1, 1]) railing(m, s + e * (w - 0.05), 0, s + e * (w - 0.05), D - 0.05, y, y, IRON, 2);
  const yb = y + 2.35;
  if (hood === 'gable' && yMax - yb > 0.35) {
    const g = 0.95, tan = Math.min(0.85, (yMax - yb) / g);
    m.face([s - g, yb, D - 0.1, s + g, yb, D - 0.1, s, yb + g * tan, D - 0.1], H.gable, H.gableCol);
    m.box(s - g, s + g, yb - 0.16, yb, 0, D - 0.08, L.board, H.trim, 'flru');
    gableOut(m, s, g, g, yb + g * tan, tan, D - 0.1, () => 0, H, 0.18, 0.1);
    if (H.column === 'square') for (const e of [-1, 1]) m.post(s + e * (g - 0.12), D - 0.22, y, yb - 0.16, 0.16, 0.16, L.board, H.trim);
    else for (const e of [-1, 1]) bracket(m, H, s + e * (g - 0.12), yb - 0.16, D - 0.35, 0.75);
  } else if (hood === 'flat') {
    m.box(s - 1.1, s + 1.1, yb, yb + 0.18, 0, D + 0.15, L.board, H.trim, 'flrtu');
  }
  steps(m, H, s, D, y, 1.2, H.stepRail);
}
/** A knee brace under an eave: a wedge from the wall out to d. */
function bracket(m, H, s, y, d, h, t = 0.05) {
  if (m.low) return;
  m.fine = 1;
  const c = H.trim;
  m.face([s + t, y - 0.1, d, s + t, y - h, 0, s + t, y, 0, s + t, y, d], L.board, c);
  m.face([s - t, y - h, 0, s - t, y - 0.1, d, s - t, y, d, s - t, y, 0], L.board, c);
  m.face([s - t, y - h, 0, s + t, y - h, 0, s + t, y - 0.1, d, s - t, y - 0.1, d], L.board, c, 0.8);
  m.fine = 0;
}

/* ------------------------------------------ Houses ------------------------------------------ */
// Which kind a house is, from its storeys, roof, walls, and how far out from downtown it stands (the city grew
// outward: Queen Annes near the middle, bungalows round them, Capes and ramblers at the edges).
export const styleCount = {};
function styleOf(n, roof, front, tan, rise, mat, area, W, porched, km, r) {
  if (roof === 'flat') return n >= 2 && area > 130 && mat !== 0 && r < 0.8 ? 'flats' : 'modern';
  if (n >= 2) {
    if (area > 185 && mat !== 3 && r < (area > 230 ? 0.6 : 0.3)) return 'flats';
    if (roof === 'hip') return 'foursquare';
    if (front) return km < 4.6 && mat !== 1 && mat !== 2 && r < 0.7 ? 'victorian' : tan > 0.95 && !porched ? 'tudor' : 'craftsman';
    return (mat === 1 || mat === 2) && !porched && r < 0.6 ? 'tudor' : porched && r < 0.5 ? 'craftsman' : 'colonial';
  }
  if (rise < 1.75 || (rise < 2.3 && W > 11.5)) return 'rambler';
  if ((mat === 1 || mat === 2 || r < 0.12) && !porched && tan > 0.62 && r < 0.7) return 'tudor';
  if (!porched && !front && roof === 'gable' && mat !== 2 && (tan > 0.6 || km > 7)) return 'cape';
  return 'bungalow';
}

function houseGeo(m, h, env) {
  const [x10, z10, a100, w10, d10, e10, r10, kind, side, wc, rc, flags] = h;
  const { PAL, sidewalkAt } = env, x = x10 / 10, z = z10 / 10;
  const R = rand(x10 * 7919 + z10 * 104729), front = side >= 0 ? side : 2;
  const [Bx, Bz] = facing(a100 / 100, front), Fr = frames(x, z, Bx, Bz);
  const W = (front < 2 ? d10 : w10) / 10, D = (front < 2 ? w10 : d10) / 10;       // across the front, and front to back
  let eave = e10 / 10; const ridge = Math.max(eave, r10 / 10);
  const F = wallFrames(Fr, W, D), mat = (flags >> 2) & 3, chimney = flags & 1;
  // (no porch where it would stand on the sidewalk)
  const tight = sidewalkAt && [-0.45, 0, 0.45].some((k) => sidewalkAt(F[0].ox + F[0].tx * k * W + Bx * 2.6, F[0].oz + F[0].tz * k * W + Bz * 2.6));
  const porched = !!(flags & 2) && side >= 0 && !tight;
  // It stands level at the ground's middle height, its foundation showing down the slope
  let sum = 0, lo = Infinity, hi = -Infinity;
  for (const a of [-1, 1]) for (const b of [-1, 1]) {
    const g = env.groundH(x + a * W / 2 * Bz + b * D / 2 * Bx, z - a * W / 2 * Bx + b * D / 2 * Bz);
    sum += g; lo = Math.min(lo, g); hi = Math.max(hi, g);
  }
  m.y0 = sum / 4; m.ao = 1; m.glow = 0;
  const foot = lo - m.y0 - 0.2, area = W * D, km = Math.hypot(x + 700, z + 1250) / 1000;
  const roofKind = kind === 0 || ridge - eave < 0.35 ? 'flat' : kind === 3 ? 'hip' : 'gable';
  const gableFront = roofKind === 'gable' && (kind === 1) === (front < 2);        // its gable, not its eave, to the street
  const halfSpan = roofKind === 'hip' ? Math.min(W, D) / 2 : (gableFront ? W : D) / 2;
  let n = eave >= 7.9 ? 3 : eave >= 4.9 ? 2 : 1;
  if (roofKind === 'flat') n = eave >= 8.4 ? 3 : eave >= 5 ? 2 : 1;
  const style = styleOf(n, roofKind, gableFront, (ridge - eave) / halfSpan, ridge - eave, mat, area, W, porched, km, R());
  if (env.stats) styleCount[style] = (styleCount[style] || 0) + 1;
  const newer = style === 'rambler' || style === 'modern' || style === 'cape';
  const fnd = Math.max(newer ? 0.35 + R() * 0.2 : 0.55 + R() * 0.25, Math.min(hi - m.y0 + 0.22, 1.5));
  // The survey reads an eave from a few points, often a storey's half too high for a bungalow: bring it down towards
  // the top of the walls it must have, the ridge staying where it was measured
  if (roofKind !== 'flat') {
    const sweep = n === 1 && porched && !gableFront, want = fnd + (n === 1 ? (sweep ? 3.3 : 2.85) : n * 2.7);
    if (eave > want) eave = Math.max(want, eave - 0.85, ridge - halfSpan * 1.25);
    if (sweep && eave < want) eave = Math.min(want, Math.max(eave, ridge - halfSpan * 0.45));
  }
  const rise = ridge - eave, tan = rise / halfSpan, fh = (eave - fnd) / n, mir = R() < 0.5 ? -1 : 1;

  /* What it's made of */
  const lightTrim = TRIMS_LIGHT[Math.floor(R() * TRIMS_LIGHT.length)], darkTrim = TRIMS_DARK[Math.floor(R() * TRIMS_DARK.length)];
  let wallCol = PAL.houseWall[wc] || WHITE, wall = [L.clap, L.stucco, L.brick, L.shakes][mat];
  if (mat === 0 && (style === 'rambler' ? R() < 0.75 : style !== 'victorian' && R() < 0.3)) wall = L.wide;
  if (mat === 2) { if (R() < 0.3) wall = L.buff; wallCol = BRICKS[Math.floor(R() * BRICKS.length)]; }
  if (style === 'modern' && mat === 0 && R() < 0.45) wallCol = DARK_WALLS[Math.floor(R() * DARK_WALLS.length)];
  const pale = luma(wallCol) > 0.42;
  const darkChance = { tudor: 0.8, bungalow: 0.4, craftsman: 0.35, foursquare: 0.35, flats: 0.35, modern: 0.85 }[style] || 0.12;
  const trim = (pale || mat === 2) && R() < darkChance ? (style === 'modern' ? IRON : darkTrim) : lightTrim;
  let gable = wall, gableCol = wallCol;
  if (style === 'victorian' && R() < 0.65) { gable = L.fish; if (R() < 0.5) gableCol = tint(wallCol, 0.72); } else if (style === 'tudor' && (mat === 1 || R() < 0.5)) { gable = L.timber; if (mat !== 1) gableCol = CREAM; } else if (style === 'bungalow' || style === 'craftsman') {
    if (mat === 0 && R() < 0.5) { gable = L.shakes; if (R() < 0.6) gableCol = tint(wallCol, 0.7); } else if (mat === 2) { gable = L.stucco; gableCol = CREAM; } else if (mat === 1 && R() < 0.18) gable = L.timber;
  } else if (mat === 2 && R() < 0.6) { gable = L.wide; gableCol = lightTrim; }
  const fndLayer = newer || R() < 0.25 ? L.concrete : L.stone, fndCol = newer ? CONCRETE : STONES[Math.floor(R() * STONES.length)];
  const brickSteps = mat === 2 || R() < 0.15;
  const H = {
    R, F, W, D, fnd, foot, fh, n, roof: tint(PAL.houseRoof[rc] || CONCRETE, SHINGLE_LIFT), trim, soffit: tint(trim, luma(trim) > 0.4 ? 0.95 : 1.4),
    sash: style === 'modern' ? IRON : luma(trim) < 0.2 && R() < 0.45 ? lightTrim : trim,
    wall, wallCol, gable, gableCol, fndLayer, fndCol, skirt: style === 'victorian' && R() < 0.6 ? L.lattice : R() < 0.45 && mat !== 0 ? wall : fndLayer,
    stepLayer: brickSteps ? L.brick : L.concrete, stepCol: brickSteps ? WHITE : CONCRETE, stepRail: R() < 0.55 ? 2 : R() < 0.5 ? 1 : 0,
    pierLayer: mat === 1 && R() < 0.6 ? L.stucco : mat === 2 ? wall : R() < 0.5 ? L.brick : R() < 0.5 ? L.stone : L.buff, pierCol: WHITE,
    stackLayer: R() < 0.7 ? L.brick : L.buff, stackCol: BRICKS[Math.floor(R() * BRICKS.length)],
    column: 'square', kneeWall: R() < 0.55, deck: DECKS[Math.floor(R() * DECKS.length)], porchLight: R() < 0.6, fam: U.dh,
    doorCol: DOORS[Math.floor(R() * DOORS.length)],
  };
  if (H.pierLayer === L.stucco) H.pierCol = wallCol; else if (H.pierLayer === L.stone) H.pierCol = fndCol;
  const q = R();
  H.fam = { bungalow: q < 0.55 ? U.three : q < 0.75 ? U.six : U.dh, craftsman: q < 0.5 ? U.three : U.dh, foursquare: q < 0.45 ? U.dh : q < 0.75 ? U.six : U.three,
    tudor: q < 0.6 ? U.lead : U.six, colonial: q < 0.75 ? U.six : U.dh, cape: q < 0.6 ? U.six : U.dh, rambler: q < 0.6 ? U.slider : U.dh, modern: U.big,
    victorian: U.dh, flats: q < 0.6 ? U.dh : U.three }[style];
  H.column = { bungalow: q < 0.5 ? 'taper' : q < 0.75 ? 'pier' : 'square', craftsman: q < 0.45 ? 'taper' : q < 0.7 ? 'square' : 'pier', foursquare: q < 0.35 ? 'taper' : q < 0.65 ? 'square' : 'pier',
    victorian: 'turned', flats: 'pier', rambler: 'iron' }[style] || 'square';
  const doorUnit = style === 'modern' ? U.modern : style === 'tudor' ? U.plank : R() < 0.4 ? U.storm : U.craftsman;

  const lights = () => (R() < 0.42 ? 200 + R() * 55 : 0);        // a room's light, on or off after dark
  const yF = (i) => fnd + i * fh, sill = (i) => yF(i) + (fh > 2.5 ? 0.72 : 0.5), wh = Math.min(1.6, fh - (fh > 2.5 ? 0.72 : 0.5) - 0.22);

  /* ---- Walls ---- */
  const o = { bungalow: 0.62, craftsman: 0.55, foursquare: 0.65, tudor: 0.22, colonial: 0.3, cape: 0.22, rambler: 0.6, victorian: 0.38, flats: 0.5 }[style] || 0.3;
  const og = roofKind === 'gable' ? (style === 'tudor' || style === 'cape' || style === 'colonial' ? 0.15 : o * 0.8) : o;
  const eaveSide = (k) => roofKind !== 'gable' || (k % 2 === 0) !== gableFront;
  const flat = roofKind === 'flat', top = flat ? eave + 0.02 : eave;
  const wPorch = porched && (style !== 'modern' && style !== 'flats');
  const porchTop = yF(0) + Math.min(2.5, fh - 0.15);
  for (let k = 0; k < 4; k++) {
    m.on(F[k]);
    const w = (k % 2 ? D : W) / 2;
    m.rect(-w, w, foot, fnd, 0.02, fndLayer, fndCol, [0.5, 0.9]);
    if (k === 0 && wPorch && porchTop < top - 0.3) {
      m.glow = H.porchLight ? 40 : 0;
      m.rect(-w, w, fnd, porchTop, 0, wall, wallCol, 0.62);
      m.glow = 0;
      m.rect(-w, w, porchTop, top, 0, wall, wallCol, [1, 0.88]);
    } else m.rect(-w, w, fnd, top, 0, wall, wallCol, [0.94, flat ? 1 : 0.86]);
    if (!eaveSide(k)) {
      m.v0 = eave;
      m.face([-w, eave, 0, w, eave, 0, 0, ridge - 0.03, 0], gable, gableCol, [0.9, 0.9, 0.85]);
      m.v0 = 0;
      if (gable !== wall) m.rect(-w, w, eave - 0.1, eave + 0.1, 0.03, L.board, trim);
    }
    if (style !== 'modern') m.rect(-w, w, fnd - 0.06, fnd + 0.1, 0.035, L.board, wall >= L.brick && wall <= L.buff ? CONCRETE : trim, 0.95);
    m.fine = 1;
    if ((wall <= L.wide || wall === L.shakes) && style !== 'modern') for (const e of [-1, 1]) m.rect(e > 0 ? w - 0.11 : -w, e > 0 ? w : 0.11 - w, fnd + 0.1, top, 0.025, L.board, trim, [0.95, 0.88]);
    if (n > 1 && (style === 'foursquare' || style === 'craftsman' || style === 'victorian') && mat !== 2) m.rect(-w, w, yF(1) - 0.1, yF(1) + 0.1, 0.035, L.board, trim);
    m.fine = 0;
  }

  /* ---- Main roof ---- */
  if (flat) {
    const s = W / 2, d = D / 2;
    m.on(Fr.mid[0]);
    m.face([-s, eave - 0.3, d, s, eave - 0.3, d, s, eave - 0.3, -d, -s, eave - 0.3, -d], L.concrete, tint(PAL.houseRoof[rc] || CONCRETE, 1.1));
    for (let k = 0; k < 4; k++) {
      m.on(F[k]);
      const w = (k % 2 ? D : W) / 2;
      m.box(-w - 0.05, w + 0.05, eave - 0.16, eave + 0.06, -0.25, 0.05, L.board, style === 'modern' ? trim : wall === L.brick || wall === L.buff ? CONCRETE : trim, 'fbt');
    }
  } else if (roofKind === 'hip') {
    m.on(Fr.mid[W >= D ? 0 : 1]);
    hipRoof(m, Math.max(W, D) / 2, Math.min(W, D) / 2, eave, ridge, o, H);
  } else {
    m.on(Fr.mid[gableFront ? 1 : 0]);
    gableRoof(m, (gableFront ? D : W) / 2, (gableFront ? W : D) / 2, eave, ridge, o, og, H);
  }
  // The slope over a wall: y = eave - tan * d behind it (a hip's ends are as steep as its sides here)
  const underEave = eave - o * tan - 0.2, back = (y) => (y <= eave ? 0 : (eave - y) / tan);

  /* ---- The front ---- */
  m.on(F[0]);
  const a = W / 2, gs = eave + 0.3;                               // gs: the sill of a gable's windows
  let sD = 0;                                                      // the front door
  if (style === 'flats') flats(m, H, { porched, tight, lights, sill, wh, yF, underEave, doorUnit });
  else if (style === 'modern') modern(m, H, { eave, mir, lights, sill, wh, yF });
  else {
    const centre = style === 'colonial' || style === 'cape' ? 1 : style === 'bungalow' || style === 'foursquare' ? (R() < 0.35 ? 1 : 0) : 0;
    sD = centre && W > 6 ? 0 : mir * clamp(W * (0.2 + R() * 0.1), 0, a - 1.1);
    const vest = style === 'tudor' || (style === 'cape' && R() < 0.35);
    let gx = null;                                                 // a cross gable's reach along the front
    if (vest && n < 3) {
      // An entry gable: steep, one side sweeping lower, the door in it
      const wl = 1.25 + R() * 0.25, wr = 1.25 + (style === 'tudor' ? R() * 0.9 : 0), p = 0.55 + R() * 0.4, t = style === 'tudor' ? 1.25 + R() * 0.35 : 0.95;
      const yr = Math.min(fnd + 2.55 + Math.min(wl, wr) * t, ridge - 0.25), [l, r] = mir > 0 ? [wl, wr] : [wr, wl], low = foot;
      const s = clamp(sD, -a + l + 0.1, a - r - 0.1), yl = yr - l * t, yR = yr - r * t;
      sD = s;
      const mt = style === 'tudor' && mat === 1 && R() < 0.35 ? L.buff : wall, mc = mt === wall ? wallCol : WHITE;
      m.rect(s - l, s + r, low, fnd, p + 0.02, fndLayer, fndCol, [0.5, 0.9]);
      m.face([s - l, fnd, p, s + r, fnd, p, s + r, yR, p, s, yr, p, s - l, yl, p], mt, mc);
      m.box(s - l, s + r, low, Math.min(yl, yR) - 0.05, 0, p, mt, mc, 'lr');
      gableOut(m, s, l, r, yr, t, p, gableFront ? () => 0 : back, H, 0.16);
      if (style === 'tudor') {
        // a round-headed door in a stone arch
        const arch = (w, y1, q, layer, col, unit) => {
          const pts = [[-w, 0], [w, 0], [w, y1], [w * 0.72, y1 + w * 0.62], [0, y1 + w * 0.92], [-w * 0.72, y1 + w * 0.62], [-w, y1]];
          if (!unit) { m.face(pts.flatMap(([u, v]) => [s + u, fnd + v, q]), layer, col); return; }
          const k0 = m.nv, H1 = y1 + w * 0.92;
          m.room(7, 21); m.glow = H.porchLight ? 170 : 0;
          for (const [u, v] of pts) m.vert(s + u, fnd + v, q, 0, 0, 1, unit[1] + 0.5 + u / w * 0.49, v / H1 * 0.99, layer, col, 0.95);
          m.fan(k0, 7); m.glow = 0;
        };
        arch(0.72, 1.62, p + 0.03, L.stone, fndCol);
        arch(0.5, 1.6, p + 0.05, U.plank[0], tint(H.doorCol, 1.1), U.plank);
        if (yr - fnd > 4) m.unit(U.bath, s, fnd + 2.55, 0.5, 0.75, p + 0.03, H.sash);
      } else { door(m, H, s, fnd, p, doorUnit, H.doorCol, -mir); }
      m.on({ ...F[0], ox: F[0].ox + F[0].nx * p, oz: F[0].oz + F[0].nz * p });
      steps(m, H, s, 0, fnd, 1.3, H.stepRail);
      m.on(F[0]);
      gx = [s - l, s + r];
      H.stepEnd = p + 1.2;
    } else if (wPorch) {
      const glazed = style !== 'victorian' && R() < (style === 'craftsman' || style === 'foursquare' ? 0.3 : 0.42);
      const full = style !== 'colonial' && (R() < 0.72 || W < 7.4), pw = full ? W - 0.2 - R() * 0.5 : Math.max(3.4, W * 0.6), PD = glazed ? 2.1 + R() * 0.3 : 2 + R() * 0.4;
      const pc = full ? 0 : clamp(sD, -a + pw / 2 + 0.05, a - pw / 2 - 0.05), s0 = pc - pw / 2, s1 = pc + pw / 2;
      const onEave = !gableFront, P = { s0, s1, D: PD, kind: glazed ? 'glazed' : 'open', sD: clamp(sD, s0 + 0.9, s1 - 0.9), yB: fnd + 2.45, tan: Math.min(tan, 0.8) };
      if (n === 1 && onEave) {
        const from = { d0: o - 0.02, y0: eave - (o - 0.02) * tan + 0.015 };
        P.roof = 'sweep'; P.from = from; P.yB = Math.min(fnd + 2.45, from.y0 - 0.3);
      } else {
        P.yMax = n === 1 ? gs - 0.02 : Math.min(sill(1) - 0.05, yF(1) + 0.6);
        P.yB = Math.min(P.yB, P.yMax - 0.35);
        P.roof = style === 'bungalow' || style === 'craftsman' ? (R() < 0.6 ? 'gable' : 'hip') : style === 'victorian' ? (R() < 0.4 ? 'shed' : 'hip') : style === 'colonial' ? (R() < 0.5 ? 'flat' : 'gable') : 'hip';
        P.balcony = style === 'colonial';
      }
      porch(m, H, F[0], P);
      H.porchD = PD; H.ps = [s0, s1]; sD = P.sD;
    } else if (side >= 0) stoop(m, H, F[0], sD, style === 'rambler' || (n === 1 && !gableFront) ? 'none' : R() < 0.75 ? 'gable' : 'none', n > 1 ? sill(1) : gs);
    m.on(F[0]);
    if (!vest || n >= 3) { m.ao = wPorch ? 0.72 : 1; door(m, H, sD, fnd, 0, doorUnit, H.doorCol, -mir || 1); }
    // ground floor windows either side of the door
    const living = lights(), left = [-a + 0.45, gx ? gx[0] - 0.15 : sD - 0.95], right = [gx ? gx[1] + 0.15 : sD + 0.95, a - 0.45];
    const big = right[1] - right[0] > left[1] - left[0] ? right : left;
    if (style === 'victorian' && !wPorch && W > 6.5 && big[1] - big[0] > 2.8) {
      bay(m, H, F[0], (big[0] + big[1]) / 2, 2.8, 0.8, 0.7, fnd, (n > 1 && R() < 0.5 ? yF(2) - 0.35 : yF(1) - 0.1), wh, living);
      m.on(F[0]);
      const other = big === left ? right : left;
      windowGroup(m, H, ...other, sill(0), wh, living);
    } else for (const g of [left, right]) windowGroup(m, H, ...g, sill(0), wh, living, g === big);
    m.ao = 1;
    if (style === 'rambler' && mat !== 2 && R() < 0.5) {           // a brick or stone wainscot under the picture window
      const [b0, b1] = [big[0] - 0.4, big[1] + 0.4], l = R() < 0.5 ? L.brick : L.buff;
      m.box(Math.max(-a, b0), Math.min(a, b1), foot, sill(0) - 0.08, 0, 0.1, l, WHITE, 'flrt', L.concrete, CONCRETE);
    }
    // upstairs: over the ones below, a small one over the door
    for (let i = 1; i < n; i++) {
      const l1 = lights(), l2 = lights(), pair = R() < 0.5 && W > 7, q2 = clamp(W * 0.27, 1, a - 1.1);
      if (W < 6.2) { windowRow(m, H, H.fam, 2, 0, sill(i), 1, wh, l1); continue; }
      windowRow(m, H, H.fam, pair ? 2 : 1, -q2, sill(i), 1, wh, l1);
      windowRow(m, H, H.fam, pair ? 2 : 1, q2, sill(i), 1, wh, l2);
      if (W > (pair ? 8.6 : 7) && !(gx && gx[0] < 0.4 && gx[1] > -0.4)) R() < 0.5 ? m.unit(U.bath, 0, sill(i) + wh * 0.3, 0.68, wh * 0.7, 0.03, H.sash, l2) : style === 'colonial' && m.unit(H.fam, 0, sill(i), 1, wh, 0.03, H.sash, l2);
      if (style === 'colonial' && trim !== IRON) {                 // shutters
        m.fine = 1;
        const w2 = pair ? 0.97 : 0.5, sc = luma(wallCol) > 0.4 ? darkTrim : lightTrim;
        for (const c of [-q2, q2]) for (const e of [-1, 1]) m.rect(c + e * (w2 + 0.19) - 0.17, c + e * (w2 + 0.19) + 0.17, sill(i) + 0.08, sill(i) + wh - 0.08, 0.03, L.wide, sc);
        m.fine = 0;
      }
    }
  }

  /* ---- Gables: the attic's (or the upper half-storey's) windows, and brackets under a bungalow's eaves ---- */
  if (roofKind === 'gable') for (const k of gableFront ? [0, 2] : [1, 3]) {
    m.on(F[k]);
    const room = (y, w) => halfSpan * (ridge - y) / rise - w / 2 > 0.28, lit = lights(), porchY = k === 0 && wPorch && n === 1 ? gs : gs - 0.15;
    if (rise > 2.3 && room(porchY + 1.4, 1.9)) windowRow(m, H, H.fam === U.slider ? U.dh : H.fam, 2, 0, porchY, 0.98, 1.35, lit);
    else if (rise > 1.9 && room(porchY + 1.25, 0.95)) m.unit(H.fam === U.slider ? U.dh : H.fam, 0, porchY, 0.92, 1.2, 0.03, H.sash, lit);
    else if (rise > 1.3 && room(porchY + 0.7, 0.7)) m.unit(U.attic, 0, porchY, 0.7, 0.7, 0.03, H.sash);
    if ((style === 'bungalow' || style === 'craftsman') && k !== 2 && R() < 0.8) {
      for (const [s, y] of [[0, ridge], [halfSpan * 0.52, ridge - rise * 0.52], [-halfSpan * 0.52, ridge - rise * 0.52], [halfSpan - 0.1, eave + 0.1 * tan], [-halfSpan + 0.1, eave + 0.1 * tan]]) bracket(m, H, s, y - 0.2, og - 0.06, 0.6);
    }
  }

  /* ---- Dormers ---- */
  const dormerWin = (count) => (y, hh) => {
    const lit = lights();
    if (hh > 1.0) windowRow(m, H, H.fam === U.slider ? U.dh : H.fam, count, dormerAt, y, 0.9, Math.min(1.25, hh), lit, dormerD);
    else for (let i = 0; i < count; i++) m.unit(U.attic, dormerAt + (i - (count - 1) / 2) * 0.72, y, 0.74, hh, dormerD, H.sash, lit);
  };
  let dormerAt = 0, dormerD = 0;
  const addDormer = (k, s, w, hf, df, type, count) => {
    m.on(F[k]); dormerAt = s; dormerD = df + 0.03;
    dormer(m, s, w, hf, df, type, eave, tan, ridge, H, dormerWin(count));
  };
  if (!flat && rise > 2 && tan > 0.38) {
    if (style === 'foursquare' && roofKind === 'hip') {
      const type = R() < 0.75 ? 'hip' : 'gable';
      addDormer(0, 0, 0.95, 0.95, -Math.min(1.0, halfSpan * 0.28), type, 2);
      if (R() < 0.35) addDormer(mir > 0 ? 1 : 3, 0, 0.9, 0.9, -1.0, type, 2);
    } else if (style === 'cape') for (const e of [-1, 1]) addDormer(0, e * W * 0.27, 0.72, 1.35, -0.45, 'gable', 1);
    else if ((style === 'bungalow' || style === 'craftsman') && (!gableFront || roofKind === 'hip')) {
      const wide = W > 8 && R() < 0.6, type = roofKind === 'hip' ? 'hip' : R() < 0.5 ? 'gable' : 'shed';
      addDormer(0, 0, wide ? 1.5 : 1.05, 1.3, -Math.min(1.1, halfSpan * 0.25), type, wide ? 3 : 2);
    } else if (gableFront && (n > 1 || style === 'bungalow') && R() < 0.45) {
      addDormer(mir > 0 ? 1 : 3, D * (R() - 0.5) * 0.25, 1.5 + R(), 1.4, -0.5, R() < 0.6 ? 'shed' : 'gable', 2);
    } else if (style === 'colonial' && rise > 2.6 && R() < 0.35) for (const e of [-1, 1]) addDormer(0, e * W * 0.25, 0.6, 1.1, -0.6, 'gable', 1);
  }

  /* ---- Sides and back ---- */
  const chimSide = mir > 0 ? 3 : 1, outside = chimney && !flat && R() < 0.55;
  for (const k of [1, 2, 3]) {
    m.on(F[k]);
    const w = (k === 2 ? W : D) / 2, blocked = [];
    if (outside && k === chimSide) blocked.push([w * (gableFront || roofKind === 'hip' ? -0.05 : 0.22) , 0.95]);
    if (blocked.length) {
      const s = blocked[0][0], under = eaveSide(k);
      outsideChimney(m, H, s, foot, under ? Math.min(eave - 1.1, fnd + 2.3) : fnd + 2.4, ridge + (under ? 0.35 : 0.65));
    }
    if (k !== 2 && k !== chimSide && (style === 'bungalow' || style === 'foursquare' || style === 'victorian') && R() < 0.5) {
      const s = w * (R() * 0.5 - 0.1), v = style === 'victorian';
      bay(m, H, F[k], s, 2.6, v ? 0.7 : 0.5, v ? 0.65 : 0, fnd, Math.min(fnd + 2.45, underEave - 0.2, yF(1) - 0.1), wh, lights());
      blocked.push([s, 1.75]);
      m.on(F[k]);
    }
    let bd = 99;
    if (k === 2 || (k === chimSide && !outside && R() < 0.4)) {    // the back door, or a side one by the drive
      bd = k === 2 ? -mir * w * 0.5 : -w * 0.25; blocked.push([bd, 0.95]);
      door(m, H, bd, fnd, 0, U.storm, WHITE, 0);
      m.fine = 1;
      m.box(bd - 0.75, bd + 0.75, foot, fnd, 0, 1, L.concrete, CONCRETE, 'flrt');
      if (fnd > 0.5) m.box(bd - 0.75, bd + 0.75, foot, fnd * 0.5, 1, 1.35, L.concrete, CONCRETE, 'flrt');
      m.fine = 0;
    }
    const N = Math.max(1, Math.round(w * 2 / (3 + R() * 0.9))), kinds = Array.from({ length: N }, () => R());
    for (let i = 0; i < n; i++) {
      const lit = lights(), lit2 = lights();
      for (let j = 0; j < N; j++) {
        const s = -w + (j + 0.5) * 2 * w / N + (kinds[j] - 0.5) * 0.7;
        const t = i ? (kinds[j] * 7.7) % 1 : kinds[j];
        if (Math.abs(s) > w - 0.75) continue;
        if (blocked.some(([c, r], bi) => Math.abs(s - c) < r + 0.35 && (i === 0 || (bi === 0 && outside && k === chimSide)))) continue;
        const L2 = j < N / 2 ? lit : lit2, y = sill(i);
        if (style === 'modern' || H.fam === U.slider) { if (t > 0.25) m.unit(U.slider, s, y + wh * 0.35, 1.5, wh * 0.65, 0.03, H.sash, L2); } else if (t < 0.2) m.unit(U.bath, s, y + wh * 0.32, 0.68, wh * 0.68, 0.03, H.sash, L2);
        else if (t < 0.42 && w > 3) windowRow(m, H, H.fam, 2, s, y, 0.95, wh, L2);
        else if (t < 0.88) m.unit(H.fam, s, y, 0.98, wh, 0.03, H.sash, L2);
      }
    }
    // basement windows, where there's enough of the foundation showing
    if (style !== 'modern') {
      const unit = newer && R() < 0.5 ? U.block : U.hopper;
      for (let j = 0; j < Math.min(N, 3); j++) {
        const s = -w + (j + 0.5) * 2 * w / Math.min(N, 3) + 0.2, g = m.ground(s, 0.1);
        if (fnd - 0.08 - g < 0.42 || blocked.some(([c, r]) => Math.abs(s - c) < r + 0.3)) continue;
        m.unit(unit, s, fnd - 0.5, 0.82, 0.42, 0.045, unit === U.block ? WHITE : H.sash);
      }
    }
    // a downspout
    if (k !== 2 && !flat && eaveSide(k)) { m.fine = 1; m.box(w - 0.3, w - 0.21, m.ground(w - 0.25, 0.1), eave - 0.1, 0.01, 0.09, L.board, lightTrim, 'flr'); m.fine = 0; }
  }
  if (chimney && !flat && !outside) {
    m.on(Fr.mid[gableFront || (roofKind === 'hip' && D > W) ? 1 : 0]);
    const along = ((gableFront ? D : W) / 2) * (roofKind === 'hip' ? 0.15 : R() * 0.9 - 0.45), off = halfSpan * (0.12 + R() * 0.2) * -mir;
    stack(m, H, along, off, ridge - Math.abs(off) * tan - 0.5, ridge + 0.75, 0.36);
  }

  /* ---- The front yard ---- */
  if (side < 0) return;
  m.on(F[0]);
  const pd = H.porchD || H.stepEnd - 1.2 || 0, dW = pd + (H.porchD ? 0.05 : H.stepEnd ? 0 : style === 'modern' ? 1.4 : 1.15) + Math.max(0, Math.ceil((fnd - m.ground(sD, pd + 1.4)) / 0.18) - 1) * 0.29;
  if (style !== 'flats') walk(m, H.sD ?? sD, dW - 0.02, 1.15, sidewalkAt, 26);
  else walk(m, H.sD ?? 0, (H.porchD || 0) + 0.9, 1.4, sidewalkAt, 26);
  if (R() < 0.88) {
    const c1 = BUSHES[Math.floor(R() * BUSHES.length)], c2 = BUSHES[Math.floor(R() * BUSHES.length)], d = pd + 0.6, clipped = R() < 0.35 ? 1 : 0, sx = H.sD ?? sD;
    for (const e of [-1, 1]) {
      const from = 1.35, to = e > 0 ? a - sx : a + sx, len = to - from;
      if (len < 0.6 || R() < 0.12) continue;
      const count = clamp(Math.round(len / 1.35), 1, 3);
      for (let i = 0; i < count; i++) {
        const r = 0.42 + R() * 0.24;
        shrub(m, sx + e * (from + (i + 0.5) * len / count), d + R() * 0.15, r, r * (clipped ? 1.35 : 1.5 + R() * 0.5) * (H.porchD && H.column !== 'pier' ? 0.85 : 1), i % 2 ? c2 : c1, clipped);
      }
    }
  }
}

/** A duplex, triplex or fourplex: a door in the middle, and a porch at every floor, stacked, open or glazed in. */
function flats(m, H, { porched, tight, lights, sill, wh, yF, underEave, doorUnit }) {
  const { R, F, W, n, fnd, fh } = H, a = W / 2, wide = W > 9.5;
  // one stack of porches in the middle, or two either side of the door on a wide front
  const twin = wide && R() < 0.45, PD = 2, stacks = tight || (!porched && R() < 0.5) ? [] : twin ? [[-a + 0.25, -1.25], [1.25, a - 0.25]] : [[-Math.min(a - 0.2, wide ? 2.9 : 2.6), Math.min(a - 0.2, wide ? 2.9 : 2.6)]];
  const glazed = R() < 0.45, roofY = Math.min(yF(n) - 0.12, underEave - 0.05), flatTop = roofY - 0.3;
  H.sD = 0; H.porchD = stacks.length ? PD : 0;
  m.on(F[0]);
  let foot = H.foot;
  for (const s of [-a, a]) foot = Math.min(foot, m.ground(s, PD) - 0.1);
  for (const [s0, s1] of stacks) {
    for (const s of [s0 + 0.24, s1 - 0.24]) m.box(s - 0.24, s + 0.24, foot, flatTop, PD - 0.48, PD, H.pierLayer, H.pierCol, 'flrb');
    for (let i = 0; i < n; i++) {
      const y = yF(i), next = i + 1 < n ? yF(i + 1) - 0.22 : flatTop, mid = !twin && i === 0;
      m.box(s0, s1, i ? y - 0.22 : foot, y, 0, PD - 0.06, i ? L.board : H.fndLayer, i ? H.trim : H.fndCol, i ? 'flrtu' : 'flrt', i ? L.board : L.concrete, i ? H.deck : CONCRETE, 0.85);
      const closed = glazed && next - y > 1.75;
      if (closed && !mid) {
        const k = y + 0.75, lit = lights();
        m.box(s0 + 0.1, s1 - 0.1, y, k, 0, PD - 0.12, H.wall, H.wallCol, 'flr');
        m.box(s0 + 0.1, s1 - 0.1, k, next, 0, PD - 0.12, L.board, H.trim, 'flr');
        const c = Math.max(1, Math.floor((s1 - s0 - 1) / 0.85));
        for (let j = 0; j < c; j++) m.unit(U.dh, s0 + 0.5 + (s1 - s0 - 1) * (j + 0.5) / c, k - 0.02, (s1 - s0 - 1) / c + 0.02, next - k - 0.1, PD - 0.1, H.sash, lit);
      } else if (!mid) {
        railing(m, s0 + 0.45, PD - 0.24, s1 - 0.45, PD - 0.24, y, y, H.trim);
        railing(m, s0 + 0.24, 0, s0 + 0.24, PD - 0.45, y, y, H.trim); railing(m, s1 - 0.24, 0, s1 - 0.24, PD - 0.45, y, y, H.trim);
      }
      if (!closed) {
        m.ao = 0.72;
        const s = (s0 + s1) / 2;
        if (i || twin) { m.unit(U.storm, s - 0.8, y, 0.95, 2.05, 0.03, H.trim, 0); windowGroup(m, H, s, s1 - 0.3, sill(i), wh, lights()); }
        m.ao = 1;
      }
    }
    m.box(s0 - 0.25, s1 + 0.25, flatTop, roofY, 0, PD + 0.25, L.board, H.trim, 'flrtu', L.shingle, H.roof);
  }
  if (!stacks.length) stoop(m, H, F[0], 0, 'gable', sill(1) - 0.05);
  else if (twin) {
    m.box(-0.95, 0.95, foot, fnd, 0, 1.2, H.stepLayer, H.stepCol, 'flrt', L.concrete, CONCRETE);
    m.box(-1.2, 1.2, fnd + 2.45, fnd + 2.62, 0, 1.3, L.board, H.trim, 'flrtu');
    steps(m, H, 0, 1.2, fnd, 1.3, 2);
    H.porchD = 1.2;
  } else steps(m, H, 0, PD - 0.04, fnd, 1.4, 2);
  m.on(F[0]);
  door(m, H, 0, fnd, 0, doorUnit, H.doorCol, 1);
  for (let i = 1; i < n; i++) if (twin || !stacks.length) m.unit(U.bath, 0, sill(i) + 0.3, 0.8, wh - 0.2, 0.03, H.sash, lights());
  // the walls beside the porches
  for (let i = 0; i < n; i++) for (const e of [-1, 1]) {
    if (twin) continue;
    const from = stacks.length ? stacks[0][1] + 0.25 : 1.1, s0 = e > 0 ? from : -a + 0.35, s1 = e > 0 ? a - 0.35 : -from;
    windowGroup(m, H, s0, s1, sill(i), wh, lights(), true);
    if (stacks.length && !glazed && i === 0) windowGroup(m, H, e > 0 ? 0.9 : -from + 0.2, e > 0 ? from - 0.2 : -0.9, sill(0), wh, lights());
  }
}

/** New infill: a flat roof, a volume pushed forward in cedar or dark panels, black-framed glass, a slab over the door. */
function modern(m, H, { eave, mir, lights, sill, wh, yF }) {
  const { R, F, W, n, fnd, foot } = H, a = W / 2, split = mir * W * (0.05 + R() * 0.12);
  m.on(F[0]);
  const cedar = R() < 0.6, lay = cedar ? L.cedar : R() < 0.5 ? L.wide : L.board, col = cedar ? [0.95, 0.9, 0.85] : DARK_WALLS[Math.floor(R() * DARK_WALLS.length)];
  // the pushed-out part covers one side of the front, upstairs over the way in
  const [s0, s1] = mir > 0 ? [-a + 0.05, split] : [split, a - 0.05], y0 = n > 1 && R() < 0.6 ? yF(1) - 0.25 : foot, p = 0.7;
  m.box(s0, s1, y0, eave + 0.12, 0, p, lay, col, 'flrtu', L.concrete, CONCRETE);
  m.rect(s0 - 0.02, s1 + 0.02, eave + 0.02, eave + 0.16, p + 0.02, L.board, IRON);
  const sD = mir > 0 ? split + 0.95 : split - 0.95, sideW = mir > 0 ? [split + 1.75, a - 0.35] : [-a + 0.35, split - 1.75];
  H.sD = sD;
  for (let i = 0; i < n; i++) {
    const lit = lights(), out = yF(i) > y0 - 0.5, h = Math.min(wh + 0.35, H.fh - 0.5);
    const w = Math.min(s1 - s0 - 0.5, 3.4), r = mir > 0 ? sideW : sideW;
    if (w > 1) m.unit(U.big, (s0 + s1) / 2, sill(i) - 0.25, w, h, (out ? p : 0) + 0.03, IRON, lit);
    if (r[1] - r[0] > 0.8) m.unit(U.big, (r[0] + r[1]) / 2, sill(i) - 0.25, Math.min(2.6, r[1] - r[0]), h, 0.03, IRON, lights());
    if (i) m.unit(U.slider, sD, sill(i) + 0.4, 1.3, h - 0.65, 0.03, IRON, lit);
  }
  door(m, H, sD, fnd, 0, U.modern, H.doorCol, mir);
  stoop(m, H, F[0], sD, 'flat', 0);
}

/* ------------------------------------------ Garages ------------------------------------------ */
function garageGeo(m, g, env) {
  const [x10, z10, a100, w10, d10, h10, wc, side] = g, { PAL } = env;
  const x = x10 / 10, z = z10 / 10, Ht = h10 / 10, R = rand(x10 * 7919 + z10 * 104729);
  const [Bx, Bz] = facing(a100 / 100, side), Fr = frames(x, z, Bx, Bz);
  const W = (side < 2 ? d10 : w10) / 10, D = (side < 2 ? w10 : d10) / 10, F = wallFrames(Fr, W, D);
  let sum = 0, lo = Infinity;
  for (const a of [-1, 1]) for (const b of [-1, 1]) { const q = env.groundH(x + a * W / 2 * Bz + b * D / 2 * Bx, z - a * W / 2 * Bx + b * D / 2 * Bz); sum += q; lo = Math.min(lo, q); }
  m.y0 = sum / 4; m.ao = 1; m.glow = 0;
  const foot = lo - m.y0 - 0.15, eave = Math.max(2.35, Ht - 0.9), ridge = Math.max(eave + 0.5, Ht), seen = (wc >> 8) - 1;
  const wallCol = PAL.boxWall[wc & 255] || WHITE, r = R(), wall = r < 0.45 ? L.clap : r < 0.72 ? L.wide : L.stucco;
  const roof = tint(seen >= 0 && PAL.houseRoof[seen] ? PAL.houseRoof[seen] : PAL.houseRoof[((wc & 255) + 3) % PAL.houseRoof.length], SHINGLE_LIFT);
  const trim = luma(wallCol) > 0.4 && R() < 0.2 ? TRIMS_DARK[Math.floor(R() * TRIMS_DARK.length)] : WHITE, H = { roof, trim, soffit: WHITE, sash: trim, R };
  const hip = R() < 0.18, across = (W >= D) === (R() < 0.85);           // the ridge mostly along its length
  const X = (across ? W : D) / 2, Z = (across ? D : W) / 2, yr = Math.min(ridge, eave + Z * 1.0);
  for (let k = 0; k < 4; k++) {
    m.on(F[k]);
    const w = (k % 2 ? D : W) / 2;
    m.rect(-w, w, foot, eave, 0, wall, wallCol, [0.62, 0.92]);
    if (!hip && (k % 2 === 0) !== across) m.face([-w, eave, 0, w, eave, 0, 0, yr - 0.03, 0], wall, wallCol, 0.9);
    if (wall !== L.stucco) { m.fine = 1; for (const e of [-1, 1]) m.rect(e > 0 ? w - 0.1 : -w, e > 0 ? w : 0.1 - w, foot, eave, 0.025, L.board, trim, [0.7, 0.9]); m.fine = 0; }
  }
  m.on(Fr.mid[across ? 0 : 1]);
  if (hip && X >= Z) hipRoof(m, X, Z, eave, yr, 0.3, H, 0.13); else gableRoof(m, X, Z, eave, yr, 0.3, 0.22, H, 0.13);
  // Its doors: one wide one, two single ones, or one
  m.on(F[0]);
  const doorCol = R() < 0.7 ? WHITE : tint(trim === WHITE ? wallCol : trim, 1), dl = R() < 0.4 ? L.garageLites : L.garage, dh = Math.min(2.15, eave - 0.2);
  const list = W >= 7 && R() < 0.45 ? [[-W / 4, 2.6], [W / 4, 2.6]] : W >= 5.4 ? [[0, 4.88]] : [[0, Math.min(2.7, W - 0.6)]];
  if (W < 2.4) return;
  for (const [s, w] of list) {
    m.rect(s - w / 2 - 0.12, s + w / 2 + 0.12, -0.02, dh + 0.12, 0.02, L.board, trim, 0.92);
    const k0 = m.nv, u = Math.max(1, Math.round(w / 0.6125)) / 8;
    m.room(4, 6);
    m.vert(s - w / 2, 0, 0.04, 0, 0, 1, 0.004, 0.004, dl, doorCol, 0.9); m.vert(s + w / 2, 0, 0.04, 0, 0, 1, u - 0.004, 0.004, dl, doorCol, 0.9);
    m.vert(s + w / 2, dh, 0.04, 0, 0, 1, u - 0.004, 0.996, dl, doorCol, 0.9); m.vert(s - w / 2, dh, 0.04, 0, 0, 1, 0.004, 0.996, dl, doorCol, 0.9);
    m.fan(k0, 4);
  }
  // The apron out to the alley, or the drive to the street
  const last = list[list.length - 1], span = last[0] * 2 + last[1] + 0.5;
  walk(m, 0, 0, span, env.pavedAt, 9, 3.2);
  // a side door and a window towards the house
  for (const k of [1, 3]) {
    if (R() < 0.5) continue;
    m.on(F[k]);
    if (D > 4) m.unit(U.attic, D * 0.18, 1.1, 0.72, 0.72, 0.03, trim);
    if (R() < 0.5) { m.rect(-D * 0.2 - 0.52, -D * 0.2 + 0.52, 0, 2.14, 0.02, L.board, trim); m.unit(U.storm, -D * 0.2, 0, 0.88, 2.02, 0.035, WHITE); }
  }
}

/** A piece's houses and garages: { position, normal, uv, la, color, index, core (how much of the index the far view needs), sphere }. */
export function buildHouses(T, env) {
  const m = new Mesh(env.groundH, 1024 + T.h.length * 950 + T.g.length * 160);
  m.low = !!env.low;
  for (const h of T.h) houseGeo(m, h, env);
  // Where a garage's apron ends: at a street or its sidewalk, or at one of the alleys OpenStreetMap has (paths 4.2 m wide)
  const alleys = [];
  for (const r of T.rd || []) if (r[1] === 42 && r[0] === 14) {
    for (let k = 7; k + 3 < 7 + r[6] * 2; k += 2) alleys.push([r[k] / 10, r[k + 1] / 10, r[k + 2] / 10, r[k + 3] / 10]);
  }
  const pavedAt = env.sidewalkAt && ((x, z) => env.sidewalkAt(x, z) || alleys.some(([ax, az, bx, bz]) => {
    if ((x < ax - 2 && x < bx - 2) || (x > ax + 2 && x > bx + 2) || (z < az - 2 && z < bz - 2) || (z > az + 2 && z > bz + 2)) return false;
    const dx = bx - ax, dz = bz - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
    return Math.hypot(x - ax - dx * t, z - az - dz * t) < 2;
  }));
  const genv = { ...env, pavedAt };
  for (const g of T.g) garageGeo(m, g, genv);
  return m.arrays();
}
