// Turn-by-turn routes over Minneapolis's street graph (data/roads.json, the one the traffic drives on) with the street
// names baked beside it (data/street-names.json, tools/bake_names.mjs). No three.js and no DOM, so node can test it.
//
// The search is A* over directed street pieces rather than corners, so one-way streets, turns' own cost and "no U-turn
// here" come naturally. A route across the city takes a few milliseconds; asking again while driving is cheap.
//
// World frame: metres, x east, z south; heading h faces (sin h, cos h).

// Cruising speed for each kind of street (m/s), for the cost and the time a route should take
const SPEED = {
  motorway: 25, trunk: 20, motorway_link: 14, trunk_link: 14, primary: 15, primary_link: 12, secondary: 14,
  secondary_link: 11, tertiary: 13, tertiary_link: 11, unclassified: 10.5, residential: 9.5, living_street: 5, '': 13
};
const FREEWAY = new Set(['motorway', 'trunk', 'motorway_link', 'trunk_link']);
const CELL = 60;
const cellKey = (i, j) => i * 100003 + j;

/** A small binary heap of [cost, value], cheapest out first */
class Heap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, value) {
    const { k, v } = this;
    let i = k.length;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= key) break;
      k[i] = k[p]; v[i] = v[p];
      i = p;
    }
    k[i] = key; v[i] = value;
  }
  pop() {
    const { k, v } = this, out = v[0], key = k.pop(), value = v.pop(), n = k.length;
    if (n) {
      let i = 0;
      for (;;) {
        let c = i * 2 + 1;
        if (c >= n) break;
        if (c + 1 < n && k[c + 1] < k[c]) c++;
        if (k[c] >= key) break;
        k[i] = k[c]; v[i] = v[c];
        i = c;
      }
      k[i] = key; v[i] = value;
    }
    return out;
  }
}

const wrap = (a) => a - Math.round(a / (Math.PI * 2)) * Math.PI * 2;

export function createNav(graph, streetNames = null) {
  const L = graph.links, N = graph.nodes, count = L.length;
  // The names go by the links' order: a graph baked again without them has none (js/city-config.js still knows corners)
  const named = streetNames && streetNames.n === count ? streetNames : null;
  const kind = L.map((l) => graph.names[l[2]] || '');
  const nameOf = (li) => (named ? named.names[named.link[li]] || '' : '');

  const pts = new Array(count), cum = new Array(count), len = new Float32Array(count);
  const grid = new Map(), out = new Map(); // node -> directed pieces leaving it (link * 2 + 1 when against its drawing)
  const join = stitch();
  for (let li = 0; li < count; li++) {
    const [a, b, , , , dir, inner] = L[li];
    const p = new Float32Array(inner.length + 4);
    p[0] = N[a * 2]; p[1] = N[a * 2 + 1];
    p.set(inner, 2);
    p[p.length - 2] = N[b * 2]; p[p.length - 1] = N[b * 2 + 1];
    const c = new Float32Array(p.length / 2);
    for (let i = 1; i < c.length; i++) {
      c[i] = c[i - 1] + Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]);
      const x0 = Math.min(p[i * 2], p[i * 2 - 2]), x1 = Math.max(p[i * 2], p[i * 2 - 2]);
      const z0 = Math.min(p[i * 2 + 1], p[i * 2 - 1]), z1 = Math.max(p[i * 2 + 1], p[i * 2 - 1]);
      for (let gx = Math.floor(x0 / CELL); gx <= Math.floor(x1 / CELL); gx++) {
        for (let gz = Math.floor(z0 / CELL); gz <= Math.floor(z1 / CELL); gz++) {
          const k = cellKey(gx, gz);
          if (!grid.has(k)) grid.set(k, []);
          grid.get(k).push(li, i);
        }
      }
    }
    pts[li] = p; cum[li] = c; len[li] = c[c.length - 1];
    const from = join[a], to = join[b];
    if (!out.has(from)) out.set(from, []);
    out.get(from).push(li * 2);
    if (!dir) {
      if (!out.has(to)) out.set(to, []);
      out.get(to).push(li * 2 + 1);
    }
  }
  /** Streets cut where they should meet (a bridge's end a few metres short of the street it lands on): each loose end
   *  is taken as the corner nearest it, up to 18 m on, or as the loose end facing it, up to 45 m on */
  function stitch() {
    const n = N.length / 2, to = Int32Array.from({ length: n }, (_, i) => i), ends = new Uint8Array(n), way = new Map(), cells = new Map();
    for (const [a, b, , , , , inner] of L) {
      ends[a] = Math.min(9, ends[a] + 1); ends[b] = Math.min(9, ends[b] + 1);
      const k = inner.length;
      way.set(a, [k ? inner[0] : N[b * 2], k ? inner[1] : N[b * 2 + 1], b]);
      way.set(b, [k ? inner[k - 2] : N[a * 2], k ? inner[k - 1] : N[a * 2 + 1], a]);
    }
    const at = (x, z) => cellKey(Math.floor(x / 45), Math.floor(z / 45));
    const root = (i) => { while (to[i] !== i) i = to[i]; return i; };
    for (let i = 0; i < n; i++) if (ends[i]) { const k = at(N[i * 2], N[i * 2 + 1]); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(i); }
    const facing = (j, x, z) => { // how squarely loose end j points at (x, z)
      const [fx, fz] = way.get(j), ex = N[j * 2] - fx, ez = N[j * 2 + 1] - fz, dx = x - N[j * 2], dz = z - N[j * 2 + 1];
      return (ex * dx + ez * dz) / ((Math.hypot(ex, ez) || 1) * (Math.hypot(dx, dz) || 1));
    };
    for (let i = 0; i < n; i++) {
      if (ends[i] !== 1) continue;
      const x = N[i * 2], z = N[i * 2 + 1], [fx, fz, other] = way.get(i), fl = Math.hypot(x - fx, z - fz) || 1;
      let best = -1, bd = 45;
      for (let gx = -1; gx <= 1; gx++) for (let gz = -1; gz <= 1; gz++) {
        for (const j of cells.get(at(x + gx * 45, z + gz * 45)) || []) {
          if (j === i || j === other || root(j) === root(i)) continue;
          const dx = N[j * 2] - x, dz = N[j * 2 + 1] - z, d = Math.hypot(dx, dz);
          if (d >= bd) continue;
          const ahead = d < 3 ? 1 : (dx * (x - fx) + dz * (z - fz)) / (d * fl);
          if (d < 18 ? ahead < 0.2 : ahead < 0.94 || ends[j] !== 1 || facing(j, x, z) < 0.94) continue;
          bd = d; best = j;
        }
      }
      if (best >= 0) to[root(i)] = root(best);
    }
    for (let i = 0; i < n; i++) to[i] = root(i);
    return to;
  }
  const NONE = [];
  const head = (e) => join[e & 1 ? L[e >> 1][0] : L[e >> 1][1]]; // the corner a directed piece runs to
  const next = (e) => out.get(head(e)) || NONE;

  // The part of the graph you can drive all round and back in: routes only ever start and end there, so a stub cut off
  // by the edge of the map or a bridge that lands on nothing never strands one (Tarjan, without recursion)
  const main = new Uint8Array(count * 2);
  {
    const order = new Int32Array(count * 2).fill(-1), low = new Int32Array(count * 2), on = new Uint8Array(count * 2);
    const stack = [];
    let t = 0, best = [];
    for (let root = 0; root < count * 2; root++) {
      if (order[root] >= 0 || (root & 1 && L[root >> 1][5])) continue;
      const work = [[root, 0]];
      order[root] = low[root] = t++; stack.push(root); on[root] = 1;
      while (work.length) {
        const top = work[work.length - 1], e = top[0], outs = next(e);
        if (top[1] < outs.length) {
          const f = outs[top[1]++];
          if (order[f] < 0) { order[f] = low[f] = t++; stack.push(f); on[f] = 1; work.push([f, 0]); }
          else if (on[f]) low[e] = Math.min(low[e], order[f]);
        } else {
          work.pop();
          if (work.length) { const p = work[work.length - 1][0]; low[p] = Math.min(low[p], low[e]); }
          if (low[e] === order[e]) {
            const group = [];
            let f;
            do { f = stack.pop(); on[f] = 0; group.push(f); } while (f !== e);
            if (group.length > best.length) best = group;
          }
        }
      }
    }
    for (const e of best) main[e] = 1;
  }

  /**
   * The street nearest (x, z): { link, s (metres along it), x, z, d, h (its way there), w, name }, or null.
   * With a heading, a street running that way beats a slightly nearer one that crosses it (and a bridge beats what's
   * under it); routable keeps to the streets a route can use, streets leaves the freeways out.
   */
  function nearest(x, z, { r = 60, heading = null, routable = false, streets = false, prefer = null } = {}) {
    let best = null, bd = Infinity;
    const fx = heading === null ? 0 : Math.sin(heading), fz = heading === null ? 0 : Math.cos(heading);
    for (let gx = Math.floor((x - r) / CELL); gx <= Math.floor((x + r) / CELL); gx++) {
      for (let gz = Math.floor((z - r) / CELL); gz <= Math.floor((z + r) / CELL); gz++) {
        const list = grid.get(cellKey(gx, gz));
        if (!list) continue;
        for (let k = 0; k < list.length; k += 2) {
          const li = list[k], i = list[k + 1], p = pts[li];
          if (routable && !main[li * 2] && !main[li * 2 + 1]) continue;
          if (streets && FREEWAY.has(kind[li])) continue;
          const ax = p[i * 2 - 2], az = p[i * 2 - 1], ex = p[i * 2] - ax, ez = p[i * 2 + 1] - az;
          const q = ex * ex + ez * ez || 1e-9, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / q));
          const px = ax + ex * t, pz = az + ez * t, d = Math.hypot(px - x, pz - z);
          if (d > r) continue;
          let score = d;
          if (heading !== null) {
            const c = (ex * fx + ez * fz) / Math.sqrt(q);
            score += (1 - (L[li][5] ? c : Math.abs(c))) * 14;
          }
          if (prefer && !prefer.test(nameOf(li))) score += 60;
          if (score < bd) {
            bd = score;
            best = { link: li, s: cum[li][i - 1] + Math.sqrt(q) * t, x: px, z: pz, d, h: Math.atan2(ex, ez), w: L[li][3], oneway: !!L[li][5], kind: kind[li] };
          }
        }
      }
    }
    if (best) best.name = nameOf(best.link);
    return best;
  }

  /** Where a car would pull up for (x, z): in the lane on the right of the nearest street, and the way it faces there */
  function stopNear(x, z, r = 220) {
    const n = nearest(x, z, { r, routable: true, streets: true });
    if (!n) return null;
    // On a two-way street, the side the address is on
    let h = n.h;
    if (!n.oneway && (x - n.x) * -Math.cos(h) + (z - n.z) * Math.sin(h) < 0) h += Math.PI;
    const off = laneOffset(n.link);
    return { x: n.x - Math.cos(h) * off, z: n.z + Math.sin(h) * off, heading: wrap(h), name: n.name, link: n.link };
  }
  const laneOffset = (li) => (L[li][5] ? 0 : Math.min(3.4, L[li][3] / 4));

  // Way in and way out of a directed piece, for the turn between two (unit vectors over its first or last 14 m)
  function along(li, s, back) {
    const p = pts[li], c = cum[li];
    s = Math.max(0, Math.min(len[li], s));
    let i = 1;
    while (i < c.length - 1 && c[i] < s) i++;
    const t = (s - c[i - 1]) / (c[i] - c[i - 1] || 1);
    const x = p[i * 2 - 2] + (p[i * 2] - p[i * 2 - 2]) * t, z = p[i * 2 - 1] + (p[i * 2 + 1] - p[i * 2 - 1]) * t;
    return back ? [x, z, i] : [x, z];
  }
  const hin = new Float32Array(count * 2), hout = new Float32Array(count * 2);
  for (let li = 0; li < count; li++) {
    const r = Math.min(14, len[li]), a = along(li, 0), b = along(li, r), c = along(li, len[li] - r), d = along(li, len[li]);
    hout[li * 2] = Math.atan2(b[0] - a[0], b[1] - a[1]);
    hin[li * 2] = Math.atan2(d[0] - c[0], d[1] - c[1]);
    hout[li * 2 + 1] = Math.atan2(c[0] - d[0], c[1] - d[1]);
    hin[li * 2 + 1] = Math.atan2(a[0] - b[0], a[1] - b[1]);
  }
  /** The turn from one directed piece into the next, radians: positive to the right */
  const turnOf = (e, f) => -wrap(hout[f] - hin[e]);
  const cost = (li, freeways, prefer) => (prefer ? len[li] / 13 * (prefer.test(nameOf(li)) ? 1 : 5)
    : len[li] / (SPEED[kind[li]] || 10) * (FREEWAY.has(kind[li]) && !freeways ? 3 : 1));

  const G = new Float64Array(count * 2), from = new Int32Array(count * 2), mark = new Uint32Array(count * 2), shut = new Uint32Array(count * 2);
  let stamp = 0;
  /** The directed pieces to drive from piece a at sa to piece b at sb, or null */
  function search(A, B, { heading = null, freeways = false, prefer = null } = {}) {
    stamp++;
    const heap = new Heap();
    const h = (e) => { const n = head(e); return Math.hypot(N[n * 2] - B.x, N[n * 2 + 1] - B.z) / 25; };
    const ways = (li) => (L[li][5] ? [li * 2] : [li * 2, li * 2 + 1]);
    for (const e of ways(A.link)) {
      const left = e & 1 ? A.s : len[A.link] - A.s;
      // Turning round where you stand costs time, but not so much that you're sent round three blocks
      const against = heading === null ? 0 : Math.cos(wrap(A.h + (e & 1 ? Math.PI : 0) - heading)) < -0.2 ? 14 : 0;
      G[e] = left / SPEED.residential + against; from[e] = -1; mark[e] = stamp;
      heap.push(G[e] + h(e), e);
    }
    // Straight there, on the same piece
    if (A.link === B.link) {
      for (const e of ways(A.link)) {
        const d = e & 1 ? A.s - B.s : B.s - A.s;
        if (d >= 0) return [e];
      }
    }
    const goal = new Map(ways(B.link).map((e) => [e, (e & 1 ? len[B.link] - B.s : B.s) / SPEED.residential]));
    let best = -1, bc = Infinity;
    while (heap.size) {
      const e = heap.pop();
      if (shut[e] === stamp) continue;
      shut[e] = stamp;
      if (G[e] + h(e) >= bc) break;
      for (const f of next(e)) {
        if ((f >> 1) === (e >> 1)) continue;
        const turn = Math.abs(turnOf(e, f));
        const g = G[e] + (turn > 2.6 ? 20 : turn > 0.6 ? 3 + (turnOf(e, f) < 0 ? 2.5 : 0) : 0.4);
        const end = goal.get(f);
        if (end !== undefined && g + end < bc) { bc = g + end; best = f; if (shut[f] !== stamp && (mark[f] !== stamp || g + end < G[f])) from[f] = e; }
        const c = g + cost(f >> 1, freeways, prefer);
        if (shut[f] === stamp || (mark[f] === stamp && G[f] <= c)) continue;
        mark[f] = stamp; G[f] = c;
        if (best !== f) from[f] = e;
        heap.push(c + h(f), f);
      }
    }
    if (best < 0) return null;
    const path = [best];
    for (let e = from[best]; e >= 0 && path.length < 5000; e = from[e]) path.push(e);
    return path.reverse();
  }

  /**
   * The way from one place to another: { pts [x, z, ...], cum, off (how far right of the line to drive), len, time (s,
   * at an easy pace), steps [{ s, turn (radians, right positive), kind, name }] }, or null if there's none.
   * opts: heading (the way you face), freeways (true: no reason to avoid them), prefer (a RegExp of street names to keep
   * to: the circuits').
   */
  function route(a, b, opts = {}) {
    const A = nearest(a.x, a.z, { r: 400, heading: opts.heading ?? null, routable: true, prefer: opts.prefer });
    const B = nearest(b.x, b.z, { r: 400, heading: b.heading ?? null, routable: true, prefer: opts.prefer });
    if (!A || !B) return null;
    const path = search(A, B, opts);
    return path && build(path, A, B);
  }
  function build(path, A, B) {
    const P = [], O = [], steps = [];
    let s = 0, time = 0;
    const add = (x, z, o) => {
      const n = P.length;
      if (n) {
        const d = Math.hypot(x - P[n - 2], z - P[n - 1]);
        if (d < 0.05) return;
        s += d;
      }
      P.push(x, z); O.push(o);
    };
    path.forEach((e, k) => {
      const li = e >> 1, back = e & 1, first = k === 0, last = k === path.length - 1;
      const s0 = first ? A.s : back ? len[li] : 0, s1 = last ? B.s : back ? 0 : len[li], o = laneOffset(li);
      if (!first) {
        const turn = turnOf(path[k - 1], e), before = nameOf(path[k - 1] >> 1), name = nameOf(li);
        // A bend in the road isn't a turn: only where there's another way to go
        const choice = next(path[k - 1]).filter((f) => f >> 1 !== path[k - 1] >> 1).length > 1;
        if (Math.abs(turn) > 0.62 && (choice || (name && before && name !== before))) steps.push({ s, turn, name });
        else if (choice && Math.abs(turn) > 0.3 && name && before && name !== before) steps.push({ s, turn, name });
      }
      const from = along(li, s0, true), to = along(li, s1, true);
      add(from[0], from[1], o);
      const p = pts[li];
      if (back) { for (let i = from[2] - 1; i >= to[2]; i--) add(p[i * 2], p[i * 2 + 1], o); }
      else for (let i = from[2]; i < to[2]; i++) add(p[i * 2], p[i * 2 + 1], o);
      add(to[0], to[1], o);
      time += Math.abs(s1 - s0) / (SPEED[kind[li]] || 10);
    });
    if (P.length === 2) { P.push(P[0], P[1] + 0.01); O.push(O[0]); }
    // Two turns within a street's width (across a divided road's two sides) are one on the sign
    const merged = [];
    for (const st of steps) {
      const last = merged[merged.length - 1];
      if (last && st.s - last.s < 24) { last.turn = wrapTurn(last.turn + st.turn); last.name = st.name || last.name; if (Math.abs(last.turn) < 0.35) merged.pop(); }
      else merged.push({ ...st });
    }
    for (const st of merged) st.kind = turnKind(st.turn);
    const out = new Float32Array(P), c = new Float32Array(O.length);
    for (let i = 1; i < c.length; i++) c[i] = c[i - 1] + Math.hypot(out[i * 2] - out[i * 2 - 2], out[i * 2 + 1] - out[i * 2 - 1]);
    return { pts: out, cum: c, off: Float32Array.from(O), len: c[c.length - 1], time: time + merged.length * 4, steps: merged };
  }
  const wrapTurn = (t) => (Math.abs(t) > Math.PI ? Math.sign(t) * Math.PI : t);

  /** One route through several places in order (a circuit): the legs joined end to end, with where each place is on it */
  function through(places, opts = {}) {
    let all = null;
    // Each place is met going on towards the next, so a divided road's right side is the one used
    places = places.map((p, i) => {
      const a = places[Math.max(0, i - 1)], b = places[Math.min(places.length - 1, i + 1)];
      return { heading: Math.atan2(b.x - a.x, b.z - a.z), ...p };
    });
    const stops = [0];
    for (let i = 1; i < places.length; i++) {
      const prev = all && headingAt(all, all.len);
      const leg = route(places[i - 1], places[i], { ...opts, heading: prev ?? places[0].heading });
      if (!leg) return null;
      if (!all) all = leg;
      else {
        const base = all.len, cat = (a, b) => { const o = new Float32Array(a.length + b.length); o.set(a); o.set(b, a.length); return o; };
        all = { pts: cat(all.pts, leg.pts), cum: cat(all.cum, leg.cum.map((v) => v + base)), off: cat(all.off, leg.off), len: base + leg.len, time: all.time + leg.time,
          steps: [...all.steps, ...leg.steps.map((st) => ({ ...st, s: st.s + base }))] };
      }
      stops.push(all.len);
    }
    if (all) all.stops = stops;
    return all;
  }

  /** Where to write street names in a box: [{ name, x, z, h, rank }], the big streets first, each name again every `gap` metres */
  const RANK = { primary: 4, secondary: 3, tertiary: 2 };
  let spots = null;
  function labels(x0, z0, x1, z1, { rank = 1, gap = 700, most = 60 } = {}) {
    spots ??= L.map((_, li) => {
      const name = nameOf(li), P = pts[li], C = cum[li];
      if (!name || len[li] < 25) return null;
      let i = 1;
      while (i < C.length - 1 && C[i] < len[li] / 2) i++;
      const h = Math.atan2(P[i * 2] - P[i * 2 - 2], P[i * 2 + 1] - P[i * 2 - 1]);
      return { name, x: (P[i * 2] + P[i * 2 - 2]) / 2, z: (P[i * 2 + 1] + P[i * 2 - 1]) / 2, h, rank: RANK[kind[li]] || 1, len: len[li] };
    }).filter(Boolean).sort((a, b) => b.rank - a.rank || b.len - a.len);
    const got = [], by = new Map();
    for (const q of spots) {
      if (q.rank < rank || q.x < x0 || q.x > x1 || q.z < z0 || q.z > z1) continue;
      const same = by.get(q.name);
      if (same?.some((o) => Math.hypot(o.x - q.x, o.z - q.z) < gap)) continue;
      if (same) same.push(q); else by.set(q.name, [q]);
      if (got.push(q) >= most) break;
    }
    return got;
  }

  return { nearest, stopNear, route, through, labels, nameOf, kind: (li) => kind[li], line: (li) => pts[li], routable: (li) => !!(main[li * 2] || main[li * 2 + 1]), count,
    share: main.reduce((a, b) => a + b, 0) / main.length };
}

export function turnKind(t) {
  const a = Math.abs(t), side = t > 0 ? 'right' : 'left';
  return a > 2.6 ? 'uturn' : a > 2.0 ? `sharp-${side}` : a > 0.75 ? side : a > 0.3 ? `slight-${side}` : 'straight';
}

/** The point s metres along a route, `right` metres to the right of it: [x, z, heading] */
export function pointAt(route, s, out = [0, 0, 0], lane = 0) {
  const { pts, cum, off } = route, n = cum.length;
  s = Math.max(0, Math.min(route.len, s));
  let lo = 1, hi = n - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < s) lo = m + 1; else hi = m; }
  const ax = pts[lo * 2 - 2], az = pts[lo * 2 - 1], bx = pts[lo * 2], bz = pts[lo * 2 + 1], d = cum[lo] - cum[lo - 1] || 1e-6;
  const t = (s - cum[lo - 1]) / d, h = Math.atan2(bx - ax, bz - az), o = lane * off[lo];
  out[0] = ax + (bx - ax) * t - Math.cos(h) * o;
  out[1] = az + (bz - az) * t + Math.sin(h) * o;
  out[2] = h;
  return out;
}
export const headingAt = (route, s) => pointAt(route, s)[2];

/** How far along a route (x, z) is, looking near where it last was: { s, d (metres off it) } */
export function progress(route, x, z, last = 0, back = 60, ahead = 260) {
  const { pts, cum } = route;
  let bs = last, bd = Infinity;
  let lo = 0, hi = cum.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < last - back) lo = m + 1; else hi = m; }
  for (let i = Math.max(1, lo); i < cum.length && cum[i - 1] < last + ahead; i++) {
    const ax = pts[i * 2 - 2], az = pts[i * 2 - 1], ex = pts[i * 2] - ax, ez = pts[i * 2 + 1] - az;
    const q = ex * ex + ez * ez || 1e-9, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / q));
    const d = Math.hypot(ax + ex * t - x, az + ez * t - z);
    if (d < bd - 0.01) { bd = d; bs = cum[i - 1] + (cum[i] - cum[i - 1]) * t; }
  }
  return { s: bs, d: bd };
}
