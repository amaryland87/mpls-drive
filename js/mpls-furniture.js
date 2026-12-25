// What stands along Minneapolis's streets, close to (mpls-geo.js furnitureGeo): the city's yellow hydrants, benches,
// litter bins, bus stops and shelters, bike-share docks, mailboxes, utility poles, bike racks and the light rail's
// platform canopies. Each at (x, z) turned by ang, +u towards the street and w along it. In the worker, no three.js.
import { L, boxAt, drum, rod } from './mpls-buildings.js';
import { hex, mul } from './mpls-walls.js';
import { groundH } from './mpls-geo.js';

const C = {
  hydrant: hex('#d9a91c'), cap: hex('#8f9498'), iron: hex('#26292c'), wood: hex('#b48a5e'), bin: hex('#33373a'), white: hex('#f4f4f0'), blue: hex('#1d4f91'), yellow: hex('#f2c230'),
  steel: hex('#8b9095'), roof: hex('#2f3438'), green: hex('#6cae3e'), usps: hex('#234f86'), pole: hex('#7b634b'), conc: hex('#c9c5bc'), grey: hex('#6d7277'), glow: hex('#fff6de'),
};
const M = L.metal;

export function furniture(D, kind, x, z, ang) {
  const { G } = D, cs = Math.cos(ang), sn = Math.sin(ang), y0 = groundH(x, z) + 0.09;
  G.y0 = D.y0 = y0;
  G.foot = 0;
  const X = (u, w) => x + u * cs - w * sn, Z = (u, w) => z + u * sn + w * cs, at = (u, y, w) => [X(u, w), y, Z(u, w)];
  const box = (u, w, su, sw, ya, yb, col, lay = M) => boxAt(G, X(u, w), Z(u, w), cs, sn, su, sw, ya, yb, lay, lay, col);
  const cyl = (u, w, ya, yb, ra, rb, col, n = 8, lay = M, lid = true) => drum(G, X(u, w), Z(u, w), ya, yb, ra, rb, n, lay, col, lid);
  const bar = (a, b, r, col) => rod(G, at(...a), at(...b), r, M, col);
  const clear = (a, b, ya, yb) => D.clear.quad(at(a[0], ya, a[1]), at(b[0], ya, b[1]), at(b[0], yb, b[1]), at(a[0], yb, a[1]));
  switch (kind) {
    case 0:   // a hydrant: flange, barrel, domed bonnet with its nut, two hose nozzles and the pumper, and a snow flag
      cyl(0, 0, 0, 0.06, 0.17, 0.15, C.hydrant, 8, M, false);
      cyl(0, 0, 0.06, 0.56, 0.115, 0.105, C.hydrant, 8, M, false);
      cyl(0, 0, 0.56, 0.61, 0.15, 0.13, C.hydrant, 8, M, false);
      cyl(0, 0, 0.61, 0.77, 0.13, 0.04, C.cap, 8);
      for (const w of [-0.17, 0.17]) box(0, w, 0.11, 0.1, 0.4, 0.51, C.cap);
      box(0.17, 0, 0.12, 0.15, 0.34, 0.49, C.cap);
      bar([-0.12, 0.56, 0], [-0.12, 1.75, 0], 0.012, C.white);
      box(-0.12, 0.09, 0.01, 0.18, 1.55, 1.75, C.hydrant);
      break;
    case 1:   // a bench: slats on cast-iron ends
      for (const u of [0.1, -0.04, -0.18]) box(u, 0, 0.11, 1.8, 0.43, 0.47, C.wood, L.planks);
      for (const [y, u] of [[0.58, -0.29], [0.74, -0.33]]) box(u, 0, 0.035, 1.8, y, y + 0.12, C.wood, L.planks);
      for (const w of [-0.8, 0.8]) {
        bar([0.15, 0, w], [0.12, 0.43, w], 0.025, C.iron);
        bar([-0.28, 0, w], [-0.34, 0.88, w], 0.025, C.iron);
        bar([0.17, 0.43, w], [-0.3, 0.43, w], 0.022, C.iron);
        bar([0.17, 0.65, w], [-0.31, 0.65, w], 0.02, C.iron);
        bar([0.17, 0.43, w], [0.17, 0.65, w], 0.02, C.iron);
      }
      break;
    case 2:   // a litter bin: a slatted steel drum under a domed lid
      cyl(0, 0, 0.05, 0.85, 0.24, 0.29, C.bin, 12, L.corrugated, false);
      cyl(0, 0, 0.85, 0.9, 0.32, 0.32, C.iron, 12);
      cyl(0, 0, 1.0, 1.12, 0.3, 0.1, C.iron, 12);
      for (const [u, w] of [[0.24, 0], [-0.24, 0], [0, 0.24], [0, -0.24]]) bar([u, 0.88, w], [u, 1.02, w], 0.02, C.iron);
      break;
    case 3:   // a bus stop: a square post, the blade with its white bus on blue, and the route panel under it
      box(0, 0, 0.055, 0.055, 0, 2.95, C.steel);
      for (const [ya, yb, st] of [[2.3, 2.9, 'busstop'], [1.95, 2.27, 'routes']]) sign(D, at, 0, 0.05, 0.5, ya, yb, st);
      break;
    case 4: shelter(D, { box, bar, clear, at, cyl }); break;
    case 5:   // a bike-share dock: the kiosk with its screen and panel, a plate, and a dock (some with a bike) every 0.8 m
      box(0, -3.6, 0.32, 0.5, 0, 1.95, C.grey);
      box(0.02, -3.6, 0.36, 0.42, 1.0, 1.55, C.green);
      box(0, -3.6, 0.5, 0.7, 1.95, 2.02, C.iron);
      box(0, 0.6, 0.5, 7.2, 0, 0.05, C.steel);
      for (let w = -2.6, k = 0; w <= 3.8; w += 0.8, k++) {
        box(0.05, w, 0.18, 0.16, 0.05, 0.75, C.green);
        box(0.05, w, 0.2, 0.18, 0.75, 0.8, C.iron);
        if ((k * 7 + Math.abs(Math.round(x))) % 5 < 2) bike(G, X, Z, w, bar, C.green);
      }
      break;
    case 6: { // a mailbox: four legs, the blue body with a rounded top, the pull-down door
      for (const [u, w] of [[-0.2, -0.2], [0.2, -0.2], [0.2, 0.2], [-0.2, 0.2]]) box(u, w, 0.05, 0.05, 0, 0.2, C.usps);
      box(0, 0, 0.5, 0.52, 0.2, 0.98, C.usps);
      const n = 6, r = 0.26;
      for (let k = 0; k < n; k++) {
        const a0 = k / n * Math.PI, a1 = (k + 1) / n * Math.PI, p = (a) => [Math.cos(a) * 0.25, 0.98 + Math.sin(a) * r];
        const [ua, ya] = p(a0), [ub, yb] = p(a1);
        G.quad(at(ua, ya, 0.26), at(ua, ya, -0.26), at(ub, yb, -0.26), at(ub, yb, 0.26), [0, 0], [0.5, 0], [0.5, 0.1], [0, 0.1], M, C.usps);
        for (const w of [0.26, -0.26]) G.tri(at(0, 0.98, w), at(ua, ya, w), at(ub, yb, w), [0, 0], [0.1, 0], [0.1, 0.1], M, C.usps);
      }
      box(0.245, 0, 0.03, 0.4, 0.92, 1.08, mul(C.usps, 1.5));
      box(0.26, 0, 0.012, 0.3, 0.5, 0.72, C.white);
      break;
    }
    case 7:   // a wooden utility pole: crossarm on braces, insulators, a transformer on some, and a ground wire
      cyl(0, 0, -0.4, 11.2, 0.17, 0.11, C.pole, 6, L.planks, false);
      for (const y of Math.abs(Math.round(x + z * 5)) % 3 ? [10.1] : [10.1, 9.2]) {
        box(0.14, 0, 0.09, 2.5, y, y + 0.12, C.pole, L.planks);
        for (const w of [-1.1, -0.55, 0.55, 1.1]) cyl(0.14, w, y + 0.12, y + 0.3, 0.05, 0.02, C.steel, 3, M, false);
        for (const s of [-1, 1]) bar([0.14, y - 0.45, 0.08 * s], [0.14, y, 0.7 * s], 0.02, C.steel);
      }
      if (Math.abs(Math.round(x * 3 + z)) % 3 === 0) { cyl(0.4, 0, 7.6, 8.5, 0.24, 0.22, C.steel, 8); }
      break;
    case 8:   // a bike rack: three galvanised hoops, a bike locked to one
      for (const w of [-0.8, 0, 0.8]) {
        const p = (a) => [0, 0.55 + Math.sin(a) * 0.3, w + Math.cos(a) * 0.3];
        bar([0, 0, w - 0.3], [0, 0.55, w - 0.3], 0.025, C.steel);
        bar([0, 0, w + 0.3], [0, 0.55, w + 0.3], 0.025, C.steel);
        for (let k = 0; k < 5; k++) bar(p(k / 5 * Math.PI), p((k + 1) / 5 * Math.PI), 0.025, C.steel);
      }
      if (Math.abs(Math.round(x + z)) % 2) bike(G, X, Z, -0.7, bar, [C.usps, C.hydrant, C.iron, hex('#8c2f28')][Math.abs(Math.round(x)) % 4], 0.1);
      break;
    case 9: platform(D, { box, bar, clear, at, cyl }); break;
  }
}
/** A two-sided plate on a post, standing out along the street: read by what comes up and down it. */
function sign(D, at, u0, w0, W, ya, yb, style, lit = 0.15) {
  const up = (p) => [p[0], p[1] + D.y0, p[2]], cell = { text: '', style, w: W, h: +(yb - ya).toFixed(2) };
  // (turned square to the street, u running across it)
  const Q = (u, y, w) => up(at(u, y, w));
  D.signs.quad(Q(u0 + W, ya, 0.02), Q(u0, ya, 0.02), Q(u0, yb, 0.02), Q(u0 + W, yb, 0.02), cell, lit);
  D.signs.quad(Q(u0, ya, -0.02), Q(u0 + W, ya, -0.02), Q(u0 + W, yb, -0.02), Q(u0, yb, -0.02), cell, lit);
}
/** A bus shelter: a dark frame glazed on three sides, a barrel roof with its lit fascia, a bench and a map case. */
function shelter(D, { box, bar, clear, at }) {
  const { G } = D, H = 2.35;
  for (const [u, w] of [[-0.75, -1.8], [-0.75, -0.6], [-0.75, 0.6], [-0.75, 1.8], [0.5, -1.8], [0.5, 1.8]]) box(u, w, 0.07, 0.07, 0, H, C.roof);
  for (const y of [0.18, H - 0.06]) {
    box(-0.75, 0, 0.05, 3.6, y, y + 0.05, C.roof);
    for (const w of [-1.8, 1.8]) box(-0.35, w, 0.8, 0.05, y, y + 0.05, C.roof);
  }
  for (const w of [-1.8, -0.6, 0.6]) clear([-0.75, w + 0.05], [-0.75, w + 1.15], 0.23, H - 0.06);
  for (const w of [-1.8, 1.8]) clear([-0.7, w], [0.05, w], 0.23, H - 0.06);
  // the roof: a shallow barrel, its ends filled
  const n = 6, p = (k) => { const a = Math.PI * (0.14 + 0.72 * k / n); return [-0.12 - Math.cos(a) * 1.05, H - 0.32 + Math.sin(a) * 0.72]; };
  for (let k = 0; k < n; k++) {
    const [ua, ya] = p(k), [ub, yb] = p(k + 1);
    G.quad(at(ua, ya, 2.0), at(ub, yb, 2.0), at(ub, yb, -2.0), at(ua, ya, -2.0), [0, 0], [0.4, 0], [0.4, 4], [0, 4], M, C.roof);
    for (const w of [2.0, -2.0]) G.tri(at(-0.12, H - 0.03, w), at(ua, ya, w), at(ub, yb, w), [0, 0], [0.2, 0], [0.2, 0.2], M, C.roof);
  }
  box(-0.12, 0, 1.75, 4.02, H - 0.03, H + 0.06, C.roof);
  box(0.76, 0, 0.03, 4.0, H - 0.05, H + 0.12, C.blue);
  box(-0.5, -0.1, 0.32, 2.3, 0.44, 0.49, C.wood, L.planks);
  for (const w of [-1.1, 0.9]) box(-0.5, w, 0.28, 0.05, 0, 0.44, C.roof);
  box(-0.7, 1.2, 0.04, 0.9, 0.85, 1.9, C.roof);
  const up = (q) => [q[0], q[1] + D.y0, q[2]];
  D.signs.quad(up(at(-0.67, 0.9, 1.6)), up(at(-0.67, 0.9, 0.8)), up(at(-0.67, 1.85, 0.8)), up(at(-0.67, 1.85, 1.6)), { text: '', style: 'map', w: 0.8, h: 0.95 }, 0.5);
}
/** A light-rail platform's canopy, 30 m along the track (u): paired posts branching to a winged roof, screens and seats. */
function platform(D, { box, bar, clear, at }) {
  const { G } = D;
  box(0, 0, 30, 3.0, 0, 0.3, C.conc, L.concrete);
  for (const s of [-1, 1]) box(0, s * 1.4, 30, 0.25, 0.3, 0.315, C.yellow);
  for (let u = -12; u <= 12; u += 6) {
    drum(G, ...(([x, , z]) => [x, z])(at(u, 0, 0)), 0.3, 2.9, 0.12, 0.09, 8, M, C.grey);
    for (const s of [-1, 1]) bar([u, 2.6, 0], [u, 3.42, s * 1.45], 0.05, C.grey);
    bar([u, 2.85, 0], [u - 1.6, 3.3, 0], 0.04, C.grey);
    bar([u, 2.85, 0], [u + 1.6, 3.3, 0], 0.04, C.grey);
  }
  // the roof: two wings falling to a gutter over the posts
  for (const s of [-1, 1]) for (const [y, col] of [[0.09, C.roof], [0, C.white]]) {
    const a = at(-15.5, 3.32 + y, 0), b = at(15.5, 3.32 + y, 0), c = at(15.5, 3.62 + y, s * 1.75), d = at(-15.5, 3.62 + y, s * 1.75);
    if (s > 0) G.quad(d, c, b, a, [0, 0], [15, 0], [15, 1], [0, 1], M, col); else G.quad(a, b, c, d, [0, 0], [15, 0], [15, 1], [0, 1], M, col);
  }
  for (const s of [-1, 1]) box(0, s * 1.76, 31, 0.05, 3.58, 3.76, C.steel);
  for (const u of [-9, 3]) {                                 // windscreens with a bench each side
    for (const e of [0, 3]) box(u + e, 0, 0.06, 0.06, 0.3, 2.4, C.grey);
    clear([u, 0], [u + 3, 0], 0.5, 2.35);
    box(u + 1.5, 0.4, 2.2, 0.36, 0.74, 0.79, C.steel);
    for (const e of [0.6, 2.4]) box(u + e, 0.4, 0.06, 0.3, 0.3, 0.74, C.grey);
  }
  for (const u of [-6, 6]) D.signs.floor(...at(u, 3.3, 0.7), 1, 0, 0.35, { text: '', style: 'lamp', w: 0.5, h: 0.5 });
}
/** A parked bicycle, its wheels across the rack. */
function bike(G, X, Z, w, bar, col, lean = 0) {
  const wheel = (u) => { for (let k = 0; k < 8; k++) { const a = k / 4 * Math.PI, b = (k + 1) / 4 * Math.PI; bar([u + Math.cos(a) * 0.33, 0.35 + Math.sin(a) * 0.33, w], [u + Math.cos(b) * 0.33, 0.35 + Math.sin(b) * 0.33, w], 0.018, C.iron); } };
  const s = -0.55 + lean;
  wheel(s - 0.5);
  wheel(s + 0.52);
  for (const [a, b] of [[[-0.5, 0.35], [-0.2, 0.72]], [[-0.2, 0.72], [0.32, 0.8]], [[0.32, 0.8], [-0.05, 0.33]], [[-0.05, 0.33], [-0.5, 0.35]], [[-0.05, 0.33], [-0.24, 0.92]], [[0.52, 0.35], [0.3, 0.98]]]) bar([s + a[0], a[1], w], [s + b[0], b[1], w], 0.02, col);
  bar([s + 0.3, 0.98, w - 0.24], [s + 0.3, 0.98, w + 0.24], 0.015, C.iron);
  bar([s - 0.36, 0.93, w], [s - 0.12, 0.94, w], 0.045, C.iron);
}
