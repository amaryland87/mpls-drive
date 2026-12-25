// A small mesh kernel for the vehicles (mpls-vehicles.js), in plain arrays: no three.js, so it runs in node too.
//
// A car body starts as one smooth skin (a grid of cross-sections, with one set of smooth normals). Everything on it is
// then cut out of that skin along the exact outline of each feature: windows, wheel arches, lamps, grilles, door gaps.
// Each triangle carries a tag (what it is made of); a cut splits the triangles its outline crosses, so edges stay crisp
// however coarse the skin is, and the shading stays that of the one smooth surface.

const EPS = 1e-4;

class Skin {
  constructor() {
    this.p = []; // x, y, z per vertex
    this.n = []; // normals
    this.w = []; // each vertex's place along the car before its nose, tail or windscreen was bowed: features are laid out on that
    this.t = []; // three vertex indices per triangle
    this.g = []; // tag per triangle
  }

  get vertexCount() { return this.p.length / 3; }

  vertex(x, y, z, nx = 0, ny = 0, nz = 0, w = z) {
    this.p.push(x, y, z);
    this.n.push(nx, ny, nz);
    this.w.push(w);
    return this.p.length / 3 - 1;
  }

  triangle(a, b, c, tag) {
    if (a === b || b === c || a === c) return;
    this.t.push(a, b, c);
    this.g.push(tag);
  }

  /** rows[i][j] are vertex indices; tag may be a function (i, j). */
  gridFaces(rows, tag, flip = false) {
    const f = typeof tag === 'function' ? tag : () => tag;
    for (let i = 0; i + 1 < rows.length; i++) {
      for (let j = 0; j + 1 < rows[i].length; j++) {
        const a = rows[i][j], b = rows[i][j + 1], c = rows[i + 1][j + 1], d = rows[i + 1][j];
        const tg = f(i, j);
        // split along the shorter diagonal
        if (this.dist2(a, c) <= this.dist2(b, d)) {
          if (flip) { this.triangle(a, c, b, tg); this.triangle(a, d, c, tg); } else { this.triangle(a, b, c, tg); this.triangle(a, c, d, tg); }
        } else if (flip) { this.triangle(a, d, b, tg); this.triangle(b, d, c, tg); } else { this.triangle(a, b, d, tg); this.triangle(b, c, d, tg); }
      }
    }
  }

  dist2(a, b) {
    const p = this.p;
    return (p[a * 3] - p[b * 3]) ** 2 + (p[a * 3 + 1] - p[b * 3 + 1]) ** 2 + (p[a * 3 + 2] - p[b * 3 + 2]) ** 2;
  }

  /** Smooth normals over everything built so far. Vertices on the centre plane (x = 0) keep nx = 0: a half body is mirrored there. */
  smooth() {
    const { p, n, t } = this;
    n.fill(0);
    for (let k = 0; k < t.length; k += 3) {
      const a = t[k] * 3, b = t[k + 1] * 3, c = t[k + 2] * 3;
      const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
      const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
      const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
      for (const i of [a, b, c]) { n[i] += x; n[i + 1] += y; n[i + 2] += z; }
    }
    for (let i = 0; i < n.length; i += 3) {
      if (Math.abs(p[i]) < 1e-6) n[i] = 0;
      const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
      n[i] /= l; n[i + 1] /= l; n[i + 2] /= l;
    }
  }

  // The vertex where the field is 0 on the edge a-b, one per edge so that neighbours share it
  _split(a, b, da, db, edges) {
    if (a > b) [a, b, da, db] = [b, a, db, da];
    const key = a * 1048576 + b;
    let v = edges.get(key);
    if (v !== undefined) return v;
    const s = da / (da - db), { p, n } = this;
    const i = a * 3, j = b * 3;
    const mix = (q, o) => q[i + o] + (q[j + o] - q[i + o]) * s;
    let nx = mix(n, 0), ny = mix(n, 1), nz = mix(n, 2);
    const l = Math.hypot(nx, ny, nz) || 1;
    v = this.vertex(mix(p, 0), mix(p, 1), mix(p, 2), nx / l, ny / l, nz / l, this.w[a] + (this.w[b] - this.w[a]) * s);
    edges.set(key, v);
    return v;
  }

  /**
   * Splits the triangles tagged `from` (a tag or a list) along field(x, y, z, nx, ny, nz) = 0 and tags the side where
   * it is negative `to`. list: look at these triangles only.
   */
  cut(from, field, to, list = null) {
    const tags = Array.isArray(from) ? from : [from], one = tags.length === 1 ? tags[0] : null;
    const { p, n, t, g, w } = this;
    const d = new Map();
    const at = (v) => {
      let x = d.get(v);
      if (x === undefined) {
        const i = v * 3;
        x = field(p[i], p[i + 1], p[i + 2], n[i], n[i + 1], n[i + 2], w[v]);
        if (Math.abs(x) < EPS) x = 0;
        d.set(v, x);
      }
      return x;
    };
    const edges = new Map();
    const count = list ? list.length : g.length;
    for (let i = 0; i < count; i++) {
      const k = list ? list[i] : i;
      if (one ? g[k] !== one : !tags.includes(g[k])) continue;
      const v = [t[k * 3], t[k * 3 + 1], t[k * 3 + 2]];
      const e = [at(v[0]), at(v[1]), at(v[2])];
      if (e[0] >= 0 && e[1] >= 0 && e[2] >= 0) continue;
      if (e[0] <= 0 && e[1] <= 0 && e[2] <= 0) { g[k] = to; continue; }
      const old = g[k];
      // walk round the triangle, collecting the inside and the outside polygons
      const inside = [], outside = [];
      for (let i = 0; i < 3; i++) {
        const j = (i + 1) % 3;
        if (e[i] <= 0) inside.push(v[i]);
        if (e[i] >= 0) outside.push(v[i]);
        if ((e[i] < 0 && e[j] > 0) || (e[i] > 0 && e[j] < 0)) {
          const m = this._split(v[i], v[j], e[i], e[j], edges);
          inside.push(m); outside.push(m);
        }
      }
      let first = true;
      for (const [poly, tag] of [[inside, to], [outside, old]]) {
        for (let i = 1; i + 1 < poly.length; i++) {
          if (first) { t[k * 3] = poly[0]; t[k * 3 + 1] = poly[i]; t[k * 3 + 2] = poly[i + 1]; g[k] = tag; first = false; } else this.triangle(poly[0], poly[i], poly[i + 1], tag);
        }
      }
    }
    return this;
  }

  /** A line of half-width w along field = 0 (a door gap, a seam), where limit(x, y, z) < 0. */
  line(from, field, w, to, limit = null) {
    for (const tag of Array.isArray(from) ? from : [from]) {
      this.cut(tag, (...a) => field(...a) - w, '_');
      this.cut('_', (...a) => field(...a) + w, tag);
      if (limit) this.cut('_', (...a) => -limit(...a), tag);
      this.retag('_', to);
    }
    return this;
  }

  /**
   * Cuts out a convex polygon given in the plane of `map(x, y, z, nx, ny, nz) -> [u, v]`, one straight side after the
   * other, so that it comes out exact however thin it is. zone(...) < 0 limits where on the body it applies.
   */
  polygon(from, map, points, to, zone = null) {
    let area = 0;
    for (let i = 0; i < points.length; i++) {
      const [ax, ay] = points[i], [bx, by] = points[(i + 1) % points.length];
      area += ax * by - bx * ay;
    }
    const pts = area > 0 ? points : points.slice().reverse();
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const [u, v] of pts) { u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const { p, n, t, g, w } = this;
    // each vertex's place on the map, once
    const flat = new Map();
    const place = (v) => {
      let q = flat.get(v);
      if (!q) { const o = v * 3; flat.set(v, (q = map(p[o], p[o + 1], p[o + 2], n[o], n[o + 1], n[o + 2], w[v]))); }
      return q;
    };
    const near = (k) => {
      const i = t[k * 3], j = t[k * 3 + 1], l = t[k * 3 + 2];
      if (zone) {
        const z = (v) => zone(p[v * 3], p[v * 3 + 1], p[v * 3 + 2], n[v * 3], n[v * 3 + 1], n[v * 3 + 2], w[v]) < 0;
        if (!z(i) && !z(j) && !z(l)) return false;
      }
      const A = place(i), B = place(j), C = place(l);
      return Math.max(A[0], B[0], C[0]) > u0 && Math.min(A[0], B[0], C[0]) < u1 && Math.max(A[1], B[1], C[1]) > v0 && Math.min(A[1], B[1], C[1]) < v1;
    };
    for (const tag of Array.isArray(from) ? from : [from]) {
      let list = [];
      const count = g.length;
      for (let k = 0; k < count; k++) if (g[k] === tag && near(k)) { g[k] = '_p'; list.push(k); }
      if (!list.length) continue;
      // each cut leaves what is still inside; what falls outside gets its old tag back
      const trim = (field) => {
        const n0 = g.length;
        this.cut('_p', field, tag, list);
        list = list.filter((k) => g[k] === '_p');
        for (let k = n0; k < g.length; k++) if (g[k] === '_p') list.push(k);
      };
      if (zone) trim((x, y, z, a, b, c, s) => -zone(x, y, z, a, b, c, s));
      for (let i = 0; i < pts.length && list.length; i++) {
        const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % pts.length];
        const l = Math.hypot(bx - ax, by - ay);
        if (l < 1e-6) continue;
        const ex = (by - ay) / l, ey = -(bx - ax) / l, c = ax * ex + ay * ey;
        trim((x, y, z, a, b, d, s) => { const q = map(x, y, z, a, b, d, s); return c - (q[0] * ex + q[1] * ey); });
      }
      for (const k of list) g[k] = to;
    }
    return this;
  }

  retag(from, to) {
    const { g } = this;
    for (let k = 0; k < g.length; k++) if (g[k] === from) g[k] = to;
    return this;
  }

  remove(tag) {
    const t = [], g = [];
    for (let k = 0; k < this.g.length; k++) {
      if (this.g[k] === tag) continue;
      t.push(this.t[k * 3], this.t[k * 3 + 1], this.t[k * 3 + 2]);
      g.push(this.g[k]);
    }
    this.t = t; this.g = g;
    return this;
  }

  has(tag) { return this.g.includes(tag); }

  // Edges of a tag's region with no neighbour in it, as [a, b] in the triangles' winding
  border(tag) {
    const seen = new Map();
    const { t, g } = this;
    for (let k = 0; k < g.length; k++) {
      if (g[k] !== tag) continue;
      for (let i = 0; i < 3; i++) {
        const a = t[k * 3 + i], b = t[k * 3 + (i + 1) % 3];
        const back = b * 1048576 + a;
        if (seen.has(back)) seen.delete(back); else seen.set(a * 1048576 + b, [a, b]);
      }
    }
    return [...seen.values()];
  }

  /**
   * Pushes a tag's region in by offset(x, y, z, nx, ny, nz) -> [dx, dy, dz], with walls tagged `wall` round it (none
   * along the centre plane, where the other half carries on). keep: also leave a copy of the region where it was,
   * tagged so (the glass over a lamp).
   */
  recess(tag, offset, wall, keep = null) {
    const rim = this.border(tag);
    const moved = new Map();
    const { p, n } = this;
    const move = (v) => {
      let m = moved.get(v);
      if (m === undefined) {
        const i = v * 3;
        const o = offset(p[i], p[i + 1], p[i + 2], n[i], n[i + 1], n[i + 2]);
        m = this.vertex(Math.abs(p[i]) < 1e-6 ? 0 : p[i] + o[0], p[i + 1] + o[1], p[i + 2] + o[2], n[i], n[i + 1], n[i + 2], this.w[v]);
        moved.set(v, m);
      }
      return m;
    };
    const count = this.g.length;
    for (let k = 0; k < count; k++) {
      if (this.g[k] !== tag) continue;
      const a = this.t[k * 3], b = this.t[k * 3 + 1], c = this.t[k * 3 + 2];
      if (keep) this.triangle(a, b, c, keep);
      this.t[k * 3] = move(a); this.t[k * 3 + 1] = move(b); this.t[k * 3 + 2] = move(c);
    }
    if (wall) for (const [a, b] of rim) this.wall(a, b, move(a), move(b), wall);
    return this;
  }

  // A flat quad from the rim edge a-b to its copy c-d, with a normal of its own
  wall(a, b, c, d, tag) {
    const { p } = this;
    if (Math.abs(p[a * 3]) < 1e-6 && Math.abs(p[b * 3]) < 1e-6) return;
    const q = [a, b, d, c].map((v) => [p[v * 3], p[v * 3 + 1], p[v * 3 + 2]]);
    const u = [0, 1, 2].map((i) => q[1][i] - q[0][i]), w = [0, 1, 2].map((i) => q[3][i] - q[0][i]);
    let nx = u[1] * w[2] - u[2] * w[1], ny = u[2] * w[0] - u[0] * w[2], nz = u[0] * w[1] - u[1] * w[0];
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-10) return;
    nx /= l; ny /= l; nz /= l;
    const v = q.map((c0) => this.vertex(c0[0], c0[1], c0[2], nx, ny, nz));
    this.triangle(v[0], v[1], v[2], tag);
    this.triangle(v[0], v[2], v[3], tag);
  }

  /** A lip along the edge of a hole (a wheel arch): walls from the rim of `tag`'s region where near(x, y, z), offset by [dx, dy, dz]. */
  lip(tags, near, offset, wall) {
    const all = [];
    const list = Array.isArray(tags) ? tags : [tags];
    // the rim of all the tags together
    const seen = new Map();
    for (let k = 0; k < this.g.length; k++) {
      if (!list.includes(this.g[k])) continue;
      for (let i = 0; i < 3; i++) {
        const a = this.t[k * 3 + i], b = this.t[k * 3 + (i + 1) % 3], back = b * 1048576 + a;
        if (seen.has(back)) seen.delete(back); else seen.set(a * 1048576 + b, [a, b]);
      }
    }
    for (const e of seen.values()) all.push(e);
    const { p } = this;
    for (const [a, b] of all) {
      const A = [p[a * 3], p[a * 3 + 1], p[a * 3 + 2]], B = [p[b * 3], p[b * 3 + 1], p[b * 3 + 2]];
      if (!near(...A) || !near(...B)) continue;
      const oa = offset(...A), ob = offset(...B);
      const c = this.vertex(A[0] + oa[0], A[1] + oa[1], A[2] + oa[2]), d = this.vertex(B[0] + ob[0], B[1] + ob[1], B[2] + ob[2]);
      this.wall(b, a, d, c, wall); // seen from inside the hole
    }
    return this;
  }

  /**
   * Drops the vertices the cuts left behind that change nothing you would see: each is slid onto a neighbour when that
   * moves the surface less than `eps` metres and its shading less than `tol` (radians, about). The edges between
   * materials keep their course. same(tag): what a tag ends up made of; tags of one material merge.
   */
  simplify(eps, tol, same = (tag) => tag, passes = 4) {
    const { p, n, t } = this, V = this.vertexCount, T = this.g.length;
    const ids = new Map(), mat = new Int32Array(T);
    for (let k = 0; k < T; k++) { const m = same(this.g[k]); if (!ids.has(m)) ids.set(m, ids.size); mat[k] = m == null || m === false ? -1 : ids.get(m); }
    const faces = Array.from({ length: V }, () => []);
    const dead = new Uint8Array(T);
    for (let k = 0; k < T; k++) for (let i = 0; i < 3; i++) faces[t[k * 3 + i]].push(k);
    const N = [0, 0, 0];
    const normal = (a, b, c) => {
      const ux = p[b * 3] - p[a * 3], uy = p[b * 3 + 1] - p[a * 3 + 1], uz = p[b * 3 + 2] - p[a * 3 + 2];
      const vx = p[c * 3] - p[a * 3], vy = p[c * 3 + 1] - p[a * 3 + 1], vz = p[c * 3 + 2] - p[a * 3 + 2];
      N[0] = uy * vz - uz * vy; N[1] = uz * vx - ux * vz; N[2] = ux * vy - uy * vx;
      return Math.hypot(N[0], N[1], N[2]);
    };
    for (let pass = 0; pass < passes; pass++) {
      let gone = 0;
      for (let u = 0; u < V; u++) {
        const F = faces[u] = faces[u].filter((k) => !dead[k]);
        if (!F.length) continue;
        // its neighbours, and which of them lie along an edge between materials (or the skin's own edge)
        const edge = new Map();
        for (const k of F) {
          const i = t[k * 3] === u ? 0 : t[k * 3 + 1] === u ? 1 : 2, b = t[k * 3 + (i + 1) % 3], c = t[k * 3 + (i + 2) % 3];
          for (const v of [b, c]) { const e = edge.get(v); if (!e) edge.set(v, [1, mat[k], false]); else { e[0]++; if (e[1] !== mat[k]) e[2] = true; } }
        }
        const rim = [];
        for (const [v, e] of edge) if (e[0] !== 2 || e[2]) rim.push(v);
        if (rim.length && rim.length !== 2) continue; // a corner stays
        const ux = p[u * 3], uy = p[u * 3 + 1], uz = p[u * 3 + 2];
        let best = -1, bestCost = Infinity;
        for (const v of rim.length ? rim : edge.keys()) {
          if (rim.length) { // straight on along the edge, or not at all
            const o = rim[0] === v ? rim[1] : rim[0];
            const ax = p[v * 3] - p[o * 3], ay = p[v * 3 + 1] - p[o * 3 + 1], az = p[v * 3 + 2] - p[o * 3 + 2], l = Math.hypot(ax, ay, az) || 1;
            const bx = ux - p[o * 3], by = uy - p[o * 3 + 1], bz = uz - p[o * 3 + 2];
            if (Math.hypot(by * az - bz * ay, bz * ax - bx * az, bx * ay - by * ax) / l > eps * 0.7) continue;
          }
          let cost = 0, ok = true;
          let covers = false;
          for (const k of F) {
            const a = t[k * 3], b = t[k * 3 + 1], c = t[k * 3 + 2];
            if (a === v || b === v || c === v) continue;
            const l0 = normal(a, b, c), x = N[0], y = N[1], z = N[2];
            const A = a === u ? v : a, B = b === u ? v : b, C = c === u ? v : c;
            const l1 = normal(A, B, C);
            const long = Math.max(this.dist2(A, B), this.dist2(B, C), this.dist2(C, A));
            if (l1 < 1e-9 || l1 < long * 0.012) { ok = false; break; }
            if (l0 > 1e-10 && (x * N[0] + y * N[1] + z * N[2]) < l0 * l1 * 0.8) { ok = false; break; }
            // how far the old place is off the new surface, and off its shading where it lies in it
            const d = Math.abs((ux - p[v * 3]) * N[0] + (uy - p[v * 3 + 1]) * N[1] + (uz - p[v * 3 + 2]) * N[2]) / l1;
            if (d > eps) { ok = false; break; }
            cost = Math.max(cost, d);
            const q = [A, B, C].map((_, i, r) => {
              const g = r[(i + 1) % 3] * 3, h = r[(i + 2) % 3] * 3;
              const gx = p[g] - ux, gy = p[g + 1] - uy, gz = p[g + 2] - uz, hx = p[h] - ux, hy = p[h + 1] - uy, hz = p[h + 2] - uz;
              return ((gy * hz - gz * hy) * N[0] + (gz * hx - gx * hz) * N[1] + (gx * hy - gy * hx) * N[2]) / (l1 * l1);
            });
            if (Math.min(...q) > -0.02) {
              covers = true;
              const m = [0, 1, 2].map((o) => n[A * 3 + o] * q[0] + n[B * 3 + o] * q[1] + n[C * 3 + o] * q[2]), l = Math.hypot(...m) || 1;
              if (Math.hypot(m[0] / l - n[u * 3], m[1] / l - n[u * 3 + 1], m[2] / l - n[u * 3 + 2]) > tol) { ok = false; break; }
            }
          }
          if (!ok) continue;
          if (!covers) { const o = v * 3; if (Math.hypot(n[o] - n[u * 3], n[o + 1] - n[u * 3 + 1], n[o + 2] - n[u * 3 + 2]) > tol * 2) continue; }
          cost += Math.sqrt(this.dist2(u, v)) * 0.01;
          if (cost < bestCost) { bestCost = cost; best = v; }
        }
        if (best < 0) continue;
        // no folding: the two may share only the triangles between them
        let shared = 0;
        const mine = new Set(edge.keys()), seen = new Set();
        for (const k of faces[best]) if (!dead[k]) for (let i = 0; i < 3; i++) { const v = t[k * 3 + i]; if (v !== u && v !== best && mine.has(v) && !seen.has(v)) { seen.add(v); shared++; } }
        if (shared !== edge.get(best)[0]) continue;
        for (const k of F) {
          if (t[k * 3] === best || t[k * 3 + 1] === best || t[k * 3 + 2] === best) { dead[k] = 1; continue; }
          for (let i = 0; i < 3; i++) if (t[k * 3 + i] === u) t[k * 3 + i] = best;
          faces[best].push(k);
        }
        faces[u] = [];
        gone++;
      }
      if (gone < V * 0.004) break;
    }
    const nt = [], ng = [];
    for (let k = 0; k < T; k++) if (!dead[k]) { nt.push(t[k * 3], t[k * 3 + 1], t[k * 3 + 2]); ng.push(this.g[k]); }
    this.t = nt; this.g = ng;
    return this;
  }

  /** The point of the skin at (u, v) of `map`, with its normal, or null. */
  sample(map, u, v, tags = null, zone = null) {
    const { p, n, t, g, w: along } = this;
    let best = null, bd = 0.0004;
    for (let k = 0; k < g.length; k++) {
      if (tags && !tags.includes(g[k])) continue;
      const i = t[k * 3] * 3, j = t[k * 3 + 1] * 3, l = t[k * 3 + 2] * 3;
      if (zone && zone(p[i], p[i + 1], p[i + 2], n[i], n[i + 1], n[i + 2], along[i / 3]) > 0) continue;
      const A = map(p[i], p[i + 1], p[i + 2], n[i], n[i + 1], n[i + 2], along[i / 3]);
      if (Math.abs(A[0] - u) > 0.4 || Math.abs(A[1] - v) > 0.4) continue;
      const B = map(p[j], p[j + 1], p[j + 2], n[j], n[j + 1], n[j + 2], along[j / 3]), C = map(p[l], p[l + 1], p[l + 2], n[l], n[l + 1], n[l + 2], along[l / 3]);
      const det = (B[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (B[1] - A[1]);
      if (Math.abs(det) < 1e-10) continue;
      let s = ((u - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (v - A[1])) / det;
      let w = ((B[0] - A[0]) * (v - A[1]) - (u - A[0]) * (B[1] - A[1])) / det;
      const out = Math.max(0, -s, -w, s + w - 1);
      if (out > 0.6 || out * out > bd * 40) continue;
      if (out < 1e-6 || out * out < bd) {
        const f = 1 - s - w;
        best = [0, 1, 2].map((o) => p[i + o] * f + p[j + o] * s + p[l + o] * w)
          .concat([0, 1, 2].map((o) => n[i + o] * f + n[j + o] * s + n[l + o] * w));
        if (out < 1e-6) return best;
        bd = out * out;
      }
    }
    return best;
  }
}

/** Signed distance to a closed polygon [[u, v], ...]: negative inside. */
function polygonField(points) {
  const n = points.length;
  return (u, v) => {
    let d = Infinity, inside = false;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const [ax, ay] = points[i], [bx, by] = points[j];
      const ex = bx - ax, ey = by - ay, wx = u - ax, wy = v - ay;
      const s = Math.max(0, Math.min(1, (wx * ex + wy * ey) / (ex * ex + ey * ey || 1)));
      d = Math.min(d, (wx - ex * s) ** 2 + (wy - ey * s) ** 2);
      if ((ay > v) !== (by > v) && u < ((bx - ax) * (v - ay)) / (by - ay) + ax) inside = !inside;
    }
    return inside ? -Math.sqrt(d) : Math.sqrt(d);
  };
}

/** Distance to an open polyline, signed by the side it is passed on. */
function polylineField(points) {
  return (u, v) => {
    let d = Infinity, sign = 1;
    for (let i = 0; i + 1 < points.length; i++) {
      const [ax, ay] = points[i], [bx, by] = points[i + 1];
      const ex = bx - ax, ey = by - ay, wx = u - ax, wy = v - ay;
      const s = Math.max(0, Math.min(1, (wx * ex + wy * ey) / (ex * ex + ey * ey || 1)));
      const q = (wx - ex * s) ** 2 + (wy - ey * s) ** 2;
      if (q < d) { d = q; sign = ex * wy - ey * wx < 0 ? -1 : 1; }
    }
    return Math.sqrt(d) * sign;
  };
}

/** Rounds a polygon's corners to radius r (or a radius per corner). */
function rounded(points, r = 0.03, steps = 3) {
  const out = [];
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const p = points[i], a = points[(i + n - 1) % n], b = points[(i + 1) % n];
    const la = Math.hypot(a[0] - p[0], a[1] - p[1]), lb = Math.hypot(b[0] - p[0], b[1] - p[1]);
    const q = Math.min(p[2] ?? r, la * 0.48, lb * 0.48);
    if (q < 1e-4) { out.push([p[0], p[1]]); continue; }
    const A = [p[0] + ((a[0] - p[0]) / la) * q, p[1] + ((a[1] - p[1]) / la) * q];
    const B = [p[0] + ((b[0] - p[0]) / lb) * q, p[1] + ((b[1] - p[1]) / lb) * q];
    for (let k = 0; k <= steps; k++) {
      const s = k / steps, t = 1 - s;
      out.push([t * t * A[0] + 2 * s * t * p[0] + s * s * B[0], t * t * A[1] + 2 * s * t * p[1] + s * s * B[1]]);
    }
  }
  return out;
}

/** Monotone cubic (Fritsch-Carlson) curve through [x, y] control points: smooth, never overshoots. */
function curve(points) {
  if (typeof points === 'number') return () => points;
  const pts = points.slice().sort((a, b) => a[0] - b[0]);
  const n = pts.length;
  if (n === 1) return () => pts[0][1];
  const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
  const h = [], d = [];
  for (let i = 0; i < n - 1; i++) { h.push(xs[i + 1] - xs[i]); d.push((ys[i + 1] - ys[i]) / h[i]); }
  const m = [d[0]];
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) m.push(0);
    else { const w1 = 2 * h[i] + h[i - 1], w2 = h[i] + 2 * h[i - 1]; m.push((w1 + w2) / (w1 / d[i - 1] + w2 / d[i])); }
  }
  m.push(d[n - 2]);
  return (x) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (x > xs[i + 1]) i++;
    const t = (x - xs[i]) / h[i], t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h[i] * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h[i] * m[i + 1];
  };
}

export { Skin, polygonField, polylineField, rounded, curve };
