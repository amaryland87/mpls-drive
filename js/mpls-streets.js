// The street graph (data/roads.json) as the shapes the streets are drawn and driven with: how each street's kerbs round
// the corner into the next one's, which stretches of kerb would stand in another street, what's in a roadway, and how high
// the kerb lifts you. No three.js and no ground heights: mpls-geo.js draws from it in the worker, and the page asks it how
// high the walk is.
//
// A leg is a street's end at a corner: its direction away from the corner (ux, uz), and its half width. "Next" is the
// leg after it by angle (x towards z), which lies on its (-uz, ux) side.
const CELL = 32;
export const KERB = 0.13;                   // the kerb's top over the roadway
const FREEWAY = new Set([8, 9, 13, 14]);    // roads.json names: trunk and motorway, and their links
const MAIN = new Set([11, 12]);             // secondary, primary: sidewalks to the kerb
export const isFreeway = (ni) => FREEWAY.has(ni);

let legsAt = new Map(), segCells = new Map(), cornerCells = new Map(), signalled = new Set();
export let corners = [];                    // [{ x, z, legs, bends: [{ line, i, j, walk }] }], one per junction
const cellKey = (i, j) => i * 100000 + j;
const put = (map, minX, maxX, minZ, maxZ, v) => {
  for (let i = Math.floor(minX / CELL); i <= Math.floor(maxX / CELL); i++) for (let j = Math.floor(minZ / CELL); j <= Math.floor(maxZ / CELL); j++) {
    const k = cellKey(i, j), l = map.get(k);
    if (l) l.push(v); else map.set(k, [v]);
  }
};
const key10 = (x, z) => Math.round(x * 10) + ',' + Math.round(z * 10);

export function setStreets(graph) {
  legsAt = new Map(); segCells = new Map(); cornerCells = new Map(); corners = [];
  signalled = new Set((graph.signals || []).map((n) => key10(graph.nodes[n * 2], graph.nodes[n * 2 + 1])));
  const at = new Map();
  graph.links.forEach(([a, b, ni, w, lanes, dir, inner], id) => {
    const pts = [[graph.nodes[a * 2], graph.nodes[a * 2 + 1]]];
    for (let k = 0; k < inner.length; k += 2) pts.push([inner[k], inner[k + 1]]);
    pts.push([graph.nodes[b * 2], graph.nodes[b * 2 + 1]]);
    const hw = w / 2;
    let len = 0;
    for (let k = 0; k + 1 < pts.length; k++) {
      const [ax, az] = pts[k], [bx, bz] = pts[k + 1], L = Math.hypot(bx - ax, bz - az);
      len += L;
      if (L < 1e-6) continue;
      const m = hw + 6;
      put(segCells, Math.min(ax, bx) - m, Math.max(ax, bx) + m, Math.min(az, bz) - m, Math.max(az, bz) + m, { ax, az, dx: bx - ax, dz: bz - az, L2: L * L, hw, ni, id });
    }
    for (const [n, P] of [[a, pts], [b, [...pts].reverse()]]) {
      // its direction over the first few metres, so a jog right at the corner doesn't throw the kerbs out
      let k = 1, d = Math.hypot(P[1][0] - P[0][0], P[1][1] - P[0][1]);
      while (d < 4 && k + 1 < P.length) { k++; d = Math.hypot(P[k][0] - P[0][0], P[k][1] - P[0][1]); }
      if (d < 0.1) continue;
      const leg = { ux: (P[k][0] - P[0][0]) / d, uz: (P[k][1] - P[0][1]) / d, hw, ni, id, len, lanes, dir, start: n === a && P === pts, cut: [0, 0] };
      if (!at.has(n)) at.set(n, []);
      at.get(n).push(leg);
    }
  });
  for (const [n, legs] of at) {
    const x = graph.nodes[n * 2], z = graph.nodes[n * 2 + 1];
    for (const l of legs) l.a = Math.atan2(l.uz, l.ux);
    legs.sort((p, q) => p.a - q.a);
    legsAt.set(key10(x, z), legs);
    if (legs.length >= 2) corners.push(corner(x, z, legs));
  }
}

/** One junction: the kerb line from each leg's edge round to the next one's, and how far back each leg's own starts. */
function corner(x, z, legs) {
  const C = { x, z, legs, bends: [], signal: signalled.has(key10(x, z)), r: 0 };
  legs.forEach((p, i) => {
    const j = (i + 1) % legs.length, q = legs[j];
    let gap = q.a - p.a;
    if (gap <= 0) gap += Math.PI * 2;
    // p's edge on q's side, and q's on p's: a point s (or t) metres out along each
    const nx = -p.uz, nz = p.ux, mx = q.uz, mz = -q.ux;
    const P = (s) => [x + nx * p.hw + p.ux * s, z + nz * p.hw + p.uz * s], Q = (t) => [x + mx * q.hw + q.ux * t, z + mz * q.hw + q.uz * t];
    const line = [];
    let sp = 0, sq = 0, arc = null;
    if (gap < 2.95) {
      const den = p.ux * q.uz - p.uz * q.ux;
      const ex = Q(0)[0] - P(0)[0], ez = Q(0)[1] - P(0)[1];
      const s = (ex * q.uz - ez * q.ux) / den, t = (ex * p.uz - ez * p.ux) / den;
      // Kerbs turn on about 5 m where houses are, 7.5 m on a main street; less where the block's too short for it
      const want = MAIN.has(p.ni) || MAIN.has(q.ni) ? 7.5 : 5.2, room = Math.min(p.len * 0.45 - s, q.len * 0.45 - t, 30);
      const T = Math.max(0, Math.min(want / Math.tan(gap / 2), room)), R = T * Math.tan(gap / 2);
      sp = Math.max(0, Math.min(s + T, p.len * 0.48)); sq = Math.max(0, Math.min(t + T, q.len * 0.48));
      const A = P(sp), B = Q(sq);
      line.push(A);
      if (R > 0.8 && s + T === sp && t + T === sq) {
        const cx = A[0] + nx * R, cz = A[1] + nz * R, a0 = Math.atan2(-nz, -nx);
        let da = Math.atan2(-mz, -mx) - a0;
        while (da > Math.PI) da -= Math.PI * 2;
        while (da < -Math.PI) da += Math.PI * 2;
        const m = Math.max(2, Math.ceil(Math.abs(da) * R / 1.6));
        for (let k = 1; k < m; k++) line.push([cx + Math.cos(a0 + da * k / m) * R, cz + Math.sin(a0 + da * k / m) * R]);
        arc = { cx, cz, R, kx: P(s)[0], kz: P(s)[1], A, B };
      }
      line.push(B);
    } else {
      // Straight on, or round the outside of a bend
      line.push(P(0));
      if (gap > 3.4) for (let k = 1, m = Math.max(2, Math.ceil((gap - Math.PI) * Math.max(p.hw, q.hw) / 1.6)); k < m; k++) {
        const a = p.a + Math.PI / 2 + (gap - Math.PI) * k / m, r = p.hw + (q.hw - p.hw) * k / m;
        line.push([x + Math.cos(a) * r, z + Math.sin(a) * r]);
      }
      line.push(Q(0));
    }
    p.cut[1] = sp; q.cut[0] = sq;
    const kerbed = !FREEWAY.has(p.ni) && !FREEWAY.has(q.ni), main = MAIN.has(p.ni) || MAIN.has(q.ni);
    // (nothing round it where the two streets only merge, or at a joint in one straight street with nothing to turn)
    C.bends.push({ line, arc, kerbed: kerbed && gap > 0.45, main, turn: gap < 2.95 || gap > 3.4 || Math.abs(p.hw - q.hw) > 0.05 });
    C.r = Math.max(C.r, ...line.map((v) => Math.hypot(v[0] - x, v[1] - z)));
    if (arc && kerbed) put(cornerCells, Math.min(x, arc.cx, arc.A[0], arc.B[0]), Math.max(x, arc.cx, arc.A[0], arc.B[0]), Math.min(z, arc.cz, arc.A[1], arc.B[1]), Math.max(z, arc.cz, arc.A[1], arc.B[1]), { ...arc, main });
  });
  return C;
}

/** The leg of the street that starts (or ends) at (x, z) running off towards (tx, tz): { cut: [its -n side's, its +n side's], id }. */
export function legAt(x, z, tx, tz) {
  let best = null, bc = 0.9;
  const L = Math.hypot(tx - x, tz - z) || 1;
  for (const l of legsAt.get(key10(x, z)) || []) {
    const c = ((tx - x) * l.ux + (tz - z) * l.uz) / L;
    if (c > bc) { bc = c; best = l; }
  }
  return best && { ...best, alone: legsAt.get(key10(x, z)).length < 2 };
}

const NONE = [];
/** The street (x, z) is deepest in, no more than `out` metres past its kerb, but not the one with this id: { hw, px, pz, r, ni } or null. */
export function roadOf(x, z, out = 0, notId = -1, bridges = true) {
  let best = null, bd = out;
  for (const s of segCells.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL))) || NONE) {
    if (s.id === notId || (!bridges && s.ni === 0)) continue;
    const t = Math.max(0, Math.min(1, ((x - s.ax) * s.dx + (z - s.az) * s.dz) / s.L2));
    const px = s.ax + s.dx * t, pz = s.az + s.dz * t, r = Math.hypot(x - px, z - pz);
    if (r - s.hw < bd) { bd = r - s.hw; best = { hw: s.hw, px, pz, r, ni: s.ni }; }
  }
  return best;
}

const lift = (d, main) => { const w = main ? 3.0 : 3.9; return d < 0 ? 0 : d <= w ? KERB : Math.max(0, KERB * (1 - (d - w) / 1.4)); };
/** How far the kerb, the boulevard and the sidewalk lift (x, z) over the roadway's height: 0 in a street and past the walk. */
export function kerbLift(x, z) {
  const k = cellKey(Math.floor(x / CELL), Math.floor(z / CELL));
  const list = segCells.get(k);
  if (!list) return 0;
  let d = Infinity, main = false;
  for (const s of list) {
    const t = Math.max(0, Math.min(1, ((x - s.ax) * s.dx + (z - s.az) * s.dz) / s.L2));
    const e = Math.hypot(x - s.ax - s.dx * t, z - s.az - s.dz * t) - s.hw;
    if (e < 0) return 0;
    if (e < d && !FREEWAY.has(s.ni)) { d = e; main = MAIN.has(s.ni); }
  }
  if (d > 6) return 0;
  // In the turn of a corner the kerb is the arc's, not the two streets' own edges
  for (const c of cornerCells.get(k) || NONE) {
    const inside = (ax, az, bx, bz) => (bx - ax) * (z - az) - (bz - az) * (x - ax);
    const w = Math.sign(inside(c.kx, c.kz, ...c.A)) || 1;
    if (inside(c.cx, c.cz, ...c.A) * w > 0 || inside(c.cx, c.cz, ...c.B) * w < 0 || Math.hypot(x - c.kx, z - c.kz) > Math.hypot(c.cx - c.kx, c.cz - c.kz)) continue;
    return lift(c.R - Math.hypot(x - c.cx, z - c.cz), c.main);
  }
  return lift(d, main);
}
