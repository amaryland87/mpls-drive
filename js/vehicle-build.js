// Putting a vehicle together, in plain arrays (no three.js): what is cut into its skin (vehicle-body.js) and added to
// it. The designs themselves are in vehicle-designs.js.
//
// detail 2: the player's own car, with see-through glass, an interior and lamps with depth; 1: traffic near by, windows
// dark; 0: a few hundred triangles for far off, wheels included.
import { Model, shape, hull, cabin, cabinShape, daylight, curve, rounded, lerp, smooth, clamp01 } from './vehicle-body.js';

const CELL = [0.5, 0.21, 0.098];
const PAINTED = ['side', 'top', 'front', 'rear'];

/** One vehicle being built: its skin, its glasshouse and the model they end up in. */
class Build {
  constructor(spec, detail) {
    this.s = spec;
    this.detail = detail;
    this.fine = detail === 2;
    this.m = new Model();
    this.h = hull(spec, spec.cell?.[detail] ?? CELL[detail]);
    this.c = spec.cab ? cabin(spec, (spec.cell?.[detail] ?? CELL[detail]) * (detail === 2 ? 0.85 : 0.8)) : null;
    this.dlo = spec.cab ? daylight(spec) : null;
    // soft occlusion baked into the colours: down by the road and up inside the arches
    this.m.ao = (x, y, z, ny) => lerp(0.62, 1, smooth(0.12, 0.62, y)) * (ny < -0.5 ? 0.6 : 1);
    this.names = { side: 'paint', top: 'paint', front: 'paint', rear: 'paint', cabSide: 'paint', cabTop: 'paint' };
    const { z0, z1 } = spec;
    // The skin laid flat: round the nose or the tail (distance out from the middle, height), along the side (z, y),
    // from above (x, z)
    this.maps = {
      front: (x, y, z, nx, ny, nz, w) => [x + (z1 - w), y],
      rear: (x, y, z, nx, ny, nz, w) => [x + (w - z0), y],
      side: (x, y, z, nx, ny, nz, w) => [w, y],
      top: (x, y, z, nx, ny, nz, w) => [x, w],
    };
    this.zones = {
      front: (x, y, z, nx, ny, nz, w) => z1 - (spec.reachF ?? 1.1) - w,
      rear: (x, y, z, nx, ny, nz, w) => w - z0 - (spec.reachR ?? 1),
      side: (x, y, z, nx) => 0.25 - nx,
      top: (x, y, z, nx, ny) => 0.3 - ny,
    };
  }

  /** Cuts a convex outline into the skin: where: front, rear, side or top; r: corner radius. */
  cut(where, points, tag, r = 0, from = PAINTED) {
    this.h.polygon(from, this.maps[where], r ? rounded(points, r, this.fine ? 3 : 1) : points, tag, this.zones[where]);
    return this;
  }

  /** Points on the skin at the given places of a map, `out` metres off it. */
  on(where, points, out = 0) {
    const res = [];
    for (const [u, v, o = 0] of points) {
      const p = this.h.sample(this.maps[where], u, v, null, this.zones[where]);
      if (p) { const d = out + o; res.push([p[0] + p[3] * d, p[1] + p[4] * d, p[2] + p[5] * d]); }
    }
    return res;
  }

  /** A bar along the skin (a light strip, a chrome line): w across its face, h deep, both half sizes. */
  strip(where, points, w, h, mat, { out = 0, n = 0, up = null, mirror = true } = {}) {
    if (!this.detail) return this;
    let pts = points;
    if (n || this.detail < 2) {
      const N = Math.max(2, this.fine ? n || 8 : Math.min(n || 4, 5));
      pts = [];
      for (let i = 0; i <= N; i++) { const t = (i / N) * (points.length - 1), k = Math.min(points.length - 2, Math.floor(t)); pts.push([0, 1].map((o) => lerp(points[k][o], points[k + 1][o], t - k))); }
    }
    const p = this.on(where, pts, out);
    if (p.length < 2) return this;
    // `up` lies along the face, across the bar
    this.m.tube(p, h, w, mat, { up: up || (where === 'top' ? [1, 0, 0] : [0, 1, 0]), mirror });
    return this;
  }

  /** A lamp: its outline, a housing sunk `depth` behind a clear cover. For less detail just the lit face. */
  lamp(where, points, { r = 0.02, depth = 0.06, inside = 'housing', wall = 'housing', glass = 'clear', flat = 'lens', from = PAINTED } = {}) {
    const tag = '#' + (this._k = (this._k || 0) + 1);
    this.cut(where, points, tag, r, from);
    if (!this.fine || !glass) { this.names[tag] = this.fine ? inside : flat; return this; }
    const back = where === 'front' ? -1 : 1;
    this.h.recess(tag, (x, y, z, nx) => [-nx * depth * 0.6, 0, back * depth], tag + 'w', tag + 'g');
    this.names[tag] = inside; this.names[tag + 'w'] = wall; this.names[tag + 'g'] = glass;
    return this;
  }

  /** An opening with bars across it: rows of [y] or columns of [u], within the outline. */
  grille(points, { r = 0.03, depth = 0.05, bars = 5, dir = 'h', bar = [0.006, 0.008], mat = 'clad', back = 'mesh', where = 'front' } = {}) {
    const tag = '#' + (this._k = (this._k || 0) + 1);
    const lines = [];
    if (this.detail && bars) {
      const vs = points.map((p) => p[1]), us = points.map((p) => p[0]);
      const span = (at, axis) => { // the outline's extent across a row or a column
        const hits = [];
        points.forEach((a, i) => {
          const b = points[(i + 1) % points.length];
          if ((a[axis] > at) !== (b[axis] > at)) hits.push(lerp(a[1 - axis], b[1 - axis], (at - a[axis]) / (b[axis] - a[axis])));
        });
        return hits.length > 1 ? [Math.min(...hits), Math.max(...hits)] : null;
      };
      const [lo, hi] = dir === 'h' ? [Math.min(...vs), Math.max(...vs)] : [Math.min(...us), Math.max(...us)];
      const count = this.fine ? bars : Math.ceil(bars / 2);
      for (let i = 0; i < count; i++) {
        const at = lerp(lo, hi, (i + (dir === 'h' ? 1 : 0.5)) / (count + (dir === 'h' ? 1 : 0)));
        const e = span(at, dir === 'h' ? 1 : 0);
        if (e) lines.push(dir === 'h' ? [[e[0], at], [e[1], at]] : [[at, e[0]], [at, e[1]]]);
      }
      const n = this.fine ? 6 : 2;
      for (const l of lines) this.strip(where, l, bar[0], bar[1], mat, { out: -bar[1] * 1.4, n: dir === 'h' ? n : 3, up: dir === 'h' ? null : [1, 0, 0] });
    }
    this.cut(where, points, tag, r);
    if (this.fine) this.h.recess(tag, () => [0, 0, where === 'front' ? -depth : depth], tag + 'w');
    this.names[tag] = back; this.names[tag + 'w'] = 'dark';
    return this;
  }

  /** A panel gap along a line in a map; polygon: closed. */
  gap(where, points, w = 0.0035, from = PAINTED, far = false) {
    if (!this.fine && !far) return this;
    const width = this.fine ? w : w * 1.7;
    const map = this.maps[where], zone = this.zones[where];
    for (let i = 0; i + 1 < points.length; i++) {
      const [ax, ay] = points[i], [bx, by] = points[i + 1];
      const l = Math.hypot(bx - ax, by - ay) || 1, nx = -(by - ay) / l, ny = (bx - ax) / l;
      const e = 0.0006, q = [[ax, ay], [bx, by]].map(([x, y], k) => [x + ((bx - ax) / l) * (k ? width * e : -width * e), y]);
      this.h.polygon(from, map, [[q[0][0] + nx * width, q[0][1] + ny * width], [q[1][0] + nx * width, q[1][1] + ny * width], [q[1][0] - nx * width, q[1][1] - ny * width], [q[0][0] - nx * width, q[0][1] - ny * width]], 'gap', zone);
    }
    return this;
  }

  /** A door's outline: corners rounded, its top left open at the belt line. */
  door(points, r = 0.08) {
    if (!this.fine) return this.detail ? this.gap('side', points, 0.0035, PAINTED, true) : this;
    const p = rounded(points, r, 4);
    return this.gap('side', p.slice(-5).concat(p.slice(0, -5)));
  }

  handle(z, y, { flush = false, mat = 'paint' } = {}) {
    if (!this.detail) return this;
    const p = this.on('side', [[z, y]])[0];
    if (!p) return this;
    if (!this.fine) { this.m.box([p[0] + 0.014, y, z], [0.014, 0.013, 0.1], flush ? 'gap' : mat, { r: 0, mirror: true }); return this; }
    if (flush) { this.gap('side', [[z - 0.1, y - 0.014], [z + 0.1, y - 0.014], [z + 0.1, y + 0.014], [z - 0.1, y + 0.014], [z - 0.1, y - 0.014]], 0.002); return this; }
    if (this.fine && this.s.cups !== false) this.cut('side', [[z - 0.075, y - 0.028], [z + 0.075, y - 0.028], [z + 0.075, y + 0.022], [z - 0.075, y + 0.022]], 'cup', 0.02);
    this.names.cup = 'gap';
    this.m.box([p[0] + 0.026, y + 0.004, z], [0.011, 0.014, 0.1], mat, { r: 0.009, mirror: true });
    for (const e of [-0.08, 0.08]) this.m.box([p[0] + 0.012, y + 0.002, z + e], [0.014, 0.011, 0.014], mat, { r: 0.004, mirror: true });
    return this;
  }

  /** A door mirror, out from the skin beside the windscreen. */
  mirror(z, { y = null, size = [0.105, 0.068, 0.07], out = 0.12, mat = 'paint', turnLamp = true } = {}) {
    const cs = cabinShape(this.s).cut(z);
    const x = cs.beltX, Y = (y ?? cs.beltY + 0.02);
    const c = [x + out + size[0] * 0.55, Y + size[1] * 0.9, z - 0.03];
    if (!this.detail) return this;
    if (!this.fine) { this.m.box(c, size, mat, { r: 0, taper: [0.9, 0.7], mirror: true }); return this; }
    this.m.box([c[0], c[1] + 0.006, c[2]], size, mat, { r: 0.034, taper: [0.92, 0.8], shift: [0.004, -0.01], rot: [0, -0.16, 0], mirror: true });
    this.m.box([c[0], c[1] - size[1] * 0.9, c[2]], [size[0] * 0.86, 0.014, size[2] * 0.85], 'clad', { r: 0.01, mirror: true });
    this.m.box([(x + c[0] - size[0] * 0.5) / 2, Y + 0.008, z + 0.005], [Math.abs(c[0] - size[0] * 0.5 - x) / 2 + 0.045, 0.02, 0.04], 'seal', { r: 0.012, rot: [0, 0, 0.12], mirror: true });
    this.m.box([c[0], c[1], c[2] - size[2] - 0.001], [size[0] * 0.86, size[1] * 0.78, 0.004], 'reflector', { r: 0.002, rot: [0, -0.16, 0], mirror: true });
    if (turnLamp && this.fine) this.m.box([c[0] + size[0] * 0.55, c[1] - 0.006, c[2] + size[2] * 0.9], [size[0] * 0.4, 0.007, 0.012], 'turnFront', { r: 0.004, rot: [0, 0.35, 0], mirror: true });
    return this;
  }

  /** The glasshouse: side windows split by pillars [z, half width, lean], windscreen, back window, roof glass. */
  windows({ pillars = [], sill = 0.035, frame = 0.034, end = null, front = null, back = null, roof = null, surround = 0.016, paintB = false, wiper = true } = {}) {
    const s = this.s, cs = cabinShape(s), dlo = this.dlo;
    this.names.pane = 'darkGlass';
    this.names.pillar = 'paint';
    const tint = s.cab.tintFrom ?? -Infinity;
    // `end`: the line of the last pillar, [[z, y], [z, y]]: no window behind it
    const last = end ? (z, y) => { const [[a, b], [d, e]] = end; const l = Math.hypot(d - a, e - b); return ((z - a) * (e - b) - (y - b) * (d - a)) / -l; } : () => -1;
    const at = (f) => (x, y, z, nx, ny, nz, w) => f(w, y, x);
    const { head, back: tail } = s.cab;
    const scr = front || { side: 0.05, top: 0.05 };
    const edge = (x, z) => x - (cs.cut(z).rx - 0.012);
    const glaze = (c, win) => {
      c.cut('cabSide', at((z, y) => Math.max(dlo(z, y) + surround, last(z, y))), 'seal');
      c.cut('seal', at((z, y) => Math.max(dlo(z, y) + frame, last(z, y) + 0.02, cs.cut(z).beltY + sill - y)), win);
      for (const [z, w, lean = 0] of pillars) {
        // one side of the pillar, then the other: a pillar thinner than the cells would slip between their corners
        const y0 = cs.cut(z).beltY, d = (a, y) => a - z - (y - y0) * lean;
        c.cut(win, at((a, y) => d(a, y) - w), 'x1');
        c.cut('x1', at((a, y) => -d(a, y) - w), paintB ? 'pillar' : 'seal');
        c.retag('x1', win);
      }
      if (this.fine && tint > -Infinity) c.cut(win, at((z) => z - tint), 'tint');
      // windscreen: within the pillars, from the bonnet up to the header
      c.cut('cabTop', (x, y, z, nx, ny, nz, w) => Math.max(edge(x, w), head - 0.03 - w), 'seal');
      c.cut('seal', (x, y, z, nx, ny, nz, w) => Math.max(edge(x, w) + scr.side, head + scr.top - 0.03 - w, w - cs.z1 + 0.09, head - 0.2 - w), win);
      if (back !== false) {
        const b = back || { side: 0.07, top: 0.05, bottom: 0.08 };
        c.cut('cabTop', (x, y, z, nx, ny, nz, w) => Math.max(edge(x, w) + b.side - 0.03, w - tail, cs.z0 + b.bottom - 0.03 - w), 'seal');
        c.cut('seal', (x, y, z, nx, ny, nz, w) => Math.max(edge(x, w) + b.side, w - tail + b.top, cs.z0 + b.bottom - w), this.fine && tint > -Infinity ? 'tint' : win);
      }
      if (roof) {
        c.cut('cabTop', (x, y, z, nx, ny, nz, w) => Math.max(x - roof.x, w - roof.z1, roof.z0 - w), this.fine ? 'seal' : 'pane');
        if (this.fine) c.cut('seal', (x, y, z, nx, ny, nz, w) => Math.max(x - roof.x + 0.03, w - roof.z1 + 0.05, roof.z0 + 0.04 - w), 'tint');
      }
      return c;
    };
    glaze(this.c, this.fine ? 'glass' : 'pane');
    if (this.fine) {
      // the skin under the glasshouse opens into the cabin; the pillars and the roof get an inside
      const { at: curves } = shape(s);
      this.h.cut('top', (x, y, z, nx, ny, nz, w) => Math.max(x - curves(w).xE + (s.cab.inset ?? 0.03) + 0.03, w - cs.z1 + 0.16, cs.z0 + (s.cab.shelf ?? 0.14) - w), 'open');
      this.h.remove('open');
      // (a coarser copy, inside out)
      const { p, n, t, g } = glaze(cabin(s, 0.17), 'glass'), verts = new Map(), V = [], F = [];
      for (let k = 0; k < g.length; k++) {
        if (g[k] === 'glass' || g[k] === 'tint') continue;
        F.push([0, 2, 1].map((i) => {
          const v = t[k * 3 + i];
          if (!verts.has(v)) { const o = v * 3; verts.set(v, V.length); V.push([Math.max(0, p[o] - n[o] * 0.02), p[o + 1] - n[o + 1] * 0.02, p[o + 2] - n[o + 2] * 0.02, -n[o], -n[o + 1], -n[o + 2]]); }
          return verts.get(v);
        }));
      }
      this.m.add(V, F, 'liner', { mirror: true });
      if (wiper) {
        const w0 = cs.z1;
        for (const [x0, x1] of [[0.62, 0.02], [-0.02, -0.6]]) {
          const pts = [];
          for (let i = 0; i <= 6; i++) { const x = lerp(x0, x1, i / 6), z = lerp(w0 - 0.03, w0 - 0.11, i / 6); pts.push([x, cs.cut(z).ry + (cs.cut(z).ty - cs.cut(z).ry) * (1 - (Math.abs(x) / 0.75) ** 3) + 0.016, cs.bow(x, z) + 0.01]); }
          this.m.tube(pts, 0.006, 0.006, 'rubber', {});
        }
      }
    }
    // a strip along the foot of the side windows
    if (this.detail && s.cab.belt !== false) {
      const a = s.cab.beltFrom ?? cs.z1 - 0.12, b = s.cab.beltTo ?? cs.z0 + 0.36, pts = [];
      const N = this.fine ? 26 : 7;
      for (let i = 0; i <= N; i++) { const z = lerp(a, b, i / N), k = cs.cut(z); pts.push([k.beltX + 0.004, k.beltY + 0.012, cs.bow(k.beltX, z)]); }
      this.m.tube(pts, 0.007, 0.011, s.cab.belt || 'seal', { mirror: true });
    }
    return this;
  }

  /** Wheel arches: the openings, their lips, the wells behind them, and cladding round them. */
  arches({ gap = 0.05, clad = 0, lip = 0.045, square = 0, name = 'paint' } = {}) {
    const { wheel: w, z1, z0 } = this.s;
    const R = w.r + gap;
    this.archR = R;
    for (const a of [w.zf, w.zr]) {
      const f = (x, y, z, nx, ny, nz, s) => {
        const dz = Math.abs(s - a), dy = Math.max(0, y - w.r);
        return (square ? (dz ** square + dy ** square) ** (1 / square) : Math.hypot(dz, dy)) - R;
      };
      if (clad) this.h.cut(PAINTED, (...p) => f(...p) - clad, 'clad');
      this.h.cut([...PAINTED, 'clad'], f, 'arch');
    }
    this.h.remove('arch');
    // the lip, turned a little into the opening, and behind it the well: a dark tunnel from the same edge to a wall
    const near = (x, y, z) => [w.zf, w.zr].some((a) => Math.abs(z - a) < R + 0.02) && z < z1 - 0.1 && z > z0 + 0.1 && x > w.x - 0.15 && y > 0.1;
    const xi = Math.max(0.2, w.x - w.w * 0.75 - 0.08), tags = [...PAINTED, 'clad'];
    if (this.detail) this.h.lip(tags, near, (x) => [xi - x, 0, 0], 'well');
    if (this.fine) {
      this.h.lip(tags, near, (x, y, z) => {
        const a = Math.abs(z - w.zf) < Math.abs(z - w.zr) ? w.zf : w.zr, dy = Math.max(0, y - w.r), dz = z - a, l = Math.hypot(dy, dz) || 1;
        return [-lip, (-dy / l) * 0.01, (-dz / l) * 0.01];
      }, 'lip');
    }
    this.names.lip = clad ? 'clad' : name;
    this.names.well = 'dark';
    if (this.detail) {
      const { at } = shape(this.s);
      for (const a of [w.zf, w.zr]) {
        const y0 = at(a).yB - 0.02, X = xi + 0.004, r = R + 0.03;
        this.m.sheet([-1, 1].map((k) => [[X, y0, a + k * r], [X, w.r + r, a + k * r]]), 'dark', { mirror: true, two: true });
      }
    }
    return this;
  }

  /** Unpainted lower body: below y(z). */
  cladding(y, tags = PAINTED) {
    const f = curve(y);
    this.h.cut(tags, (x, Y, z, nx, ny, nz, w) => Y - f(w), 'clad');
    return this;
  }

  under() {
    const { at } = shape(this.s), s = this.s;
    const zs = this.detail ? [s.z0 + 0.3, s.wheel.zr, s.wheel.zf, s.z1 - 0.34] : [s.z0 + 0.3, s.z1 - 0.34];
    this.m.sheet(zs.map((z) => { const c = at(z); const x = c.xB - (Math.abs(z - s.wheel.zr) < 0.1 || Math.abs(z - s.wheel.zf) < 0.1 ? 0.3 : 0.05); return [[0, c.yB + 0.012, z], [x, c.yB + 0.012, z]]; }), 'dark', { mirror: true, two: true });
    return this;
  }

  /** Seats, dashboard, steering wheel, doors and floor. rows: [z, seats across]; eye: where the driver looks from. */
  interior({ dash = null, floor = null, rows = [[-0.25, 2], [-1.1, 3]], seat = 'seat', x = 0.36, seatY = null, screen = 'wide', trim = 'trim', headrests = true, tub = null } = {}) {
    if (!this.fine) return this;
    const s = this.s, m = this.m, cs = cabinShape(s), { at } = shape(s);
    const y0 = floor ?? at(0).yB + 0.09, zd = dash ?? cs.z1 - 0.52;
    const zBack = tub ?? cs.z0 + (s.cab.shelf ?? 0.14) + 0.02, belt = (z) => cs.cut(z).beltY;
    const inX = (z) => cs.cut(z).beltX - 0.035;
    // floor and door cards, front bulkhead, the shelf or load cover behind
    const zs = Array.from({ length: 7 }, (_, i) => lerp(zBack, cs.z1 - 0.12, i / 6));
    m.sheet(zs.map((z) => [[0, y0, z], [inX(z) - 0.05, y0, z], [inX(z), y0 + 0.08, z], [inX(z) - 0.03, belt(z) - 0.2, z], [inX(z) + 0.012, belt(z) - 0.02, z], [inX(z) + 0.03, belt(z) + 0.012, z]]), trim, { mirror: true, flip: true });
    m.sheet([[[0, y0, zBack], [inX(zBack), y0, zBack]], [[0, belt(zBack), zBack], [inX(zBack), belt(zBack), zBack]]], trim, { mirror: true, flip: true });
    // dashboard: a soft roll over a lower half, a line of trim and a screen
    const yd = belt(zd + 0.1) - 0.03, w = inX(zd) - 0.01;
    const prof = [[cs.z1 - 0.13, yd + 0.02], [zd + 0.22, yd + 0.045], [zd + 0.06, yd + 0.03], [zd, yd - 0.02], [zd + 0.02, yd - 0.09], [zd + 0.08, yd - 0.12], [zd + 0.14, yd - 0.3]];
    m.sheet(prof.map(([z, y]) => [0, 0.35, 0.7, 1].map((f) => [w * f, y, z])), trim, { mirror: true });
    // the cowl: closes the gap from the dash to the foot of the windscreen
    m.sheet([[zd + 0.2, yd + 0.04, w], [cs.z1 - 0.12, cs.cut(cs.z1 - 0.12).ty - 0.02, cs.cut(cs.z1 - 0.12).beltX - 0.03], [cs.z1 - 0.02, cs.cut(cs.z1 - 0.02).ty + 0.004, cs.cut(cs.z1 - 0.02).beltX - 0.03]].map(([z, y, X]) => [0, 0.35, 0.7, 1].map((f) => [X * f, y, z])), 'dark', { mirror: true, two: true });
    m.sheet([[[0, y0, cs.z1 - 0.13], [inX(cs.z1 - 0.13), y0, cs.z1 - 0.13]], [[0, yd + 0.03, cs.z1 - 0.13], [inX(cs.z1 - 0.13), yd + 0.03, cs.z1 - 0.13]]], 'dark', { mirror: true });
    m.box([0, yd - 0.075, zd + 0.03], [w * 0.97, 0.012, 0.02], 'silver', { r: 0.006 });
    m.box([x, yd + 0.045, zd + 0.06], [0.17, 0.035, 0.05], trim, { r: 0.02, taper: [0.8, 0.7] });
    m.box([x, yd + 0.045, zd + 0.006], [0.14, 0.03, 0.006], 'screen', { r: 0.003, rot: [0.2, 0, 0] });
    if (screen === 'wide') m.box([0, yd + 0.05, zd - 0.005], [0.17, 0.068, 0.008], 'screen', { r: 0.005, rot: [0.22, 0, 0] });
    else if (screen) m.box([0, yd - 0.05, zd - 0.01], [0.1, 0.045, 0.008], 'screen', { r: 0.004 });
    // steering wheel
    const hub = [x, yd - 0.03, zd - 0.15], ring = [], tilt = 0.42;
    for (let i = 0; i < 20; i++) { const a = (i / 20) * Math.PI * 2; ring.push([hub[0] + Math.cos(a) * 0.182, hub[1] + Math.sin(a) * 0.182 * Math.cos(tilt), hub[2] + Math.sin(a) * 0.182 * Math.sin(tilt)]); }
    m.tube(ring, 0.014, 0.014, 'rubber', { sides: 6, closed: true, up: [0, -Math.sin(tilt), Math.cos(tilt)] });
    m.box(hub, [0.062, 0.045, 0.022], 'trim', { r: 0.015, rot: [-tilt + 0.05, 0, 0] });
    for (const d of [-1, 1]) m.box([hub[0] + d * 0.11, hub[1], hub[2]], [0.065, 0.014, 0.009], 'silver', { r: 0.005, rot: [-tilt, 0, 0] });
    m.box([hub[0], hub[1] - 0.09, hub[2] - 0.035], [0.018, 0.08, 0.009], 'silver', { r: 0.005, rot: [-tilt, 0, 0] });
    m.tube([hub, [x, yd - 0.09, zd + 0.1]], 0.035, 0.035, 'trim', { sides: 6 });
    // console, then the seats
    const ys = seatY ?? y0 + 0.3;
    if (s.console !== false) m.box([0, y0 + 0.17, zd - 0.42], [0.1, 0.17, 0.45], trim, { r: 0.03 });
    for (const [z, count] of rows) {
      if (count === 3) { // a bench
        const wx = Math.min(inX(z) - 0.09, 0.66);
        m.box([0, ys - 0.08, z + 0.08], [wx, 0.1, 0.25], seat, { r: 0.05 });
        m.box([0, ys + 0.27, z - 0.24], [wx, 0.3, 0.075], seat, { r: 0.05, rot: [-0.32, 0, 0] });
        if (headrests) for (const hx of [0.42, -0.42]) m.box([hx, ys + 0.6, z - 0.36], [0.12, 0.065, 0.045], seat, { r: 0.03, rot: [-0.2, 0, 0] });
        continue;
      }
      for (const sx of count === 1 ? [x] : [x, -x]) {
        m.box([sx, ys - 0.07, z + 0.08], [0.235, 0.09, 0.25], seat, { r: 0.05 });
        m.box([sx, ys + 0.27, z - 0.23], [0.215, 0.32, 0.07], seat, { r: 0.05, rot: [-0.3, 0, 0], taper: [0.84, 0.9] });
        for (const d of [-1, 1]) m.box([sx + d * 0.2, ys + 0.2, z - 0.16], [0.03, 0.24, 0.06], seat, { r: 0.025, rot: [-0.3, 0, 0] });
        if (headrests) m.box([sx, ys + 0.66, z - 0.36], [0.125, 0.085, 0.05], seat, { r: 0.035, rot: [-0.18, 0, 0] });
      }
    }
    this.eye = [x, ys + 0.62, rows[0][0] - 0.12];
    m.box([0, cs.cut(s.cab.head).ty - 0.13, s.cab.head + 0.06], [0.085, 0.023, 0.01], 'dark', { r: 0.006 }); // rear-view mirror
    return this;
  }

  /** A plain bar through points in space. */
  strip3(points, w, h, mat, o = {}) { this.m.tube(points, w, h, mat, { ...o }); return this; }

  /** Exhaust pipes ending at z: a tip with a dark inside. */
  exhaust(x, y, z, r = 0.036, mat = 'chrome', wide = 1) {
    if (!this.detail) return this;
    const from = this.m.solid.position.length;
    this.m.lathe([[r, 0.16], [r, 0], [r - 0.004, -0.004], [r - 0.007, 0], [r - 0.007, 0.1]].reverse(), [x, y, z], 'z', mat, { seg: this.fine ? 16 : 8, mirror: true });
    this.m.cylinder([x, y, z + 0.07], r - 0.005, 0.004, 'z', 'dark', { seg: 12, mirror: true });
    if (wide !== 1) { const p = this.m.solid.position; for (let i = from; i < p.length; i += 3) { const c = Math.sign(p[i]) * x; p[i] = c + (p[i] - c) * wide; } }
    return this;
  }

  /** The height of the roof at (x, z). */
  roofY(x, z) {
    const c = cabinShape(this.s).cut(z), k = this.s.cab.round || 2.6;
    return c.ry + (c.ty - c.ry) * Math.max(0, 1 - Math.min(1, Math.abs(x) / c.rx) ** k) ** (1 / k);
  }

  /** A spoiler carrying the roof's line on over the back window: from z0 to z1, half width x; lamp: the third brake light. */
  spoiler({ z0, z1, x = 0.58, rise = 0, h = 0.012, mat = 'paint', lamp = true }) {
    if (!this.detail) return this;
    const N = this.fine ? 10 : 4, zc = (z0 + z1) / 2, half = (z0 - z1) / 2, pts = [];
    const slope = Math.max(-0.25, Math.min(0.25, (this.roofY(0, z0) - this.roofY(0, z0 + 0.2)) / -0.2)) - rise;
    for (let i = 0; i <= N; i++) { const X = lerp(-x, x, i / N); pts.push([X, this.roofY(X, z0) + h * 0.6 - slope * half, zc + 0.05 * (X / x) ** 2]); }
    this.m.tube(pts, half, h, mat, { up: [0, 1, -slope] });
    if (lamp && this.fine) { const y = this.roofY(0, z0) + h * 0.6 - slope * 2 * half; this.m.box([0, y, z1 + 0.002], [0.17, 0.006, 0.006], 'brake', { r: 0.002 }); }
    return this;
  }

  /** Rails along the edges of the roof. */
  rails({ from = 0.12, to = null, mat = 'seal', x = 0.86, h = 0.045 } = {}) {
    if (!this.detail) return this;
    const cs = cabinShape(this.s), end = to ?? this.s.cab.back + 0.1, pts = [], N = this.fine ? 10 : 4;
    for (let i = 0; i <= N; i++) {
      const t = i / N, z = lerp(from, end, t), c = cs.cut(z), X = c.rx * x;
      const y = c.ry + (c.ty - c.ry) * (1 - x ** (this.s.cab.round || 2.6)) ** (1 / (this.s.cab.round || 2.6));
      pts.push([X, y + h * Math.min(1, Math.sin(t * Math.PI) * 5) - 0.004, z]);
    }
    this.m.tube(pts, 0.013, 0.011, mat, { mirror: true });
    return this;
  }

  /** Number plates: a front and a back one ([y, z off the skin]), and their lamp. */
  plates(front, rear) {
    const { warp } = shape(this.s);
    const hw = 0.152, hh = 0.077;
    for (const [y, sgn, tip] of [[front, 1, this.s.z1], [rear, -1, this.s.z0]]) {
      if (y == null) continue;
      const [py, off = 0.014] = Array.isArray(y) ? y : [y];
      const z = warp(0, py, tip) + sgn * off;
      const lean = 0;
      if (this.fine) this.m.box([0, py, z - sgn * 0.004], [hw + 0.012, hh + 0.012, 0.006], 'seal', { r: 0.003 });
      const X = [-1, 1].map((a) => a * hw * sgn);
      // u, v on the plate's own row of the atlas: 10 + is read as "a plate" (mpls-vehicles.js)
      this.m.sheet([[[X[0], py - hh, z + sgn * 0.004], [X[1], py - hh, z + sgn * 0.004]], [[X[0], py + hh, z + sgn * 0.004 - lean], [X[1], py + hh, z + sgn * 0.004 - lean]]], 'decal', { uv: [10, 0, 11, 1] });
    }
    return this;
  }

  /** A picture from the atlas laid on the skin: box [u0, v0, u1, v1] in the map, uv [u0, v0, u1, v1]. */
  picture(where, [u0, v0, u1, v1], uv, { out = 0.004, mat = 'decal', sides = [1, -1] } = {}) {
    const nx = this.fine ? 8 : 3, ny = this.fine ? 3 : 1;
    for (const side of sides) {
      const rows = [];
      for (let i = 0; i <= ny; i++) {
        const row = [];
        for (let j = 0; j <= nx; j++) {
          // read from the front of the car to the back on its right (-x), the other way on its left
          const p = this.on(where, [[lerp(u0, u1, j / nx), lerp(v0, v1, i / ny)]], out)[0];
          if (!p) return this;
          row.push([p[0] * side, p[1], p[2]]);
        }
        rows.push(side > 0 ? row.reverse() : row);
      }
      this.m.sheet(rows, mat, { uv });
    }
    return this;
  }

  /** A picture on a flat panel: centre, half width and height, facing: 'x' (both sides), 'z', '-z'. */
  board([x, y, z], hw, hh, uv, facing, mat = 'decal') {
    const q = (a, b) => ({ x: [x, y + b, z - a], '-x': [-x, y + b, z + a], z: [x + a, y + b, z], '-z': [x - a, y + b, z] });
    for (const f of facing === 'x' ? ['x', '-x'] : [facing]) this.m.sheet([[q(-hw, -hh)[f], q(hw, -hh)[f]], [q(-hw, hh)[f], q(hw, hh)[f]]], mat, { uv });
    return this;
  }

  /** The open bed of a pickup: a hole in the top of the skin, z0 to z1, and the box in it. */
  bed(z0, z1, x, floor, rail) {
    const { at } = shape(this.s);
    this.h.cut('top', (X, y, z, nx, ny, nz, w) => Math.max(X - x, w - z1, z0 - w), 'open');
    this.h.remove('open');
    const y = (z) => at(z).yT + 0.002;
    this.m.sheet([[[x, y(z0), z0], [x, y(z1), z1]], [[x, floor, z0], [x, floor, z1]]], 'clad', { mirror: true });
    this.m.sheet([[[0, floor, z0], [x, floor, z0]], [[0, floor, z1], [x, floor, z1]]], 'clad', { mirror: true, flip: true });
    for (const [z, flip] of [[z0, true], [z1, false]]) this.m.sheet([[[0, floor, z], [x, floor, z]], [[0, y(z), z], [x, y(z), z]]], 'clad', { mirror: true, flip });
    if (this.fine) {
      for (let k = 0; k < 7; k++) this.m.box([k * 0.115, floor + 0.006, (z0 + z1) / 2], [0.03, 0.008, (z1 - z0) / 2 - 0.02], 'clad', { r: 0.004, mirror: k > 0 });
      const { wheel: w } = this.s; // over the wheels
      this.m.box([x - 0.09, floor + 0.09, w.zr], [0.09, 0.09, w.r + 0.06], 'clad', { r: 0.05, mirror: true });
    }
    if (rail) this.m.tube([[x + 0.035, y(z0) + 0.01, z0 + 0.02], [x + 0.035, y((z0 + z1) / 2) + 0.01, (z0 + z1) / 2], [x + 0.035, y(z1) + 0.01, z1]], 0.045, 0.012, rail, { mirror: true });
    return this;
  }

  /** Everything into the model. */
  done() {
    const [eps, tol] = [[0.02, 0.45], [0.004, this.s.collide[1] > 5 ? 0.05 : 0.12], [0.0007, 0.02]][this.detail]; // (a bus's big flat sides show every kink)
    const same = (tag) => (this.names[tag] === undefined ? tag : this.names[tag]);
    for (const skin of [this.h, this.c]) if (skin) skin.simplify(eps, tol, same);
    this.m.skin(this.h, { ...this.names, clad: 'clad' });
    if (this.c) this.m.skin(this.c, this.names);
    return this;
  }
}

// ---------------------------------------------------------------- wheels

/** One of a row of small square LED projectors behind a lamp's cover. */
function lampCube(b, where, u, v, w, h, depth = 0.04) {
  const p = b.detail ? b.on(where, [[u, v]], 0)[0] : null;
  if (!p) return;
  const f = where === 'front' ? 1 : -1;
  if (!b.fine) { b.m.box([p[0], p[1], p[2] - 0.004 * f], [w, h, 0.01], 'lens', { r: 0, mirror: true }); return; }
  b.m.box([p[0], p[1], p[2] - f * (depth + 0.02)], [w, h, 0.03], 'housing', { r: 0.006, mirror: true });
  b.m.box([p[0], p[1], p[2] - f * depth], [w * 0.8, h * 0.72, 0.016], 'lens', { r: 0.012, mirror: true });
}

/** A projector: a dark barrel with a glass eye, sunk behind the lamp's cover. */
function lampPod(b, where, u, v, r, { mat = 'lens', depth = 0.045, ring = 'reflector' } = {}) {
  const p = b.detail ? b.on(where, [[u, v]], 0)[0] : null;
  if (!p) return;
  const f = where === 'front' ? 1 : -1;
  if (!b.fine) { b.m.cylinder([p[0], p[1], p[2] + f * 0.002], r, 0.006, 'z', mat, { seg: 8, mirror: true }); return; }
  const z = p[2] - f * depth;
  const q = [[r * 1.18, -0.02], [r * 1.18, 0.016], [r * 1.02, 0.02], [r, 0.0]].map(([a, o]) => [a, o * f]);
  b.m.lathe(f > 0 ? q : q.reverse(), [p[0], p[1], z], 'z', ring, { seg: 20, mirror: true });
  const dome = [[r, 0], [r * 0.85, 0.008], [r * 0.5, 0.017], [0.0001, 0.021]].map(([a, o]) => [a, o * f]);
  b.m.lathe(f > 0 ? dome : dome.reverse(), [p[0], p[1], z], 'z', mat, { seg: 20, mirror: true });
}

/** A round lamp: a bezel round a domed glass. */
function lampRound(b, where, u, v, r, { mat = 'lens', depth = 0.01, ring = 'chrome', out = 0 } = {}) {
  const p = b.detail ? b.on(where, [[u, v]], 0)[0] : null;
  if (!p) return;
  const f = where === 'front' ? 1 : -1, seg = b.fine ? 22 : 10, z = p[2] - f * depth + f * out;
  const flip = (q) => (f > 0 ? q : q.reverse());
  if (b.fine) b.m.lathe(flip([[r * 1.16, -0.03], [r * 1.16, 0.008], [r * 1.06, 0.014], [r, 0.0]].map(([a, o]) => [a, o * f])), [p[0], p[1], z], 'z', ring, { seg, mirror: true });
  b.m.lathe(flip([[r, 0], [r * 0.8, 0.009], [r * 0.45, 0.017], [0.0001, 0.02]].map(([a, o]) => [a, o * f])), [p[0], p[1], z], 'z', mat, { seg, mirror: true });
}

// Where things are in the atlas (mpls-vehicles.js draws it): [x, y, w, h] in its 1024 x 512, as uv
const pic = (x, y, w, h) => [x / 1024, 1 - (y + h) / 512, (x + w) / 1024, 1 - y / 512];
const PICTURES = {
  taxiDoor: pic(512, 0, 512, 128), taxiRoof: pic(512, 128, 256, 64), police: pic(768, 128, 256, 64), ambulance: pic(512, 192, 512, 64),
  star: pic(512, 256, 128, 128), checks: pic(640, 256, 384, 32), chevrons: pic(640, 288, 384, 96), bus: pic(512, 384, 512, 64),
  busSide: pic(512, 448, 512, 64)
};

/** A wheel facing out along +x at the origin. style: split, multi, five, mesh, aero, muscle, steel, truck. */
function wheel({ r, w, rim = 0.68, style = 'split', finish = 'alloy' }, detail = 2) {
  const m = new Model();
  if (!detail) { // a black drum with a bright face
    const R0 = r * rim, h = w / 2;
    m.lathe([[r, -h], [r, h], [R0, h]], [0, 0, 0], 'x', 'tyre', { seg: 9 });
    m.lathe([[R0, h], [R0 * 0.5, h * 0.75], [0.0001, h * 0.8]], [0, 0, 0], 'x', finish, { seg: 9 });
    return m;
  }
  const R = r * rim, seg = detail === 2 ? 28 : 12, e = w / 2;
  if (detail === 2) {
    const g = r - 0.007;
    m.lathe([[R, -e * 0.8], [R + 0.012, -e * 0.94], [lerp(R, r, 0.5), -e * 1.03], [r * 0.955, -e * 0.96], [r * 0.985, -e * 0.84]], [0, 0, 0], 'x', 'tyre', { seg });
    m.lathe([[r * 0.985, -e * 0.84], [r, -e * 0.7], [r, -e * 0.32], [g, -e * 0.3], [g, -e * 0.18], [r, -e * 0.16], [r, e * 0.16], [g, e * 0.18], [g, e * 0.3], [r, e * 0.32], [r, e * 0.7], [r * 0.985, e * 0.84]], [0, 0, 0], 'x', 'tread', { seg });
    m.lathe([[r * 0.985, e * 0.84], [r * 0.955, e * 0.96], [lerp(R, r, 0.62), e * 1.03], [lerp(R, r, 0.56), e * 1.015], [lerp(R, r, 0.3), e * 1.02], [R + 0.012, e * 0.96], [R + 0.002, e * 0.86]], [0, 0, 0], 'x', 'tyre', { seg });
  } else m.lathe([[R, -e * 0.8], [r * 0.95, -e], [r, -e * 0.6], [r, e * 0.6], [r * 0.95, e * 0.98], [lerp(R, r, 0.3), e * 1.0], [R, e * 0.86]], [0, 0, 0], 'x', 'tyre', { seg });
  const rimMat = finish;
  // the rim's edge and barrel, seen from outside
  m.lathe([[R + 0.004, e * 0.86], [R + 0.004, e * 0.94], [R - 0.012, e * 0.95], [R - 0.02, e * 0.82]], [0, 0, 0], 'x', rimMat, { seg });
  m.lathe([[R - 0.02, e * 0.82], [R - 0.034, -e * 0.6]], [0, 0, 0], 'x', detail === 2 ? 'gun' : 'dark', { seg });
  const face = e * 0.62; // how far out the hub sits
  const spoke = (a, r0, r1, w0, w1, x0, x1, th, mat, skew = 0) => {
    const p = (q, x, off) => { const c = Math.cos(a + off), s = Math.sin(a + off); return [x, c * q, s * q]; };
    const pts = detail === 2 ? [0, 0.3, 0.7, 1] : [0, 1];
    const P = pts.map((t) => p(lerp(r0, r1, t), lerp(x0, x1, t ** 1.8), skew * t));
    m.tube(P, pts.map((t) => lerp(w0, w1, t)), pts.map((t) => lerp(th, th * 0.7, t)), mat, { up: [1, 0, 0], caps: false });
  };
  const hubR = 0.062;
  const n2 = Math.PI * 2;
  const out = e * 0.86;
  if (style === 'steel' || style === 'truck') {
    const d = style === 'truck' ? -0.25 : 0.15;
    m.lathe([[R - 0.02, e * 0.45], [R * 0.82, e * (d + 0.18)], [R * 0.62, e * d], [R * 0.5, e * (d + 0.12)], [0.09, e * (d + 0.14)], [0.085, e * (d + 0.4)], [0.0001, e * (d + 0.42)]].reverse(), [0, 0, 0], 'x', rimMat, { seg, flip: true });
    const holes = detail === 2 ? (style === 'truck' ? 10 : 8) : 0;
    for (let i = 0; i < holes; i++) { const a = (i / holes) * n2; m.cylinder([e * (d + 0.1), Math.cos(a) * R * 0.72, Math.sin(a) * R * 0.72], R * 0.075, 0.008, 'x', 'dark', { seg: 8 }); }
    if (detail === 2) for (let i = 0; i < 6; i++) { const a = (i / 6) * n2 + 0.3; m.cylinder([e * (d + 0.16), Math.cos(a) * 0.115, Math.sin(a) * 0.115], 0.013, 0.014, 'x', 'steel', { seg: 6 }); }
  } else if (style === 'aero') {
    m.lathe([[0.0001, face], [0.06, face], [R * 0.5, face + 0.006], [R - 0.024, out]].reverse(), [0, 0, 0], 'x', 'gun', { seg, flip: true });
    for (let i = 0; i < 5; i++) for (const d of detail === 2 ? [-0.16, 0, 0.16] : [0]) spoke((i / 5) * n2 + d, 0.05, R - 0.02, 0.02, detail === 2 ? 0.022 : 0.06, face + 0.004, out + 0.004, 0.006, rimMat, 0.22);
  } else {
    const K = { split: [5, 0.21, 0.024, 0.019], five: [5, 0, 0.034, 0.045], multi: [10, 0, 0.018, 0.015], mesh: [10, 0.13, 0.013, 0.011], muscle: [5, 0, 0.036, 0.052] }[style];
    for (let i = 0; i < K[0]; i++) {
      const a = (i / K[0]) * n2;
      if (K[1] && detail === 2) for (const d of [-1, 1]) spoke(a + d * K[1] * 0.45, hubR * 0.6, R - 0.014, K[2], K[3], face, out, 0.013, rimMat, d * K[1] * 0.45);
      else spoke(a, hubR * 0.6, R - 0.014, K[1] ? K[2] * 1.8 : K[2], K[1] ? K[3] * 2 : K[3], face, out, 0.014, rimMat);
    }
    if (detail < 2) m.lathe([[0.0001, -e * 0.1], [R - 0.02, -e * 0.1]].reverse(), [0, 0, 0], 'x', 'dark', { seg, flip: true });
  }
  if (style !== 'truck' && style !== 'steel') {
    m.lathe([[hubR + 0.012, face - 0.014], [hubR + 0.006, face + 0.012], [0.032, face + 0.016], [0.03, face + 0.008], [0.0001, face + 0.008]].reverse(), [0, 0, 0], 'x', rimMat, { seg: detail === 2 ? 18 : 8, flip: true });
    if (detail === 2) {
      m.cylinder([face + 0.008, 0, 0], 0.028, 0.005, 'x', 'seal', { seg: 12 });
      for (let i = 0; i < 5; i++) { const a = ((i + 0.5) / 5) * n2; m.cylinder([face + 0.012, Math.cos(a) * 0.05, Math.sin(a) * 0.05], 0.008, 0.006, 'x', 'gun', { seg: 6 }); }
    }
  }
  if (detail === 2) {
    // brake disc, with its hat
    m.lathe([[R * 0.8, -e * 0.12], [R * 0.8, e * 0.0], [R * 0.44, e * 0.0], [R * 0.42, e * 0.22], [0.02, e * 0.24]].reverse(), [0, 0, 0], 'x', 'disc', { seg: 24, flip: true });
  }
  return m;
}

/** The brake caliper of a wheel, which does not turn with it. */
function caliper({ r, w, rim = 0.68 }, mat = 'caliperGrey') {
  const m = new Model(), R = r * rim;
  for (let i = -1; i <= 1; i++) { const a = 0.35 + i * 0.26; m.box([w * 0.06, Math.sin(a) * R * 0.68, -Math.cos(a) * R * 0.68], [w * 0.13, R * 0.13, R * 0.12], mat, { r: 0.008, rot: [a, 0, 0] }); }
  return m;
}

export { Build, PAINTED, PICTURES, lampCube, lampRound, wheel, caliper, curve, rounded, lerp, smooth, clamp01, shape, cabinShape };
