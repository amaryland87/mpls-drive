// Minneapolis's big buildings: which kind each one is (a brick commercial block, a walk-up, a North Loop warehouse, a
// five-over-one, a precast slab, a glass tower...), its walls and roof as they're seen from across town (mass, built
// with the tile), and what goes on them close to (dress, with a piece's detail): cornices and corbelling, stone
// sills and bases, sunrooms, balconies, fire escapes, loading docks, rooftop plant and water tanks, and the ground
// floors (mpls-shops.js). No three.js: it runs in mpls-worker.js.
//
// (The first 28 layers have their pictures' tops at v = 0, so on a wall they'd stand on their heads; the ones from 28 on
// are turned the right way up as they load, js/mpls-shopmat.js.)
//
// mass() puts a building's street-level band in a mesh of its own (base), which the page hides once the piece's
// detail, with the real shopfronts in it, has come (mpls-city.js), so a doorway can be set back into the wall.
import { ShapeUtils, Vector2 } from './mpls-shapeutils.js';
import { groundH, outOfStreets } from './mpls-geo.js';
import { ringsOf, tidy, signedArea, inRing, Neighbours, wallsOf, streetsOf, shopOfHouse, hex, mul, rand } from './mpls-walls.js';
import { setShops, assignShops, shopLine, neon } from './mpls-shops.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const blend = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
/* -------------------------------- Layers --------------------------------
   The facade array's layers: the first 28 are mpls-geo.js LAYER (tools/make_textures.py), and these come after them
   (tools/make_shop_textures.py LAYERS, in its order).                                                             */
export const F2 = 28;
const NAMES = ['commRed', 'commBuff', 'commBrown', 'wareRed', 'wareCream', 'walkRed', 'walkBuff', 'modLight', 'modWood', 'modMetal', 'concPunch', 'concFin',
  'glassBlue', 'glassBronze', 'glassGrid', 'stonePier', 'brickDark', 'brickBuff', 'brickBrown', 'brickOld', 'brickOrange', 'limestone', 'corrugated', 'fibre',
  'planks', 'canvas', 'cornice', 'louvre', 'shopPanel', 'dockDoor', 'entryDoor', 'spandrel'];
export const L = Object.fromEntries(NAMES.map((n, i) => [n, F2 + i]));
Object.assign(L, { brickLite: 10, concrete: 11, storefront: 4, sidingWin: 5, siding: 6, shingles: 12, gravel: 13, wood: 14, metal: 18 });      // (metal: the plain painted layer, which takes any colour)
/** The metres one tile of a layer covers. */
export const SIZE = [];
[[2.4, 3.6], [2.4, 3.6], [3, 3.6], [1.5, 3.6], [4.8, 4.5], [2.4, 2.9], [2.4, 2.9], [3, 2.6], [2.4, 2.9], [2.4, 3.6], [2.4, 3.6], [3, 3.6], [2, 2], [4, 4], [2.4, 1.8], [1, 1]]
  .forEach((s, i) => { SIZE[i] = s; });
SIZE[18] = [1, 1];
[[3, 4], [3.6, 4], [4.2, 4], [4.2, 4.4], [3.4, 4.2], [3.2, 3], [2.7, 3], [3.6, 3.1], [3.2, 3.1], [3.4, 3.1], [3, 3.6], [1.8, 3.7], [1.5, 3.9], [1.6, 3.8], [3, 4], [2.6, 3.7],
  [2.2, 2.2], [2.2, 2.2], [2.2, 2.2], [2.2, 2.2], [3.3, 3.3], [2.4, 2.4], [2, 2], [2.4, 3.1], [2, 2], [1.2, 1.2], [1.2, 0.8], [1.2, 1.2], [1.2, 0.6], [3, 3.2], [1.1, 2.3], [1.5, 1.5]]
  .forEach((s, i) => { SIZE[F2 + i] = s; });

const C = {
  white: hex('#ffffff'), stone: hex('#d9d0bc'), conc: hex('#c9c5bc'), black: hex('#26282b'), dark: hex('#3b3e42'), steel: hex('#8b9095'), galv: hex('#b9bec2'),
  bronze: hex('#4a3b30'), green: hex('#5f7d6d'), cream: hex('#e4d9bf'), rust: hex('#7a4a34'), tar: hex('#4b4a48'), tank: hex('#8a6a4c'),
};
const CORNICE_COLS = ['#e4d9bf', '#5b3a2e', '#3f4c46', '#7b8b80', '#8c7a5e', '#2f3336', '#b8a88a'].map(hex);
const PANELS = ['#f2f1ec', '#d9d6ce', '#8a8d90', '#4a4e53', '#b7a88c', '#c98f3c', '#8c3b2c', '#3d5568', '#6d7f6c'].map(hex);
const ROOF_GREY = ['#a8a59e', '#b9b5ad', '#9d9a94', '#c4c0b6', '#8f8d88'].map(hex);

/* -------------------------------- The city ------------------------------- */
const PAL = { walls: [], roofs: [], odd: [] };
let STREETS = null, SKY = [], HOUSES = new Set();
export function setBuildingPalette(index) {
  PAL.walls = index.walls.map(hex);
  PAL.roofs = (index.roofs || []).map(hex);
  // Colours OpenStreetMap gives (rather than the baker's own near-white tints for brick and concrete) paint the wall
  PAL.odd = index.walls.map((h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); return Math.max(...c) - Math.min(...c) > 62 || Math.max(...c) < 170; });
}
/** The street graph and the shops (data/roads.json, data/shops.json), before any tile is built. */
export function setCityFronts(roads, shops) {
  STREETS = roads ? streetsOf(roads) : null;
  setShops(shops);
  SKY = shops?.sky || [];
  HOUSES = new Set((shops?.h || []).map((h) => h[0] + ',' + h[1]));
}
/** A tile's data with the small shops that were baked as houses made buildings (before buildTile and its collision). */
export function shopsFromHouses(data) {
  if (!HOUSES.size) return;
  const keep = [];
  for (let i = 0; i < data.h.length; i += 12) {
    if (HOUSES.has(data.h[i] + ',' + data.h[i + 1])) data.b.push(shopOfHouse(data.h.slice(i, i + 12)));
    else for (let k = 0; k < 12; k++) keep.push(data.h[i + k]);
  }
  data.h = keep;
}

/**
 * Fronts mapped a little way into the roadway (the maps' streets are as wide as their class) moved back clear of it,
 * in the records themselves, so they're drawn, hit and mapped alike. One that a street really goes through stays put.
 */
export function clearFronts(data) {
  for (const b of data.b) {
    if (b[3] >= 30 || b[5] < 1) continue;
    const H = b[2] / 10, raw = [];
    for (let i = 0; i < b[6]; i++) raw.push([b[7 + i * 2], b[8 + i * 2]]);
    if (raw.every((p, i) => { const q = raw[(i + 1) % raw.length], f = outOfStreets(p, q, H); return f.length === 1 && f[0][0] === 0 && f[0][1] === 1; })) continue;
    const r = tidy(raw), n = r.length;                     // (a front in one piece, so it moves as one)
    if (n < 3) continue;
    const whole = signedArea(r), free = (p, q) => outOfStreets(p, q, H).reduce((s, [t0, t1]) => s + t1 - t0, 0);
    const bad = r.map((p, i) => [free(p, r[(i + 1) % n]), i]).filter(([f]) => f < 0.5).sort((p, q) => p[0] - q[0]);
    let moved = 0;
    for (const [, i] of bad) {
      const p = r[i], q = r[(i + 1) % n], l = Math.hypot(q[0] - p[0], q[1] - p[1]), s = Math.sign(whole);
      if (l < 1.5) continue;
      const nx = -(q[1] - p[1]) / l * s, nz = (q[0] - p[0]) / l * s;                // inwards
      for (let d = 0.5; d <= 4; d += 0.5) {
        const P0 = [p[0] + nx * d, p[1] + nz * d], Q0 = [q[0] + nx * d, q[1] + nz * d];
        if (free(P0, Q0) < 0.97) continue;
        const t = r.map((v, k) => (k === i ? P0 : k === (i + 1) % n ? Q0 : v)), a = signedArea(t) / whole;
        const turned = t.some((v, k) => { const w = t[(k + 1) % n], v0 = r[k], w0 = r[(k + 1) % n]; return (w[0] - v[0]) * (w0[0] - v0[0]) + (w[1] - v[1]) * (w0[1] - v0[1]) <= 0; });
        if (a > 0.6 && a <= 1.02 && !turned) { r[i] = P0; r[(i + 1) % n] = Q0; moved = Math.max(moved, d); }
        break;
      }
    }
    if (!moved) continue;
    b.splice(6, 1 + raw.length * 2, n, ...r.flat());
    b.moved = moved;
  }
}

// Where the old warehouses stand: the North Loop, the Mill District and the Northeast riverfront
const OLD = [[-1180, -2330, 760], [-1650, -2650, 420], [235, -1500, 420], [330, -2650, 380]];
const oldTown = (x, z) => OLD.some(([ox, oz, r]) => Math.hypot(x - ox, z - oz) < r);

const GATE = 5;                                            // a portal's height over a street
/** A tile's buildings, looked over together: their walls, which face a street, which are shops, and what kind each is. */
export function survey(records) {
  const near = new Neighbours(), items = [];
  for (const b of records) {
    const it = { fac: b[0], tint: b[1], H: b[2] / 10, H0: b[3] / 10, flags: b[4], rings: ringsOf(b), moved: b.moved || 0 };
    // Neighbours and stacked 3D parts often share a wall line. Pull each one in a few centimetres, taller ones more,
    // so no two walls ever sit in the same plane and flicker.
    let cx = 0, cz = 0, rad = 0;
    for (const [x, z] of it.rings[0]) { cx += x / it.rings[0].length; cz += z / it.rings[0].length; }
    for (const [x, z] of it.rings[0]) rad += Math.hypot(x - cx, z - cz) / it.rings[0].length;
    const k = 1 - (0.04 + it.H * 0.0015) / Math.max(4, rad);
    for (const r of it.rings) for (const p of r) { p[0] = cx + (p[0] - cx) * k; p[1] = cz + (p[1] - cz) * k; }
    Object.assign(it, { cx, cz, rad, area: Math.abs(it.rings.reduce((s, r) => s + signedArea(r), 0)), seed: Math.abs(Math.round(cx * 31 + cz * 17)) + 1 });
    let sum = 0, lo = Infinity;
    for (const [x, z] of it.rings[0]) { const h = groundH(x, z); sum += h; lo = Math.min(lo, h); }
    it.y0 = sum / it.rings[0].length;
    it.foot = lo - it.y0 < -0.05 ? lo - it.y0 - 0.15 : 0;
    near.add(it);
    items.push(it);
  }
  for (const it of items) if (it.H0 < 3) {
    it.walls = wallsOf(it, STREETS, near);
    // Where it stands over a roadway it's driven through (its collision's open there, mpls-geo.js), so there's a portal
    for (const w of it.walls) {
      const ground = outOfStreets(w.a, [w.a[0] + w.ux * w.len, w.a[1] + w.uz * w.len], it.H);
      if (ground.length !== 1 || ground[0][0] > 0 || ground[0][1] < 1) { w.ground = ground; it.gate = Math.min(GATE, Math.max(0, it.H - 0.8)); }
    }
  }
  assignShops(items);
  for (const it of items) style(it);
  return items;
}

/** What kind of building: its wall layer (up), the same without windows (plain), storey and ground floor heights, trim. */
function style(it) {
  const R = rand(it.seed), { H, area, fac } = it, tint = PAL.walls[it.tint] || C.white, odd = PAL.odd[it.tint];
  const seen = (it.flags >> 2) - 1;                       // the roof's colour in the aerial photo
  it.roof = seen >= 0 && PAL.roofs[seen] ? PAL.roofs[seen] : ROOF_GREY[Math.floor(R() * 5)];
  const soft = (t) => blend(C.white, tint, t);
  const S = it.st = { kind: 'plain', up: L.brickLite, plain: L.brickLite, col: tint, trim: C.stone, gf: 0, ground: null, parapet: 0.9, cornice: 'coping', dark: false };
  const set = (o) => Object.assign(S, o);
  if (it.H0 >= 3) { set({ kind: it.H - it.H0 < 1.5 ? 'canopy' : fac === 3 && H <= 12 ? 'bridge' : 'raised' }); }
  if (it.H0 >= 3 && S.kind !== 'raised') return;
  const hasShops = it.walls && it.walls.some((w) => w.shops.length), shop = (it.flags & 1) === 1 || hasShops;
  const old = oldTown(it.cx, it.cz);
  if ((fac === 5 || fac === 6) && !hasShops) {
    set({ kind: H < 12 && area < 620 ? 'pitched' : 'clapboard', up: fac === 5 ? L.sidingWin : L.siding, plain: L.siding, parapet: H > 5 ? 0.35 : 0, cornice: H > 5 ? 'coping' : null, trim: C.white });
  } else if (fac === 11 && area > 900 && H > 7) {
    set({ kind: 'ramp', up: L.concrete, plain: L.concrete, parapet: 1.1 });
  } else if (fac >= 9 && fac <= 11 && !hasShops) {
    const lay = fac === 11 ? L.concrete : odd ? L.brickLite : fac === 9 ? L.brickOrange : L.brickBuff;
    set({ kind: H > 6 && area > 700 ? 'works' : 'plain', up: lay, plain: lay, col: fac === 11 ? tint : odd ? tint : soft(0.6) });
  } else if (fac === 3) {
    const k = (it.tint + it.seed) % 3, dark = Math.max(...tint) < 0.35;
    set({ kind: 'glass', up: odd ? L.glassBlue : k === 0 ? L.glassGrid : k === 1 || !dark ? L.glassBlue : L.glassBronze, plain: L.spandrel, col: odd ? blend(C.white, tint, 0.5) : tint, trim: C.galv, parapet: 1.2, cornice: 'metal-edge' });
    if (!odd && it.seed % 5 === 0) S.up = L.glassBronze;
  } else if (fac === 2) {
    set({ kind: 'concrete', up: [L.concPunch, L.concFin][it.seed % 2], plain: L.concrete, trim: C.conc });
  } else if (H >= 40) {
    const lay = odd ? L.brickLite : [L.stonePier, L.concPunch, L.stonePier, L.walkRed][it.seed % 4];
    set({ kind: 'tower', up: odd ? L.stonePier : lay, plain: lay === L.walkRed ? L.brickOrange : lay === L.concPunch ? L.concrete : L.limestone, col: odd ? tint : soft(0.35), parapet: 1.2, cornice: 'stone' });
  } else if (H >= 14 && area > 500 && !(old && it.seed % 10 < 7) && it.seed % 10 < 7) {
    set({ kind: 'modern', up: L.modLight, plain: L.fibre, col: PANELS[it.seed % 3], alt: PANELS[3 + it.seed % 6], trim: C.black, parapet: 0.7, cornice: it.seed % 3 ? 'coping' : 'metal-edge' });
  } else if (H >= 8.5 && area > 420 && (old ? it.seed % 10 < 9 : H > 11 && it.seed % 10 < 3)) {
    const red = fac === 0 || it.seed % 3 === 0;
    set({ kind: 'warehouse', up: odd || !red ? L.wareCream : L.wareRed, plain: odd || !red ? L.brickLite : L.brickOld, col: odd ? tint : red ? soft(0.5) : blend(C.cream, tint, 0.4), cornice: it.seed % 2 ? 'corbel' : 'metal' });
  } else if (!shop && H >= 7 && area < 1500) {
    const red = fac === 0;
    set({ kind: 'walkup', up: odd ? L.wareCream : red ? L.walkRed : L.walkBuff, plain: odd ? L.brickLite : red ? L.brickOrange : L.brickBuff, col: odd ? tint : soft(0.5), cornice: it.seed % 3 === 0 ? 'metal' : 'corbel' });
    if (odd) S.up = L.walkBuff, S.col = blend(C.white, tint, 0.6);
  } else {
    const k = odd ? 4 : fac === 0 ? (it.seed % 4 === 0 ? 2 : 0) : it.seed % 3 === 0 ? 2 : 1;
    const [up, plain] = [[L.commRed, L.brickDark], 0, [L.commBrown, L.brickBrown], 0, [L.wareCream, L.brickLite]][k] || [L.commBuff, L.brickBuff];
    set({ kind: 'commercial', up, plain, col: odd ? tint : soft(fac === 0 ? 0.6 : 0.4), cornice: ['metal', 'corbel', 'corbel', 'coping'][it.seed % 4] });
  }
  // The street floor: shopfronts, or the glazed lobby of a tower or a block of flats
  if (shop && S.kind !== 'ramp') set({ ground: 'shops', gf: H < 6 ? H : Math.min(4.6, H * 0.52) });
  else if (H >= 14 && ['glass', 'tower', 'concrete', 'modern'].includes(S.kind) && it.walls && it.walls.some((w) => w.front)) set({ ground: 'lobby', gf: H > 40 ? 6 : 4.4 });
  if (it.H0 >= 3) set({ kind: 'raised', ground: null, gf: 0 });
  if (hasShops && H < 6) S.cornice = it.seed % 2 ? 'corbel' : 'coping';
}

/* ----------------------------- Drawing kit -----------------------------
   A wall w's own frame: t metres along it, y up from the building's level, o metres out.                          */
export const P = (w, t, y, o = 0) => [w.a[0] + w.ux * t + w.nx * o, y, w.a[1] + w.uz * t + w.nz * o];
/** A flat panel on a wall. uv: [u0, u1, v0, v1] in tiles (else the layer at its own size); ao: [foot, top]. */
export function pane(G, w, t0, t1, y0, y1, o, lay, col, uv = null, ao = null) {
  if (t1 - t0 < 0.01 || y1 - y0 < 0.01) return;
  const [sw, sh] = SIZE[lay], [u0, u1, v0, v1] = uv || [t0 / sw, t1 / sw, y0 / sh, y1 / sh];
  G.quad(P(w, t0, y0, o), P(w, t1, y0, o), P(w, t1, y1, o), P(w, t0, y1, o), [u0, v0], [u1, v0], [u1, v1], [u0, v1], lay, col, ao ? [ao[0], ao[0], ao[1], ao[1]] : null);
}
/** A box standing out from a wall, from o0 to o1: front, ends, top and underside ('f', 'e', 't', 'b'). */
export function block(G, w, t0, t1, y0, y1, o0, o1, lay, col, faces = 'fetb') {
  const [sw, sh] = SIZE[lay], q = (a, b, c, d, lu, lv) => G.quad(a, b, c, d, [0, 0], [lu / sw, 0], [lu / sw, lv / sh], [0, lv / sh], lay, col);
  if (faces.includes('f')) pane(G, w, t0, t1, y0, y1, o1, lay, col);
  if (faces.includes('e')) {
    q(P(w, t0, y0, o0), P(w, t0, y0, o1), P(w, t0, y1, o1), P(w, t0, y1, o0), o1 - o0, y1 - y0);
    q(P(w, t1, y0, o1), P(w, t1, y0, o0), P(w, t1, y1, o0), P(w, t1, y1, o1), o1 - o0, y1 - y0);
  }
  if (faces.includes('t')) q(P(w, t0, y1, o1), P(w, t1, y1, o1), P(w, t1, y1, o0), P(w, t0, y1, o0), t1 - t0, o1 - o0);
  if (faces.includes('b')) q(P(w, t0, y0, o0), P(w, t1, y0, o0), P(w, t1, y0, o1), P(w, t0, y0, o1), t1 - t0, o1 - o0);
}
/** A frame to draw in anywhere: the wall-like frame at (x, z) whose out direction is (nx, nz), t running from -half. */
export const frameAt = (x, z, nx, nz) => ({ a: [x, z], ux: nz, uz: -nx, nx, nz, len: 0 });
/** An upright round thing: n sides, r0 at the foot and r1 at the top. */
export function drum(G, x, z, y0, y1, r0, r1, n, lay, col, lid = true) {
  const [sw, sh] = SIZE[lay], at = (k, r, y) => [x + Math.sin(k / n * 2 * Math.PI) * r, y, z + Math.cos(k / n * 2 * Math.PI) * r];
  for (let k = 0; k < n; k++) {
    const u0 = k / n * 2 * Math.PI * r0 / sw, u1 = (k + 1) / n * 2 * Math.PI * r0 / sw;
    G.quad(at(k, r0, y0), at(k + 1, r0, y0), at(k + 1, r1, y1), at(k, r1, y1), [u0, y0 / sh], [u1, y0 / sh], [u1, y1 / sh], [u0, y1 / sh], lay, col);
    if (lid && r1 > 0.01) G.tri([x, y1, z], at(k, r1, y1), at(k + 1, r1, y1), [0, 0], [0.2, 0], [0.2, 0.2], lay, col);
  }
}
/** A thin straight bar between two points: three sides, enough for a rail, a rod or a leg. */
export function rod(G, a, b, r, lay, col) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], len = Math.hypot(...d) || 1;
  const up = Math.abs(d[1]) / len > 0.9 ? [1, 0, 0] : [0, 1, 0];
  const c = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
  const nrm = (p) => { const l = Math.hypot(...p) || 1; return p.map((v) => v / l); };
  const s = nrm(c(d, up)), t = nrm(c(s, d));
  const at = (p, k) => { const x = Math.cos(k * 2.0944) * r, y = Math.sin(k * 2.0944) * r; return [p[0] + s[0] * x + t[0] * y, p[1] + s[1] * x + t[1] * y, p[2] + s[2] * x + t[2] * y]; };
  for (let k = 0; k < 3; k++) G.quad(at(a, k), at(a, k + 1), at(b, k + 1), at(b, k), [0, 0], [0.1, 0], [0.1, len], [0, len], lay, col);
}
function flat(G, rings, y, lay, col, down = false) {
  const pts = rings.flat(), [lw, lh] = SIZE[lay], V = (r) => r.map(([x, z]) => new Vector2(x, z));
  for (const [i, j, k] of ShapeUtils.triangulateShape(V(rings[0]), rings.slice(1).map(V))) {
    const Q = (n) => [pts[n][0], y, pts[n][1]], U = (n) => [pts[n][0] / lw, pts[n][1] / lh];
    // (facing up whichever way round it came)
    const up = (pts[j][1] - pts[i][1]) * (pts[k][0] - pts[i][0]) - (pts[j][0] - pts[i][0]) * (pts[k][1] - pts[i][1]) > 0;
    if (up !== down) G.tri(Q(i), Q(j), Q(k), U(i), U(j), U(k), lay, col); else G.tri(Q(i), Q(k), Q(j), U(i), U(k), U(j), lay, col);
  }
}
/** A box standing by itself, len along (ux, uz) and dep across. */
export function boxAt(G, x, z, ux, uz, len, dep, y0, y1, side, top, col, topCol = col) {
  const c = [[-len / 2, dep / 2], [len / 2, dep / 2], [len / 2, -dep / 2], [-len / 2, -dep / 2]].map(([u, v]) => [x + ux * u - uz * v, z + uz * u + ux * v]);
  const [sw, sh] = SIZE[side];
  for (let i = 0; i < 4; i++) {
    const a = c[i], b = c[(i + 1) % 4], l = i % 2 ? dep : len;
    G.quad([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], [0, 0], [l / sw, 0], [l / sw, (y1 - y0) / sh], [0, (y1 - y0) / sh], side, col);
  }
  const [tw, th] = SIZE[top];
  G.quad(...c.map((p) => [p[0], y1, p[1]]), [0, 0], [len / tw, 0], [len / tw, dep / th], [0, dep / th], top, topCol);
}
/** The ring moved out by d metres (in, below zero), its corners mitred. */
export function offsetRing(r, d) {
  const n = r.length, out = [];
  for (let i = 0; i < n; i++) {
    const m = mitre(r, i);
    out.push([r[i][0] + m[0] * d, r[i][1] + m[1] * d]);
  }
  return out;
}
function mitre(r, i) {
  const n = r.length, p = r[(i + n - 1) % n], q = r[i], s = r[(i + 1) % n];
  const l0 = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, l1 = Math.hypot(s[0] - q[0], s[1] - q[1]) || 1;
  const n0 = [-(q[1] - p[1]) / l0, (q[0] - p[0]) / l0], n1 = [-(s[1] - q[1]) / l1, (s[0] - q[0]) / l1];
  const k = 1 / Math.max(0.35, 1 + n0[0] * n1[0] + n0[1] * n1[1]);
  return [(n0[0] + n1[0]) * k, (n0[1] + n1[1]) * k];
}
/**
 * A moulding along the building's walls that pass on(w): profile is [[out, y], ...] from its foot to its top, each
 * piece of it a strip round the building, mitred at the corners and closed off where it stops. lays: a layer per
 * strip (else lay), the cornice layer's strip showing its whole height once.
 */
function moulding(G, it, on, profile, lay, col, lays = {}) {
  const r = it.rings[0], n = r.length;
  const yes = it.walls.map(on);
  for (let i = 0; i < n; i++) {
    if (!yes[i]) continue;
    const w = it.walls[i], a = r[i], b = r[(i + 1) % n];
    const ma = yes[(i + n - 1) % n] ? mitre(r, i) : [w.nx, w.nz], mb = yes[(i + 1) % n] ? mitre(r, (i + 1) % n) : [w.nx, w.nz];
    const A = ([o, y]) => [a[0] + ma[0] * o, y, a[1] + ma[1] * o], B = ([o, y]) => [b[0] + mb[0] * o, y, b[1] + mb[1] * o];
    for (let k = 0; k + 1 < profile.length; k++) {
      const p = profile[k], q = profile[k + 1], la = lays[k] || lay, [sw, sh] = SIZE[la], h = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const u = Math.max(1, Math.round(w.len / sw)), v = la === L.cornice ? 1 : h / sh;
      G.quad(A(p), B(p), B(q), A(q), [0, 0], [la === L.cornice ? u : w.len / sw, 0], [la === L.cornice ? u : w.len / sw, v], [0, v], la, col);
    }
    for (const [end, X, back] of [[!yes[(i + n - 1) % n], A, true], [!yes[(i + 1) % n], B, false]]) {
      if (!end) continue;
      const c = X([0, profile[0][1]]);
      for (let k = 0; k + 1 < profile.length; k++) {
        const p = X(profile[k]), q = X(profile[k + 1]);
        if (back) G.tri(c, p, q, [0, 0], [0.1, 0], [0.1, 0.1], lay, col); else G.tri(c, q, p, [0, 0], [0.1, 0], [0.1, 0.1], lay, col);
      }
    }
  }
}

/* ------------------------------ From afar ------------------------------ */
/** The storeys of a wall between two heights: whole bays across, whole storeys up, stretched to fill it. */
function storeys(G, w, y0, y1, lay, plain, col, R, t0 = 0, t1 = w.len) {
  const [bw, fh] = SIZE[lay], len = t1 - t0;
  if (len < 0.05 || y1 - y0 < 0.05) return;
  const ao = y0 < 0.1 ? [0.55, 0.98] : [1, 1];
  if (len < bw * 0.55 || y1 - y0 < fh * 0.62) { pane(G, w, t0, t1, y0, y1, 0, plain, col, null, ao); return; }
  const bays = Math.max(1, Math.round(len / bw)), rows = Math.max(1, Math.round((y1 - y0) / fh));
  const u = Math.floor(R() * 40), v = 0;
  if (y0 < 0.1) {                                          // darker at its foot
    const k = 1.2 / (y1 - y0);
    pane(G, w, t0, t1, y0, y0 + 1.2, 0, lay, col, [u, u + bays, v, v + rows * k], [0.55, 0.97]);
    pane(G, w, t0, t1, y0 + 1.2, y1, 0, lay, col, [u, u + bays, v + rows * k, v + rows]);
  } else pane(G, w, t0, t1, y0, y1, 0, lay, col, [u, u + bays, v, v + rows]);
}
/** The ground floor away from the street: plain, but for the flats' own windows on a block of them. */
function sideFloor(G, it, w) {
  const S = it.st, flats = S.kind === 'modern' && w.len > 7 && w.over < 3, n = Math.round(w.len / SIZE[L.modLight][0]);
  pane(G, w, 0, w.len, 0, S.gf, 0, flats ? L.modLight : S.plain, S.col, flats ? [0, n, 0, 1] : null, [0.55, 1]);
}
/** A wall with a street through it: down to the ground beside the street, and from the portal's head up over it. */
function portal(G, it, w, lay, col, R) {
  const S = it.st, y = it.gate, stand = (t0, t1) => pane(G, w, t0, t1, Math.min(it.foot, 0), y, 0, S.plain, col, null, [0.5, 1]);
  let t = 0;
  for (const [a, b] of w.ground) {
    stand(a * w.len, b * w.len);
    if (a * w.len - t > 0.3) block(G, w, t, a * w.len, y, y + 0.45, 0, 0.1, L.limestone, S.trim);
    t = b * w.len;
  }
  if (w.len - t > 0.3) block(G, w, t, w.len, y, y + 0.45, 0, 0.1, L.limestone, S.trim);
  if (it.H - y > 0.05) storeys(G, w, y, it.H, lay, S.plain, col, R);
}
/** The wall carried on down, plain and dark, to the lowest ground round the building. */
function footing(G, it, w, col = it.st.col) {
  if (it.foot < -0.05) pane(G, w, 0, w.len, it.foot, 0, 0, it.st.plain, col, null, [0.45, 0.55]);
}
/** Which layer a wall of a brick block has: its street front the good brick, the sides and back plainer. */
function faceOf(it, w, R) {
  const S = it.st;
  if (w.over > it.H * 0.75) return [S.plain, S.col];
  if (w.front || it.walls.every((q) => !q.front)) return [S.up, S.col];
  if (S.kind === 'commercial') return R() < 0.55 && w.len > 5 ? [S.plain, S.col] : [S.up, S.col];
  return [S.up, S.col];
}

/** A building's shell, seen for a couple of kilometres. G: its walls and roof; B: its street floor, for the page to swap. */
export function mass(G, B, it) {
  const S = it.st, { H, H0 } = it, R = rand(it.seed * 3 + 7), r0 = it.rings[0];
  G.y0 = B.y0 = it.y0;
  G.foot = B.foot = it.foot;
  if (S.kind === 'canopy' || S.kind === 'bridge' || S.kind === 'raised') { overhead(G, it, R); return; }
  if (S.kind === 'pitched' && !it.gate && pitched(G, it, R)) return;
  it.faces = [];
  for (const w of it.walls) {
    const [lay, col] = faceOf(it, w, R);
    it.faces.push(lay);
    let y = Math.max(0, H0);
    if (w.ground) { portal(G, it, w, lay, col, R); continue; }
    if (S.gf) {
      footing(B, it, w);
      if (w.front || (w.shops.length && w.over < 3)) {
        const g = S.ground === 'shops' ? L.storefront : L.glassGrid, n = Math.max(1, Math.round(w.len / SIZE[g][0]));
        if (w.len > 2.5) pane(B, w, 0, w.len, 0, S.gf, 0, g, S.ground === 'shops' && S.col !== C.white ? mul(S.col, 0.8) : S.trim, S.ground === 'shops' ? [0, n, 1, 0] : [0, n, 0, 1], [0.7, 1]);
        else pane(B, w, 0, w.len, 0, S.gf, 0, S.plain, S.col, null, [0.55, 1]);
      } else sideFloor(B, it, w);
      y = S.gf;
    } else if (y < 0.1) footing(G, it, w);
    if (S.kind === 'ramp') { decks(G, w, H, S); continue; }
    if (S.kind === 'modern' && w.len > 7 && lay !== S.plain) { panels(G, it, w, y, R); continue; }
    if (S.kind === 'works' && w.len > 8 && H > 5 && w.over < 3) {     // a works: blank wall, a strip of high windows
      const top = H - 0.8, sill = Math.max(y + 2.4, top - 2.2);
      pane(G, w, 0, w.len, y, sill, 0, S.plain, S.col, null, [0.55, 1]);
      const n = Math.max(1, Math.round(w.len / 3));
      pane(G, w, 0, w.len, sill, top, 0, L.wareCream, C.white, [0, n, 0.24, 0.78]);
      pane(G, w, 0, w.len, top, H, 0, S.plain, S.col);
      continue;
    }
    storeys(G, w, y, H, lay, S.plain, col, R);
  }
  for (const ring of it.rings.slice(1)) for (let i = 0; i < ring.length; i++) {      // light wells
    const a = ring[i], b = ring[(i + 1) % ring.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len;
    storeys(G, { a, ux, uz, nx: -uz, nz: ux, len }, 0, H, S.up, S.plain, S.col, R);
  }
  flat(G, it.rings, H, L.gravel, mul(it.roof, 1.5));
  if (it.gate) flat(G, it.rings, it.gate, L.concrete, C.conc, true);
  // the parapet: up from the walls, a coping, and down inside
  if (S.parapet && it.area > 60) {
    const h = S.parapet, inner = offsetRing(r0, -0.32), cap = S.kind === 'commercial' || S.kind === 'walkup' || S.kind === 'warehouse' || S.kind === 'tower' ? C.stone : S.trim;
    r0.forEach((a, i) => {
      const j = (i + 1) % r0.length, b = r0[j], c = inner[i], d = inner[j], w = it.walls[i];
      pane(G, w, 0, w.len, H, H + h, 0, S.plain, S.col);
      const [sw, sh] = SIZE[S.plain];
      G.quad([d[0], H, d[1]], [c[0], H, c[1]], [c[0], H + h, c[1]], [d[0], H + h, d[1]], [0, 0], [w.len / sw, 0], [w.len / sw, h / sh], [0, h / sh], S.plain, mul(S.col, 0.8));
      G.quad([a[0], H + h, a[1]], [b[0], H + h, b[1]], [d[0], H + h, d[1]], [c[0], H + h, c[1]], [0, 0], [w.len, 0], [w.len, 0.3], [0, 0.3], L.metal, cap);
    });
  }
  // a tall one's lift and plant rooms, louvred, set back from the edge
  if (H >= 18 && it.area > 260) {
    const [ux, uz, len, dep] = longSide(it), s = Math.min(1, 26 / Math.max(len, dep)), h = H > 60 ? 5.5 : 3.6;
    let x = it.cx, z = it.cz;
    const c = centre(r0);
    if (inRing(c[0], c[1], r0)) [x, z] = c;
    if (inRing(x, z, r0) && it.rings.length === 1) {
      it.plant = [x, z, ux, uz, len * 0.46 * s, dep * 0.46 * s];
      boxAt(G, x, z, ux, uz, len * 0.46 * s, dep * 0.46 * s, H, H + h, S.kind === 'glass' ? L.louvre : R() < 0.5 ? L.louvre : S.plain, L.gravel, S.kind === 'glass' ? C.galv : mul(S.col, 0.85), mul(it.roof, 1.4));
      if (H > 60) boxAt(G, x + ux * 2, z + uz * 2, ux, uz, len * 0.2 * s, dep * 0.25 * s, H + h, H + h + 2.6, L.louvre, L.metal, C.steel);
    }
  }
}
function centre(r) {
  let x = 0, z = 0, a = 0;
  for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length], c = p[0] * q[1] - q[0] * p[1]; a += c; x += (p[0] + q[0]) * c; z += (p[1] + q[1]) * c; }
  return a ? [x / (3 * a), z / (3 * a)] : r[0];
}
/** The way the building's longest wall runs, and its extent that way and across. */
function longSide(it) {
  let ux = 1, uz = 0, best = 0;
  const r = it.rings[0];
  r.forEach((a, i) => { const b = r[(i + 1) % r.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l > best) { best = l; ux = (b[0] - a[0]) / l; uz = (b[1] - a[1]) / l; } });
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const [x, z] of r) { const u = x * ux + z * uz, v = -x * uz + z * ux; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
  return [ux, uz, u1 - u0, v1 - v0, (u0 + u1) / 2, (v0 + v1) / 2];
}
/** A five-over-one's front: strips of panel, board and ribbed metal by turns, the top storey its own. */
function panels(G, it, w, y0, R) {
  const S = it.st, top = it.H > 17 ? it.H - 3.1 : it.H;
  const kinds = [[L.modLight, S.col], [it.seed % 2 ? L.modMetal : L.modLight, S.alt], [it.seed % 3 ? L.modWood : L.modMetal, it.seed % 3 ? C.white : S.alt]];
  let t = 0, k = Math.floor(R() * 2);
  while (t < w.len - 0.1) {
    let l = k % 2 ? 3.4 + 3.4 * (it.seed % 2) : 7 + Math.floor(R() * 3) * 3.4;
    if (w.len - t - l < 4) l = w.len - t;
    const [lay, col] = kinds[k % 2 ? 1 + (Math.floor(k / 2) % 2) : 0];
    storeys(G, w, y0, top, lay, S.plain, col, R, t, t + l);
    t += l;
    k++;
  }
  if (top < it.H) storeys(G, w, top, it.H, L.modLight, S.plain, S.alt, R);
}
/** A parking ramp: concrete upstands with the dark decks open between them. */
function decks(G, w, H, S) {
  const n = Math.max(2, Math.round(H / 3.2)), h = H / n;
  for (let k = 0; k < n; k++) {
    pane(G, w, 0, w.len, k * h, k * h + (k ? 1.15 : 0.9), 0, S.plain, S.col, null, k ? null : [0.6, 1]);
    pane(G, w, 0, w.len, k * h + (k ? 1.15 : 0.9), (k + 1) * h, -0.35, L.spandrel, [0.12, 0.12, 0.13], null, [0.3, 0.7]);
  }
}
/** A small clapboard building's gable, or a bigger one's hipped roof round a flat top. False if it can't have one. */
function pitched(G, it, R) {
  const S = it.st, r = it.rings[0], col = S.col, roofCol = mul(it.roof, 1.35);
  if (it.rings.length > 1 || (r.length > 4 && it.area < 90 && it.H < 5)) return false;
  const sq = r.length === 4 && it.area < 340;
  const rise = sq ? Math.min(it.H * 0.32, it.H < 5 ? 1.3 : 3) : Math.min(1.7, it.H * 0.24), eave = it.H - rise;
  let top = null;
  if (!sq) {
    top = offsetRing(r, -rise * 1.5);
    const a = signedArea(top);
    if (a > -it.area * 0.12 || top.some(([x, z]) => !inRing(x, z, r))) return false;
  }
  const lay = it.H > 4.8 ? S.up : S.plain;
  for (const w of it.walls) { footing(G, it, w); storeys(G, w, 0, eave, lay, S.plain, col, R); }
  const over = offsetRing(r, 0.4), drop = eave - 0.12;
  if (!sq) {
    r.forEach((_, i) => {
      const j = (i + 1) % r.length, a = over[i], b = over[j], c = top[j], d = top[i], l = it.walls[i].len / 2, h = rise * 0.9;
      G.quad([a[0], drop, a[1]], [b[0], drop, b[1]], [c[0], it.H, c[1]], [d[0], it.H, d[1]], [0, 0], [l, 0], [l, h], [0, h], L.shingles, roofCol);
      G.quad([r[i][0], eave, r[i][1]], [r[j][0], eave, r[j][1]], [b[0], drop, b[1]], [a[0], drop, a[1]], [0, 0], [l, 0], [l, 0.3], [0, 0.3], L.metal, C.white);
    });
    flat(G, [top], it.H, L.gravel, mul(it.roof, 1.4));
    return true;
  }
  const s = it.walls[0].len >= it.walls[1].len ? 0 : 1;             // the ridge runs with the longer sides
  const M = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], m0 = M(over[s + 1], over[(s + 2) % 4]), m1 = M(over[(s + 3) % 4], over[s]);
  const g0 = M(r[s + 1], r[(s + 2) % 4]), g1 = M(r[(s + 3) % 4], r[s]);
  for (const [a, b, c, d] of [[over[s], over[s + 1], m0, m1], [over[(s + 2) % 4], over[(s + 3) % 4], m1, m0]]) {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) / 2, h = Math.hypot(b[0] - c[0], b[1] - c[1], rise) / 2;
    G.quad([a[0], drop, a[1]], [b[0], drop, b[1]], [c[0], it.H, c[1]], [d[0], it.H, d[1]], [0, 0], [l, 0], [l, h], [0, h], L.shingles, roofCol);
  }
  for (const [a, b, c] of [[r[s + 1], r[(s + 2) % 4], g0], [r[(s + 3) % 4], r[s], g1]]) {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) / 2.4;
    G.tri([a[0], eave, a[1]], [b[0], eave, b[1]], [c[0], it.H - 0.1, c[1]], [0, 0], [l, 0], [l / 2, rise / 2.9], S.plain, col);
  }
  return true;
}
/** What starts above the street: a canopy's slab, a mapped skyway, or the part of a building carried over a drive. */
function overhead(G, it, R) {
  const S = it.st, { H, H0 } = it, r = it.rings[0], lv = S.kind === 'canopy';
  const col = lv ? C.white : S.kind === 'bridge' ? C.galv : S.col, lay = lv ? L.metal : S.kind === 'bridge' ? L.glassGrid : S.up;
  r.forEach((a, i) => {
    const b = r[(i + 1) % r.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len;
    const w = { a, ux, uz, nx: -uz, nz: ux, len };
    if (lv) pane(G, w, 0, len, H0, H, 0, lay, col); else storeys(G, w, H0, H, lay, S.plain, col, R);
  });
  flat(G, it.rings, H, lv ? L.metal : L.gravel, lv ? C.white : mul(it.roof, 1.5));
  flat(G, it.rings, H0, L.metal, lv ? C.white : C.conc, true);
}

/* ------------------------------ Close to ------------------------------ */
const front1 = (it) => it.walls.filter((w) => w.front && !w.ground).sort((a, b) => b.len - a.len)[0];

/**
 * A building's near detail. D: { G (Geo in the facade array), signs, glass (shop windows), clear (see-through glass) },
 * from mpls-shops.js nearSet().
 */
export function dress(D, it) {
  const { G } = D, S = it.st, R = rand(it.seed * 5 + 11), { H } = it;
  G.y0 = it.y0;
  G.foot = it.foot;
  D.y0 = it.y0;
  if (S.kind === 'canopy') { canopy(D, it); return; }
  if (S.kind === 'bridge' || S.kind === 'raised' || S.kind === 'pitched') return;
  if (S.gf) for (const w of it.walls) {
    if (w.ground) continue;                                // (a portal's walls are all in the far mesh)
    footing(G, it, w);
    if (w.shops.length || (w.front && w.len > 2.8)) shopLine(D, it, w, R);
    else {
      sideFloor(G, it, w);
      if (S.kind === 'warehouse' && w.over < 1 && w.len > 9) docks(D, it, w, R);
      else if (w.over < 1 && w.len > 4) backDoor(D, it, w, R);
    }
  }
  const brick = S.kind === 'commercial' || S.kind === 'walkup' || S.kind === 'warehouse';
  const show = (w) => w.over < H * 0.75;                          // (not where a neighbour stands against it)
  const any = it.walls.some((q) => q.front), face = (w) => show(w) && (!!w.front || !any);
  // cornices, copings and string courses
  const top = H + S.parapet;
  if (S.cornice === 'metal' && brick) {
    const col = CORNICE_COLS[it.seed % CORNICE_COLS.length];
    moulding(G, it, face, [[0, top - 1.15], [0.1, top - 1.12], [0.14, top - 0.98], [0.14, top - 0.34], [0.52, top - 0.22], [0.58, top - 0.05], [0.58, top + 0.04], [0, top + 0.12]], L.metal, col, { 2: L.cornice });
  } else if (S.cornice === 'corbel' && brick) {
    moulding(G, it, face, [[0, top - 0.95], [0.07, top - 0.95], [0.07, top - 0.68], [0.14, top - 0.68], [0.14, top - 0.42], [0.22, top - 0.42], [0.22, top - 0.02]], S.plain, S.col);
    moulding(G, it, face, [[0.2, top - 0.02], [0.28, top - 0.02], [0.28, top + 0.13], [0, top + 0.16]], L.limestone, S.trim);
  } else if (S.cornice === 'stone') {
    moulding(G, it, show, [[0, top - 1.6], [0.12, top - 1.55], [0.12, top - 0.7], [0.45, top - 0.45], [0.5, top], [0, top + 0.06]], L.limestone, S.col);
    if (H > 45) moulding(G, it, show, [[0, H - 4.4], [0.2, H - 4.3], [0.2, H - 3.9], [0, H - 3.8]], L.limestone, S.col);
  } else if (S.cornice === 'metal-edge') {
    moulding(G, it, show, [[0, top - 0.35], [0.5, top - 0.3], [0.5, top + 0.02], [0, top + 0.05]], L.metal, S.trim);
  } else if (S.cornice === 'coping' && S.parapet) {
    moulding(G, it, show, [[0, top - 0.12], [0.07, top - 0.12], [0.07, top + 0.05], [0, top + 0.06]], L.metal, S.kind === 'modern' ? C.black : S.trim);
  }
  if (S.gf && brick && H > S.gf + 2) moulding(G, it, (w) => !!w.front && !w.ground && show(w), [[0, S.gf - 0.05], [0.1, S.gf - 0.02], [0.12, S.gf + 0.12], [0, S.gf + 0.17]], L.limestone, S.trim);
  if (S.gf && !brick && H > S.gf + 2) moulding(G, it, (w) => !!w.front && !w.ground && show(w), [[0, S.gf - 0.06], [0.16, S.gf - 0.06], [0.16, S.gf + 0.14], [0, S.gf + 0.14]], L.metal, S.kind === 'glass' ? C.steel : C.dark);
  if (!S.gf && brick) moulding(G, it, (w) => face(w) && !w.ground, [[0.07, Math.min(0, it.foot)], [0.07, 0.62], [0, 0.72]], L.limestone, S.trim);
  if (brick && H < 17 && !D.small) for (const w of it.walls) if (w.front && !w.ground && it.faces[w.i] === S.up) sills(G, it, w);
  const main = front1(it);
  if (main && brick && main.len > 7 && it.seed % 5 < 3) pediment(D, it, main, R);
  if (S.kind === 'walkup' && main) walkup(D, it, main, R);
  if (S.kind === 'modern') for (const w of it.walls) if (show(w) && w.len > 9 && !w.ground) balconies(D, it, w, R);
  if (S.kind === 'glass' && H > 16) corners(G, it);
  if ((S.kind === 'warehouse' || S.kind === 'walkup') && H > 9 && it.seed % 3 === 0 && !D.small) {
    const w = it.walls.find((q) => !q.front && !q.ground && q.over < 1 && q.len > 6.5);
    if (w) fireEscape(G, it, w, R);
  }
  if (S.kind === 'warehouse' || S.kind === 'commercial') ghost(D, it, R);
  if (S.kind === 'warehouse' && main && !main.shops.length && S.gf === 0) docks(D, it, main, R);
  if (S.kind === 'works' || S.kind === 'plain') works(D, it, R);
  if (S.kind === 'ramp' && main) rampMouth(D, it, main);
  if (!D.small || H > 12) roofTop(D, it, R);
}

/** Stone sills standing out from the wall where the layer has them painted. */
const TRIM = {                                             // layer -> [from, to across the bay, the sill's top] in tiles
  [L.commRed]: [0.27, 0.73, 0.25], [L.commBuff]: [0.14, 0.86, 0.237], [L.commBrown]: [0.1, 0.9, 0.212], [L.wareRed]: [0.12, 0.88, 0.193],
  [L.wareCream]: [0.17, 0.83, 0.214], [L.walkRed]: [0.19, 0.81, 0.283], [L.walkBuff]: [0.28, 0.72, 0.283],
};
function sills(G, it, w) {
  const S = it.st, T = TRIM[S.up];
  if (!T || w.len < SIZE[S.up][0] * 0.55) return;
  const [bw, fh] = SIZE[S.up], y0 = S.gf || 0, n = Math.max(1, Math.round(w.len / bw)), rows = Math.max(1, Math.round((it.H - y0) / fh));
  if (it.H - y0 < fh * 0.62) return;
  const b = w.len / n, h = (it.H - y0) / rows;
  for (let r = 0; r < rows; r++) for (let k = 0; k < n; k++) {
    const y = y0 + r * h;
    block(G, w, (k + T[0]) * b, (k + T[1]) * b, y + T[2] * h - 0.13, y + T[2] * h, 0, 0.12, L.limestone, S.trim, r ? 'fb' : 'fbe');
  }
}
/** The parapet stepped up in the middle of the front, with a stone panel giving the year. */
function pediment(D, it, w, R) {
  const { G } = D, S = it.st, y = it.H + S.parapet, W = clamp(w.len * 0.3, 2.6, 5.5), m = w.len / 2;
  block(G, w, m - W / 2, m + W / 2, y, y + 0.55, -0.32, 0.02, S.plain, S.col, 'fe');
  pane(G, { ...w, a: P(w, w.len, 0, 0).filter((_, i) => i !== 1), ux: -w.ux, uz: -w.uz, nx: -w.nx, nz: -w.nz }, m - W / 2, m + W / 2, y, y + 0.55, 0.32, S.plain, S.col);
  block(G, w, m - W / 2 - 0.08, m + W / 2 + 0.08, y + 0.55, y + 0.7, -0.38, 0.1, L.limestone, S.trim);
  for (const s of [-1, 1]) block(G, w, m + s * (W / 2 + 0.55) - 0.55, m + s * (W / 2 + 0.55) + 0.55, y, y + 0.25, -0.32, 0.05, L.limestone, S.trim);
  const year = String(1889 + it.seed % 38);
  block(G, w, m - 0.95, m + 0.95, y - 0.12, y + 0.48, 0.02, 0.1, L.limestone, S.trim, 'fet');
  D.signs.put(w, m - 0.8, m + 0.8, y - 0.07, y + 0.43, 0.115, { text: year, style: 'carved', w: 1.6, h: 0.5 }, 0);
}
/** A walk-up: a stone doorway up a few steps, and a stack of sunrooms either side of it. */
function walkup(D, it, w, R) {
  const { G } = D, S = it.st, m = w.len * (w.len > 26 ? 0.5 : 0.5), top = it.H - 0.4;
  const f = clamp(groundH(...P(w, m, 0, 1.6).filter((_, i) => i !== 1)) + 0.1 - it.y0, -1.6, 0.4);
  const rooms = w.len > 12 && it.seed % 4 !== 1;
  if (rooms) {
    const W = Math.min(3.6, w.len * 0.24), spots = w.len > 24 ? [w.len * 0.14, w.len * 0.38, w.len * 0.62, w.len * 0.86] : [w.len * 0.2, w.len * 0.8];
    for (const t of spots) {
      const a = t - W / 2, b = t + W / 2, o = 1.05, y0 = 0.5, n = Math.max(1, Math.round((top - y0) / 3));
      pane(G, w, a, b, y0, top, o, L.walkRed, S.up === L.walkRed ? S.col : blend(C.white, C.cream, 0.4), [0, 2, 0, n]);
      for (const [p, q, x] of [[P(w, a, 0, 0), P(w, a, 0, o), 0], [P(w, b, 0, o), P(w, b, 0, 0), 1]]) {
        const v = [0.32, 0.68, 0, n];
        G.quad([p[0], y0, p[2]], [q[0], y0, q[2]], [q[0], top, q[2]], [p[0], top, p[2]], [v[0], 0], [v[1], 0], [v[1], n], [v[0], n], L.walkRed, S.up === L.walkRed ? S.col : blend(C.white, C.cream, 0.4));
      }
      block(G, w, a - 0.05, b + 0.05, Math.min(-0.2, it.foot), y0, 0, o + 0.05, L.limestone, S.trim, 'fet');
      block(G, w, a - 0.12, b + 0.12, top, top + 0.35, 0, o + 0.14, L.cornice, CORNICE_COLS[it.seed % 7]);
      for (let k = 1; k < n; k++) block(G, w, a - 0.03, b + 0.03, y0 + (top - y0) * k / n - 0.12, y0 + (top - y0) * k / n + 0.06, 0, o + 0.05, L.limestone, S.trim, 'feb');
    }
  }
  const d0 = Math.max(f + 0.15, 0.35), steps = Math.max(1, Math.round((d0 - f) / 0.17));
  for (let k = 0; k < steps; k++) block(G, w, m - 1.3, m + 1.3, f - 0.3, f + (d0 - f) * (k + 1) / steps, 0, 0.5 + (steps - 1 - k) * 0.3, L.concrete, C.conc, 'fet');
  pane(G, w, m - 0.95, m + 0.95, d0, d0 + 2.3, 0.07, L.entryDoor, C.white, [0, 1.75, 0, 1]);
  for (const s of [-1, 1]) {
    block(G, w, m + s * 1.2 - 0.25, m + s * 1.2 + 0.25, d0 - 0.2, d0 + 2.55, 0, 0.32, L.limestone, S.trim);
    const l = P(w, m + s * 1.2, 0, 0.45);
    drum(G, l[0], l[2], d0 + 1.75, d0 + 2.05, 0.09, 0.13, 6, L.metal, C.black);
  }
  block(G, w, m - 1.6, m + 1.6, d0 + 2.55, d0 + 3.05, 0, 0.42, L.limestone, S.trim);
  block(G, w, m - 1.75, m + 1.75, d0 + 3.05, d0 + 3.2, 0, 0.56, L.limestone, S.trim);
}
/** A column of balconies every few bays: slab, glass or bars, a rail, the sliding door behind. */
function balconies(D, it, w, R) {
  const { G } = D, S = it.st, y0 = S.gf || 3.1, top = it.H > 17 ? it.H - 3.1 : it.H, n = Math.max(1, Math.round((top - y0) / 3.1)), h = (top - y0) / n;
  const gap = 10 + (it.seed % 3) * 2, W = 3.1, dep = w.front && w.front.d < 3 ? 0.9 : 1.5, col = it.seed % 2 ? C.black : C.dark;
  let count = 0;
  for (let t = gap * 0.5; t + W < w.len - 0.6 && count < 36; t += gap) for (let k = w.front && S.gf ? 1 : 0; k < n; k++) {
    const y = y0 + k * h + 0.05;
    count++;
    pane(G, w, t + 0.2, t + W - 0.2, y, y + 2.25, 0.03, L.modLight, C.black, [0.18, 0.7, 0.2, 0.82]);
    block(G, w, t, t + W, y - 0.2, y, 0, dep, L.concrete, C.conc);
    const f = { ...w, a: P(w, 0, 0, dep - 0.05).filter((_, i) => i !== 1) };
    D.clear.wall(f, t + 0.03, t + W - 0.03, y + 0.08, y + 1.0, 0);
    for (const s of [t + 0.03, t + W - 0.03]) D.clear.side(w, s, 0.02, dep - 0.05, y + 0.08, y + 1.0);
    block(G, w, t, t + W, y + 1.0, y + 1.06, dep - 0.09, dep - 0.02, L.metal, col, 'ft');
    for (const s of [t, t + W - 0.05]) { block(G, w, s, s + 0.05, y, y + 1.06, 0, dep - 0.02, L.metal, col, 'f'); block(G, w, s, s + 0.05, y + 1.0, y + 1.06, 0, dep - 0.08, L.metal, col, 't'); }
  }
}
/** A glass tower's corner posts, floor to parapet. */
function corners(G, it) {
  const r = it.rings[0], top = it.H + it.st.parapet, y0 = it.st.gf || 0;
  for (let i = 0; i < r.length; i++) {
    const a = it.walls[(i + r.length - 1) % r.length], b = it.walls[i];
    if (a.nx * b.nx + a.nz * b.nz > 0.5 || a.over > it.H * 0.75 || b.over > it.H * 0.75) continue;
    block(G, b, -0.12, 0.3, y0, top, 0, 0.12, L.metal, C.steel, 'fe');
    block(G, a, a.len - 0.3, a.len + 0.12, y0, top, 0, 0.12, L.metal, C.steel, 'fe');
  }
}
function fireEscape(G, it, w, R) {
  const y0 = it.st.gf || 3.6, n = Math.max(1, Math.round((it.H - y0) / 3.6)), h = (it.H - y0) / n, t = w.len * (0.3 + R() * 0.4), col = C.black, o = 1.15;
  for (let k = 0; k < n; k++) {
    const y = y0 + k * h + 0.7, a = t - 2, b = t + 2;
    block(G, w, a, b, y - 0.06, y, 0.05, o, L.metal, col);
    for (const q of [0.5, 1]) { rod(G, P(w, a, y + q, o), P(w, b, y + q, o), 0.022, L.metal, col); for (const s of [a, b]) rod(G, P(w, s, y + q, 0), P(w, s, y + q, o), 0.022, L.metal, col); }
    for (let s = 0; s <= 4; s++) rod(G, P(w, a + s, y, o), P(w, a + s, y + 1, o), 0.02, L.metal, col);
    for (const s of [a + 0.3, b - 0.3]) rod(G, P(w, s, y - 0.9, 0), P(w, s, y - 0.05, o - 0.1), 0.03, L.metal, col);
    if (k + 1 < n) for (const q of [0.35, 0.95]) rod(G, P(w, k % 2 ? b - 0.5 : a + 0.5, y, q), P(w, k % 2 ? a + 0.7 : b - 0.7, y + h, q), 0.045, L.metal, col);
    if (k + 1 < n) for (let s = 1; s < 9; s++) { const f = k % 2 ? 1 - s / 9 : s / 9, tt = a + 0.5 + (b - a - 1.2) * f; block(G, w, tt - 0.12, tt + 0.12, y + h * s / 9, y + h * s / 9 + 0.03, 0.35, 0.95, L.metal, col, 'fb'); }
  }
}
/** A warehouse's dock: steel doors behind a raised dock, under a canopy hung from the wall on rods. */
function docks(D, it, w, R) {
  const { G } = D, n = Math.min(5, Math.floor((w.len - 3) / 4.6)), f = it.foot < -0.6 ? it.foot * 0.5 : 0;
  if (n < 1) return;
  const t0 = (w.len - n * 4.6) / 2, col = [C.green, C.rust, C.steel, C.dark][it.seed % 4], yc = Math.min(4.05, (it.st.gf || 4.6) - 0.35);
  block(G, w, t0, t0 + n * 4.6, f - 0.6, f + 1.0, 0, 0.35, L.concrete, C.conc, 'fet');
  for (let k = 0; k < n; k++) {
    const m = t0 + (k + 0.5) * 4.6;
    block(G, w, m - 1.75, m + 1.75, f + 1.0, Math.min(yc - 0.3, f + 3.85), 0, 0.08, L.metal, C.dark, 'fe');
    pane(G, w, m - 1.5, m + 1.5, f + 1.0, Math.min(yc - 0.5, f + 3.6), 0.1, L.dockDoor, k % 3 === 2 ? C.dark : mul(col, 1.3), [0, 1, 0, 1]);
    for (const s of [-1.62, 1.62]) block(G, w, m + s - 0.12, m + s + 0.12, f + 0.55, f + 0.95, 0.35, 0.47, L.metal, C.black, 'fe');
  }
  hungCanopy(G, w, t0 - 0.3, t0 + n * 4.6 + 0.3, yc, 2.2);
}
export function hungCanopy(G, w, t0, t1, y, out, col = C.dark) {
  block(G, w, t0, t1, y, y + 0.22, 0, out, L.corrugated, col);
  block(G, w, t0, t1, y - 0.06, y + 0.26, out, out + 0.05, L.metal, C.black, 'fetb');
  const n = Math.max(1, Math.round((t1 - t0) / 4));
  for (let k = 0; k <= n; k++) { const t = t0 + 0.25 + (t1 - t0 - 0.5) * k / n; rod(G, P(w, t, y + 0.2, out - 0.1), P(w, t, y + 1.5, 0.02), 0.025, L.metal, C.black); }
}
function backDoor(D, it, w, R) {
  const { G } = D, t = w.len * (0.25 + 0.5 * R()), f = clamp(groundH(...P(w, t, 0, 0.8).filter((_, i) => i !== 1)) + 0.05 - it.y0, -2, 1.2);
  if (f + 2.3 > it.st.gf) return;
  block(G, w, t - 0.6, t + 0.6, f, f + 2.2, 0, 0.05, L.metal, C.dark, 'fe');
  pane(G, w, t - 0.5, t + 0.5, f, f + 2.1, 0.06, L.metal, [C.green, C.steel, C.rust][it.seed % 3]);
  block(G, w, t - 0.12, t + 0.12, f + 2.35, f + 2.5, 0, 0.2, L.metal, C.black);
}
/** What a North Loop wall still says: a painted sign, worn to the brick, on a side with no windows. */
const TRADES = ['FARM IMPLEMENTS', 'WHOLESALE GROCERS', 'FLOUR & FEED', 'DRY GOODS', 'COLD STORAGE', 'HARDWARE', 'FURNITURE', 'PAPER & TWINE', 'SEEDS', 'HARNESS & SADDLERY', 'STOVES', 'PLUMBING SUPPLIES'];
function ghost(D, it, R) {
  if (it.H < 7) return;
  for (const w of it.walls) {
    if (w.front || w.ground || w.len < 8 || w.over > it.H - 4 || it.faces[w.i] !== it.st.plain || R() < 0.45) continue;
    const y1 = it.H - 0.5, h = Math.min(3, y1 - Math.max(w.over + 0.4, it.st.gf + 0.2)), W = Math.min(w.len - 1.2, h * 4.2);
    if (h < 1.4) continue;
    D.signs.put(w, 0.6, 0.6 + W, y1 - h, y1, 0.02, { text: TRADES[Math.floor(R() * TRADES.length)], style: 'ghost', w: W, h, fg: ['#e9e2cf', '#e8d9a8', '#f0efe8'][it.seed % 3], bg: ['#2c3a4a', '#6e2a22', '#26282b'][it.seed % 3] }, 0);
    return;
  }
}
/** A plain works or store building: a dock door and a side door on a wall with room, and downpipes. */
function works(D, it, R) {
  if (it.H < 3.4 || it.area < 90) return;
  const { G } = D, w = it.walls.filter((q) => !q.ground && q.over < 1 && q.len > 6).sort((a, b) => (b.front ? 1 : 0) - (a.front ? 1 : 0) || b.len - a.len)[0];
  if (!w) return;
  const n = Math.min(3, Math.floor(w.len / 7)) || 1, col = [C.steel, C.white, C.green, C.rust][it.seed % 4];
  for (let k = 0; k < n; k++) {
    const t = w.len * (k + 0.5) / n, f = clamp(groundH(...P(w, t, 0, 1).filter((_, i) => i !== 1)) + 0.04 - it.y0, -2, 1.5), h = Math.min(3.2, it.H - f - 0.6);
    if (h < 2.2) continue;
    block(G, w, t - 1.72, t + 1.72, f, f + h + 0.18, 0, 0.07, L.metal, C.dark, 'fe');
    pane(G, w, t - 1.55, t + 1.55, f, f + h, 0.09, L.dockDoor, col, [0, 1, 0, 1]);
    if (t + 3.4 < w.len) { block(G, w, t + 2.25, t + 3.25, f, f + 2.15, 0, 0.06, L.metal, C.dark, 'fe'); block(G, w, t + 2.5, t + 3.0, f + 2.35, f + 2.5, 0, 0.22, L.metal, C.black); }
  }
}
function rampMouth(D, it, w) {
  const { G } = D, t = w.len * 0.3, f = clamp(groundH(...P(w, t, 0, 1).filter((_, i) => i !== 1)) + 0.05 - it.y0, -1.5, 1);
  pane(G, w, t - 3.6, t + 3.6, f, f + 2.7, 0.02, L.spandrel, [0.1, 0.1, 0.1], null, [0.3, 0.6]);
  block(G, w, t - 3.9, t + 3.9, f + 2.7, f + 3.5, 0, 0.3, L.metal, hex('#1d4f91'));
  D.signs.put(w, t - 1.8, t + 1.8, f + 2.78, f + 3.42, 0.31, { text: 'PARKING', style: 'letters', w: 3.6, h: 0.64, fg: '#ffffff', font: 0 }, 0.9);
  for (const s of [-3.6, 0, 3.6]) block(G, w, t + s - 0.15, t + s + 0.15, f, f + 2.7, 0, 0.3, L.concrete, C.conc, 'fe');
}
/** Filling station and platform canopies: columns, lit soffit panels and a coloured fascia. */
function canopy(D, it) {
  const { G } = D, [ux, uz, len, dep, cu, cv] = longSide(it), { H0, H } = it, r = it.rings[0];
  if (len < 5) return;
  const at = (u, v) => [(cu + u) * ux - (cv + v) * uz, (cu + u) * uz + (cv + v) * ux];
  const n = Math.max(2, Math.round(len / 7)), rows = dep > 7 ? [-dep * 0.25, dep * 0.25] : [0];
  for (let k = 0; k < n; k++) for (const v of rows) {
    const [x, z] = at(-len / 2 + len * (k + 0.5) / n, v);
    if (!inRing(x, z, r)) continue;
    boxAt(G, x, z, ux, uz, 0.3, 0.3, -0.4 + groundH(x, z) - it.y0, H0, L.metal, L.metal, C.galv);
    const [lx, lz] = at(-len / 2 + len * (k + 0.5) / n + 1.6, v);
    if (inRing(lx, lz, r)) D.signs.floor(lx, H0 - 0.02, lz, ux, uz, 0.6, neon('lamp'));
  }
  const col = [hex('#a8322a'), hex('#1f4f8c'), hex('#2d6b42'), hex('#c9a227')][it.seed % 4];
  r.forEach((a, i) => {
    const b = r[(i + 1) % r.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, w = { a, ux: (b[0] - a[0]) / l, uz: (b[1] - a[1]) / l, len: l };
    w.nx = -w.uz; w.nz = w.ux;
    block(G, w, -0.05, l + 0.05, H0 + 0.25, H0 + 0.5, 0, 0.05, L.metal, col, 'f');
  });
}

/* ------------------------------- Roofs ------------------------------- */
function roofTop(D, it, R) {
  if (it.area < 110 || it.H < 3.4 || it.H > 130) return;
  const { G } = D, S = it.st, H = it.H, r = it.rings[0], inner = offsetRing(r, -1.6), [ux, uz, len, dep, cu, cv] = longSide(it);
  const spot = (pad) => {
    for (let k = 0; k < 8; k++) {
      const u = cu + (R() - 0.5) * (len - 3), v = cv + (R() - 0.5) * (dep - 3), x = u * ux - v * uz, z = u * uz + v * ux;
      if (!inRing(x, z, inner) || !inRing(x + pad, z, r) || !inRing(x - pad, z, r) || !inRing(x, z + pad, r) || !inRing(x, z - pad, r)) continue;
      if (it.rings.slice(1).some((h) => inRing(x, z, h)) || (it.plant && Math.hypot(x - it.plant[0], z - it.plant[1]) < Math.hypot(it.plant[4], it.plant[5]) / 2 + pad)) continue;
      return [x, z];
    }
    return null;
  };
  const units = Math.min(6, Math.max(1, Math.round(it.area / 520)));
  for (let k = 0; k < units; k++) {                        // packaged units: a curb, a louvred box, a fan
    const p = spot(1.5);
    if (!p) continue;
    const l = 1.8 + R() * 2.2, d = 1.4 + R() * 0.8, h = 1.1 + R() * 0.8, q = R() < 0.5, a = q ? ux : -uz, b = q ? uz : ux;
    boxAt(G, p[0], p[1], a, b, l, d, H, H + 0.3 + h, L.louvre, L.metal, C.galv);
    drum(G, p[0] + a * l * 0.22, p[1] + b * l * 0.22, H + 0.3 + h, H + 0.48 + h, d * 0.32, d * 0.3, 6, L.metal, C.dark);
    if (R() < 0.35) boxAt(G, p[0] + a * (l / 2 + 1.1), p[1] + b * (l / 2 + 1.1), a, b, 2.2, 0.6, H + 0.35, H + 0.85, L.metal, L.metal, C.galv);
  }
  const vents = Math.min(4, 1 + Math.floor(it.area / 500));
  for (let k = 0; k < vents; k++) {
    const p = spot(0.5);
    if (p) drum(G, p[0], p[1], H, H + 0.45 + R() * 0.5, 0.1 + R() * 0.12, 0.1, 5, L.metal, R() < 0.5 ? C.galv : C.tar, false);
  }
  if (H > 8 && it.area > 220) {                            // the stair up to the roof
    const p = spot(2.4);
    if (p) boxAt(G, p[0], p[1], ux, uz, 3.4, 2.6, H, H + 2.5, S.plain, L.gravel, S.col, mul(it.roof, 1.4));
  }
  if ((S.kind === 'warehouse' && H > 13 && it.seed % 8 === 0) || (S.kind === 'tower' && it.seed % 6 === 0)) {     // a water tank on legs
    const p = spot(2.6);
    if (p) {
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) rod(G, [p[0] + a * 1.4, H, p[1] + b * 1.4], [p[0] + a * 1.2, H + 3.2, p[1] + b * 1.2], 0.09, L.metal, C.black);
      for (const y of [1, 2.2]) for (const [a, b, c, d] of [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]]) rod(G, [p[0] + a * 1.35, H + y, p[1] + b * 1.35], [p[0] + c * 1.35, H + y, p[1] + d * 1.35], 0.04, L.metal, C.black);
      drum(G, p[0], p[1], H + 3.2, H + 6.6, 1.75, 1.65, 12, L.planks, C.tank);
      for (const y of [3.6, 4.6, 5.6]) drum(G, p[0], p[1], H + y, H + y + 0.07, 1.78, 1.76, 12, L.metal, C.black, false);
      drum(G, p[0], p[1], H + 6.6, H + 7.7, 1.85, 0.05, 12, L.metal, C.dark, false);
    }
  }
  if ((S.kind === 'commercial' || S.kind === 'walkup') && it.seed % 2) {
    const p = spot(0.8);
    if (p) { boxAt(G, p[0], p[1], ux, uz, 0.9, 0.7, H, H + 1.7, S.plain, L.concrete, S.col); drum(G, p[0], p[1], H + 1.7, H + 2.1, 0.14, 0.12, 6, L.brickOrange, C.rust); }
  }
}

/* ------------------------------- Skyways -------------------------------
   The Minneapolis Skyway's bridges as OpenStreetMap has them: a glazed bridge a storey up, from one building's second
   floor to the next, with its floor and roof beams, mullions and a lit ceiling.                                    */
export function skywaysIn(x0, z0, x1, z1) {
  const out = [];
  for (const s of SKY) {
    let x = 0, z = 0;
    for (let k = 0; k < s.length; k += 2) { x += s[k] / 5 / s.length; z += s[k + 1] / 5 / s.length; }
    if (x >= x0 && x < x1 && z >= z0 && z < z1) out.push({ x, z, line: s.map((v) => v / 10), seed: Math.abs(s[0] * 7 + s[1]) + 1 });
  }
  return out;
}
const SKY_W = 4.2, SKY_H = 3.5;
/** near: null for the plain far shape, or dress()'s D for the near one. */
export function skyway(G, sky, D = null) {
  const q = sky.line, R = rand(sky.seed);
  let y = -Infinity;
  for (let k = 0; k < q.length; k += 2) y = Math.max(y, groundH(q[k], q[k + 1]));
  for (let k = 0; k + 3 < q.length; k += 2) y = Math.max(y, groundH((q[k] + q[k + 2]) / 2, (q[k + 1] + q[k + 3]) / 2));
  y += 5.1;
  G.y0 = 0;
  G.foot = 0;
  if (D) D.y0 = 0;
  const col = [C.galv, C.dark, C.bronze, C.conc, C.white][sky.seed % 5], truss = sky.seed % 3 === 0;
  for (let k = 0; k + 3 < q.length; k += 2) {
    const ax = q[k], az = q[k + 1], bx = q[k + 2], bz = q[k + 3], len = Math.hypot(bx - ax, bz - az);
    if (len < 0.5) continue;
    const ux = (bx - ax) / len, uz = (bz - az) / len, mx = (ax + bx) / 2, mz = (az + bz) / 2;
    if (!D) {
      boxAt(G, mx, mz, ux, uz, len, SKY_W, y, y + 0.7, L.metal, L.metal, col);
      boxAt(G, mx, mz, ux, uz, len, SKY_W + 0.2, y + SKY_H, y + SKY_H + 0.55, L.metal, L.gravel, col);
      G.quad([ax - uz * SKY_W / 2, y, az + ux * SKY_W / 2], [ax + uz * SKY_W / 2, y, az - ux * SKY_W / 2], [bx + uz * SKY_W / 2, y, bz - ux * SKY_W / 2], [bx - uz * SKY_W / 2, y, bz + ux * SKY_W / 2],
        [0, 0], [SKY_W / 3, 0], [SKY_W / 3, len / 3.6], [0, len / 3.6], L.concrete, mul(C.conc, 0.8));
    }
    for (const s of [1, -1]) {
      const w = { a: s > 0 ? [ax - uz * SKY_W / 2, az + ux * SKY_W / 2] : [bx + uz * SKY_W / 2, bz - ux * SKY_W / 2], ux: ux * s, uz: uz * s, nx: -uz * s, nz: ux * s, len };
      if (!D) {
        const n = Math.max(1, Math.round(len / 3));
        pane(G, w, 0, len, y + 0.7, y + SKY_H, -0.05, L.glassGrid, C.white, [0, n, 0.12, 0.98]);
        continue;
      }
      const n = Math.max(1, Math.round(len / 1.6));
      for (let i = 0; i <= n; i++) block(G, w, len * i / n - 0.035, len * i / n + 0.035, y + 0.7, y + SKY_H, -0.05, 0.07, L.metal, col, 'fe');
      block(G, w, 0, len, y + 1.7, y + 1.77, -0.05, 0.05, L.metal, col, 'ftb');
      block(G, w, 0, len, y - 0.06, y + 0.1, 0, 0.1, L.metal, mul(col, 0.7), 'ftb');
      block(G, w, 0, len, y + 0.58, y + 0.72, 0, 0.1, L.metal, mul(col, 0.7), 'ftb');
      if (truss) {
        const m = Math.max(2, Math.round(len / 5));
        for (let i = 0; i < m; i++) rod(G, P(w, len * i / m, i % 2 ? y + SKY_H : y + 0.6, 0.12), P(w, len * (i + 1) / m, i % 2 ? y + 0.6 : y + SKY_H, 0.12), 0.09, L.metal, col);
      }
    }
    if (D) {                                                 // joists across the soffit
      const n = Math.max(1, Math.round(len / 2.4));
      for (let i = 0; i < n; i++) { const t = -len / 2 + len * (i + 0.5) / n; boxAt(G, mx + ux * t, mz + uz * t, -uz, ux, SKY_W - 0.1, 0.18, y - 0.16, y + 0.02, L.metal, L.metal, C.dark); }
    }
  }
}
