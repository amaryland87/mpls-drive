// The big buildings' walls, worked out from their footprints: which way each faces, which of them front a street, and
// which are up against a neighbour. Plain functions with no imports (and colours), shared by the worker (mpls-buildings.js) and
// tools/bake_shops.mjs, so a shop is baked onto the same walls the game draws.

/** A building record's rings of [x, z], tidied (tidy), the outer one running so that (-uz, ux) of each side points out. */
export function ringsOf(b) {
  const rings = [];
  for (let k = 6; k < b.length;) {
    const n = b[k++], ring = [];
    for (let e = 0; e < n; e++, k += 2) ring.push([b[k], b[k + 1]]);
    rings.push(ring);
  }
  return rings.map((r, n) => {
    let ring = tidy(r);
    if (ring.length < 3) ring = r.slice();
    if (signedArea(ring) > 0 !== n > 0) ring.reverse();
    return ring;
  });
}
/** Twice nothing: the ring's area, below zero for the way round an outer ring is kept. */
export function signedArea(r) {
  let s = 0;
  for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; s += a[0] * b[1] - b[0] * a[1]; }
  return s / 2;
}
/** Footprints are baked to the metre, so a straight wall comes with half-metre jogs: points within tol of the line go. */
export function tidy(ring, tol = 0.62) {
  const p = ring.filter((q, i) => { const o = ring[(i + ring.length - 1) % ring.length]; return Math.hypot(q[0] - o[0], q[1] - o[1]) > 0.05; });
  if (p.length < 5) return p;
  // from the point furthest from the middle, a corner for certain, and the one furthest from that
  const far = (x, z) => { let b = 0, bd = -1; p.forEach((q, i) => { const d = (q[0] - x) ** 2 + (q[1] - z) ** 2; if (d > bd) { bd = d; b = i; } }); return b; };
  let cx = 0, cz = 0;
  for (const q of p) { cx += q[0] / p.length; cz += q[1] / p.length; }
  const s = far(cx, cz), n = p.length, keep = new Uint8Array(n);
  const e = (far(p[s][0], p[s][1]) - s + n) % n;
  const at = (i) => p[(s + i) % n];
  keep[0] = 1;
  if (e) keep[e] = 1;
  const cut = (i, j) => {
    if (j - i < 2) return;
    const a = at(i), b = at(j % n), dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1;
    let m = -1, md = tol;
    for (let k = i + 1; k < j; k++) {
      const q = at(k), t = ((q[0] - a[0]) * dx + (q[1] - a[1]) * dz) / L;
      const d = t < 0 ? Math.hypot(q[0] - a[0], q[1] - a[1]) : t > L ? Math.hypot(q[0] - b[0], q[1] - b[1]) : Math.abs((q[0] - a[0]) * dz - (q[1] - a[1]) * dx) / L;
      if (d > md) { md = d; m = k; }
    }
    if (m < 0) return;
    keep[m] = 1;
    cut(i, m);
    cut(m, j);
  };
  cut(0, e || n);
  if (e) cut(e, n);
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(at(i));
  return out;
}
export function inRing(x, z, r) {
  let hit = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    if ((r[i][1] > z) !== (r[j][1] > z) && x < r[j][0] + (z - r[j][1]) * (r[i][0] - r[j][0]) / (r[i][1] - r[j][1])) hit = !hit;
  }
  return hit;
}

const CELL = 32;
class Grid {
  constructor() { this.m = new Map(); }
  add(x0, z0, x1, z1, v) {
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
      const k = i * 100003 + j, l = this.m.get(k);
      if (l) l.push(v); else this.m.set(k, [v]);
    }
  }
  at(x, z) { return this.m.get(Math.floor(x / CELL) * 100003 + Math.floor(z / CELL)) || NONE; }
}
const NONE = [];

/** The street graph (data/roads.json) as a grid of its centrelines: facing(x, z, nx, nz) is the street a wall looks out on. */
export function streetsOf(graph) {
  const grid = new Grid(), N = graph.nodes;
  for (const [a, b, ni, w, , , inner] of graph.links) {
    if (ni === 0 || ni === 9 || ni === 14 || ni === 15) continue;                 // bridges, freeways and their ramps
    const P = [N[a * 2], N[a * 2 + 1], ...inner, N[b * 2], N[b * 2 + 1]];
    for (let k = 0; k + 3 < P.length; k += 2) {
      const s = { ax: P[k], az: P[k + 1], bx: P[k + 2], bz: P[k + 3], hw: w / 2, kind: ni };
      const m = 34;
      grid.add(Math.min(s.ax, s.bx) - m, Math.min(s.az, s.bz) - m, Math.max(s.ax, s.bx) + m, Math.max(s.az, s.bz) + m, s);
    }
  }
  return {
    /** { d: metres from the wall to the curb, x, z: the nearest point of its centreline, kind } or null. */
    facing(x, z, nx, nz) {
      let best = null, bd = 27;
      for (const s of grid.at(x, z)) {
        const dx = s.bx - s.ax, dz = s.bz - s.az, L2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / L2));
        const px = s.ax + dx * t, pz = s.az + dz * t, vx = px - x, vz = pz - z, D = Math.hypot(vx, vz), d = D - s.hw;
        if (d >= bd || vx * nx + vz * nz < 0.72 * D) continue;
        if (Math.abs(dx * nx + dz * nz) > 0.72 * Math.sqrt(L2)) continue;           // a street running away from it
        bd = d;
        best = { d, x: px, z: pz, kind: s.kind };
      }
      return best;
    },
  };
}

/** The buildings standing near one another: over(x, z, not) is the height of the tallest there is at a point but not. */
export class Neighbours {
  constructor() { this.g = new Grid(); }
  add(it) {                                               // { rings, H, H0 }
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const [x, z] of it.rings[0]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    it.box = [x0, z0, x1, z1];
    this.g.add(x0, z0, x1, z1, it);
  }
  over(x, z, not, h0 = 3) {
    let h = 0;
    for (const o of this.g.at(x, z)) {
      if (o === not || o.H <= h || o.H0 >= h0) continue;
      const B = o.box;
      if (x < B[0] || x > B[2] || z < B[1] || z > B[3] || !inRing(x, z, o.rings[0])) continue;
      h = o.H;
    }
    return h;
  }
}

/**
 * A building's outside walls: [{ a, b, len, ux, uz, nx, nz (out), front: streetsOf's facing or null, over: how high a
 * neighbour stands against it, 0 for a clear wall }].
 */
export function wallsOf(it, streets, near) {
  const ring = it.rings[0], out = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const ux = (b[0] - a[0]) / (len || 1), uz = (b[1] - a[1]) / (len || 1), nx = -uz, nz = ux;
    let over = Infinity;
    for (const t of len > 3 ? [0.2, 0.5, 0.8] : [0.5]) over = Math.min(over, near.over(a[0] + ux * len * t + nx * 1.1, a[1] + uz * len * t + nz * 1.1, it));
    const front = streets && over < 3.4 && len > 1.5 ? streets.facing((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, nx, nz) : null;
    out.push({ i, a, b, len, ux, uz, nx, nz, front, over: over === Infinity ? 0 : over, shops: [] });
  }
  return out;
}

/**
 * A corner shop the baker took for a house (small, and OpenStreetMap doesn't say): its house record (bake_tiles.py h)
 * as a building record with a storefront, a flat roof and a parapet.
 */
export function shopOfHouse(h) {
  const x = h[0] / 10, z = h[1] / 10, cs = Math.cos(h[2] / 100), sn = Math.sin(h[2] / 100), W = h[3] / 20, D = h[4] / 20;
  const H = Math.max(42, Math.min(h[5] + 6, h[6] || h[5]));
  const seed = Math.abs(h[0] * 7 + h[1] * 13);
  const ring = [[-W, -D], [W, -D], [W, D], [-W, D]].flatMap(([u, w]) => [x + u * cs - w * sn, z + u * sn + w * cs]);
  return [seed % 5 < 3 ? 0 : 1, 48, H, 0, 3, 1, 4, ...ring];
}

/* ------------------------------ Small tools ------------------------------ */
const toLinear = (c) => (c < 0.04045 ? c * 0.0773993808 : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4));
/** '#rrggbb' in three.js's linear working space, as vertex colours are. */
export const hex = (h) => [1, 3, 5].map((i) => toLinear(parseInt(h.slice(i, i + 2), 16) / 255));
export const mul = (c, k) => [Math.min(1, c[0] * k), Math.min(1, c[1] * k), Math.min(1, c[2] * k)];
/** A small deterministic random sequence, so the same building always gets the same details. */
export function rand(seed) {
  let s = (Math.abs(Math.floor(seed)) % 2147483646) + 1;
  return () => (s = s * 16807 % 2147483647) / 2147483647;
}
