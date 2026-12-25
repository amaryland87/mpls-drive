// Minneapolis's city geometry, from the baked tiles in city/ (tools/bake_tiles.py): the big
// buildings, houses, garages, fences, street signs, streets with their curbs, sidewalks and paint, street lamp spots
// and bridge decks. Pure JavaScript with no three.js objects, so it runs in mpls-worker.js: each piece comes back as
// flat typed arrays that the main thread (mpls-city.js) only has to wrap in a BufferGeometry and upload.
//
// Units are metres: x east, z south, y up, centred on 44.966 N, 93.259 W. Heights come from the LiDAR ground grid
// (setGround), so everything stands on the hills and the streets follow them.
import { ShapeUtils, Vector2 } from './mpls-shapeutils.js';
import { KERB as KERB_H, corners, isFreeway, legAt, roadOf } from './mpls-streets.js';

export const LAT0 = 44.966, LON0 = -93.259;
export function cityXZ(lat, lon) {
  return [(lon - LON0) * 111320 * Math.cos(LAT0 * Math.PI / 180), -(lat - LAT0) * 110574];
}
export function cityLatLon(x, z) {
  return [LAT0 - z / 110574, LON0 + x / (111320 * Math.cos(LAT0 * Math.PI / 180))];
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* ---------------------------------- Colour ----------------------------------
   Vertex colours are in three.js's linear working space, as new THREE.Color('#hex') would give them.            */
const toLinear = (c) => (c < 0.04045 ? c * 0.0773993808 : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4));
export function color(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [toLinear((n >> 16 & 255) / 255), toLinear((n >> 8 & 255) / 255), toLinear((n & 255) / 255)];
}
const scaled = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

/* ------------------------------ Lie of the land ------------------------------
   The ground's real height from the LiDAR survey, with the streets graded into it (city/ground.bin,
   tools/grade_ground.py): a node every GR.step metres from the map's corner. Between nodes the height follows the same two triangles a cell of the ground mesh is cut into, so
   everything set on groundH() sits exactly on the ground you see.                                                */
const GR = { x0: 0, z0: 0, step: 10, nx: 2, nz: 2, h: new Float32Array(4) };
export function setGround(g) { Object.assign(GR, g); }
export function groundH(x, z) {
  const fx = clamp((x - GR.x0) / GR.step, 0, GR.nx - 1.001), fz = clamp((z - GR.z0) / GR.step, 0, GR.nz - 1.001);
  const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, k = j * GR.nx + i, H = GR.h;
  return u + v <= 1 ? H[k] + (H[k + 1] - H[k]) * u + (H[k + GR.nx] - H[k]) * v
    : H[k + GR.nx + 1] + (H[k + GR.nx] - H[k + GR.nx + 1]) * (1 - u) + (H[k + 1] - H[k + GR.nx + 1]) * (1 - v);
}
/** city/ground.bin: rows of int16 steps (gr.q metres each) from the node before. */
export function decodeGround(buf, gr) {
  const d = new Int16Array(buf), h = new Float32Array(gr.nx * gr.nz), q = gr.q || 0.01;
  for (let j = 0; j < gr.nz; j++) {
    let acc = 0;
    for (let i = 0; i < gr.nx; i++) { acc += d[j * gr.nx + i]; h[j * gr.nx + i] = acc * q; }
  }
  return h;
}
/** A spot on the ground for something standing on these footprint points: its height there, and how far below that the lowest point is. */
function seat(pts) {
  let sum = 0, lo = Infinity;
  for (const [x, z] of pts) { const h = groundH(x, z); sum += h; lo = Math.min(lo, h); }
  const y = sum / pts.length;
  return { y, foot: lo - y < -0.05 ? lo - y - 0.15 : 0 };
}

/* -------------------------------- Facades --------------------------------
   Walls and roofs share one texture array of facades (tex/, tools/make_textures.py): brick
   and concrete with a window per bay and per floor, glass curtain walls, storefronts, clapboard, shingles.          */
export const LAYER = {
  brickRed: 0, brickLite: 1, concRibbon: 2, glass: 3, storefront: 4, sidingWin: 5, siding: 6, garageDoor: 7,
  sidingDoor: 8, brickRedPlain: 9, brickLitePlain: 10, concPlain: 11, shingles: 12, gravel: 13, fence: 14, metal: 15,
  asphalt: 16, sidewalk: 17, paint: 18, grass: 19,
  // [Mpls] houses by what the assessor says their walls are
  stuccoWin: 20, stuccoPlain: 21, stuccoDoor: 22, brickHouseWin: 23, brickHouseDoor: 24, shakesWin: 25, shakesPlain: 26, shakesDoor: 27,
};
// The metres one tile of each layer covers (make_textures.py LAYERS), and the window-less version of each facade.
const LAYER_M = [[2.4, 3.6], [2.4, 3.6], [3, 3.6], [1.5, 3.6], [4.8, 4.5], [2.4, 2.9], [2.4, 2.9], [3, 2.6],
  [2.4, 2.9], [2.4, 3.6], [2.4, 3.6], [3, 3.6], [2, 2], [4, 4], [2.4, 1.8], [1, 1], [4, 4], [1.5, 1.5], [1, 1], [2.8, 2.8],
  [2.4, 2.9], [2.4, 2.9], [2.4, 2.9], [2.4, 2.9], [2.4, 2.9], [2.4, 2.9], [2.4, 2.9], [2.4, 2.9]];
const PLAIN = [9, 10, 11, 3, 9, 6, 6, 6, 6, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 21, 21, 21, 9, 9, 26, 26, 26];
// [Mpls] A house's walls (bake_tiles.py: flags >> 2): window, door and plain layers for clapboard, stucco, brick, shakes
const HOUSE_LAYERS = [[LAYER.sidingWin, LAYER.sidingDoor], [LAYER.stuccoWin, LAYER.stuccoDoor], [LAYER.brickHouseWin, LAYER.brickHouseDoor],
  [LAYER.shakesWin, LAYER.shakesDoor]];

const ROOF_GREY = ['#a8a59e', '#b9b5ad', '#9d9a94', '#c4c0b6', '#8f8d88'].map(color);
const PAL = { walls: [], houseWall: [], houseRoof: [], boxWall: [], roofs: [] };     // filled from index.json
export function setPalette(index) {
  for (const k of Object.keys(PAL)) PAL[k] = (index[k] || []).map(color);
}
// [Mpls] Roof colours come from the aerial photo (bake_tiles.py), which sees a roof's colour; shingles and gravel are
// darker than that on average in the texture array, so these bring them back up to it.
const SHINGLE_LIFT = 1.35, GRAVEL_LIFT = 1.5;
const lifted = (c, k) => [Math.min(1, c[0] * k), Math.min(1, c[1] * k), Math.min(1, c[2] * k)];
const WHITE = color('#f2f1ec'), CONCRETE = color('#c9c5bc'), BRICK = color('#ffffff');

/** A small deterministic random sequence, so the same building always gets the same details. */
function rand(seed) {
  let s = (Math.abs(Math.floor(seed)) % 2147483646) + 1;
  return () => (s = s * 16807 % 2147483647) / 2147483647;
}

/**
 * Collects triangles with a texture layer, a tint and an occlusion value per corner, then becomes flat arrays.
 * Heights are given from the ground: either lifted as one by y0 (a building stands level at y0, its walls running
 * down foot metres more to meet the lowest ground round it), or, with drape, each corner by the ground under it
 * (streets and paint, which follow the land).
 */
export class Geo {
  constructor(drape = false) { this.p = []; this.uv = []; this.la = []; this.c = []; this.drape = drape; this.y0 = 0; this.foot = 0; }
  /** Stand what comes next on the ground under these footprint points. */
  seat(pts) { const s = seat(pts); this.y0 = s.y; this.foot = s.foot; return s.y; }
  tri(a, b, c, ua, ub, uc, layer, col, aa = 1, ab = 1, ac = 1) {
    if (this.drape) this.p.push(a[0], a[1] + groundH(a[0], a[2]), a[2], b[0], b[1] + groundH(b[0], b[2]), b[2], c[0], c[1] + groundH(c[0], c[2]), c[2]);
    else this.p.push(a[0], a[1] + this.y0, a[2], b[0], b[1] + this.y0, b[2], c[0], c[1] + this.y0, c[2]);
    this.uv.push(ua[0], ua[1], ub[0], ub[1], uc[0], uc[1]);
    const r = Math.round(col[0] * 255), g = Math.round(col[1] * 255), bl = Math.round(col[2] * 255);
    for (const ao of [aa, ab, ac]) {
      this.la.push(layer, Math.round(ao * 255));
      this.c.push(r, g, bl, 255);
    }
  }
  /** Corners counter-clockwise; one uv and one occlusion value per corner. */
  quad(a, b, c, d, ua, ub, uc, ud, layer, col, ao = null) {
    const [o0, o1, o2, o3] = ao || [1, 1, 1, 1];
    this.tri(a, b, c, ua, ub, uc, layer, col, o0, o1, o2);
    this.tri(a, c, d, ua, uc, ud, layer, col, o0, o2, o3);
  }
  /** { position, normal, uv, la, color } typed arrays, or null when empty. */
  arrays() {
    if (!this.p.length) return null;
    const position = Float32Array.from(this.p);
    return {
      position, normal: flatNormals(position), uv: Float32Array.from(this.uv),
      la: Uint8Array.from(this.la), color: Uint8Array.from(this.c),
    };
  }
}
/** Per-triangle normals for unindexed triangles (what computeVertexNormals gives them). */
export function flatNormals(p) {
  const n = new Float32Array(p.length);
  for (let i = 0; i < p.length; i += 9) {
    const ax = p[i + 3] - p[i], ay = p[i + 4] - p[i + 1], az = p[i + 5] - p[i + 2];
    const bx = p[i + 6] - p[i], by = p[i + 7] - p[i + 1], bz = p[i + 8] - p[i + 2];
    let x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx;
    const L = Math.hypot(x, y, z) || 1;
    x /= L; y /= L; z /= L;
    for (let k = 0; k < 9; k += 3) { n[i + k] = x; n[i + k + 1] = y; n[i + k + 2] = z; }
  }
  return n;
}

/**
 * A wall from a to b ([x, z]) between heights y0 and y1: whole window bays across it, a row of windows per floor,
 * any band left at the top in the plain version, and a darker foot where it meets the ground.
 */
function wall(G, a, b, y0, y1, layer, col) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (len < 0.05 || y1 - y0 < 0.05) return;
  const [bw, fh] = LAYER_M[layer];
  const bays = Math.max(1, Math.round(len / bw));
  const rows = Math.max(1, Math.floor((y1 - y0) / fh + 0.25));
  const top = Math.min(y1, y0 + rows * fh);
  const v = (y) => (y - y0) / (top - y0) * rows;
  if (y0 < 0.1 && G.foot < -0.05) {
    // On a slope the wall carries on down, plain and dark, to meet the ground on the low side.
    const pl = PLAIN[layer], [pw, ph] = LAYER_M[pl], pb = Math.max(1, Math.round(len / pw));
    G.quad([a[0], G.foot, a[1]], [b[0], G.foot, b[1]], [b[0], y0, b[1]], [a[0], y0, a[1]],
      [0, G.foot / ph], [pb, G.foot / ph], [pb, y0 / ph], [0, y0 / ph], pl, col, [0.45, 0.45, 0.5, 0.5]);
  }
  const band = (ya, yb, lay, va, vb, oa, ob) => G.quad(
    [a[0], ya, a[1]], [b[0], ya, b[1]], [b[0], yb, b[1]], [a[0], yb, a[1]],
    [0, va], [bays, va], [bays, vb], [0, vb], lay, col, [oa, oa, ob, ob]);
  let y = y0;
  if (y0 < 0.1 && top > 1.4) {
    band(0, 1.2, layer, v(0), v(1.2), 0.5, 0.97);
    y = 1.2;
  }
  band(y, top, layer, v(y), v(top), y0 < 0.1 && y === 0 ? 0.6 : 0.97, 1);
  if (y1 > top + 0.05) {
    const plain = PLAIN[layer], [pw, ph] = LAYER_M[plain];
    const pb = Math.max(1, Math.round(len / pw));
    G.quad([a[0], top, a[1]], [b[0], top, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]],
      [0, 0], [pb, 0], [pb, (y1 - top) / ph], [0, (y1 - top) / ph], plain, col);
  }
}
/** A flat roof (or floor) over a ring, holes cut out, textured in metres. */
function flatRoof(G, rings, y, layer, col) {
  const pts = rings.flat();
  const [lw, lh] = LAYER_M[layer];
  const contour = rings[0].map(([x, z]) => new Vector2(x, z));
  const holes = rings.slice(1).map(r => r.map(([x, z]) => new Vector2(x, z)));
  for (const [i, j, k] of ShapeUtils.triangulateShape(contour, holes)) {
    const P = (n) => [pts[n][0], y, pts[n][1]], U = (n) => [pts[n][0] / lw, pts[n][1] / lh];
    G.tri(P(i), P(j), P(k), U(i), U(j), U(k), layer, col);
  }
}
/** An upright box turned by ang, its sides one layer and its top another. */
function boxGeo(G, cx, y0, cz, sx, sy, sz, ang, side, top, col, topCol = col) {
  const cs = Math.cos(ang), sn = Math.sin(ang);
  const c = [[-sx / 2, -sz / 2], [sx / 2, -sz / 2], [sx / 2, sz / 2], [-sx / 2, sz / 2]]
    .map(([u, w]) => [cx + u * cs - w * sn, cz + u * sn + w * cs]);
  for (let i = 0; i < 4; i++) wall(G, c[i], c[(i + 1) % 4], y0, y0 + sy, side, col);
  flatRoof(G, [c], y0 + sy, top, topCol);
}
function shrink(ring, k) {
  let cx = 0, cz = 0;
  for (const [x, z] of ring) { cx += x; cz += z; }
  cx /= ring.length; cz /= ring.length;
  return ring.map(([x, z]) => [cx + (x - cx) * k, cz + (z - cz) * k]);
}
function pointInRing(x, z, r) {
  let hit = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    if ((r[i][1] > z) !== (r[j][1] > z) && x < r[j][0] + (z - r[j][1]) * (r[i][0] - r[j][0]) / (r[i][1] - r[j][1])) hit = !hit;
  }
  return hit;
}

/** A building record's rings ([[x, z], ...] each), its centre, and how far its points lie from it on average. */
function buildingRings(b) {
  const rings = [];
  for (let k = 6; k < b.length;) {
    const len = b[k++], ring = [];
    for (let e = 0; e < len; e++, k += 2) ring.push([b[k], b[k + 1]]);
    rings.push(ring);
  }
  let cx = 0, cz = 0;
  for (const [x, z] of rings[0]) { cx += x; cz += z; }
  cx /= rings[0].length; cz /= rings[0].length;
  let rad = 0;
  for (const [x, z] of rings[0]) rad += Math.hypot(x - cx, z - cz);
  return { rings, cx, cz, rad: rad / rings[0].length };
}

/** One big building: facade walls (storefront below if it has one), a gravel roof, and a parapet with rooftop plant. */
function building(G, S, b) {
  const [fac, tint, H10, H010, flags] = b;
  const H = H10 / 10, H0 = H010 / 10;
  const { rings, cx, cz, rad } = buildingRings(b);
  // Neighbours and stacked 3D parts often share a wall line. Pull each one in a few
  // centimetres, taller ones more, so no two walls ever sit in the same plane and flicker.
  const k = 1 - (0.04 + H * 0.0015) / Math.max(4, rad);
  for (const ring of rings) for (const p of ring) { p[0] = cx + (p[0] - cx) * k; p[1] = cz + (p[1] - cz) * k; }
  if (S) {
    // Anything starting above head height (skyways, canopies) can be driven under.
    const base = seat(rings[0]).y;
    if (H0 < 3) for (const ring of rings) for (let i = 0; i < ring.length; i++) {
      const a = ring[i], c2 = ring[(i + 1) % ring.length];
      for (const [t0, t1] of outOfStreets(a, c2, H)) S.add(a[0] + (c2[0] - a[0]) * t0, a[1] + (c2[1] - a[1]) * t0, a[0] + (c2[0] - a[0]) * t1, a[1] + (c2[1] - a[1]) * t1, 0, base + H);
    }
    const xs = rings[0].map((p) => p[0]), zs = rings[0].map((p) => p[1]);
    S.block(Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs), base + H0 - 1, base + H);
    return;
  }
  G.seat(rings[0]);
  const col = PAL.walls[tint];
  const R = rand(cx * 31 + cz * 17);
  const seen = (flags >> 2) - 1;                       // [Mpls] the roof's colour in the aerial photo
  const roofCol = seen >= 0 && PAL.roofs[seen] ? lifted(PAL.roofs[seen], GRAVEL_LIFT) : ROOF_GREY[Math.floor(R() * ROOF_GREY.length)];
  const tall = H >= 50 && H0 === 0 && rings.length === 1;
  const body = tall ? H * 0.86 : H;
  for (const ring of rings) for (let i = 0; i < ring.length; i++) {
    const a = ring[i], c2 = ring[(i + 1) % ring.length];
    if (flags & 1) {
      wall(G, a, c2, H0, Math.min(body, 4.5), LAYER.storefront, col);
      if (body > 4.6) wall(G, a, c2, 4.5, body, fac, col);
    } else {
      wall(G, a, c2, H0, body, fac, col);
    }
  }
  if (tall) {
    // Towers step back near the top, then a darker crown.
    const mid = shrink(rings[0], 0.8), crown = shrink(rings[0], 0.55);
    flatRoof(G, rings, body, LAYER.gravel, roofCol);
    for (let i = 0; i < mid.length; i++) wall(G, mid[i], mid[(i + 1) % mid.length], body, H * 0.96, fac, col);
    flatRoof(G, [mid], H * 0.96, LAYER.gravel, roofCol);
    const dark = scaled(col, 0.7);
    for (let i = 0; i < crown.length; i++) wall(G, crown[i], crown[(i + 1) % crown.length], H * 0.96, H, PLAIN[fac], dark);
    flatRoof(G, [crown], H, LAYER.metal, dark);
    return;
  }
  flatRoof(G, rings, H, LAYER.gravel, roofCol);
  if (flags & 2) {
    // A parapet round the edge, and some rooftop units on bigger roofs.
    const inner = shrink(rings[0], Math.max(0.5, 1 - 0.35 / Math.max(4, rad)));
    for (let i = 0; i < rings[0].length; i++) {
      const a = rings[0][i], c2 = rings[0][(i + 1) % rings[0].length];
      wall(G, a, c2, H, H + 0.9, PLAIN[fac], col);
      wall(G, inner[(i + 1) % inner.length], inner[i], H, H + 0.9, PLAIN[fac], col);
      G.quad([a[0], H + 0.9, a[1]], [c2[0], H + 0.9, c2[1]], [inner[(i + 1) % inner.length][0], H + 0.9, inner[(i + 1) % inner.length][1]],
        [inner[i][0], H + 0.9, inner[i][1]], [0, 0], [1, 0], [1, 0.1], [0, 0.1], LAYER.concPlain, CONCRETE);
    }
    const xs = rings[0].map(p => p[0]), zs = rings[0].map(p => p[1]);
    const area = (Math.max(...xs) - Math.min(...xs)) * (Math.max(...zs) - Math.min(...zs));
    const units = Math.min(6, Math.floor(area / 600));
    for (let n = 0, tries = 0; n < units && tries < 30; tries++) {
      const x = Math.min(...xs) + R() * (Math.max(...xs) - Math.min(...xs)), z = Math.min(...zs) + R() * (Math.max(...zs) - Math.min(...zs));
      if (!pointInRing(x, z, inner)) continue;
      boxGeo(G, x, H, z, 2 + R() * 3, 1.2 + R() * 1.4, 1.6 + R() * 2.5, R() * 3, LAYER.metal, LAYER.metal, WHITE);
      n++;
    }
  }
}

/** Local frame of a box: world point for local (u along its length, y, w across it). */
function localFrame(x, z, ang) {
  const cs = Math.cos(ang), sn = Math.sin(ang);
  return (u, y, w) => [x + u * cs - w * sn, y, z + u * sn + w * cs];
}
// The two corners of each side (0 +x, 1 -x, 2 +z, 3 -z) of a box W long and D deep, in local (u, w).
const SIDES = (W, D) => [[[W / 2, -D / 2], [W / 2, D / 2]], [[-W / 2, D / 2], [-W / 2, -D / 2]],
  [[W / 2, D / 2], [-W / 2, D / 2]], [[-W / 2, -D / 2], [W / 2, -D / 2]]];

/**
 * A pitched or flat roof over a W by D box from height eave to ridge, with a little overhang.
 * kind 1: ridge along the length, 2: ridge across, 3: hipped, 0: flat. End gables take the wall colour.
 */
function roofGeo(G, P, W, D, eave, ridge, kind, roofCol, wallCol, wallLayer) {
  const o = 0.35;
  if (kind === 0 || ridge - eave < 0.3) {
    const c = [[-W / 2 - 0.15, -D / 2 - 0.15], [W / 2 + 0.15, -D / 2 - 0.15], [W / 2 + 0.15, D / 2 + 0.15], [-W / 2 - 0.15, D / 2 + 0.15]];
    G.quad(...c.map(([u, w]) => P(u, eave, w)), ...c.map(([u, w]) => [u / 4, w / 4]), LAYER.gravel, ROOF_GREY[0]);
    return;
  }
  // Work in a frame where the ridge runs along u: L long, S the span across it.
  const across = kind === 2;
  const L = across ? D : W, S = across ? W : D;
  const Q = across ? (u, y, w) => P(w, y, -u) : P;
  const rise = ridge - eave, half = S / 2;
  const ye = eave - o * rise / half;                         // the eave, dropped by the overhang
  const slopeLen = Math.hypot(half + o, rise + o * rise / half);
  const r = kind === 3 ? Math.max(0, (L - S) / 2) : L / 2 + o; // half-length of the ridge
  const Lo = L / 2 + o;
  for (const s of [-1, 1]) {
    // The long slopes: eave edge to ridge.
    G.quad(Q(-Lo, ye, s * (half + o)), Q(Lo, ye, s * (half + o)), Q(r, ridge, 0), Q(-r, ridge, 0),
      [-Lo / 2, 0], [Lo / 2, 0], [r / 2, slopeLen / 2], [-r / 2, slopeLen / 2], LAYER.shingles, roofCol);
    if (kind === 3) {
      // Hip ends.
      G.tri(Q(s * Lo, ye, -(half + o)), Q(s * Lo, ye, half + o), Q(s * r, ridge, 0),
        [-(half + o) / 2, 0], [(half + o) / 2, 0], [0, slopeLen / 2], LAYER.shingles, roofCol);
    } else {
      // Gable ends, in the wall's siding.
      const [, fh] = LAYER_M[wallLayer];
      G.tri(Q(s * L / 2, eave, -half), Q(s * L / 2, eave, half), Q(s * L / 2, ridge, 0),
        [0, 0], [S / 2.4, 0], [S / 4.8, rise / fh], PLAIN[wallLayer], wallCol);
    }
  }
}

/**
 * A house: walls with windows (clapboard, stucco, brick or cedar shakes, as the assessor has them), a front door toward
 * the street, its roof (in the aerial photo's colour), maybe a porch and a chimney.
 */
function houseGeo(G, h) {
  const [x10, z10, a100, w10, d10, e10, r10, kind, front, wc, rc, flags] = h;
  const x = x10 / 10, z = z10 / 10, ang = a100 / 100, W = w10 / 10, D = d10 / 10, eave = e10 / 10, ridge = r10 / 10;
  const P = localFrame(x, z, ang);
  const [winLayer, doorLayer] = HOUSE_LAYERS[(flags >> 2) & 3];
  const wallCol = PAL.houseWall[wc], roofCol = lifted(PAL.houseRoof[rc], PAL.roofs.length ? SHINGLE_LIFT : 1);
  const sides = SIDES(W, D);
  G.seat(sides.map(([a]) => { const q = P(a[0], 0, a[1]); return [q[0], q[2]]; }));
  sides.forEach(([a, b], side) => {
    const A = P(a[0], 0, a[1]), B = P(b[0], 0, b[1]);
    const pa = [A[0], A[2]], pb = [B[0], B[2]];
    if (side !== front) { wall(G, pa, pb, 0, eave, winLayer, wallCol); return; }
    // The front: a door in the middle bay of the ground floor, windows either side.
    const len = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]);
    const bays = Math.max(1, Math.round(len / 2.4)), mid = Math.floor(bays / 2), gf = Math.min(eave, 2.9);
    for (let i = 0; i < bays; i++) {
      const t0 = i / bays, t1 = (i + 1) / bays;
      const p0 = [pa[0] + (pb[0] - pa[0]) * t0, pa[1] + (pb[1] - pa[1]) * t0], p1 = [pa[0] + (pb[0] - pa[0]) * t1, pa[1] + (pb[1] - pa[1]) * t1];
      wall(G, p0, p1, 0, gf, i === mid ? doorLayer : winLayer, wallCol);
    }
    if (eave > gf + 0.05) wall(G, pa, pb, gf, eave, winLayer, wallCol);
  });
  roofGeo(G, P, W, D, eave, ridge, kind, roofCol, wallCol, winLayer);
  const R = rand(x10 * 7 + z10 * 13);
  if ((flags & 1) && kind) {
    // A brick chimney poking through one slope.
    const across = kind === 2, half = (across ? W : D) / 2;
    const off = half * 0.45, at = (across ? D : W) * (R() * 0.5 - 0.25);
    const base = ridge - (ridge - eave) * off / half - 0.3;
    const [cxw, , czw] = across ? P(-off, 0, at) : P(at, 0, -off);
    boxGeo(G, cxw, base, czw, 0.75, ridge + 0.9 - base, 0.75, ang, LAYER.brickRedPlain, LAYER.concPlain, BRICK, CONCRETE);
  }
  if ((flags & 2) && front >= 0) {
    // A front porch: a deck, two posts and a shallow roof.
    const [a, b] = sides[front];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]), pw = Math.min(len * 0.7, 6), pd = 2.2;
    const nu = front === 0 ? 1 : front === 1 ? -1 : 0, nw = front === 2 ? 1 : front === 3 ? -1 : 0;
    const mu = (a[0] + b[0]) / 2 + nu * pd / 2, mw = (a[1] + b[1]) / 2 + nw * pd / 2;
    const [px, , pz] = P(mu, 0, mw);
    const pang = ang + (nu ? Math.PI / 2 : 0);
    boxGeo(G, px, 0, pz, pw, 0.45, pd, pang, LAYER.concPlain, LAYER.concPlain, CONCRETE);
    for (const s of [-1, 1]) {
      const [qx, , qz] = P(mu + (nw ? s * (pw / 2 - 0.2) : nu * (pd / 2 - 0.2)), 0, mw + (nu ? s * (pw / 2 - 0.2) : nw * (pd / 2 - 0.2)));
      boxGeo(G, qx, 0.45, qz, 0.16, 2.35, 0.16, ang, LAYER.metal, LAYER.metal, WHITE);
    }
    boxGeo(G, px, 2.8, pz, pw + 0.3, 0.18, pd + 0.2, pang, LAYER.siding, LAYER.shingles, wallCol, roofCol);
  }
}

/** A detached garage: plain siding, a low gable roof, and its doors on the side that faces the alley. */
function garageGeo(G, g) {
  const [x10, z10, a100, w10, d10, h10, wc, door] = g;
  const x = x10 / 10, z = z10 / 10, ang = a100 / 100, W = w10 / 10, D = d10 / 10, H = h10 / 10;
  const P = localFrame(x, z, ang);
  // [Mpls] the wall tint in the low byte, 1 + the roof's colour in the aerial photo above it (bake_tiles.py)
  const col = PAL.boxWall[wc & 255], seen = (wc >> 8) - 1, eave = Math.max(2.3, H - 0.9);
  G.seat(SIDES(W, D).map(([a]) => { const q = P(a[0], 0, a[1]); return [q[0], q[2]]; }));
  SIDES(W, D).forEach(([a, b], side) => {
    const A = P(a[0], 0, a[1]), B = P(b[0], 0, b[1]);
    if (side === door) {
      wall(G, [A[0], A[2]], [B[0], B[2]], 0, Math.min(eave, 2.6), LAYER.garageDoor, col);
      if (eave > 2.65) wall(G, [A[0], A[2]], [B[0], B[2]], 2.6, eave, LAYER.siding, col);
    } else {
      wall(G, [A[0], A[2]], [B[0], B[2]], 0, eave, LAYER.siding, col);
    }
  });
  const roofCol = seen >= 0 && PAL.houseRoof[seen] ? lifted(PAL.houseRoof[seen], SHINGLE_LIFT) : PAL.houseRoof[((wc & 255) + 3) % PAL.houseRoof.length];
  roofGeo(G, P, W, D, eave, Math.max(eave + 0.5, H), 1, roofCol, col, LAYER.siding);
}

const FENCE_COLS = ['#b08f6a', '#9c9a94', '#eeeeea', '#8a6e52'].map(color);
const HEDGE = color('#3d6a34'), STONE = color('#cfc6b5');
const FENCE_H = [1.8, 1.2, 1.6, 0.9];      // kind 3: a low rail fence, as along the lake paths
// [Mpls] The decks (bridgeList's), for what mustn't stand in a bridge's roadway: the fences and walls mapped along the
// Midtown Greenway's trench (and the like) run on under the street bridges over it, and the ground here is the bridge,
// so drawn where they're mapped they'd stand across the street.
const DECK_CELL = 32;
let deckCells = null;
export function setDecks(list) {
  deckCells = new Map();
  for (const p of list) {
    const k = Math.floor((p.ax + p.ux * p.L / 2) / DECK_CELL) * 100000 + Math.floor((p.az + p.uz * p.L / 2) / DECK_CELL);
    if (!deckCells.has(k)) deckCells.set(k, []);
    deckCells.get(k).push(p);
  }
}
/** Whether (x, z) is on a deck (or within `margin` metres of its edge) less than `reach` over the ground there. */
export function onDeckRoadway(x, z, reach = 2, margin = 0.5) {
  if (!deckCells) return false;
  const g = groundH(x, z);
  for (let i = Math.floor(x / DECK_CELL) - 1; i <= Math.floor(x / DECK_CELL) + 1; i++) {
    for (let j = Math.floor(z / DECK_CELL) - 1; j <= Math.floor(z / DECK_CELL) + 1; j++) {
      for (const p of deckCells.get(i * 100000 + j) || []) {
        const dx = x - p.ax, dz = z - p.az, t = dx * p.ux + dz * p.uz;
        if (t < -margin || t > p.L + margin || Math.abs(-dx * p.uz + dz * p.ux) > p.w / 2 + margin) continue;
        if (bridgeHeightAt(p, t) - g < reach) return true;
      }
    }
  }
  return false;
}
/** Fences, garden walls and hedges along their mapped lines. */
function fenceGeo(G, f, seed) {
  const [kind, n] = f;
  const pts = [];
  for (let i = 0; i < n; i++) {
    const q = [f[2 + i * 2], f[3 + i * 2]];
    if (pts.length) {
      // Cut long runs into pieces of 4 m or so, so each can follow the ground.
      const [px, pz] = pts[pts.length - 1], k = Math.ceil(Math.hypot(q[0] - px, q[1] - pz) / 4);
      for (let s = 1; s < k; s++) pts.push([px + (q[0] - px) * s / k, pz + (q[1] - pz) * s / k]);
    }
    pts.push(q);
  }
  const col = kind === 0 || kind === 3 ? FENCE_COLS[Math.abs(seed) % FENCE_COLS.length] : kind === 1 ? STONE : HEDGE;
  const ht = FENCE_H[kind];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    // (one that would come up through a deck, or stand on it, is left out)
    if ([a, b, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]].some((q) => onDeckRoadway(q[0], q[1], ht + 0.4 + Math.abs(groundH(a[0], a[1]) - groundH(b[0], b[1]))))) continue;
    G.seat([a, b]);
    if (kind === 0 || kind === 3) { wall(G, a, b, 0, ht, LAYER.fence, col); continue; }
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 0.2) continue;
    boxGeo(G, (a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2, len + (kind === 2 ? 0.6 : 0.3), ht, kind === 2 ? 0.9 : 0.35,
      Math.atan2(b[1] - a[1], b[0] - a[0]), kind === 1 ? LAYER.brickLitePlain : LAYER.gravel, kind === 1 ? LAYER.concPlain : LAYER.gravel, col);
  }
}

/* ------------------------------- Streets -------------------------------
   Real road surfaces: asphalt with crisp edges, a curb, a grass boulevard and a concrete sidewalk, the markings each
   kind of road has in Minneapolis, round intersections and crosswalks at the busy ones.                          */
export const ROAD_KINDS = ['pedestrian', 'living_street', 'residential', 'unclassified', 'tertiary_link', 'secondary_link',
  'primary_link', 'trunk_link', 'motorway_link', 'tertiary', 'secondary', 'primary', 'trunk', 'motorway', 'path'];
const ASPHALT = { local: color('#8d9194'), major: color('#7d8286'), freeway: color('#878b8e') };
const CURB = color('#d9d6cf'), WALK = color('#eceae4');
const PAINT_WHITE = color('#f4f4f0'), PAINT_YELLOW = color('#f0c23a');
// (Draped over the ground, whose triangles they don't share, so they ride a few centimetres up.)
// The kerb stands KERB_H over the roadway, and the boulevard and the sidewalk are level with its top.
export const ROAD_Y = 0.07, WALK_Y = ROAD_Y + KERB_H, PAINT_Y = 0.095, TRAIL_Y = 0.09;
const ALLEY = color('#cfcac0'), TRAIL = color('#dcd3c0'), BIKE_PATH = color('#9fa3a5');
// [Mpls] Bus-only lanes are painted red in Minneapolis; protected bike lanes are kept from the traffic by white posts
const PAINT_RED = color('#a8302c'), POST_WHITE = color('#f2f2ee');

/** A flat quad, wound to face up whatever order its corners come in. */
function upQuad(G, a, b, c, d, ua, ub, uc, ud, layer, col) {
  const nY = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
  if (nY >= 0) G.quad(a, b, c, d, ua, ub, uc, ud, layer, col);
  else G.quad(a, d, c, b, ua, ud, uc, ub, layer, col);
}
/** Cumulative length along a polyline. */
export function arcLengths(pts) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return cum;
}
/** The stretch of a polyline between two distances along it. */
function subPath(pts, cum, s0, s1) {
  const at = (s) => {
    let i = 1;
    while (i < pts.length - 1 && cum[i] < s) i++;
    const t = (s - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1);
    return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t];
  };
  const out = [at(s0)];
  for (let i = 0; i < pts.length; i++) if (cum[i] > s0 && cum[i] < s1) out.push(pts[i]);
  out.push(at(s1));
  return out;
}
/** Sideways unit normals at each point, mitred at the bends (and capped so hairpins don't spike). */
function miters(pts) {
  const seg = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const dx = pts[i + 1][0] - pts[i][0], dz = pts[i + 1][1] - pts[i][1], L = Math.hypot(dx, dz) || 1;
    seg.push([-dz / L, dx / L]);
  }
  return pts.map((_, i) => {
    const a = seg[Math.max(0, i - 1)], b = seg[Math.min(seg.length - 1, i)];
    let nx = a[0] + b[0], nz = a[1] + b[1];
    const L = Math.hypot(nx, nz) || 1;
    nx /= L; nz /= L;
    const k = Math.min(2, 1 / Math.max(0.5, nx * b[0] + nz * b[1]));
    return [nx * k, nz * k];
  });
}
/** The polyline with extra points so no stretch is longer than step metres, so a band laid on it follows the ground. */
function densify(pts, step) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i], k = Math.ceil(Math.hypot(bx - ax, bz - az) / step);
    for (let s = 1; s < k; s++) out.push([ax + (bx - ax) * s / k, az + (bz - az) * s / k]);
    out.push(pts[i]);
  }
  return out;
}
/**
 * A band along a polyline from offset d0 to d1 (metres to one side, negative the other).
 * uv 'world' tiles the layer in world space (seamless where pieces overlap); 'along' runs it down the band.
 */
function band(G, pts, d0, d1, y, layer, col, uv) {
  if (pts.length < 2) return;
  if (G.drape) pts = densify(pts, 4);
  const n = miters(pts), cum = arcLengths(pts);
  const [lw, lh] = LAYER_M[layer];
  const P = (i, d) => [pts[i][0] + n[i][0] * d, y, pts[i][1] + n[i][1] * d];
  const U = (i, d, p) => uv === 'world' ? [p[0] / lw, p[2] / lh] : [cum[i] / lw, (d - d0) / lh];
  // Laid on the ground, a wide band goes down in strips no wider than 4.5 m, so it bends across a slope too.
  const strips = G.drape ? Math.max(1, Math.ceil(Math.abs(d1 - d0) / 4.5)) : 1;
  for (let k = 0; k < strips; k++) {
    const e0 = d0 + (d1 - d0) * k / strips, e1 = d0 + (d1 - d0) * (k + 1) / strips;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = P(i, e0), b = P(i + 1, e0), c = P(i + 1, e1), d = P(i, e1);
      upQuad(G, a, b, c, d, U(i, e0, a), U(i + 1, e0, b), U(i + 1, e1, c), U(i, e1, d), layer, col);
    }
  }
}

/**
 * Road markings for Slop New York's paint material: a strip along a polyline, d metres to one side, its corners
 * carrying the distance along (paint.x), the dash period and the share of it painted (paint.y, .z), and the way out
 * to the strip's edge (side), which the material widens far away so thin lines don't break up.
 */
export class PaintGeo {
  constructor() { this.p = []; this.c = []; this.paint = []; this.side = []; }
  vert(x, z, y, col, s, period, duty, sx, sz) {
    this.p.push(x, groundH(x, z) + y, z);
    this.c.push(col[0], col[1], col[2]);
    this.paint.push(s, period, duty);
    this.side.push(sx, sz);
  }
  strip(pts, d, width, col, period = 1, duty = 1, s0 = 0) {
    if (pts.length < 2) return;
    pts = densify(pts, 3);
    const n = miters(pts), cum = arcLengths(pts), hw = width / 2;
    for (let i = 0; i < pts.length - 1; i++) {
      const k = [i, i + 1].flatMap((j) => [-1, 1].map((e) => [pts[j][0] + n[j][0] * (d + e * hw), pts[j][1] + n[j][1] * (d + e * hw), cum[j] + s0, n[j][0] * e * hw, n[j][1] * e * hw]));
      for (const q of [k[0], k[2], k[3], k[0], k[3], k[1]]) this.vert(q[0], q[1], PAINT_Y, col, q[2], period, duty, q[3], q[4]);
    }
  }
  arrays() {
    if (!this.p.length) return null;
    const position = Float32Array.from(this.p);
    const normal = new Float32Array(position.length);
    for (let i = 1; i < normal.length; i += 3) normal[i] = 1;
    return { position, normal, color: Float32Array.from(this.c), paint: Float32Array.from(this.paint), side: Float32Array.from(this.side) };
  }
}
/** A dashed line: dash metres of paint every period metres. */
function dashes(P, pts, d, width, dash, period, col) {
  const L = arcLengths(pts).at(-1);
  // The dashes sit centred on the stretch: the first starts (L mod period) / 2 in.
  P.strip(pts, d, width, col, period, dash / period, period / 2 - (L % period) / 2 - dash / 2);
}

/** A street record's centreline as [[x, z], ...]. */
export function roadPoints(r) {
  const n = r[6], pts = [];
  for (let i = 0; i < n; i++) pts.push([r[7 + i * 2] / 10, r[8 + i * 2] / 10]);
  return pts;
}

/**
 * One street piece: its asphalt (or [Mpls] concrete or brick, as the city's pavement map has it), and (stopping short
 * of the intersections) curbs, sidewalks and markings, with its bike lanes as the city's bikeway map has them.
 */
function streetGeo(S, r) {
  const [cls, w10, lanesTag, oneway, t010, t110, n] = r;
  const surface = r[7 + n * 2] || 0, bike = r[8 + n * 2] || 0;
  const pts = roadPoints(r);
  const kind = ROAD_KINDS[cls], w = w10 / 10, hw = w / 2;
  if (kind === 'path') {
    // An alley (the only 4.2 m ones): poured concrete, its joints square to it
    if (w10 === 42) { band(S.concrete, pts, -hw, hw, TRAIL_Y, LAYER.metal, ALLEY, 'along'); return; }
    // A trail: crushed stone for walking, asphalt for the bike paths.
    band(S.trail, pts, -hw, hw, TRAIL_Y, w > 3 ? LAYER.asphalt : LAYER.sidewalk, w > 3 ? BIKE_PATH : TRAIL, 'world');
    return;
  }
  const freeway = /^(motorway|trunk)/.test(kind), major = /^(primary|secondary|tertiary)$/.test(kind);
  // Concrete and brick are laid out along the street (uv: metres along it and across it from one side), so the joints
  // and the courses run with it
  if (surface === 1 || surface === 2) band(surface === 1 ? S.concrete : S.brick, pts, -hw, hw, ROAD_Y, LAYER.metal, WHITE, 'along');
  else band(S.road, pts, -hw, hw, ROAD_Y, LAYER.asphalt, freeway ? ASPHALT.freeway : major ? ASPHALT.major : ASPHALT.local, 'world');
  const cum = arcLengths(pts), L = cum[cum.length - 1];
  // Where each side's kerb starts and stops, past the corners' turns (mpls-streets.js), and the markings clear of both
  const la = legAt(...pts[0], ...pts[1]), lb = legAt(...pts[n - 1], ...pts[n - 2]);
  const starts = la ? la.cut : [t010 / 10, t010 / 10], stops = lb ? [lb.cut[1], lb.cut[0]] : [t110 / 10, t110 / 10];
  if (!freeway) for (const side of [0, 1]) {
    const a = Math.min(starts[side], L), b = L - stops[side];
    if (b - a < 0.3) continue;
    sideGeo(S, subPath(pts, cum, a, b), side ? 1 : -1, hw, kind === 'primary' || kind === 'secondary', la?.id ?? -1);
  }
  const s0 = Math.max(t010 / 10, ...starts), s1 = L - Math.max(t110 / 10, ...stops);
  if (s1 - s0 < 2) return;
  const inner = subPath(pts, cum, s0, s1);
  const lanes = lanesTag || Math.max(1, Math.round(w / 3.6));
  if (freeway) {
    for (const s of [-1, 1]) S.paint.strip(inner, s * (hw - 0.375), 0.15, s < 0 && oneway ? PAINT_YELLOW : PAINT_WHITE);
  }
  if (oneway || freeway) {
    for (let k = 1; k < lanes; k++) dashes(S.paint, inner, -hw + w * k / lanes, 0.13, 3, 12, PAINT_WHITE);
  } else if (major || /_link$/.test(kind)) {
    // A double yellow down the middle, and dashed white between lanes on four-lane streets.
    for (const s of [-1, 1]) S.paint.strip(inner, s * 0.135, 0.13, PAINT_YELLOW);
    if (lanes >= 4) for (const s of [-1, 1]) dashes(S.paint, inner, s * hw / 2, 0.13, 3, 12, PAINT_WHITE);
  }
  if (bike && bike < 5 && !freeway && w > 7) {
    // Along the curb on each side (just the right-hand one, +d, of a one-way street): a bike lane's line, a buffered
    // lane's two, a protected lane's line and posts, or a red bus lane
    for (const s of oneway ? [1] : [-1, 1]) {
      if (bike === 4) { S.paint.strip(inner, s * (hw - 1.7), 3.2, PAINT_RED); continue; }
      S.paint.strip(inner, s * (hw - 1.8), 0.15, PAINT_WHITE);
      if (bike === 2) S.paint.strip(inner, s * (hw - 2.7), 0.15, PAINT_WHITE);
      if (bike === 3) {
        const c2 = arcLengths(inner), Ln = c2[c2.length - 1];
        for (let d = 3; d < Ln - 3; d += 6) {
          const q = subPath(inner, c2, d, d + 0.1), [ax, az] = q[0], [bx, bz] = q[q.length - 1], L = Math.hypot(bx - ax, bz - az) || 1;
          S.posts.push(ax - (bz - az) / L * s * (hw - 2.1), az + (bx - ax) / L * s * (hw - 2.1));
        }
      }
    }
  }
}

/** Where a street's lamps stand: [x, z, angle that turns the arm (+x) out over the street]. */
function lampSpots(r, out) {
  const [cls, w10, , , t010, t110, n] = r;
  const kind = ROAD_KINDS[cls];
  if (kind === 'path' || kind === 'pedestrian' || /^(motorway|trunk)/.test(kind)) return;
  const pts = roadPoints(r);
  const cum = arcLengths(pts), L = cum[cum.length - 1], s0 = t010 / 10 + 4, s1 = L - t110 / 10 - 4;
  if (s1 - s0 < 6) return;
  const hw = w10 / 20, main = kind === 'primary' || kind === 'secondary' || kind === 'tertiary';
  const gap = main ? 70 : 100, off = main ? hw + 0.7 : hw + 1.3;   // [Mpls] NYC's 34 and 48: fewer lamps
  const sides = main ? [1, -1] : [(cls + n) % 2 ? 1 : -1];
  for (const side of sides) {
    for (let s = s0 + (side < 0 ? gap / 2 : 0) + ((s1 - s0) % gap) / 2; s <= s1; s += gap) {
      let i = 1;
      while (i < pts.length - 1 && cum[i] < s) i++;
      const sl = cum[i] - cum[i - 1] || 1, u = (s - cum[i - 1]) / sl;
      const ux = (pts[i][0] - pts[i - 1][0]) / sl, uz = (pts[i][1] - pts[i - 1][1]) / sl;
      const nx = -uz * side, nz = ux * side;          // out from the street's middle to this side
      out.push(pts[i - 1][0] + ux * sl * u + nx * off, pts[i - 1][1] + uz * sl * u + nz * off, Math.atan2(nz, -nx));
    }
  }
}

/**
 * A strip whose cross-section is a line of [metres out from the path, height] points, along a polyline, out to its sg
 * side, facing the street and up; laid on the ground. uv runs along it and across it, in metres over the layer's size.
 */
function profile(G, pts, sg, section, layer, col) {
  pts = densify(pts, 4);
  if (pts.length < 2) return;
  const n = miters(pts), cum = arcLengths(pts), [lw, lh] = LAYER_M[layer];
  let v0 = 0;
  for (let k = 0; k + 1 < section.length; k++) {
    const [d0, y0] = section[k], [d1, y1] = section[k + 1], v1 = v0 + Math.hypot(d1 - d0, y1 - y0);
    const P = (i, d, y) => [pts[i][0] + n[i][0] * d * sg, y, pts[i][1] + n[i][1] * d * sg];
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = P(i, d0, y0), b = P(i, d1, y1), c = P(i + 1, d1, y1), d = P(i + 1, d0, y0);
      const ua = [cum[i] / lw, v0 / lh], ub = [cum[i] / lw, v1 / lh], uc = [cum[i + 1] / lw, v1 / lh], ud = [cum[i + 1] / lw, v0 / lh];
      if (sg > 0) G.quad(a, b, c, d, ua, ub, uc, ud, layer, col);
      else G.quad(a, d, c, b, ua, ud, uc, ub, layer, col);
    }
    v0 = v1;
  }
}
const CORE = [-800, -1150, 950];   // downtown: its middle and how far it goes (m)
/**
 * One side of a street from its roadway's edge out: the kerb, the grass boulevard and the sidewalk (or a main street's
 * walk to the kerb), and the ground sloping back down behind it. path is the line `at` metres in from the edge; stretches
 * that would stand in another street (id: this one's own) are left out.
 */
function sideGeo(S, path, sg, at, main, id, turn = false) {
  // downtown's walks are paved from the kerb to the buildings
  const core = Math.hypot(path[0][0] - CORE[0], path[0][1] - CORE[1]) < CORE[2];
  main ||= core;
  const pts = densify(path, 3), n = miters(pts);
  const clear = (i) => !roadOf(pts[i][0] + n[i][0] * sg * (at + 0.3), pts[i][1] + n[i][1] * sg * (at + 0.3), -0.35, id);
  let run = [];
  const lay = () => {
    if (run.length >= 2) {
      profile(S.curb, run, sg, [[at, ROAD_Y - 0.03], [at, WALK_Y], [at + 0.2, WALK_Y]], LAYER.sidewalk, CURB);
      const w0 = main ? 0.2 : turn ? 1.9 : 2.4, w1 = core ? 4.6 : main ? 3.0 : 3.9;
      if (!main) profile(S.verge, run, sg, [[at + 0.2, WALK_Y], [at + w0, WALK_Y]], LAYER.grass, WHITE);
      profile(S.walk, run, sg, [[at + w0, WALK_Y], [at + w1, WALK_Y]], LAYER.sidewalk, WALK);
      profile(main ? S.walk : S.verge, run, sg, [[at + w1, WALK_Y], [at + w1 + 1.4, -0.03]], main ? LAYER.sidewalk : LAYER.grass, main ? WALK : WHITE);
    }
    run = [];
  };
  for (let i = 0; i < pts.length; i++) { if (id < -1 || clear(i)) run.push(pts[i]); else lay(); }
  lay();
}
/** Where streets meet: the asphalt out to the kerbs' turns, and the kerbs, walks and grass round them. */
function junctionGeo(S, C) {
  const ring = [];
  // (points no more than 4 m apart round it, across the streets' mouths too, so it lies on the ground)
  for (const b of C.bends) ring.push(...b.line);
  for (let k = ring.length - 1; k >= 0; k--) ring.splice(k, 2, ...densify([ring[k], ring[(k + 1) % ring.length]], 4).slice(0, -1), ...(k + 1 < ring.length ? [ring[k + 1]] : []));
  const U = (p) => [p[0] / 4, p[2] / 4], R = Math.max(1, Math.ceil(C.r / 4));
  for (let k = 0; k < ring.length; k++) {
    const p = ring[k], q = ring[(k + 1) % ring.length];
    // (clockwise as seen from above is up here; a pair that turns back on itself, at a merge, has nothing in it)
    if ((p[0] - C.x) * (q[1] - C.z) - (p[1] - C.z) * (q[0] - C.x) <= 1e-3) continue;
    const at = (v, f) => [C.x + (v[0] - C.x) * f, ROAD_Y, C.z + (v[1] - C.z) * f];
    for (let r = 0; r < R; r++) {
      const a = at(p, r / R), b = at(q, r / R), c = at(q, (r + 1) / R), d = at(p, (r + 1) / R);
      S.road.tri(d, a, c, U(d), U(a), U(c), LAYER.asphalt, ASPHALT.local);
      if (r) S.road.tri(a, b, c, U(a), U(b), U(c), LAYER.asphalt, ASPHALT.local);
    }
  }
  // (the kerb line runs from one leg's edge to the next's, with the street on its left: the walk is out on the other side)
  for (const b of C.bends) if (b.kerbed && b.turn) sideGeo(S, b.line, -1, 0, b.main, -1, true);
}
/** The line you stop at, before the crosswalk, across the lanes coming in to a signalled corner. */
function stopLines(P, C) {
  if (!C.signal) return;
  for (const l of C.legs) {
    if (isFreeway(l.ni) || l.ni === 0 || (l.dir && l.start)) continue;      // (one way, away from here)
    const s = Math.max(...l.cut, ...C.legs.map((o) => (o === l ? 0 : o.hw))) + 4.4;
    if (s > l.len * 0.6) continue;
    // coming in, its right-hand lanes are on the (uz, -ux) side of the way out
    const x = C.x + l.ux * s, z = C.z + l.uz * s, a = 0.25, b = l.hw - 0.4, from = l.dir ? -b : a;
    P.strip([[x + l.uz * from, z - l.ux * from], [x + l.uz * b, z - l.ux * b]], 0, 0.45, PAINT_WHITE);
  }
}
/** Ladder-style crosswalk: white bars 0.6 m wide running with the traffic, across the whole street. */
function crosswalkGeo(P, x, z, ang, w) {
  const ux = Math.cos(ang), uz = Math.sin(ang), nx = -uz, nz = ux;
  for (let k = -w / 2 + 0.5; k <= w / 2 - 0.3; k += 1.2) {
    const cx = x + nx * k, cz = z + nz * k;
    P.strip([[cx - ux * 1.5, cz - uz * 1.5], [cx + ux * 1.5, cz + uz * 1.5]], 0, 0.6, PAINT_WHITE);
  }
}

/** A street sign: a post at the corner, and two blades whose quads index rows of the tile's sign atlas. */
function signGeo(G, B, s, atlas) {
  const [x10, z10, a1, n1, a2, n2] = s;
  const x = x10 / 10, z = z10 / 10;
  const base = G.seat([[x, z]]);
  // The post stops just under the blades, which sit on top of it, one above the other.
  boxGeo(G, x, -0.3, z, 0.09, 3.22, 0.09, 0, LAYER.metal, LAYER.metal, WHITE);
  [[a1, n1, 2.95], [a2, n2, 3.2]].forEach(([a100, n, y]) => {
    const ang = a100 / 100, len = Math.max(0.6, atlas.lens[n] / 1024 * 2.6), hgt = 0.22;
    const ux = Math.cos(ang), uz = Math.sin(ang);
    // [Mpls] the atlas is uploaded unflipped (mpls-city.js signTex.flipY = false): v runs down the canvas, so row n's
    // bottom edge, under the blade's foot, is (n + 1) / rows and its top n / rows
    const v0 = (n + 1) / atlas.rows, v1 = n / atlas.rows, u1 = atlas.lens[n] / 1024;
    const p = (t, yy) => [x + ux * t, base + yy, z + uz * t];
    const a = p(-len / 2, y), b = p(len / 2, y), c = p(len / 2, y + hgt), d = p(-len / 2, y + hgt);
    B.p.push(...a, ...b, ...c, ...a, ...c, ...d);
    B.uv.push(0, v0, u1, v0, u1, v1, 0, v0, u1, v1, 0, v1);
    // the back, mirrored so it reads the right way round from the other side too
    B.p.push(...b, ...a, ...d, ...b, ...d, ...c);
    B.uv.push(0, v0, u1, v0, u1, v1, 0, v0, u1, v1, 0, v1);
  });
}

/* --------------------------- [Mpls] Street furniture ---------------------------
   What the city and OpenStreetMap say stands along the streets (bake_tiles.py fu): hydrants, benches, litter bins, bus
   stop signs and shelters, Nice Ride docks, mailboxes, wooden utility poles, bike racks and the light rail's platform
   canopies. Simple boxes in the facade array's plain layers, each turned by ang (towards the street: +x local).    */
const FURN = {
  hydrant: color('#d9a91c'), cap: color('#3a3c3f'), bench: color('#2f3a33'), wood: color('#8a6a4a'), bin: color('#2b2d30'),
  sign: color('#f4f4f0'), signBand: color('#1d4f91'), steel: color('#6d7277'), glass: color('#cfe0ea'), roof: color('#3b4046'),
  nice: color('#6cae3e'), mailbox: color('#1f4e8c'), pole: color('#6b5440'), rack: color('#8b9095'),
};
// Footprints for collision: [kind] = [half length along, half width across, height] (null: nothing to hit)
export const FURN_SIZE = [[0.2, 0.2, 0.8], [0.9, 0.3, 0.9], [0.3, 0.3, 1.0], [0.05, 0.05, 2.9], [1.8, 0.8, 2.6],
  [4, 0.4, 1.2], [0.3, 0.3, 1.2], [0.16, 0.16, 11], null, null];
function furnitureGeo(G, kind, x, z, ang) {
  const base = G.seat([[x, z]]);
  const P = localFrame(x, z, ang);                  // local u: towards the street, w: along it
  const box = (u, y, w, su, sy, sw, layer, col, top = layer) => {
    const [bx, , bz] = P(u, 0, w);
    boxGeo(G, bx, y, bz, su, sy, sw, ang, layer, top, col);
  };
  const M = LAYER.metal, C = LAYER.concPlain;
  switch (kind) {
    case 0:   // a fire hydrant: barrel, bonnet and two nozzles
      box(0, 0, 0, 0.26, 0.62, 0.26, M, FURN.hydrant);
      box(0, 0.62, 0, 0.2, 0.14, 0.2, M, FURN.cap);
      box(0, 0.36, 0, 0.44, 0.1, 0.1, M, FURN.hydrant);
      break;
    case 1:   // a bench: seat and back on two legs, facing the street
      box(-0.08, 0.42, 0, 0.42, 0.06, 1.8, M, FURN.wood);
      box(-0.3, 0.45, 0, 0.06, 0.45, 1.8, M, FURN.wood);
      for (const w of [-0.75, 0.75]) box(-0.1, 0, w, 0.45, 0.42, 0.06, M, FURN.bench);
      break;
    case 2:   // a litter bin
      box(0, 0, 0, 0.55, 0.95, 0.55, M, FURN.bin);
      break;
    case 3:   // a bus stop sign: a post and a Metro Transit plate facing along the street
      box(0, 0, 0, 0.07, 2.9, 0.07, M, FURN.steel);
      box(0, 2.2, 0.26, 0.04, 0.6, 0.45, M, FURN.sign);
      box(0, 2.62, 0.26, 0.045, 0.16, 0.45, M, FURN.signBand);
      break;
    case 4:   // a bus shelter: glass back and ends, a dark roof, a bench inside, open to the street
      box(-0.75, 0, 0, 0.05, 2.3, 3.6, LAYER.glass, FURN.glass);
      for (const w of [-1.8, 1.8]) box(-0.15, 0, w, 1.2, 2.3, 0.05, LAYER.glass, FURN.glass);
      for (const [u, w] of [[-0.75, -1.8], [-0.75, 1.8], [0.45, -1.8], [0.45, 1.8]]) box(u, 0, w, 0.08, 2.4, 0.08, M, FURN.roof);
      box(-0.15, 2.4, 0, 1.6, 0.14, 3.9, M, FURN.roof);
      box(-0.5, 0.42, 0, 0.35, 0.06, 2.2, M, FURN.steel);
      break;
    case 5:   // a Nice Ride dock: the green kiosk and a row of docking posts along the curb
      box(0, 0, -3.6, 0.45, 2.1, 0.6, M, FURN.nice);
      box(0, 0, 0.6, 0.12, 0.08, 7.2, M, FURN.steel);
      for (let w = -2.6; w <= 3.8; w += 0.8) box(0, 0, w, 0.12, 0.8, 0.14, M, FURN.nice);
      break;
    case 6:   // a blue USPS mailbox
      box(0, 0, 0, 0.5, 1.15, 0.5, M, FURN.mailbox);
      break;
    case 7:   // a wooden utility pole with its crossarm
      box(0, -0.3, 0, 0.28, 11.3, 0.28, LAYER.fence, FURN.pole);
      box(0, 10.2, 0, 0.12, 0.12, 2.4, LAYER.fence, FURN.pole);
      break;
    case 8:   // a bike rack: three hoops along the walk
      for (const w of [-0.8, 0, 0.8]) {
        box(0, 0, w - 0.3, 0.05, 0.85, 0.05, M, FURN.rack);
        box(0, 0, w + 0.3, 0.05, 0.85, 0.05, M, FURN.rack);
        box(0, 0.82, w, 0.05, 0.05, 0.65, M, FURN.rack);
      }
      break;
    case 9: { // a light rail platform's canopy, 30 m along the track: posts every 6 m and a roof
      const Q = localFrame(x, z, ang);
      for (let u = -15; u <= 15; u += 6) { const [bx, , bz] = Q(u, 0, 0); boxGeo(G, bx, 0, bz, 0.2, 3.3, 0.2, ang, M, M, FURN.steel); }
      const [bx, , bz] = Q(0, 0, 0);
      boxGeo(G, bx, 3.3, bz, 31, 0.18, 3.4, ang, M, M, FURN.roof);
      boxGeo(G, bx, 0, bz, 30, 0.3, 3.0, ang, C, C, CONCRETE);
      break;
    }
  }
  return base;
}

/**
 * A hero building (tools/hero_house.py): one real building modelled in detail from the full LiDAR survey
 * and an aerial photo, triangle by triangle, standing on the ground at its centre.
 */
let heroY = {};                    // index.json heroY: the height each was modelled to stand at
export function setHeroes(y) { heroY = y || {}; }
const heroBase = (x, z) => heroY[x + ',' + z] ?? groundH(x, z);
function heroGeo(G, S, hx) {
  const base = heroBase(hx.x, hx.z);
  for (const ring of hx.rings) for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    S.add(a[0], a[1], b[0], b[1], 0, base + hx.top);
  }
  // its parked cars (mpls-parked.js) are solid too: a 4.6 x 1.85 m box each
  for (const [x, z, yaw] of hx.pk || []) {
    const s = Math.sin(yaw), c = Math.cos(yaw), top = groundH(x, z) + 1.5;
    const corner = (f, r) => [x + s * f + c * r, z + c * f - s * r];
    const q = [corner(2.3, 0.92), corner(2.3, -0.92), corner(-2.3, -0.92), corner(-2.3, 0.92)];
    for (let k = 0; k < 4; k++) S.add(q[k][0], q[k][1], q[(k + 1) % 4][0], q[(k + 1) % 4][1], 0, top);
  }
  const cols = hx.col.map(color), p = hx.p, uv = hx.uv;
  G.y0 = base; G.foot = 0;
  const P = (k) => [p[k * 3] / 100, p[k * 3 + 1] / 100, p[k * 3 + 2] / 100], U = (k) => [uv[k * 2] / 100, uv[k * 2 + 1] / 100];
  for (let t = 0; t < hx.f.length / 2; t++) {
    G.tri(P(t * 3), P(t * 3 + 1), P(t * 3 + 2), U(t * 3), U(t * 3 + 1), U(t * 3 + 2), hx.f[t * 2], cols[hx.f[t * 2 + 1]]);
  }
}

/* --------------------------- Collision solids ---------------------------
   Every solid thing is a capsule in plan view: building walls and house sides are segments with zero radius, tree
   trunks and sign posts are points with a radius. h is the top (absolute height). A tile buckets its own into 16 m
   cells (finish), which the main thread turns into Slop New York's box colliders as the player comes near.        */
export const SOLID_CELL = 16;
export class Solids {
  constructor() { this.x1 = []; this.z1 = []; this.x2 = []; this.z2 = []; this.r = []; this.h = []; this.blocks = []; }
  /**
   * A whole building as one box, for the sound (audio-acoustics.js: what stands between a sound and the listener):
   * minX, minZ, maxX, maxZ, minY, maxY, and for a turned box its centre, half sizes and turn (cs, sn), else zeros.
   */
  block(minX, minZ, maxX, maxZ, minY, maxY, cx = 0, cz = 0, hx = 0, hz = 0, cs = 1, sn = 0) {
    this.blocks.push(minX, minZ, maxX, maxZ, minY, maxY, cx, cz, hx, hz, cs, sn);
  }
  add(x1, z1, x2, z2, r, h) {
    this.x1.push(x1); this.z1.push(z1); this.x2.push(x2); this.z2.push(z2); this.r.push(r); this.h.push(h);
  }
  /** Typed arrays and the cell index: { n, x1, z1, x2, z2, r, h, minX, minZ, gw, gh, start, items }. */
  finish() {
    const S = {};
    const n = S.n = this.x1.length;
    for (const k of ['x1', 'z1', 'x2', 'z2', 'r', 'h']) S[k] = Float32Array.from(this[k], (v) => (v === Infinity ? 1e5 : v));
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < n; i++) {
      minX = Math.min(minX, S.x1[i] - S.r[i], S.x2[i] - S.r[i]); maxX = Math.max(maxX, S.x1[i] + S.r[i], S.x2[i] + S.r[i]);
      minZ = Math.min(minZ, S.z1[i] - S.r[i], S.z2[i] - S.r[i]); maxZ = Math.max(maxZ, S.z1[i] + S.r[i], S.z2[i] + S.r[i]);
    }
    Object.assign(S, { minX, minZ, maxX, maxZ, blocks: Float32Array.from(this.blocks) });
    if (!n) return S;
    const gw = S.gw = Math.max(1, Math.ceil((maxX - minX) / SOLID_CELL)), gh = S.gh = Math.max(1, Math.ceil((maxZ - minZ) / SOLID_CELL));
    const cx = (v) => clamp(Math.floor((v - minX) / SOLID_CELL), 0, gw - 1), cz = (v) => clamp(Math.floor((v - minZ) / SOLID_CELL), 0, gh - 1);
    const counts = new Uint32Array(gw * gh + 1);
    const each = (i, fn) => {
      const xa = cx(Math.min(S.x1[i], S.x2[i]) - S.r[i]), xb = cx(Math.max(S.x1[i], S.x2[i]) + S.r[i]);
      const za = cz(Math.min(S.z1[i], S.z2[i]) - S.r[i]), zb = cz(Math.max(S.z1[i], S.z2[i]) + S.r[i]);
      for (let z = za; z <= zb; z++) for (let x = xa; x <= xb; x++) fn(z * gw + x);
    };
    for (let i = 0; i < n; i++) each(i, (c) => counts[c + 1]++);
    for (let c = 0; c < gw * gh; c++) counts[c + 1] += counts[c];
    S.start = counts;
    S.items = new Uint32Array(counts[gw * gh]);
    const fill = counts.slice(0, gw * gh);
    for (let i = 0; i < n; i++) each(i, (c) => { S.items[fill[c]++] = i; });
    return S;
  }
}

/* --------------------------------- Tiles ---------------------------------
   Each 1 km tile's big buildings come in 500 m pieces with the tile; houses, garages, fences, signs, trees, streets
   and lamps are built a piece at a time when the camera comes near (buildDetail).                                 */
export const PIECE = 500;

/**
 * A tile's city: { pieces: [{ key, cx, cz, city: arrays }], solids, stadium: [rings], corners, streetNames }, plus the
 * pieces' raw detail records, kept by the caller (the worker) for buildDetail. isStadium(b, x, z) picks out the
 * building another module draws.
 */
export function buildTile(x0, z0, tile, data, isStadium, sidewalkAt = null) {
  const pieces = new Map();
  const pieceAt = (x, z) => {
    const n = tile / PIECE;
    const i = clamp(Math.floor((x - x0) / PIECE), 0, n - 1), j = clamp(Math.floor((z - z0) / PIECE), 0, n - 1);
    let T = pieces.get(j * 8 + i);
    if (!T) {
      T = { key: j * 8 + i, cx: x0 + (i + 0.5) * PIECE, cz: z0 + (j + 0.5) * PIECE, G: new Geo(), h: [], g: [], t: [], f: [], s: [], rd: [], jn: [], cw: [], lp: [], fu: [] };
      pieces.set(j * 8 + i, T);
    }
    return T;
  };
  const S = new Solids();
  const stadium = [];
  for (const b of data.b) {
    const { cx, cz } = buildingRings(b);
    building(null, S, b.slice());
    if (isStadium(b, cx, cz)) { stadium.push(buildingRings(b).rings[0]); continue; }
    building(pieceAt(cx, cz).G, null, b.slice());
  }
  for (const hx of data.hx || []) heroGeo(pieceAt(hx.x, hx.z).G, S, hx);
  // Collision for everything now; the shapes of the small things wait until they're near.
  const footprint = (x, z, ang, W, D, H, block = false) => {
    const P = localFrame(x, z, ang);
    const k = SIDES(W, D).map(([a]) => P(a[0], 0, a[1]));
    for (let e = 0; e < 4; e++) S.add(k[e][0], k[e][2], k[(e + 1) % 4][0], k[(e + 1) % 4][2], 0, H);
    if (block) {
      const xs = k.map((q) => q[0]), zs = k.map((q) => q[2]);
      S.block(Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs), groundH(x, z) - 1, H, x, z, W / 2, D / 2, Math.cos(ang), -Math.sin(ang));
    }
  };
  for (let i = 0; i < data.h.length; i += 12) {
    const h = data.h.slice(i, i + 12);
    pieceAt(h[0] / 10, h[1] / 10).h.push(h);
    footprint(h[0] / 10, h[1] / 10, h[2] / 100, h[3] / 10, h[4] / 10, groundH(h[0] / 10, h[1] / 10) + h[6] / 10, true);
  }
  for (let i = 0; i < data.g.length; i += 8) {
    const g = data.g.slice(i, i + 8);
    pieceAt(g[0] / 10, g[1] / 10).g.push(g);
    footprint(g[0] / 10, g[1] / 10, g[2] / 100, g[3] / 10, g[4] / 10, groundH(g[0] / 10, g[1] / 10) + g[5] / 10);
  }
  for (let i = 0; i < data.t.length; i += 4) {
    const t = data.t.slice(i, i + 4);
    pieceAt(t[0] / 10, t[1] / 10).t.push(t);
    // up to the crown (as tall as the tree): the helicopter flies over it
    S.add(t[0] / 10, t[1] / 10, t[0] / 10, t[1] / 10, 0.25 + t[2] / 10 * 0.012, groundH(t[0] / 10, t[1] / 10) + t[2] / 10);
  }
  data.f.forEach((f) => {
    pieceAt(f[2], f[3]).f.push(f);
    for (let i = 0; i < f[1] - 1; i++) {
      // (not where fenceGeo leaves it out, under a bridge's roadway: there'd be a wall there you can't see. It's
      // walked 2 m at a time and only the stretches clear of the roadway are solid.)
      const ax = f[2 + i * 2], az = f[3 + i * 2], bx = f[4 + i * 2], bz = f[5 + i * 2];
      const top = Math.max(groundH(ax, az), groundH(bx, bz)) + FENCE_H[f[0]], r = f[0] === 2 ? 0.45 : 0.1;
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 2));
      const clear = (k) => { const x = ax + (bx - ax) * k / n, z = az + (bz - az) * k / n; return !onDeckRoadway(x, z, top - groundH(x, z) + 0.4, 1.5); };
      let from = -1;
      for (let k = 0; k <= n; k++) {
        const ok = clear(k);
        if (ok && from < 0) from = k;
        if (from >= 0 && (!ok || k === n)) {
          const to = ok ? k : k - 1;
          if (to > from || n === 1) S.add(ax + (bx - ax) * from / n, az + (bz - az) * from / n, ax + (bx - ax) * to / n, az + (bz - az) * to / n, r, top);
          from = -1;
        }
      }
    }
  });
  for (let i = 0; i < data.s.length; i += 6) {
    const s = data.s.slice(i, i + 6);
    pieceAt(s[0] / 10, s[1] / 10).s.push(s);
    S.add(s[0] / 10, s[1] / 10, s[0] / 10, s[1] / 10, 0.1, groundH(s[0] / 10, s[1] / 10) + 3.5);
  }
  for (const r of data.rd || []) {
    const mid = 7 + Math.floor(r[6] / 2) * 2;
    pieceAt(r[mid] / 10, r[mid + 1] / 10).rd.push(r);
  }
  for (let i = 0; i < (data.jn || []).length; i += 3) pieceAt(data.jn[i] / 10, data.jn[i + 1] / 10).jn.push(data.jn.slice(i, i + 3));
  for (let i = 0; i < (data.cw || []).length; i += 4) pieceAt(data.cw[i] / 10, data.cw[i + 1] / 10).cw.push(data.cw.slice(i, i + 4));
  // [Mpls] The city's street lights (bake_tiles.py lp: x, z, angle to the street, fixture) and the street furniture
  // (fu: kind, x, z, angle), solid where they'd stop a car
  for (let i = 0; i < (data.lp || []).length; i += 4) {
    const l = data.lp.slice(i, i + 4);
    pieceAt(l[0] / 10, l[1] / 10).lp.push(l);
  }
  // (solid where they're drawn: fitLamps moves one that stands in a street past its curb, or takes it away, and a
  // post left solid where it was mapped is one you can't see, in the street)
  for (const T of pieces.values()) {
    if (!T.lp.length) continue;
    // (and only the ones that are drawn at all: buildDetail leaves out any within 22 m of one already standing)
    const kept = [];
    for (const [x10, z10, a100, style] of T.lp) {
      const x = x10 / 10, z = z10 / 10;
      if (kept.some((q) => Math.abs(q[0] - x) < 22 && Math.abs(q[1] - z) < 22 && Math.hypot(q[0] - x, q[1] - z) < 22)) continue;
      kept.push([x, z, -a100 / 100, style]);
    }
    const fitted = { lamps: Float32Array.from(kept.flat()) };
    if (sidewalkAt) fitLamps(fitted, T, sidewalkAt);
    for (let k = 0; k < fitted.lamps.length; k += 4) {
      const x = fitted.lamps[k], z = fitted.lamps[k + 1];
      S.add(x, z, x, z, 0.14, groundH(x, z) + 6);
    }
  }
  for (let i = 0; i < (data.fu || []).length; i += 4) {
    const f = data.fu.slice(i, i + 4), x = f[1] / 10, z = f[2] / 10, size = FURN_SIZE[f[0]];
    pieceAt(x, z).fu.push(f);
    if (!size) continue;
    if (f[0] === 4 || f[0] === 5 || f[0] === 1) {
      // its back (or its row of posts) as a wall along the street
      const a = f[3] / 100, u = f[0] === 4 ? -0.75 : 0, ca = Math.cos(a), sa = Math.sin(a), hw = size[0];
      const P = (w) => [x + u * ca - w * sa, z + u * sa + w * ca];
      const [p, q] = [P(-hw), P(hw)];
      S.add(p[0], p[1], q[0], q[1], 0.15, groundH(x, z) + size[2]);
    } else S.add(x, z, x, z, size[0], groundH(x, z) + size[2]);
  }
  const out = [];
  for (const T of pieces.values()) {
    out.push({ key: T.key, cx: T.cx, cz: T.cz, city: T.G.arrays(), detail: T.h.length + T.g.length + T.t.length + T.f.length + T.s.length + T.rd.length + T.lp.length + T.fu.length > 0 });
    T.G = null;
  }
  const corners = [];
  for (let i = 0; i < data.s.length; i += 6) corners.push(...data.s.slice(i, i + 6));
  return { pieces: out, raw: pieces, solids: S.finish(), stadium, corners: Float32Array.from(corners), streetNames: data.sn, map: mapShapes(data) };
}

/**
 * [Mpls] The survey's trees where the game draws something else under them. On water (wetAt: the tile map's lake and
 * river blue) or under a bridge deck it would grow up through, a tree goes. Standing on a sidewalk (sidewalkAt, from
 * mpls-blocks.js buildSidewalks: the whole street graph's), it moves onto the grass (grassAt) nearest the walk: the
 * boulevard between walk and curb on a residential street, else the lawn behind the walk (else the boulevard anyway);
 * on a main street with no grass either side it stands in a tree pit by the curb. On a trail it moves to beside it. One that would still end
 * up on a street goes. Rewrites data.t for the tile at (x0, z0); bridges is bridgeList()'s.
 */
export function fitTrees(data, x0, z0, tile, { wetAt, grassAt, sidewalkAt, bridges }) {
  const CELL = 16, cells = new Map();
  for (const r of data.rd || []) {
    if (ROAD_KINDS[r[0]] !== 'path') continue;
    const hw = r[1] / 20, n = r[6];
    for (let k = 0; k + 1 < n; k++) {
      const s = { ax: r[7 + k * 2] / 10, az: r[8 + k * 2] / 10, bx: r[9 + k * 2] / 10, bz: r[10 + k * 2] / 10, hw };
      const m = hw + 2;
      for (let i = Math.floor((Math.min(s.ax, s.bx) - m) / CELL); i <= Math.floor((Math.max(s.ax, s.bx) + m) / CELL); i++) {
        for (let j = Math.floor((Math.min(s.az, s.bz) - m) / CELL); j <= Math.floor((Math.max(s.az, s.bz) + m) / CELL); j++) {
          const key = i * 100000 + j;
          if (!cells.has(key)) cells.set(key, []);
          cells.get(key).push(s);
        }
      }
    }
  }
  const decks = bridges.filter((br) => {
    const bx = br.ax + br.ux * br.L, bz = br.az + br.uz * br.L, m = br.w / 2 + 2;
    return Math.max(br.ax, bx) + m > x0 && Math.min(br.ax, bx) - m < x0 + tile && Math.max(br.az, bz) + m > z0 && Math.min(br.az, bz) - m < z0 + tile;
  });
  const underDeck = (x, z) => decks.some((br) => {
    const dx = x - br.ax, dz = z - br.az, t = dx * br.ux + dz * br.uz;
    return t > -2 && t < br.L + 2 && Math.abs(-dx * br.uz + dz * br.ux) < br.w / 2 + 1.5;
  });
  const out = [];
  let moved = 0, gone = 0;
  for (let i = 0; i < data.t.length; i += 4) {
    let x = data.t[i] / 10, z = data.t[i + 1] / 10;
    if (wetAt(x, z) || underDeck(x, z)) { gone++; continue; }
    const w = sidewalkAt.walkOf(x, z);
    if (w && w.r > 1e-3) {
      const ux = (x - w.px) / w.r, uz = (z - w.pz) / w.r;
      const at = (d) => [w.px + ux * (w.hw + d), w.pz + uz * (w.hw + d)];
      const spots = (w.main ? [3.6, 4.6] : [1.35, 4.6]).map(at).filter(([px, pz]) => !sidewalkAt(px, pz));
      const spot = spots.find(([px, pz]) => grassAt(px, pz)) || (w.main ? null : spots[0]);
      if (spot) [x, z] = spot;
      else if (w.main) [x, z] = at(0.9);
      else { gone++; continue; }
      moved++;
    }
    for (const s of cells.get(Math.floor(x / CELL) * 100000 + Math.floor(z / CELL)) || []) {
      const dx = s.bx - s.ax, dz = s.bz - s.az, L2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / L2));
      const px = s.ax + dx * t, pz = s.az + dz * t, r = Math.hypot(x - px, z - pz);
      if (r - s.hw < 0.3 && r > 1e-3) {
        x = px + (x - px) / r * (s.hw + 0.9);
        z = pz + (z - pz) / r * (s.hw + 0.9);
        moved++;
      }
    }
    const x10 = Math.round(x * 10), z10 = Math.round(z * 10);
    if (sidewalkAt(x10 / 10, z10 / 10) === 'road') { gone++; continue; }
    out.push(x10, z10, data.t[i + 2], data.t[i + 3]);
  }
  data.t = out;
  return { moved, gone };
}

/**
 * Out of the streets: signs, hydrants, bus stops and the like were put beside OpenStreetMap's centrelines, and some stand
 * in the roadway as drawn (a wide street, the other half of a divided one, a corner's turn). Each goes out past the kerb
 * it's nearest, or goes; a house or a garage whose corner is over a street moves back clear of it, no more than 4 m.
 * Rewrites data.s, data.fu, data.h and data.g.
 */
export function fitStreetside(data) {
  const n = { moved: 0, gone: 0 };
  const posts = (list, size, ix, off) => {
    const out = [];
    for (let i = 0; i < list.length; i += size) {
      const rec = list.slice(i, i + size), clear = off(rec);
      let x = rec[ix] / 10, z = rec[ix + 1] / 10, on = roadOf(x, z, clear), tries = 0;
      for (; on && tries < 3; tries++) {
        const r = on.r || 1, ux = on.r > 1e-3 ? (x - on.px) / r : 1, uz = on.r > 1e-3 ? (z - on.pz) / r : 0;
        x = on.px + ux * (on.hw + clear + 0.15); z = on.pz + uz * (on.hw + clear + 0.15);
        on = roadOf(x, z, clear);
      }
      if (on) { n.gone++; continue; }
      if (tries) { n.moved++; rec[ix] = Math.round(x * 10); rec[ix + 1] = Math.round(z * 10); }
      out.push(...rec);
    }
    return out;
  };
  data.s = posts(data.s, 6, 0, () => 0.45);
  if (data.fu) data.fu = posts(data.fu, 4, 1, (f) => (f[0] === 4 ? 1.3 : f[0] === 9 ? -1e3 : 0.45));
  const boxes = (list, size) => {
    const out = [];
    for (let i = 0; i < list.length; i += size) {
      const rec = list.slice(i, i + size), P0 = [rec[0], rec[1]];
      let ok = false;
      for (let tries = 0; tries < 4 && !ok; tries++) {
        const P = localFrame(rec[0] / 10, rec[1] / 10, rec[2] / 100), W = rec[3] / 20, D = rec[4] / 20;
        let worst = null, wd = 0;
        for (const u of [-1, 0, 1]) for (const w of [-1, 0, 1]) {
          const q = P(u * W, 0, w * D), on = roadOf(q[0], q[2], 0.3, -1, false);
          if (on && on.hw + 0.3 - on.r > wd) { wd = on.hw + 0.3 - on.r; worst = on; }
        }
        if (!worst) { ok = true; break; }
        const dx = rec[0] / 10 - worst.px, dz = rec[1] / 10 - worst.pz, L = Math.hypot(dx, dz) || 1;
        rec[0] += Math.round(dx / L * (wd + 0.2) * 10); rec[1] += Math.round(dz / L * (wd + 0.2) * 10);
        if (Math.hypot(rec[0] - P0[0], rec[1] - P0[1]) > 40) break;
      }
      if (!ok) { n.gone++; continue; }
      if (rec[0] !== P0[0] || rec[1] !== P0[1]) n.moved++;
      out.push(...rec);
    }
    return out;
  };
  data.h = boxes(data.h, 12);
  data.g = boxes(data.g, 8);
  return n;
}
/** A wall's stretches that don't stand in a street: a building over one is driven through (as [[t0, t1], ...] along it). */
export function outOfStreets(a, b, H) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L)), out = [];
  let from = -1;
  for (let k = 0; k < n; k++) {
    const t = (k + 0.5) / n, x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t;
    const free = !roadOf(x, z, -0.5, -1, false) && !onDeckRoadway(x, z, H, -0.5);
    if (free && from < 0) from = k;
    if (!free && from >= 0) { out.push([from / n, k / n]); from = -1; }
  }
  if (from >= 0) out.push([from / n, 1]);
  return out;
}

/**
 * What the maps draw of a tile (mpls-map.js): roads as [kind, width, n, x, z, ...] and footprints (buildings, houses,
 * garages) as [n, x, z, ...], flat.
 */
function mapShapes(data) {
  const roads = [], shapes = [];
  for (const r of data.rd || []) {
    const pts = roadPoints(r);
    roads.push(r[0], r[1] / 10, pts.length, ...pts.flat());
  }
  for (const b of data.b) {
    const ring = buildingRings(b).rings[0];
    shapes.push(ring.length, ...ring.flat());
  }
  const box = (x, z, ang, W, D) => {
    const P = localFrame(x, z, ang);
    shapes.push(4, ...SIDES(W, D).flatMap(([a]) => { const q = P(a[0], 0, a[1]); return [q[0], q[2]]; }));
  };
  for (let i = 0; i < data.h.length; i += 12) box(data.h[i] / 10, data.h[i + 1] / 10, data.h[i + 2] / 100, data.h[i + 3] / 10, data.h[i + 4] / 10);
  for (let i = 0; i < data.g.length; i += 8) box(data.g[i] / 10, data.g[i + 1] / 10, data.g[i + 2] / 100, data.g[i + 3] / 10, data.g[i + 4] / 10);
  return { roads: Float32Array.from(roads), shapes: Float32Array.from(shapes) };
}

/**
 * A piece's detail: houses, garages, fences, signs and street furniture (city), streets (road, concrete, brick, walk,
 * curb, trail, paint), sign blades (signs), lamp spots ([x, z, angle, fixture] flat) and tree sites ([x, y, z, h, r] flat).
 */
export function buildDetail(T, atlas) {
  const G = new Geo();
  for (const h of T.h) houseGeo(G, h);
  for (const g of T.g) garageGeo(G, g);
  T.f.forEach((f, n) => fenceGeo(G, f, n + f[2]));
  const B = { p: [], uv: [] };
  if (atlas) for (const s of T.s) signGeo(G, B, s, atlas);
  for (const [kind, x10, z10, a100] of T.fu) furnitureGeo(G, kind, x10 / 10, z10 / 10, a100 / 100);
  const S = {
    road: new Geo(true), walk: new Geo(true), curb: new Geo(true), trail: new Geo(true), verge: new Geo(true), paint: new PaintGeo(),
    concrete: new Geo(true), brick: new Geo(true), posts: [],
  };
  for (const r of T.rd) streetGeo(S, r);
  // protected bike lanes' posts
  for (let k = 0; k < S.posts.length; k += 2) {
    G.seat([[S.posts[k], S.posts[k + 1]]]);
    boxGeo(G, S.posts[k], 0, S.posts[k + 1], 0.1, 0.9, 0.1, 0, LAYER.metal, LAYER.metal, POST_WHITE);
  }
  for (const C of corners) {
    if (Math.abs(C.x - T.cx) > PIECE / 2 || Math.abs(C.z - T.cz) > PIECE / 2 || C.x === T.cx - PIECE / 2 || C.z === T.cz - PIECE / 2) continue;
    junctionGeo(S, C);
    stopLines(S.paint, C);
  }
  for (const [x, z, a, w] of T.cw) crosswalkGeo(S.paint, x / 10, z / 10, a / 100, w / 10);
  // [Mpls] The city's own lights where it has them; along a street with none of them near, lamps spaced as Slop New
  // York's (lampSpots: the lights the city doesn't own, Xcel Energy's, aren't in its data)
  const lamps = [];
  // (lamp angles turn the arm, +x, by a about up: towards (cos a, -sin a); the bake's point at the street, (cos, sin))
  // [Mpls] Not all of them, though: none within LAMP_GAP of one already standing (rows of lanterns thinned out)
  const LAMP_GAP = 22, kept = [];
  for (const [x10, z10, a100, style] of T.lp) {
    const x = x10 / 10, z = z10 / 10;
    if (kept.some(([kx, kz]) => Math.abs(kx - x) < LAMP_GAP && Math.abs(kz - z) < LAMP_GAP && Math.hypot(kx - x, kz - z) < LAMP_GAP)) continue;
    kept.push([x, z]);
    lamps.push(x, z, -a100 / 100, style);
  }
  const lit = new Map();
  for (const [x10, z10] of T.lp) {
    const key = Math.floor(x10 / 400) * 100000 + Math.floor(z10 / 400);
    if (!lit.has(key)) lit.set(key, []);
    lit.get(key).push([x10 / 10, z10 / 10]);
  }
  const litNear = (x, z, r) => {
    for (let i = Math.floor((x - r) / 40); i <= Math.floor((x + r) / 40); i++) for (let j = Math.floor((z - r) / 40); j <= Math.floor((z + r) / 40); j++) {
      for (const [lx, lz] of lit.get(i * 100000 + j) || []) if (Math.hypot(lx - x, lz - z) < r) return true;
    }
    return false;
  };
  for (const r of T.rd) {
    const pts = roadPoints(r), mid = pts[Math.floor(pts.length / 2)];
    if (litNear(mid[0], mid[1], r[1] / 20 + 30)) continue;
    const spots = [];
    lampSpots(r, spots);
    for (let k = 0; k < spots.length; k += 3) lamps.push(spots[k], spots[k + 1], spots[k + 2], 0);
  }
  const trees = [];
  for (const [x10, z10, h10, r10] of T.t) trees.push(x10 / 10, groundH(x10 / 10, z10 / 10), z10 / 10, h10 / 10, r10 / 10);
  let signs = null;
  if (B.p.length) {
    const position = Float32Array.from(B.p);
    signs = { position, normal: flatNormals(position), uv: Float32Array.from(B.uv) };
  }
  return {
    city: G.arrays(), road: S.road.arrays(), walk: S.walk.arrays(), curb: S.curb.arrays(), trail: S.trail.arrays(), verge: S.verge.arrays(),
    concrete: S.concrete.arrays(), brick: S.brick.arrays(),
    paint: S.paint.arrays(), signs, lamps: Float32Array.from(lamps), trees: Float32Array.from(trees),
  };
}

/**
 * A tile's ground mesh: a node every step metres (the ground grid's), laid out round the tile's centre, with smooth
 * normals: { position, normal, mid (its middle height), span (half its height range) }.
 */
export function groundGrid(x0, z0, tile) {
  const n = Math.round(tile / GR.step), w = n + 1, half = tile / 2;
  const position = new Float32Array(w * w * 3), normal = new Float32Array(w * w * 3);
  let lo = Infinity, hi = -Infinity;
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    const x = i * GR.step, z = j * GR.step, k = (j * w + i) * 3, h = groundH(x0 + x, z0 + z);
    position[k] = x - half; position[k + 1] = h; position[k + 2] = z - half;
    lo = Math.min(lo, h); hi = Math.max(hi, h);
  }
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    const k = (j * w + i) * 3, s = 2 * GR.step;
    const hx = groundH(x0 + (i + 1) * GR.step, z0 + j * GR.step) - groundH(x0 + (i - 1) * GR.step, z0 + j * GR.step);
    const hz = groundH(x0 + i * GR.step, z0 + (j + 1) * GR.step) - groundH(x0 + i * GR.step, z0 + (j - 1) * GR.step);
    const L = Math.hypot(hx, s, hz);
    normal[k] = -hx / L; normal[k + 1] = s / L; normal[k + 2] = -hz / L;
    // [Mpls] tucked a little under the streets, which are drawn on the ground: it can't come up through them between
    // their corners (its shape is the ground's all the same: groundH's)
    if (roadOf(x0 + i * GR.step, z0 + j * GR.step, -0.3, -1, false)) position[k + 1] -= 0.15;
  }
  return { position, normal, mid: (lo + hi) / 2, span: (hi - lo) / 2 };
}

/**
 * The river and the lakes on a tile: flat quads over its deep-water cells (surface: the tile's map read back, n by n,
 * 2 = deep water), a cell every `step` map pixels, runs along each row merged (no longer than 64 m, so the water
 * still steps down the river), each run level at its corners' mean height: { position, normal } or null.
 */
export function waterArrays(surface, n, x0, z0, tile, step = 2) {
  const cells = n / step, size = tile / cells, maxRun = Math.max(1, Math.round(64 / size));
  const wet = (i, j) => surface[(j * step + (step >> 1)) * n + i * step + (step >> 1)] === 2;
  const pos = [];
  for (let j = 0; j < cells; j++) {
    for (let i = 0; i < cells;) {
      if (!wet(i, j)) { i++; continue; }
      let e = i;
      while (e < cells && wet(e, j) && e - i < maxRun) e++;
      const ax = x0 + i * size, bx = x0 + e * size, az = z0 + j * size, bz = az + size;
      const y = (groundH(ax, az) + groundH(bx, az) + groundH(ax, bz) + groundH(bx, bz)) / 4 + 0.15;
      pos.push(ax, y, az, ax, y, bz, bx, y, az, bx, y, az, ax, y, bz, bx, y, bz);
      i = e;
    }
  }
  if (!pos.length) return null;
  const position = Float32Array.from(pos), normal = new Float32Array(position.length);
  for (let k = 1; k < normal.length; k += 3) normal[k] = 1;
  return { position, normal };
}

/**
 * [Mpls] Street lamps off the roadways (a piece's detail.lamps, [x, z, angle, fixture] flat). The city's lights were put
 * beside OpenStreetMap's streets, and the evenly spaced ones beside their own street, but either can still stand in a
 * street as drawn: a cross street near a corner, the other roadway of a divided road, a street wider than mapped. A lamp
 * in one goes out past its curb (the side it's on; at the very middle, back from where its arm reaches), up to three
 * times, as one street can push it into the next; one still in a street after that goes. sidewalkAt is
 * buildSidewalks()'s (mpls-blocks.js), for the streets of the traffic's graph. Rewrites detail.lamps; returns how many
 * moved and went.
 */
export function fitLamps(detail, T, sidewalkAt) {
  const CLEAR = 0.4, OUT = 0.8;               // within this of a curb is in the street; this past it is clear of it
  const segs = [];
  for (const r of T.rd) {
    if (ROAD_KINDS[r[0]] === 'path') continue;
    const pts = roadPoints(r), hw = r[1] / 20;
    for (let k = 0; k + 1 < pts.length; k++) segs.push({ ax: pts[k][0], az: pts[k][1], bx: pts[k + 1][0], bz: pts[k + 1][1], hw });
  }
  const roadOf = (x, z) => {
    let best = null;
    for (const s of segs) {
      const dx = s.bx - s.ax, dz = s.bz - s.az;
      const t = clamp(((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      const px = s.ax + dx * t, pz = s.az + dz * t, r = Math.hypot(x - px, z - pz);
      if (r - s.hw < CLEAR && (!best || r - s.hw < best.r - best.hw)) best = { hw: s.hw, px, pz, r };
    }
    return best || sidewalkAt?.roadOf?.(x, z) || null;
  };
  const L = detail.lamps, out = [];
  let moved = 0, gone = 0;
  for (let i = 0; i < L.length; i += 4) {
    let x = L[i], z = L[i + 1], clear = false;
    for (let tries = 0; tries < 4; tries++) {
      const on = roadOf(x, z);
      if (!on) { clear = true; break; }
      if (tries === 3) break;
      // the arm reaches out over the street towards (cos a, -sin a): a lamp at its very middle goes back the other way
      let ux = x - on.px, uz = z - on.pz;
      if (on.r < 1e-3) { ux = -Math.cos(L[i + 2]); uz = Math.sin(L[i + 2]); } else { ux /= on.r; uz /= on.r; }
      x = on.px + ux * (on.hw + OUT); z = on.pz + uz * (on.hw + OUT);
    }
    if (!clear) { gone++; continue; }
    if (x !== L[i] || z !== L[i + 1]) moved++;
    out.push(x, z, L[i + 2], L[i + 3]);
  }
  detail.lamps = Float32Array.from(out);
  return { moved, gone };
}

/* -------------------------------- Bridges --------------------------------
   Every bridge OpenStreetMap knows, over water, freeways or rail, as straight deck pieces from index.json. Each runs
   evenly between the heights baked for its two ends, which meet the ground where it lands.
   [Mpls] index.json keeps the pieces' ends to the whole metre and their heights to 10 cm, so a deck read straight off
   it zigzags a little at every joint (pieces are about 7 m) and climbs in uneven steps. The pieces that run on from one
   another are put back together into their decks (and decks that meet end to end, one OpenStreetMap way after
   another, into one), and each deck's line and heights smoothed (its ends stay where they are, so decks meeting there
   still meet). A deck that ends on another one partway along (a ramp onto a viaduct) is brought to that one's height
   there; one that ends a little over the street is brought down onto it. Decks that lie over one another at about one
   height (a divided road's two roadways, a ramp leaving a viaduct, the footway beside a road) are one roadway in
   life, so they're brought level where they overlap. Each piece carries the mitres at its two ends (na, nb: the way
   out to the side, scaled to meet the next piece's) and its width there (wa, wb), so the decks are drawn as one
   unbroken ribbon.                                                                                                */
const DECK_JOIN = 40;          // metres a deck eases over to meet another (or the ground)
const DECK_MERGE = 1.0;        // decks within this height of one another where they overlap are one roadway
const DECK_TOP = 0.06;         // the driving surface over a deck's height (mpls-city.js surfaceY)
// The bridges modelled whole as heroes (tools/heroes/): where the model stands (its hx.x, hx.z in the tiles) and its
// deck over the ground there. The Stone Arch Bridge (model_stone_arch.py).
const HERO_DECKS = [{ x: 327.89, z: -1607.17, deck: 16.22 }];
export function bridgeList(br8) {
  const chains = [];
  let c = null;
  for (let i = 0; i < br8.length; i += 8) {
    const [ax, az, bx, bz, w, ha10, hb10, pier] = br8.slice(i, i + 8);
    // (a piece that doubles back from the one before isn't the same deck: a ramp and the road it joins, both ending
    // at one abutment, come one after the other)
    const n = c ? c.x.length : 0;
    if (!c || c.ex !== ax || c.ez !== az || (n > 1 && (bx - ax) * (ax - c.x[n - 2]) + (bz - az) * (az - c.z[n - 2]) < 0)) {
      c = { ex: ax, ez: az, x: [ax], z: [az], h: [ha10 / 10], w: [], pier: [0] };
      chains.push(c);
    }
    if (Math.hypot(bx - ax, bz - az) < 0.5) continue;
    if (pier) c.pier[c.pier.length - 1] = 1;
    c.ex = bx; c.ez = bz;
    c.x.push(bx); c.z.push(bz); c.h.push(hb10 / 10); c.w.push(w); c.pier.push(0);
  }
  const key = (x, z) => x * 100003 + z;
  // Decks that meet end to end are one deck: joined, its line and heights are smoothed through
  // the joint and it's drawn mitred there like any other.
  const decks = [];
  {
    const parts = chains.filter((d) => d.x.length >= 2), at = new Map(), used = new Uint8Array(parts.length);
    const put = (k, i) => { const l = at.get(k); if (l) l.push(i); else at.set(k, [i]); };
    parts.forEach((d, i) => { put(key(d.x[0], d.z[0]), i); put(key(d.ex, d.ez), i); });
    const turned = (d) => ({ x: d.x.slice().reverse(), z: d.z.slice().reverse(), h: d.h.slice().reverse(), w: d.w.slice().reverse(), pier: d.pier.slice().reverse() });
    // (at a fork, the one that runs straightest on; none that turns a corner)
    const grow = (d, last) => {
      for (;;) {
        const n = d.x.length - 1, ax = d.x[n] - d.x[n - 1], az = d.z[n] - d.z[n - 1], la = Math.hypot(ax, az);
        let best = -1, bc = 0.7, be = null;
        for (const o of at.get(key(d.x[n], d.z[n])) || []) {
          if (o === last || used[o]) continue;
          let e = parts[o];
          if (e.x[0] !== d.x[n] || e.z[0] !== d.z[n]) e = turned(e);
          const bx = e.x[1] - e.x[0], bz = e.z[1] - e.z[0], cs = (ax * bx + az * bz) / (la * Math.hypot(bx, bz));
          if (cs > bc) { best = o; bc = cs; be = e; }
        }
        if (best < 0) return;
        used[best] = 1;
        d.pier[n] = d.pier[n] || be.pier[0];
        d.x.push(...be.x.slice(1)); d.z.push(...be.z.slice(1)); d.h.push(...be.h.slice(1)); d.w.push(...be.w); d.pier.push(...be.pier.slice(1));
        last = best;
      }
    };
    parts.forEach((d0, i) => {
      if (used[i]) return;
      used[i] = 1;
      let d = { x: d0.x.slice(), z: d0.z.slice(), h: d0.h.slice(), w: d0.w.slice(), pier: d0.pier.slice() };
      grow(d, i);
      d = turned(d);
      grow(d, i);
      decks.push(d);
    });
  }
  const endCount = new Map();
  for (const d of decks) {
    const n = d.x.length - 1;
    for (const k of [key(d.x[0], d.z[0]), key(d.x[n], d.z[n])]) endCount.set(k, (endCount.get(k) || 0) + 1);
  }

  // The line: each joint pulled toward its neighbours (no more than a metre: the rounding is half that), and the heights
  // likewise, the ends held.
  for (const d of decks) {
    const n = d.x.length, x0 = d.x.slice(), z0 = d.z.slice();
    for (let it = 0; it < 4; it++) {
      const x = d.x.slice(), z = d.z.slice(), h = d.h.slice();
      for (let k = 1; k < n - 1; k++) {
        d.x[k] = 0.5 * x[k] + 0.25 * (x[k - 1] + x[k + 1]);
        d.z[k] = 0.5 * z[k] + 0.25 * (z[k - 1] + z[k + 1]);
        d.h[k] = 0.5 * h[k] + 0.25 * (h[k - 1] + h[k + 1]);
      }
    }
    for (let k = 1; k < n - 1; k++) {
      const dx = d.x[k] - x0[k], dz = d.z[k] - z0[k], m = Math.hypot(dx, dz);
      if (m > 1) { d.x[k] = x0[k] + dx / m; d.z[k] = z0[k] + dz / m; }
    }
    d.cum = [0];
    for (let k = 1; k < n; k++) d.cum.push(d.cum[k - 1] + Math.hypot(d.x[k] - d.x[k - 1], d.z[k] - d.z[k - 1]));
    // How wide it is at each joint: the wider of the pieces either side, so a deck that widens does it over a piece
    d.nw = d.x.map((_, k) => Math.max(d.w[Math.max(0, k - 1)], d.w[Math.min(n - 2, k)]));
  }
  const ease = (d, end, off, span) => {
    const L = d.cum[d.cum.length - 1];
    for (let k = 0; k < d.h.length; k++) {
      const dist = end === 0 ? d.cum[k] : L - d.cum[k];
      if (dist < span) { const t = 1 - dist / span; d.h[k] += off * t * t * (3 - 2 * t); }
    }
  };

  // Ends on another deck partway along: what's under each such end, from the decks as they are before any is moved.
  const CELL = 32, cells = new Map();
  decks.forEach((d, di) => {
    for (let k = 0; k + 1 < d.x.length; k++) {
      const ck = Math.floor((d.x[k] + d.x[k + 1]) / 2 / CELL) * 100000 + Math.floor((d.z[k] + d.z[k + 1]) / 2 / CELL);
      if (!cells.has(ck)) cells.set(ck, []);
      cells.get(ck).push([di, k]);
    }
  });
  /** The height of the deck other than this one under (x, z) that's nearest h, within 3 m of it, or null. */
  const deckUnder = (x, z, self, h) => {
    let best = null;
    for (let i = Math.floor(x / CELL) - 1; i <= Math.floor(x / CELL) + 1; i++) {
      for (let j = Math.floor(z / CELL) - 1; j <= Math.floor(z / CELL) + 1; j++) {
        for (const [di, k] of cells.get(i * 100000 + j) || []) {
          if (di === self) continue;
          const d = decks[di], L = d.cum[k + 1] - d.cum[k];
          if (L < 0.01) continue;
          const ux = (d.x[k + 1] - d.x[k]) / L, uz = (d.z[k + 1] - d.z[k]) / L, dx = x - d.x[k], dz = z - d.z[k];
          const t = dx * ux + dz * uz;
          if (t < -0.5 || t > L + 0.5 || Math.abs(-dx * uz + dz * ux) > d.w[k] / 2) continue;
          const on = d.h[k] + (d.h[k + 1] - d.h[k]) * clamp(t / L, 0, 1);
          if (Math.abs(on - h) < 3 && (best === null || Math.abs(on - h) < Math.abs(best - h))) best = on;
        }
      }
    }
    return best;
  };
  // Twice: an end brought to a deck that was itself brought to another settles on the second pass
  for (let pass = 0; pass < 2; pass++) {
    const moves = [];
    decks.forEach((d, di) => {
      for (const end of [0, -1]) {
        const k = end === 0 ? 0 : d.x.length - 1;
        if (endCount.get(key(d.x[k], d.z[k])) > 1) continue;   // meets another's end
        const L = d.cum[d.cum.length - 1], span = Math.min(DECK_JOIN, L / 2), h = d.h[k];
        const on = deckUnder(d.x[k], d.z[k], di, h);
        if (on !== null) {
          if (Math.abs(on - h) > 0.05) moves.push([d, end, on - h, span]);
          continue;
        }
        // Or a little over the street: down onto it, at no more than 10%
        const drop = h - (groundH(d.x[k], d.z[k]) + 0.03);
        if (drop > 0.25 && drop <= 0.1 * span) moves.push([d, end, -drop, Math.max(8, Math.min(span, drop / 0.08))]);
      }
    });
    for (const [d, end, off, span] of moves) ease(d, end, off, span);
  }

  // An end that was brought down into a dip: the survey's ground, a node every 10 m, can drop away at the very end of
  // a deck (the top of the river bank) and be back up a few metres on, where the path that leads onto the bridge is,
  // and the deck was eased down to the ground at its end: a dip to cross getting on and off (the Stone Arch Bridge's
  // two ends, 2 m at the east one). Such an end comes back up to the ground just past it, no higher than the deck
  // further in.
  for (const d of decks) {
    const n = d.x.length, L = d.cum[n - 1], span = Math.min(DECK_JOIN, L / 2);
    for (const end of [0, -1]) {
      const k = end === 0 ? 0 : n - 1, j = end === 0 ? 1 : n - 2;
      if (endCount.get(key(d.x[k], d.z[k])) > 1 || deckUnder(d.x[k], d.z[k], decks.indexOf(d), d.h[k]) !== null) continue;
      const ox = (d.x[k] - d.x[j]) / Math.hypot(d.x[k] - d.x[j], d.z[k] - d.z[j]), oz = (d.z[k] - d.z[j]) / Math.hypot(d.x[k] - d.x[j], d.z[k] - d.z[j]);
      const beyond = Math.max(groundH(d.x[k] + ox * 5, d.z[k] + oz * 5), groundH(d.x[k] + ox * 9, d.z[k] + oz * 9));
      let inner = -Infinity;
      for (let i = 0; i < n; i++) if ((end === 0 ? d.cum[i] : L - d.cum[i]) <= span) inner = Math.max(inner, d.h[i]);
      const up = Math.min(beyond, inner) - d.h[k];
      if (up > 0.3 && d.h[k] - groundH(d.x[k], d.z[k]) < 0.5) ease(d, end, up, span);
    }
  }

  // One roadway where decks overlap: each joint that has another deck over (or under) it within DECK_MERGE is drawn
  // toward the height they'd share, round after round, the decks settling level with one another side by side. The
  // ends that land on the ground stay there; the ends where several decks meet move together.
  {
    const meet = new Map(), links = [];
    decks.forEach((d, di) => {
      const n = d.x.length;
      d.fixed = new Uint8Array(n);
      d.h0 = d.h.slice();
      d.linked = new Uint8Array(n);
      for (const k of [0, n - 1]) {
        const ek = key(d.x[k], d.z[k]);
        if (endCount.get(ek) > 1) { if (!meet.has(ek)) meet.set(ek, []); meet.get(ek).push([d, k]); }
        else if (d.h[k] - groundH(d.x[k], d.z[k]) < 0.3) d.fixed[k] = 1;
      }
      for (let k = 0; k < n; k++) {
        if (d.fixed[k]) continue;
        const x = d.x[k], z = d.z[k], own = d.nw[k] / 2;
        for (let i = Math.floor(x / CELL) - 1; i <= Math.floor(x / CELL) + 1; i++) {
          for (let j = Math.floor(z / CELL) - 1; j <= Math.floor(z / CELL) + 1; j++) {
            for (const [ei, m] of cells.get(i * 100000 + j) || []) {
              if (ei === di) continue;
              const e = decks[ei], L = e.cum[m + 1] - e.cum[m];
              if (L < 0.01) continue;
              const ux = (e.x[m + 1] - e.x[m]) / L, uz = (e.z[m + 1] - e.z[m]) / L, dx = x - e.x[m], dz = z - e.z[m];
              const t = dx * ux + dz * uz;
              // over it or beside it, the two overlapping by a metre or more
              if (t < 0 || t > L || Math.abs(-dx * uz + dz * ux) > e.w[m] / 2 + own - 1) continue;
              if (Math.abs(e.h[m] + (e.h[m + 1] - e.h[m]) * t / L - d.h[k]) < 2 * DECK_MERGE) { links.push([d, k, e, m, t / L]); d.linked[k] = 1; }
            }
          }
        }
      }
    });
    for (let round = 0; round < 12 && links.length; round++) {
      const sum = new Map();
      for (const [d, k, e, m, f] of links) {
        const he = e.h[m] + (e.h[m + 1] - e.h[m]) * f, gap = Math.abs(he - d.h[k]);
        const wgt = 1 - clamp((gap - DECK_MERGE * 0.6) / (DECK_MERGE * 0.4), 0, 1);
        if (wgt <= 0) continue;
        let s = sum.get(d);
        if (!s) sum.set(d, s = { h: new Float64Array(d.x.length), w: new Float64Array(d.x.length) });
        s.h[k] += he * wgt; s.w[k] += wgt;
      }
      // (no joint by more than 0.75 m in all: decks further apart than that aren't one roadway)
      for (const [d, s] of sum) {
        for (let k = 0; k < d.x.length; k++) if (s.w[k]) d.h[k] = clamp(d.h[k] + 0.5 * ((d.h[k] + s.h[k]) / (1 + s.w[k]) - d.h[k]), d.h0[k] - 0.75, d.h0[k] + 0.75);
      }
      for (const ends of meet.values()) {
        const h = ends.reduce((a, [d, k]) => a + d.h[k], 0) / ends.length;
        for (const [d, k] of ends) d.h[k] = h;
      }
    }
    // What that moved a joint by eases away along the deck past the overlap, so it leaves no step where the overlap ends
    for (const d of decks) {
      const n = d.x.length;
      if (!d.linked.some((v) => v) || d.linked.every((v) => v)) continue;
      const off = d.h.map((h, k) => h - d.h0[k]);
      for (let it = 0; it < 24; it++) {
        const o = off.slice();
        for (let k = 0; k < n; k++) {
          if (d.linked[k] || d.fixed[k] || ((k === 0 || k === n - 1) && endCount.get(key(d.x[k], d.z[k])) > 1)) continue;
          off[k] = k === 0 ? o[1] * 0.9 : k === n - 1 ? o[n - 2] * 0.9 : 0.45 * (o[k - 1] + o[k + 1]);
        }
      }
      for (let k = 0; k < n; k++) d.h[k] = d.h0[k] + off[k];
    }
  }

  // A bridge modelled whole (HERO_DECKS: the Stone Arch Bridge) has its deck where the model's is, level from end to
  // end, and is marked: the model has the walls, the railings and the piers.
  for (const H of HERO_DECKS) {
    let best = null, bd = 60;
    for (const d of decks) {
      if (Math.max(...d.w) > 5) continue;
      for (let k = 0; k < d.x.length; k++) { const r = Math.hypot(d.x[k] - H.x, d.z[k] - H.z); if (r < bd) { bd = r; best = d; } }
    }
    if (!best) continue;
    best.hero = true;
    best.h.fill(heroBase(H.x, H.z) + H.deck - DECK_TOP + 0.03);
  }

  // An approach slab at an end that stops short. The surveyed ground, a node every 10 m, can be a metre or two down
  // at the very end of a deck that lands at the top of a bank and only reach the deck's height a few metres on, where
  // the path that leads onto the bridge is: the deck's end hangs in the air with a gap to the path. Such an end gets
  // one more piece, straight on to where the ground comes up to it (or as near as it comes within 16 m), which is
  // drawn and stood on like the rest of the deck. (ext marks those pieces: not part of a modelled bridge.)
  decks.forEach((d, di) => {
    d.ext = new Uint8Array(d.x.length);
    for (const end of [0, -1]) {
      const n = d.x.length, k = end === 0 ? 0 : n - 1, j = end === 0 ? 1 : n - 2, h = d.h[k];
      const gap = h - groundH(d.x[k], d.z[k]);
      if (gap < 0.15 || gap > 3 || endCount.get(key(d.x[k], d.z[k])) > 1 || deckUnder(d.x[k], d.z[k], di, h) !== null) continue;
      const len = Math.hypot(d.x[k] - d.x[j], d.z[k] - d.z[j]), ox = (d.x[k] - d.x[j]) / len, oz = (d.z[k] - d.z[j]) / len;
      let reach = 0, best = -Infinity;
      for (let t = 2; t <= 16; t++) {
        const g = groundH(d.x[k] + ox * t, d.z[k] + oz * t);
        if (g > best + 0.02) { best = g; reach = t; }
        if (g >= h - 0.1) break;
      }
      if (best < h - 1.2) continue;                      // nothing up there to run on to
      const x = d.x[k] + ox * reach, z = d.z[k] + oz * reach, hh = Math.min(h, best), w = d.w[end === 0 ? 0 : n - 2];
      if (end === 0) { d.x.unshift(x); d.z.unshift(z); d.h.unshift(hh); d.w.unshift(w); d.pier.unshift(0); d.ext = Uint8Array.from([1, ...d.ext]); }
      else { d.x.push(x); d.z.push(z); d.h.push(hh); d.w.push(w); d.pier.push(0); d.ext = Uint8Array.from([...d.ext.subarray(0, n - 1), 1, 0]); }
    }
    const n = d.x.length;
    d.cum = [0];
    for (let k = 1; k < n; k++) d.cum.push(d.cum[k - 1] + Math.hypot(d.x[k] - d.x[k - 1], d.z[k] - d.z[k - 1]));
    d.nw = d.x.map((_, k) => Math.max(d.w[Math.max(0, k - 1)], d.w[Math.min(n - 2, k)]));
  });

  const out = [];
  decks.forEach((d, di) => {
    const n = d.x.length;
    if (!d.hero) for (let k = 0; k < n; k++) d.h[k] = Math.max(d.h[k], groundH(d.x[k], d.z[k]));
    // The way out to the side at each joint: the mitre between the pieces either side (or square, at a hairpin)
    const seg = [];
    for (let k = 0; k + 1 < n; k++) {
      const L = d.cum[k + 1] - d.cum[k];
      seg.push({ L, ux: (d.x[k + 1] - d.x[k]) / L, uz: (d.z[k + 1] - d.z[k]) / L });
    }
    const mitre = (a, b) => {
      const ax = -a.uz, az = a.ux, bx = -b.uz, bz = b.ux, dot = 1 + ax * bx + az * bz;
      return dot < 0.5 ? null : [(ax + bx) / dot, (az + bz) / dot];
    };
    // The widest it gets ranks it among the decks it overlaps (bridgeMeshes): the wider one is drawn whole
    const rank = Math.max(...d.w) * 10000 - di;
    for (let k = 0; k + 1 < n; k++) {
      const { L, ux, uz } = seg[k];
      if (L < 0.01) continue;
      const own = [-uz, ux];
      out.push({
        ax: d.x[k], az: d.z[k], ux, uz, L, w: Math.max(d.nw[k], d.nw[k + 1]), ha: d.h[k], hb: d.h[k + 1], pier: d.pier[k],
        na: (k > 0 && seg[k - 1].L >= 0.01 && mitre(seg[k - 1], seg[k])) || own,
        nb: (k + 2 < n && seg[k + 1].L >= 0.01 && mitre(seg[k], seg[k + 1])) || own,
        wa: d.nw[k], wb: d.nw[k + 1], w0: d.w[k], d: di, k, s0: d.cum[k], rank, first: k === 0, last: k === n - 2, hero: !!d.hero && !d.ext[k],
      });
    }
  });
  return out;
}
export const bridgeHeightAt = (br, t) => br.ha + (br.hb - br.ha) * clamp(t / br.L, 0, 1);

/** Road markings on a deck: PaintGeo's strips (the paint material's attributes), at heights of their own. */
class DeckPaint {
  constructor() { this.p = []; this.c = []; this.paint = []; this.side = []; }
  /** corners: [[x, y, z, distance along, side x, side z] x 4] as a, a', b, b' (the strip's two edges at each end). */
  strip(k, col, period, duty) {
    for (const q of [k[0], k[2], k[3], k[0], k[3], k[1]]) {
      this.p.push(q[0], q[1], q[2]);
      this.c.push(col[0], col[1], col[2]);
      this.paint.push(q[3], period, duty);
      this.side.push(q[4], q[5]);
    }
  }
  arrays() {
    if (!this.p.length) return null;
    const position = Float32Array.from(this.p), normal = new Float32Array(position.length);
    for (let i = 1; i < normal.length; i += 3) normal[i] = 1;
    return { position, normal, color: Float32Array.from(this.c), paint: Float32Array.from(this.paint), side: Float32Array.from(this.side) };
  }
}

/**
 * The decks as they're drawn, in cells of `cell` metres: [{ x, z, body, road, walk, curb, paint }], each a set of
 * arrays for the streets' own materials (road: asphalt, walk: sidewalk flags, curb, paint: the markings) and body
 * (flat-shaded { position, normal, color }: parapets, fascias, undersides and piers).
 * [Mpls] A road deck is asphalt between sidewalks behind curbs, with a concrete parapet at each edge (a freeway's: its
 * barriers and no sidewalks; a footbridge's: flags between railings; the light rail's: ballast), and the lines the
 * street leading onto it has. Where decks overlap at one height the widest is drawn whole and the others only where
 * they stick out from under it, coming up to meet its surface at the join, and no edge that lies in another deck's
 * roadway has a sidewalk or a parapet: a divided road's two roadways, or a ramp joining a viaduct, are one stretch of
 * asphalt with parapets round the outside. The surface is never under the ground: where a deck lies on a hillside it
 * follows the ground the engine stands things on there.
 */
export function bridgeMeshes(list, cell = 2000) {
  const CELL = 32, grid = new Map();
  for (const p of list) {
    const ck = Math.floor((p.ax + p.ux * p.L / 2) / CELL) * 100000 + Math.floor((p.az + p.uz * p.L / 2) / CELL);
    if (!grid.has(ck)) grid.set(ck, []);
    grid.get(ck).push(p);
  }
  /** Another deck's height at (x, z), or null where it isn't. */
  const heightOn = (q, x, z) => {
    const dx = x - q.ax, dz = z - q.az, t = dx * q.ux + dz * q.uz;
    // (a little past its ends, for the wedge outside a bend, but not past the end of the deck: the deck that runs on
    // from there isn't under it)
    if (t < (q.first ? 0.05 : -1) || t > q.L + (q.last ? -0.05 : 1)) return null;
    if (Math.abs(-dx * q.uz + dz * q.ux) > (q.wa + (q.wb - q.wa) * clamp(t / q.L, 0, 1)) / 2) return null;
    return bridgeHeightAt(q, t);
  };

  // Each joint's cross-section: from lo to hi across it (the whole width, less what's under a wider deck), the heights
  // at those two edges where they're another deck's (yLo, yHi), and whether each edge is an outside edge (free).
  const TUCK = 1.5;                // a deck goes this far in under the one it's drawn up to
  const nodes = new Map();
  const nodeOf = (p, e) => {
    const id = p.d * 65536 + p.k + e;
    let N = nodes.get(id);
    if (N) return N;
    const x = e ? p.ax + p.ux * p.L : p.ax, z = e ? p.az + p.uz * p.L : p.az, n = e ? p.nb : p.na;
    const hw = (e ? p.wb : p.wa) / 2, h = e ? p.hb : p.ha;
    const cand = [];
    for (let i = Math.floor(x / CELL) - 1; i <= Math.floor(x / CELL) + 1; i++) {
      for (let j = Math.floor(z / CELL) - 1; j <= Math.floor(z / CELL) + 1; j++) {
        for (const q of grid.get(i * 100000 + j) || []) if (q.d !== p.d && Math.abs((q.ha + q.hb) / 2 - h) < DECK_MERGE + 2) cand.push(q);
      }
    }
    /** The deck over the point s metres out from the middle: the highest-ranking one that outranks this (or any). */
    const over = (s, any = false) => {
      const px = x + n[0] * s, pz = z + n[1] * s;
      let best = null, rank = any ? -Infinity : p.rank;
      for (const q of cand) {
        if (q.rank <= rank) continue;
        const hq = heightOn(q, px, pz);
        if (hq !== null && Math.abs(hq - h) <= DECK_MERGE) { best = hq; rank = q.rank; }
      }
      return best;
    };
    N = { x, z, n, hw, h, lo: -hw, hi: hw, loB: -hw, hiB: hw, yLo: null, yHi: null, freeL: true, freeR: true, hidden: false, over };
    if (cand.length) {
      const covered = (sgn) => { let c = 0; while (c < 2 * hw && over(sgn * (hw - c - 0.05)) !== null) c += 0.5; return c; };
      const cl = covered(-1), cr = covered(1);
      if (cl + cr >= 2 * hw - 0.5) N.hidden = true;
      else {
        // (loB, hiB: where it comes out from under them)
        if (cl > 0) { N.loB = -hw + cl; N.lo = Math.max(-hw, N.loB - TUCK); N.yLo = over(N.loB - 0.45); }
        if (cr > 0) { N.hiB = hw - cr; N.hi = Math.min(hw, N.hiB + TUCK); N.yHi = over(N.hiB + 0.45); }
      }
      N.freeL = cl === 0 && over(-hw, true) === null && over(-hw - 0.4, true) === null;
      N.freeR = cr === 0 && over(hw, true) === null && over(hw + 0.4, true) === null;
    }
    nodes.set(id, N);
    return N;
  };
  /** A joint that's all under a wider deck: drawn whole, just under that deck's surface. */
  const sunk = (N) => {
    const a = N.over(-N.hw + 0.05) ?? N.over(0) ?? N.h, b = N.over(N.hw - 0.05) ?? N.over(0) ?? N.h;
    return { ...N, yLo: a, yHi: b, freeL: false, freeR: false, sunk: true };
  };
  const at = (N, s, y) => [N.x + N.n[0] * s, y, N.z + N.n[1] * s];
  /** The deck's own surface at a joint, s metres out from the middle: [its height, what it's drawn over that]. */
  const core = (N, s) => {
    if (N.sunk) return [N.yLo + (N.yHi - N.yLo) * (s + N.hw) / (2 * N.hw), DECK_TOP - 0.06];
    if (N.yLo !== null && s <= N.loB + 1e-6) return [N.yLo, DECK_TOP - 0.04];
    if (N.yHi !== null && s >= N.hiB - 1e-6) return [N.yHi, DECK_TOP - 0.04];
    const a = N.yLo ?? N.h, b = N.yHi ?? N.h, f = N.hiB > N.loB ? (s - N.loB) / (N.hiB - N.loB) : 0;
    return [a + (b - a) * f, DECK_TOP];
  };
  /** The driving surface there: the deck, or the ground where that's higher (the engine stands things on whichever is). */
  const topY = (N, s) => {
    const [y, off] = core(N, s);
    return Math.max(y, groundH(N.x + N.n[0] * s, N.z + N.n[1] * s) + 0.01) + off;
  };
  /** A point of the surface between two joints: u of the way from s = sa at A to sb at B, dy over it. */
  const between = (A, B, sa, sb, u, dy = 0) => {
    const x = A.x + A.n[0] * sa + (B.x + B.n[0] * sb - A.x - A.n[0] * sa) * u, z = A.z + A.n[1] * sa + (B.z + B.n[1] * sb - A.z - A.n[1] * sa) * u;
    const [ya, oa] = core(A, sa), [yb, ob] = core(B, sb);
    return [x, Math.max(ya + (yb - ya) * u, groundH(x, z) + 0.01) + oa + (ob - oa) * u + dy, z];
  };
  const cellsOut = new Map();
  const cellOf = (p) => {
    const i = Math.floor((p.ax + p.ux * p.L / 2) / cell), j = Math.floor((p.az + p.uz * p.L / 2) / cell), ck = i * 100000 + j;
    let C = cellsOut.get(ck);
    if (!C) cellsOut.set(ck, C = { x: (i + 0.5) * cell, z: (j + 0.5) * cell, pos: [], col: [], road: new Geo(), walk: new Geo(), curb: new Geo(), paint: new DeckPaint() });
    return C;
  };
  const PARAPET = color('#a9a69e'), FASCIA = color('#8f959b'), UNDER = color('#757a80'), PIER = color('#c9c2b2');
  const BALLAST = color('#8a857b');
  const [aw, ah] = LAYER_M[LAYER.asphalt], [sw, sh] = LAYER_M[LAYER.sidewalk];
  const KERB = 0.15;               // the sidewalk over the roadway

  for (const p of list) {
    let A = nodeOf(p, 0), B = nodeOf(p, 1);
    if (A.hidden && B.hidden) continue;
    if (A.hidden) A = sunk(A);
    if (B.hidden) B = sunk(B);
    const C = cellOf(p);
    const tri = (a, b, c, col) => { for (const v of [a, b, c]) { C.pos.push(v[0], v[1], v[2]); C.col.push(col[0], col[1], col[2]); } };
    const quad = (a, b, c, d, col) => { tri(a, b, c, col); tri(a, c, d, col); };
    const foot = p.w0 <= 5, rail = p.w0 === 9, freeway = p.w0 === 29 || p.w0 === 25 || p.w0 === 13;
    const s0 = p.s0, s1 = p.s0 + p.L;
    // The surface, in strips no more than 5 m across so a wide deck on a hillside follows it (and one each side that's
    // in under a wider deck). A piece that's on the ground, or nearly, is laid in squares of 3 m, much as the streets are,
    // along it too (nt), so the ground between its corners doesn't come up through it.
    const clear = (N, M, f, u) => {
      const sn = N.lo + (N.hi - N.lo) * f, sm = M.lo + (M.hi - M.lo) * f;
      const x = N.x + N.n[0] * sn + (M.x + M.n[0] * sm - N.x - N.n[0] * sn) * u, z = N.z + N.n[1] * sn + (M.z + M.n[1] * sm - N.z - N.n[1] * sn) * u;
      return core(N, sn)[0] + (core(M, sm)[0] - core(N, sn)[0]) * u - groundH(x, z);
    };
    const low = [0, 0.5, 1].some((u) => [0, 0.25, 0.5, 0.75, 1].some((f) => clear(A, B, f, u) < 0.35));
    const nt = low ? Math.max(1, Math.ceil(p.L / 3)) : 1;
    const m = Math.max(1, Math.ceil(Math.max(A.hiB - A.loB, B.hiB - B.loB) / (low ? 3 : 5)));
    const across = (N) => [N.lo, ...Array.from({ length: m + 1 }, (_, j) => N.loB + (N.hiB - N.loB) * j / m), N.hi];
    const sa = across(A), sb = across(B);
    const col = freeway ? ASPHALT.freeway : p.w0 >= 15 ? ASPHALT.major : ASPHALT.local;
    for (let j = 0; j < m + 2; j++) {
      const a0 = sa[j], a1 = sa[j + 1], b0 = sb[j], b1 = sb[j + 1];
      if (a1 - a0 < 1e-6 && b1 - b0 < 1e-6) continue;
      for (let i = 0; i < nt; i++) {
        const u0 = i / nt, u1 = (i + 1) / nt, t0 = s0 + p.L * u0, t1 = s0 + p.L * u1;
        const a = between(A, B, a0, b0, u0), b = between(A, B, a0, b0, u1), c = between(A, B, a1, b1, u1), d = between(A, B, a1, b1, u0);
        if (rail) quad(a, b, c, d, BALLAST);
        else if (foot) upQuad(C.walk, a, b, c, d, [t0 / sw, a0 / sh], [t1 / sw, b0 / sh], [t1 / sw, b1 / sh], [t0 / sw, a1 / sh], LAYER.sidewalk, WALK);
        else upQuad(C.road, a, b, c, d, [a[0] / aw, a[2] / ah], [b[0] / aw, b[2] / ah], [c[0] / aw, c[2] / ah], [d[0] / aw, d[2] / ah], LAYER.asphalt, col);
      }
    }
    // How far the deck is over the ground at its edges: on the ground it has no parapet, fascia or underside
    const base = (N, s) => topY(N, s) - DECK_TOP, up = (N, s) => base(N, s) - groundH(N.x + N.n[0] * s, N.z + N.n[1] * s);
    const depth = foot ? 0.4 : 0.9;
    let aloft = false;
    if (p.hero) continue;                    // the model has its walls, railings, arches and piers
    for (const sg of [-1, 1]) {
      const ea = sg < 0 ? A.lo : A.hi, eb = sg < 0 ? B.lo : B.hi;
      const high = up(A, ea) > 0.5 || up(B, eb) > 0.5;
      aloft = aloft || up(A, ea) > 1 || up(B, eb) > 1;
      if (!(sg < 0 ? A.freeL && B.freeL : A.freeR && B.freeR)) continue;
      const P = (N, e, inset, dy) => at(N, e - sg * inset, topY(N, e - sg * inset) + dy);
      const walked = !foot && !rail && !freeway && p.w0 >= 11;
      if (walked) {
        // A sidewalk behind its curb, up to the parapet (or the deck's edge, on the ground)
        const out = high ? 0.3 : 0;
        for (let i = 0; i < nt; i++) {
          const u0 = i / nt, u1 = (i + 1) / nt, t0 = (s0 + p.L * u0) / sw, t1 = (s0 + p.L * u1) / sw;
          const Q = (u, inset, dy) => between(A, B, ea - sg * inset, eb - sg * inset, u, dy);
          upQuad(C.curb, Q(u0, 1.5, KERB), Q(u1, 1.5, KERB), Q(u1, 1.3, KERB), Q(u0, 1.3, KERB), [t0, 0], [t1, 0], [t1, 0.2 / sh], [t0, 0.2 / sh], LAYER.sidewalk, CURB);
          const f0 = Q(u0, 1.5, 0), f1 = Q(u1, 1.5, 0), f2 = Q(u1, 1.5, KERB), f3 = Q(u0, 1.5, KERB);
          // (its face, towards the roadway)
          if (sg > 0) C.curb.quad(f1, f0, f3, f2, [t1, 0], [t0, 0], [t0, KERB / sh], [t1, KERB / sh], LAYER.sidewalk, CURB);
          else C.curb.quad(f0, f1, f2, f3, [t0, 0], [t1, 0], [t1, KERB / sh], [t0, KERB / sh], LAYER.sidewalk, CURB);
          upQuad(C.walk, Q(u0, 1.3, KERB), Q(u1, 1.3, KERB), Q(u1, out, KERB), Q(u0, out, KERB), [t0, 0], [t1, 0], [t1, (1.3 - out) / sh], [t0, (1.3 - out) / sh], LAYER.sidewalk, WALK);
        }
      }
      if (!high) continue;
      // The parapet (a freeway's barrier, a footbridge's railing), its outer face running on down as the fascia
      const [pw, ph, pc] = foot ? [0.15, 1.1, PARAPET] : freeway ? [0.45, 0.85, PARAPET] : [0.3, walked ? 1.05 : 0.9, PARAPET];
      const lift = walked ? KERB : 0;
      const ia = P(A, ea, pw, lift), ib = P(B, eb, pw, lift), ta = P(A, ea, pw, ph), tb = P(B, eb, pw, ph);
      const oa = at(A, ea, ta[1]), ob = at(B, eb, tb[1]), da = at(A, ea, base(A, ea)), db = at(B, eb, base(B, eb));
      quad(ia, ib, tb, ta, scaled(pc, 0.92));
      quad(ta, tb, ob, oa, pc);
      quad(oa, ob, db, da, scaled(pc, 0.86));
      quad(da, db, at(B, eb, db[1] - depth), at(A, ea, da[1] - depth), FASCIA);
    }
    if (aloft) {
      quad(at(A, A.lo, base(A, A.lo) - depth), at(B, B.lo, base(B, B.lo) - depth), at(B, B.hi, base(B, B.hi) - depth), at(A, A.hi, base(A, A.hi) - depth), UNDER);
      // The end of a deck that stops in the air is closed off
      for (const [N, end] of [[A, p.first], [B, p.last]]) {
        if (end && !N.sunk) quad(at(N, N.lo, base(N, N.lo) + DECK_TOP), at(N, N.hi, base(N, N.hi) + DECK_TOP), at(N, N.hi, base(N, N.hi) - depth), at(N, N.lo, base(N, N.lo) - depth), FASCIA);
      }
    }
    // The lines, where the whole roadway is this deck's: a freeway's edge lines and lanes, a main street's double yellow
    const whole = (N) => !N.sunk && N.loB === -N.hw && N.hiB === N.hw;
    if (!foot && !rail && whole(A) && whole(B)) {
      const line = (fa, fb, width, col, period = 1, duty = 1) => {
        for (let i = 0; i < nt; i++) {
          const k = [];
          for (const u of [i / nt, (i + 1) / nt]) {
            const nx = A.n[0] + (B.n[0] - A.n[0]) * u, nz = A.n[1] + (B.n[1] - A.n[1]) * u;
            for (const e of [-1, 1]) k.push([...between(A, B, fa + e * width / 2, fb + e * width / 2, u, PAINT_Y - ROAD_Y), s0 + p.L * u, nx * e * width / 2, nz * e * width / 2]);
          }
          C.paint.strip(k, col, period, duty);
        }
      };
      const ra = A.hw - 1.5, rb = B.hw - 1.5, lanes = Math.max(1, Math.round((p.w0 - 3) / 3.6));
      if (freeway) {
        if (A.freeL && B.freeL) line(-ra + 0.375, -rb + 0.375, 0.15, PAINT_YELLOW);
        if (A.freeR && B.freeR) line(ra - 0.375, rb - 0.375, 0.15, PAINT_WHITE);
        for (let k = 1; k < lanes; k++) line(-ra + 2 * ra * k / lanes, -rb + 2 * rb * k / lanes, 0.13, PAINT_WHITE, 12, 0.25);
      } else if (p.w0 >= 15) {
        for (const e of [-1, 1]) line(e * 0.135, e * 0.135, 0.13, PAINT_YELLOW);
        if (lanes >= 4) for (const e of [-1, 1]) line(e * ra / 2, e * rb / 2, 0.13, PAINT_WHITE, 12, 0.25);
      }
    }
    // A pier under the joint: columns up to a cap beam under the deck
    if (p.pier && !A.hidden) {
      const g = groundH(p.ax, p.az), top = p.ha - depth;
      if (top - g > 2.5) {
        const ang = Math.atan2(p.uz, p.ux), wide = 2 * A.hw, capH = foot ? 0.4 : 1.1;
        const box = (cx, cy, cz, sx, sy, sz) => {
          const cs = Math.cos(ang), sn = Math.sin(ang), hx = sx / 2, hz = sz / 2;
          const V = (x, y, z) => [cx + x * cs - z * sn, cy + y, cz + x * sn + z * cs];
          const v = [V(-hx, 0, -hz), V(hx, 0, -hz), V(hx, 0, hz), V(-hx, 0, hz), V(-hx, sy, -hz), V(hx, sy, -hz), V(hx, sy, hz), V(-hx, sy, hz)];
          [[0, 3, 2, 1], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]].forEach(([a, b, c, d], k) => quad(v[a], v[b], v[c], v[d], scaled(PIER, k === 0 ? 0.7 : k % 2 ? 0.86 : 0.95)));
        };
        box(p.ax, top - capH, p.az, foot ? 0.6 : 1.5, capH, wide * 0.86);
        const cols = wide >= 15 ? [-wide * 0.25, wide * 0.25] : [0], thick = foot ? 0.5 : 1.3;
        for (const o of cols) box(p.ax - p.uz * o, g - 1, p.az + p.ux * o, thick, top - capH - g + 1, foot ? 0.5 : wide >= 15 ? 1.6 : Math.min(wide * 0.4, 2.6));
      }
    }
  }
  const out = [];
  for (const C of cellsOut.values()) {
    const position = Float32Array.from(C.pos);
    out.push({
      x: C.x, z: C.z, body: position.length ? { position, normal: flatNormals(position), color: Float32Array.from(C.col) } : null,
      road: C.road.arrays(), walk: C.walk.arrays(), curb: C.curb.arrays(), paint: C.paint.arrays(),
    });
  }
  return out;
}
