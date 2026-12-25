// Vehicle bodies in plain arrays (no three.js): the skin of a car lofted from its side- and plan-view curves, the
// glasshouse on it, and the solid parts (lamps, seats, wheels...) that go with it. mpls-vehicles.js designs the
// vehicles with these; the skin's features are cut out by vehicle-mesh.js.
//
// Car space: x to the left, y up from the road, z forward, metres. Bodies are built as a half (x >= 0) and mirrored.
import { Skin, polygonField, curve, rounded } from './vehicle-mesh.js';

const linear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const rgb = (hex) => [linear(((hex >> 16) & 255) / 255), linear(((hex >> 8) & 255) / 255), linear((hex & 255) / 255)];
const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (t) => Math.max(0, Math.min(1, t));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// What the lamps do (the material lights them, mpls-vehicles.js)
const LAMP = { HEAD: 1, DRL: 2, TAIL: 3, BRAKE: 4, TURN: 5, REVERSE: 6, SIGN: 7, SCREEN: 8, AMBER: 9, RED: 10, BLUE: 11, CABIN: 12 };

// Materials: colour, how much of the car's own paint, roughness, metalness, lamp and its strength
const MAT = {
  paint: { c: 0xffffff, paint: 1, r: 0.24, m: 0.3 },
  gap: { c: 0x050506, r: 0.95 },
  seal: { c: 0x08090a, r: 0.2, m: 0.1 }, // piano black: pillars, window surrounds
  rubber: { c: 0x0b0b0c, r: 0.85 },
  clad: { c: 0x1d1e20, r: 0.66 }, // unpainted black plastic
  dark: { c: 0x060607, r: 0.95 },
  mesh: { c: 0x0c0d0e, r: 0.6, m: 0.2 },
  silver: { c: 0x9ea2a6, r: 0.34, m: 0.7 },
  chrome: { c: 0xd9dcdf, r: 0.09, m: 1 },
  steel: { c: 0x7e8287, r: 0.38, m: 0.85 },
  alloy: { c: 0xb4b8bd, r: 0.27, m: 0.85 },
  gun: { c: 0x33363a, r: 0.32, m: 0.8 },
  blackrim: { c: 0x0e0f10, r: 0.28, m: 0.5 },
  tyre: { c: 0x101011, r: 0.88 },
  tread: { c: 0x0b0b0b, r: 0.96 },
  disc: { c: 0x6e7073, r: 0.36, m: 0.9 },
  caliper: { c: 0xa81712, r: 0.4, m: 0.1 },
  caliperGrey: { c: 0x55585b, r: 0.5, m: 0.5 },
  reflector: { c: 0xa9b0b6, r: 0.16, m: 0.95 },
  housing: { c: 0x111315, r: 0.32, m: 0.4 },
  lens: { c: 0x76838c, r: 0.05, m: 0.75, lamp: LAMP.HEAD, k: 1 },
  drl: { c: 0xf2f5f7, r: 0.25, lamp: LAMP.DRL, k: 1 },
  tail: { c: 0x7a0509, r: 0.14, m: 0.05, lamp: LAMP.TAIL, k: 1 },
  tailDark: { c: 0x2c0305, r: 0.12, m: 0.05, lamp: LAMP.TAIL, k: 0.3 },
  brake: { c: 0x5c0407, r: 0.16, lamp: LAMP.BRAKE, k: 1 },
  turn: { c: 0xa85a10, r: 0.18, lamp: LAMP.TURN, k: 1 },
  turnTail: { c: 0x7a0509, r: 0.14, lamp: LAMP.TAIL, k: 1 },
  turnFront: { c: 0xb0703a, r: 0.18, lamp: LAMP.TURN, k: 1 },
  reverse: { c: 0xc9cfd3, r: 0.14, lamp: LAMP.REVERSE, k: 1 },
  screen: { c: 0x0a1016, r: 0.2, lamp: LAMP.SCREEN, k: 1 },
  sign: { c: 0xf4efe0, r: 0.4, lamp: LAMP.SIGN, k: 1 },
  amber: { c: 0xc97a12, r: 0.2, lamp: LAMP.AMBER, k: 1 },
  red: { c: 0x8a0a0c, r: 0.2, lamp: LAMP.RED, k: 1 },
  blue: { c: 0x0c2f8a, r: 0.2, lamp: LAMP.BLUE, k: 1 },
  liner: { c: 0x34363a, r: 0.92 }, // inside of the pillars and the roof
  trim: { c: 0x1a1b1d, r: 0.75 }, // dashboard, doors
  seat: { c: 0x202124, r: 0.7 },
  seatTan: { c: 0x6d4a30, r: 0.6 },
  white: { c: 0xf1f3f4, r: 0.26, m: 0.1 },
  orange: { c: 0xf06a10, r: 0.3, m: 0.1 },
  yellow: { c: 0xffb81c, r: 0.28, m: 0.1 },
  navy: { c: 0x0b2d6b, r: 0.26, m: 0.15 },
  redPaint: { c: 0xb0121a, r: 0.24, m: 0.1 },
  darkGlass: { c: 0x07090b, r: 0.06, m: 0.35 }, // the windows of cars too far off to look into
  bus: { c: 0x26313a, r: 0.05, m: 0.65, lamp: LAMP.CABIN, k: 1 }, // a bus's windows, lit from inside after dark
  salt: { c: 0xd4d7da, r: 0.95 },
  decal: { c: 0xffffff, r: 0.26, m: 0.1 },
  decalLit: { c: 0xffffff, r: 0.4, lamp: LAMP.SIGN, k: 1 },
  // see-through: colour, opacity
  glass: { c: 0x0b1210, a: 0.5, r: 0.03 },
  tint: { c: 0x05070a, a: 0.78, r: 0.03 },
  clear: { c: 0xdfe8ec, a: 0.12, r: 0.03 },
  smoke: { c: 0x240205, a: 0.55, r: 0.04 }, // over the tail lamps
};

class Buffer3 {
  constructor() { this.position = []; this.normal = []; this.color = []; this.surf = []; this.uv = []; this.index = []; }
  get triangles() { return this.index.length / 3; }
}

/** A vehicle being put together: solid and see-through triangles, each vertex with its material. */
class Model {
  constructor() { this.solid = new Buffer3(); this.glass = new Buffer3(); this.ao = null; }

  // vertices: [x, y, z, nx, ny, nz, u, v]; faces: index triples
  add(vertices, faces, name, { mirror = false, shade = 1 } = {}) {
    const mat = typeof name === 'string' ? MAT[name] : name;
    if (!mat) throw new Error('vehicle material ' + name);
    const buf = mat.a !== undefined ? this.glass : this.solid;
    const [r, g, b] = rgb(mat.c);
    for (const side of mirror ? [1, -1] : [1]) {
      const o = buf.position.length / 3;
      for (const v of vertices) {
        buf.position.push(v[0] * side, v[1], v[2]);
        buf.normal.push(v[3] * side, v[4], v[5]);
        const s = shade * (this.ao && mat.a === undefined && !mat.lamp ? this.ao(v[0], v[1], v[2], v[4]) : 1);
        buf.color.push(r * s, g * s, b * s, mat.a ?? mat.paint ?? 0);
        buf.surf.push(mat.r ?? 0.5, mat.m ?? 0, mat.lamp ?? 0, mat.k ?? 0);
        buf.uv.push(v[6] ?? -1, v[7] ?? -1);
      }
      for (const [i, j, k] of faces) { if (side > 0) buf.index.push(o + i, o + j, o + k); else buf.index.push(o + i, o + k, o + j); }
    }
    return this;
  }

  /** Every tag of a skin as the material `names` gives it (null: left out). */
  skin(skin, names, mirror = true) {
    const { p, n, t, g } = skin;
    const byTag = new Map();
    for (let k = 0; k < g.length; k++) {
      const name = names[g[k]] === undefined ? g[k] : names[g[k]];
      if (!name) continue;
      let e = byTag.get(name);
      if (!e) byTag.set(name, (e = { map: new Map(), verts: [], faces: [] }));
      const f = [0, 1, 2].map((i) => {
        const v = t[k * 3 + i];
        let m = e.map.get(v);
        if (m === undefined) {
          const o = v * 3;
          m = e.verts.length;
          e.verts.push([p[o], p[o + 1], p[o + 2], n[o], n[o + 1], n[o + 2]]);
          e.map.set(v, m);
        }
        return m;
      });
      e.faces.push(f);
    }
    for (const [name, e] of byTag) this.add(e.verts, e.faces, name, { mirror });
    return this;
  }

  /** A box of half sizes h round c, its edges bevelled by r; rot: [rx, ry, rz]; taper: the top's x and z scale. */
  box(c, h, name, { r = 0.012, rot = null, taper = null, shift = null, mirror = false, shade = 1 } = {}) {
    const q = Math.min(r, h[0] * 0.9, h[1] * 0.9, h[2] * 0.9);
    const verts = [], faces = [], at = {};
    const place = (x, y, z, nx, ny, nz) => {
      if (taper) { const f = (y / h[1] + 1) / 2; x *= lerp(1, taper[0], f); z *= lerp(1, taper[1], f); }
      if (shift) { const f = (y / h[1] + 1) / 2; x += shift[0] * f; z += shift[1] * f; }
      let a = [x, y, z], n = [nx, ny, nz];
      if (rot) { a = turn(a, rot); n = turn(n, rot); }
      verts.push([a[0] + c[0], a[1] + c[1], a[2] + c[2], n[0], n[1], n[2]]);
      return verts.length - 1;
    };
    // each face's four corners, pulled in by the bevel
    for (let axis = 0; axis < 3; axis++) {
      for (const s of [-1, 1]) {
        const u = (axis + 1) % 3, v = (axis + 2) % 3;
        const ids = [];
        for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          const pos = [0, 0, 0], nor = [0, 0, 0];
          pos[axis] = s * h[axis]; pos[u] = a * (h[u] - q); pos[v] = b * (h[v] - q);
          nor[axis] = s;
          const id = place(pos[0], pos[1], pos[2], nor[0], nor[1], nor[2]);
          ids.push(id);
          const sign = [0, 0, 0]; sign[axis] = s; sign[u] = a; sign[v] = b;
          at[`${axis}:${sign}`] = id;
        }
        if (s > 0) faces.push([ids[0], ids[1], ids[2]], [ids[0], ids[2], ids[3]]);
        else faces.push([ids[0], ids[2], ids[1]], [ids[0], ids[3], ids[2]]);
      }
    }
    if (q > 0.001) {
      const orient = (a, b, d) => {
        const A = verts[a], B = verts[b], D = verts[d];
        const x = (B[1] - A[1]) * (D[2] - A[2]) - (B[2] - A[2]) * (D[1] - A[1]);
        const y = (B[2] - A[2]) * (D[0] - A[0]) - (B[0] - A[0]) * (D[2] - A[2]);
        const z = (B[0] - A[0]) * (D[1] - A[1]) - (B[1] - A[1]) * (D[0] - A[0]);
        const o = x * (A[0] - c[0]) + y * (A[1] - c[1]) + z * (A[2] - c[2]);
        faces.push(o >= 0 ? [a, b, d] : [a, d, b]);
      };
      for (let axis = 0; axis < 3; axis++) { // the twelve edges
        const u = (axis + 1) % 3, v = (axis + 2) % 3;
        for (const a of [-1, 1]) {
          for (const b of [-1, 1]) {
            const s0 = [0, 0, 0], s1 = [0, 0, 0];
            s0[axis] = -1; s1[axis] = 1; s0[u] = s1[u] = a; s0[v] = s1[v] = b;
            const e = [at[`${u}:${s0}`], at[`${u}:${s1}`], at[`${v}:${s1}`], at[`${v}:${s0}`]];
            orient(e[0], e[1], e[2]); orient(e[0], e[2], e[3]);
          }
        }
      }
      for (const a of [-1, 1]) for (const b of [-1, 1]) for (const d of [-1, 1]) orient(at[`0:${[a, b, d]}`], at[`1:${[a, b, d]}`], at[`2:${[a, b, d]}`]);
    }
    return this.add(verts, faces, name, { mirror, shade });
  }

  /** A solid of revolution: profile [[radius, offset along the axis], ...] round `axis` through c; normals smooth but at sharp turns. */
  lathe(profile, c, axis, name, { seg = 24, mirror = false, from = 0, to = 1, flip = false, shade = 1 } = {}) {
    const verts = [], faces = [];
    const n = [];
    for (let i = 0; i + 1 < profile.length; i++) {
      const [r0, a0] = profile[i], [r1, a1] = profile[i + 1];
      const l = Math.hypot(r1 - r0, a1 - a0) || 1;
      n.push([(a1 - a0) / l, -(r1 - r0) / l]);
    }
    const put = (r, a, nr, na, k) => {
      const w = (from + (to - from) * (k / seg)) * Math.PI * 2, cs = Math.cos(w), sn = Math.sin(w);
      const f = flip ? -1 : 1;
      const local = [a, r * cs, r * sn], nor = [na * f, nr * cs * f, nr * sn * f];
      const P = [0, 0, 0], N = [0, 0, 0];
      const shift = { x: 0, y: 1, z: 2 }[axis]; // turned round so that `a` runs along the axis
      for (let i = 0; i < 3; i++) { P[(i + shift) % 3] = local[i]; N[(i + shift) % 3] = nor[i]; }
      verts.push([P[0] + c[0], P[1] + c[1], P[2] + c[2], N[0], N[1], N[2]]);
      return verts.length - 1;
    };
    for (let i = 0; i + 1 < profile.length; i++) {
      const sharp = (j) => j < 0 || j >= n.length || n[i][0] * n[j][0] + n[i][1] * n[j][1] < 0.7;
      const na = sharp(i - 1) ? n[i] : norm2(n[i], n[i - 1]), nb = sharp(i + 1) ? n[i] : norm2(n[i], n[i + 1]);
      const row = [];
      for (let k = 0; k <= seg; k++) {
        row.push([put(profile[i][0], profile[i][1], na[0], na[1], k), put(profile[i + 1][0], profile[i + 1][1], nb[0], nb[1], k)]);
      }
      for (let k = 0; k < seg; k++) {
        const [a, b] = row[k], [d, e] = row[k + 1];
        if (flip) faces.push([a, b, e], [a, e, d]); else faces.push([a, e, b], [a, d, e]);
      }
    }
    return this.add(verts, faces, name, { mirror, shade });
  }

  /** A cylinder from -h to h along the axis, with caps. */
  cylinder(c, r, h, axis, name, o = {}) { return this.lathe([[0.0001, -h], [r, -h], [r, h], [0.0001, h]], c, axis, name, { seg: 12, ...o }); }

  /** A bar with a w x h section (half sizes, or one per point; round, if sides are given) along a polyline; up: the h direction. */
  tube(points, w, h, name, { up = [0, 1, 0], sides = 0, closed = false, caps = true, mirror = false, shade = 1 } = {}) {
    const verts = [], faces = [];
    const N = points.length;
    const rings = [];
    const sect = [];
    if (sides) for (let k = 0; k < sides; k++) { const a = (k / sides) * Math.PI * 2; sect.push([Math.cos(a), Math.sin(a), Math.cos(a), Math.sin(a)]); }
    else for (const [a, b, na, nb] of [[1, -1, 1, 0], [1, 1, 1, 0], [1, 1, 0, 1], [-1, 1, 0, 1], [-1, 1, -1, 0], [-1, -1, -1, 0], [-1, -1, 0, -1], [1, -1, 0, -1]]) sect.push([a, b, na, nb]);
    for (let i = 0; i < N; i++) {
      const a = points[closed ? (i + N - 1) % N : Math.max(0, i - 1)], b = points[closed ? (i + 1) % N : Math.min(N - 1, i + 1)];
      const d = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
      const right = unit(cross(up, d)), u = cross(d, right);
      rings.push(sect.map(([sx, sy, nx, ny]) => {
        const p = points[i], fx = Array.isArray(w) ? w[i] * sx : w * sx, fy = Array.isArray(h) ? h[i] * sy : h * sy;
        verts.push([0, 1, 2].map((k) => p[k] + right[k] * fx + u[k] * fy).concat([0, 1, 2].map((k) => right[k] * nx + u[k] * ny)));
        return verts.length - 1;
      }));
    }
    const M = sect.length;
    for (let i = 0; i < (closed ? N : N - 1); i++) {
      const A = rings[i], B = rings[(i + 1) % N];
      for (let k = 0; k < M; k += sides ? 1 : 2) {
        const l = (k + 1) % M;
        faces.push([A[k], A[l], B[l]], [A[k], B[l], B[k]]);
      }
    }
    if (caps && !closed) {
      for (const [ring, s] of [[0, -1], [N - 1, 1]]) {
        const a = points[Math.max(0, ring - 1)], b = points[Math.min(N - 1, ring + 1)];
        const d = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]).map((q) => q * s);
        const ids = (sides ? rings[ring] : rings[ring].filter((_, k) => k % 2 === 0)).map((id) => { verts.push([...verts[id].slice(0, 3), ...d]); return verts.length - 1; });
        for (let k = 1; k + 1 < ids.length; k++) faces.push(s > 0 ? [ids[0], ids[k], ids[k + 1]] : [ids[0], ids[k + 1], ids[k]]);
      }
    }
    return this.add(verts, faces, name, { mirror, shade });
  }

  /** A flat (or bent, by `at`) panel: rows of points, faces both ways if `two`. uv: [u0, v0, u1, v1] across it. */
  sheet(rows, name, { flip = false, two = false, mirror = false, uv = null, shade = 1 } = {}) {
    const verts = [], faces = [], R = rows.length, C = rows[0].length;
    for (const s of two ? [1, -1] : [1]) {
      const o = verts.length, f = (flip ? -1 : 1) * s;
      for (let i = 0; i < R; i++) {
        for (let j = 0; j < C; j++) {
          const a = rows[Math.max(0, i - 1)][j], b = rows[Math.min(R - 1, i + 1)][j], c = rows[i][Math.max(0, j - 1)], d = rows[i][Math.min(C - 1, j + 1)];
          const n = unit(cross([d[0] - c[0], d[1] - c[1], d[2] - c[2]], [b[0] - a[0], b[1] - a[1], b[2] - a[2]])).map((q) => q * f);
          verts.push([...rows[i][j], ...n, ...(uv ? [lerp(uv[0], uv[2], j / (C - 1)), lerp(uv[1], uv[3], i / (R - 1))] : [])]);
        }
      }
      for (let i = 0; i + 1 < R; i++) {
        for (let j = 0; j + 1 < C; j++) {
          const a = o + i * C + j, b = a + 1, c = a + C, d = c + 1;
          if (f > 0) faces.push([a, b, d], [a, d, c]); else faces.push([a, d, b], [a, c, d]);
        }
      }
    }
    return this.add(verts, faces, name, { mirror, shade });
  }
}

const unit = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm2 = (a, b) => { const x = a[0] + b[0], y = a[1] + b[1], l = Math.hypot(x, y) || 1; return [x / l, y / l]; };
function turn([x, y, z], [rx, ry, rz]) {
  let c = Math.cos(rz), s = Math.sin(rz);
  [x, y] = [x * c - y * s, x * s + y * c];
  c = Math.cos(rx); s = Math.sin(rx);
  [y, z] = [y * c - z * s, y * s + z * c];
  c = Math.cos(ry); s = Math.sin(ry);
  return [x * c + z * s, y, -x * s + z * c];
}

// 1 along the body, falling to 0 at the tip along a superelliptic quarter
function ending(z, tip, length, exponent) {
  const u = tip > 0 ? (z - (tip - length)) / length : (tip + length - z) / length;
  return u <= 0 ? 1 : u >= 1 ? 0 : (1 - u ** exponent) ** (1 / exponent);
}

/**
 * A body's curves as functions of z (memoized on the spec):
 *   at(z) -> { W: half width, yB, xB: sill, yS: where it is widest, yE, xE: top edge, yT: crown }
 */
function shape(s) {
  if (s._shape) return s._shape;
  const f = { W: curve(s.half), B: curve(s.sill), S: curve(s.shoulder), E: curve(s.edge), C: curve(s.crown), T: curve(s.tumble), U: curve(s.tuck) };
  const end = (z, v, k) => {
    const nose = s.nose[k], tail = s.tail[k];
    if (nose && z > 0) v = nose[1] + (v - nose[1]) * ending(z, s.z1, nose[0], nose[2]);
    if (tail && z < 0) v = tail[1] + (v - tail[1]) * ending(z, s.z0, tail[0], tail[2]);
    return v;
  };
  const at = (z) => {
    const W = end(z, f.W(z), 'W'), yB = end(z, f.B(z), 'B'), yE = end(z, f.E(z), 'E');
    const yS = Math.min(Math.max(end(z, f.S(z), 'S'), yB + 0.03), yE - 0.03);
    return { W, yB, yS, yE, yT: yE + Math.max(0, end(z, f.C(z), 'C')), xE: Math.max(W - f.T(z), W * 0.5), xB: W - f.U(z) };
  };
  // The nose and tail: bowed in plan, leaning in side view
  const leanF = curve(s.nose.lean || 0), leanR = curve(s.tail.lean || 0);
  const warp = (x, y, z) => {
    let d = 0;
    const a = s.nose.fade || 0.85, b = s.tail.fade || 0.7;
    if (z > s.z1 - a) { const k = ((z - s.z1 + a) / a) ** 2; d += k * (leanF(y) - (s.nose.bow || 0) * (x / s.half0) ** 2); }
    if (z < s.z0 + b) { const k = ((s.z0 + b - z) / b) ** 2; d += k * ((s.tail.bow || 0) * (x / s.half0) ** 2 - leanR(y)); }
    return z + d;
  };
  s.half0 = f.W(0);
  return (s._shape = { at, warp });
}

// The right half of the section at z, sill to top edge then over to the centre, resampled evenly
function section(s, z, n1, n2) {
  const c = shape(s).at(z);
  const k1 = s.lowRound || 2.8, k2 = s.upRound || 3.2, fine = [];
  const M = 14;
  for (let i = 0; i <= M; i++) { const a = (i / M) * Math.PI / 2; fine.push([c.xB + (c.W - c.xB) * Math.sin(a) ** (2 / k1), c.yS - (c.yS - c.yB) * Math.cos(a) ** (2 / k1)]); }
  for (let i = 1; i <= M; i++) { const a = (i / M) * Math.PI / 2; fine.push([c.xE + (c.W - c.xE) * Math.cos(a) ** (2 / k2), c.yS + (c.yE - c.yS) * Math.sin(a) ** (2 / k2)]); }
  const len = [0];
  for (let i = 1; i < fine.length; i++) len.push(len[i - 1] + Math.hypot(fine[i][0] - fine[i - 1][0], fine[i][1] - fine[i - 1][1]));
  const out = [];
  let j = 0;
  for (let i = 0; i <= n1; i++) {
    const q = (len[len.length - 1] * i) / n1;
    while (j < fine.length - 2 && len[j + 1] < q) j++;
    const t = clamp01((q - len[j]) / (len[j + 1] - len[j] || 1));
    out.push([lerp(fine[j][0], fine[j + 1][0], t), lerp(fine[j][1], fine[j + 1][1], t)]);
  }
  for (let i = 1; i <= n2; i++) { const f = 1 - i / n2; out.push([c.xE * f, c.yE + (c.yT - c.yE) * (1 - f * f)]); }
  return out;
}

/** The half skin of the body: tags side, top, front, rear. q: cell size. */
function hull(s, q) {
  const { warp } = shape(s);
  const n1 = Math.max(4, Math.round(((s.edge0 ?? 0.75) + 0.12) / q)), n2 = Math.max(2, Math.round(0.8 / q));
  const zs = [];
  const span = (e) => Math.max(...['W', 'E', 'C', 'B', 'S'].map((k) => (e[k] ? e[k][0] : 0)));
  const la = span(s.nose), lb = span(s.tail);
  const steps = q < 0.09 ? [0.18, 0.36, 0.52, 0.66, 0.77, 0.86, 0.925, 0.97, 0.993] : q < 0.2 ? [0.3, 0.6, 0.82, 0.94, 0.99] : [0.6, 0.93];
  const mid = Math.max(2, Math.ceil((s.z1 - la - (s.z0 + lb)) / q));
  zs.push(s.z0, ...steps.map((u) => s.z0 + lb * (1 - u)).reverse());
  for (let i = 0; i <= mid; i++) zs.push(lerp(s.z0 + lb, s.z1 - la, i / mid));
  zs.push(...steps.map((u) => s.z1 - la * (1 - u)), s.z1);
  const skin = new Skin();
  const put = (x, y, z, side) => {
    if (s.dent) { const d = s.dent(x, y, z, side); if (d) { if (side) x += d; else y += d; } }
    if (s.press) [x, y, z] = s.press(x, y, z, side);
    return skin.vertex(Math.abs(x) < 1e-7 ? 0 : x, y, warp(x, y, z), 0, 0, 0, z);
  };
  const rows = zs.map((z) => section(s, z, n1, n2).map(([x, y], i) => put(x, y, z, i <= n1)));
  skin.gridFaces(rows, (i, j) => (j < n1 ? 'side' : 'top')); // rows run sill -> centre, stations tail -> nose
  for (const [k, tag, z] of [[zs.length - 1, 'front', s.z1], [0, 'rear', s.z0]]) {
    // the flat of the nose and the tail: a grid across the end section, sharing its rim
    const rim = rows[k], cap = [];
    for (let i = 0; i < n1; i++) {
      const y = skin.p[rim[i] * 3 + 1];
      const x0 = skin.p[rim[i] * 3];
      cap.push(Array.from({ length: n2 + 1 }, (_, j) => (j === 0 ? rim[i] : skin.vertex(x0 * (1 - j / n2), y, warp(x0 * (1 - j / n2), y, z), 0, 0, 0, z))));
    }
    cap.push(rim.slice(n1));
    skin.gridFaces(cap, tag, k !== 0);
  }
  skin.smooth();
  return skin;
}

/** The glasshouse: its curves, its half skin (tags cabSide, cabTop) and its side window outline. */
function cabinShape(s) {
  if (s._cab) return s._cab;
  const c = s.cab, { at } = shape(s);
  const top = curve(c.top), rail = curve(c.rail), railX = curve(c.railX);
  const z1 = c.top[0][0], z0 = c.top[c.top.length - 1][0];
  const cut = (z) => {
    const b = at(z);
    const beltX = b.xE - (c.inset ?? 0.03), beltY = b.yE - 0.006;
    const ry = Math.max(beltY, rail(z)), rx = Math.min(railX(z), beltX);
    return { beltX, beltY: Math.min(beltY, ry), rx, ry, ty: Math.max(top(z), ry + 0.004) };
  };
  const bow = (x, z) => {
    const k = Math.abs(x) / 0.75;
    const f = (c.bowF ?? 0.09) * smooth(c.head - 0.5, z1, z), r = (c.bowR ?? 0.05) * smooth((c.back ?? z0) + 0.4, z0, z);
    return z + f * (1 - k * k) - r * (1 - k * k);
  };
  return (s._cab = { cut, bow, z0, z1, top, rail, railX });
}

function cabin(s, q) {
  const c = s.cab, { cut, bow, z0, z1, top } = cabinShape(s);
  // stations evenly along the roof line
  const fine = [];
  for (let i = 0; i <= 80; i++) { const z = lerp(z1, z0, i / 80); fine.push([z, top(z)]); }
  let L = 0; const len = [0];
  for (let i = 1; i < fine.length; i++) len.push((L += Math.hypot(fine[i][0] - fine[i - 1][0], (fine[i][1] - fine[i - 1][1]))));
  const n = Math.max(6, Math.round(L / q)), zs = [];
  for (let i = 0, j = 0; i <= n; i++) { const d = (L * i) / n; while (j < 79 && len[j + 1] < d) j++; zs.push(lerp(fine[j][0], fine[j + 1][0], clamp01((d - len[j]) / (len[j + 1] - len[j])))); }
  const n1 = Math.max(2, Math.round(0.45 / q)), n2 = Math.max(4, Math.round(0.8 / q));
  const skin = new Skin();
  const k = c.round || 2.6, bulge = c.bulge ?? 0.018;
  const rows = zs.reverse().map((z) => {
    const b = cut(z), row = [];
    for (let i = 0; i <= n1; i++) {
      const t = i / n1;
      row.push(skin.vertex(lerp(b.beltX, b.rx, t) + bulge * 4 * t * (1 - t) * smooth(0, 0.2, b.ry - b.beltY), lerp(b.beltY, b.ry, t), z));
    }
    for (let i = 1; i <= n2; i++) {
      const a = (i / n2) ** 1.25 * Math.PI / 2; // finer round the edge of the roof
      const x = i === n2 ? 0 : b.rx * Math.cos(a) ** (2 / k);
      row.push(skin.vertex(x, b.ry + (b.ty - b.ry) * Math.sin(a) ** (2 / k), z));
    }
    return row;
  });
  for (const row of rows) for (const v of row) skin.p[v * 3 + 2] = bow(skin.p[v * 3], skin.p[v * 3 + 2]);
  skin.gridFaces(rows, (i, j) => (j < n1 ? 'cabSide' : 'cabTop'));
  skin.smooth();
  return skin;
}

/** Signed distance to the side window opening between the belt line and the roof rail, in side view (z, y). */
function daylight(s) {
  const { cut, z0, z1 } = cabinShape(s);
  const lo = [], hi = [];
  for (let i = 0; i <= 28; i++) { const z = lerp(z0, z1, i / 28), c = cut(z); lo.push([z, c.beltY]); hi.push([z, c.ry]); }
  return polygonField([...lo, ...hi.reverse()]);
}

export { Model, MAT, LAMP, shape, section, hull, cabin, cabinShape, daylight, rgb, lerp, clamp01, smooth, unit, cross, curve, rounded };
