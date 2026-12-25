// Which street each piece of the street graph (data/roads.json) is on, for the turn-by-turn directions (js/mpls-nav.js).
// The graph carries no names, so they come from the baked city: the addresses snapped onto their streets
// (city/search.json st) and the street-name signs at the corners (city/t/*.json s), and then run on along the street
// from the pieces that have one to those that don't.
//
//   node tools/bake_names.mjs        (after bake_roads.mjs: the names go by the links' order)
//
// Writes data/street-names.json: { n: links in roads.json, names: ['', ...], link: [name index per link, ...] }
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const R = read('data/roads.json');
// Where the signs and addresses nearby have it wrong: [x, z, name] of a point on the piece
const FIXES = [[-745, -1760, 'Washington Avenue South'], [2038, -205, 'West River Parkway'], [2480, 60, 'West River Parkway'], [2540, 200, 'West River Parkway']];
const FREEWAY = new Set(['motorway', 'trunk', 'motorway_link', 'trunk_link']);
const node = (i) => [R.nodes[i * 2], R.nodes[i * 2 + 1]];

const lines = R.links.map(([a, b, , , , , inner]) => {
  const p = [node(a)];
  for (let i = 0; i < inner.length; i += 2) p.push([inner[i], inner[i + 1]]);
  p.push(node(b));
  return p;
});
const kind = R.links.map((l) => R.names[l[2]]);

// 40 m cells -> [link, segment]
const cells = new Map();
const C = 40;
lines.forEach((p, li) => {
  for (let i = 1; i < p.length; i++) {
    const [ax, az] = p[i - 1], [bx, bz] = p[i];
    for (let x = Math.floor((Math.min(ax, bx) - 14) / C); x <= Math.floor((Math.max(ax, bx) + 14) / C); x++) {
      for (let z = Math.floor((Math.min(az, bz) - 14) / C); z <= Math.floor((Math.max(az, bz) + 14) / C); z++) {
        const k = x * 100000 + z;
        if (!cells.has(k)) cells.set(k, []);
        cells.get(k).push([li, i]);
      }
    }
  }
});

// The same street is written several ways ('S 7th St', 'South 7th Street', '7th Street South'): one key for all, and
// the most used spelling on the sign
const WORDS = { avenue: 'ave', street: 'st', boulevard: 'blvd', parkway: 'pkwy', drive: 'dr', road: 'rd', lane: 'ln', place: 'pl', terrace: 'ter', south: 's', north: 'n', east: 'e', west: 'w', northeast: 'ne', southeast: 'se' };
const keyOf = (n) => n.split(';')[0].toLowerCase().replace(/[.']/g, '').split(/\s+/).map((w) => WORDS[w] || w).sort().join(' ');
const spell = new Map(); // key -> Map(spelling -> votes)
const votes = lines.map(() => new Map());
const vote = (li, name, w) => {
  const k = keyOf(name);
  votes[li].set(k, (votes[li].get(k) || 0) + w);
  if (!spell.has(k)) spell.set(k, new Map());
  spell.get(k).set(name, (spell.get(k).get(name) || 0) + w);
};
/** Every link passing within r of (x, z), running within `cos` of the way (dx, dz): [link, distance] */
function near(x, z, r, dx, dz, cos) {
  const best = new Map();
  for (const [li, i] of cells.get(Math.floor(x / C) * 100000 + Math.floor(z / C)) || []) {
    const [ax, az] = lines[li][i - 1], [bx, bz] = lines[li][i];
    const ex = bx - ax, ez = bz - az, L = Math.hypot(ex, ez) || 1e-6;
    if (Math.abs((ex * dx + ez * dz) / L) < cos) continue;
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (L * L)));
    const d = Math.hypot(ax + ex * t - x, az + ez * t - z);
    if (d < r && d < (best.get(li) ?? Infinity)) best.set(li, d);
  }
  return [...best].sort((a, b) => a[1] - b[1]);
}

// 1. Addresses, snapped onto the street they're on with the way it runs there
for (const [name, nums, mid] of read('city/search.json').st) {
  const at = [];
  for (let i = 0; i + 3 < nums.length; i += 4) at.push([nums[i + 1], nums[i + 2], nums[i + 3], 1]);
  at.push([...mid, 1]);
  for (const [x, z, h, w] of at) {
    const hit = near(x, z, 7, Math.sin(h / 100), Math.cos(h / 100), 0.9).filter(([li]) => !FREEWAY.has(kind[li]));
    if (hit.length) vote(hit[0][0], name, w);
  }
}
// 2. The signs at the corners: both streets' names and the way each runs (a plate's long side)
for (const f of fs.readdirSync(path.join(ROOT, 'city/t')).filter((f) => f.endsWith('.json')).sort()) {
  const d = read(`city/t/${f}`);
  for (let i = 0; i + 5 < (d.s || []).length; i += 6) {
    const x = d.s[i] / 10, z = d.s[i + 1] / 10;
    for (const [a, n] of [[d.s[i + 2], d.s[i + 3]], [d.s[i + 4], d.s[i + 5]]]) {
      const name = d.sn[n];
      if (!name) continue;
      for (const [li] of near(x, z, 14, Math.cos(a / 100), -Math.sin(a / 100), 0.9)) {
        if (!FREEWAY.has(kind[li])) vote(li, name, 2);
      }
    }
  }
}

const label = lines.map((_, li) => { let b = '', n = 0; for (const [k, v] of votes[li]) if (v > n) { n = v; b = k; } return b; });
for (const [x, z, name] of FIXES) {
  let best = -1, bd = 60;
  for (let a = 0; a < 4; a++) for (const [li, d] of near(x, z, 60, Math.sin(a * 0.785), Math.cos(a * 0.785), 0.7)) if (d < bd && !FREEWAY.has(kind[li])) { bd = d; best = li; }
  if (best >= 0) { vote(best, name, 1e4); label[best] = keyOf(name); }
}
// 3. Run each name on along its street: over a node, into the straightest nameless piece within 35 degrees
const at = new Map();
R.links.forEach(([a, b], li) => { for (const n of [a, b]) { if (!at.has(n)) at.set(n, []); at.get(n).push(li); } });
const leave = (li, n) => { // unit way out of node n along link li
  const p = lines[li], out = R.links[li][0] === n ? [p[0], p[1]] : [p[p.length - 1], p[p.length - 2]];
  const x = out[1][0] - out[0][0], z = out[1][1] - out[0][1], L = Math.hypot(x, z) || 1;
  return [x / L, z / L];
};
for (let pass = 0, more = true; more && pass < 60; pass++) {
  more = false;
  const next = label.slice();
  for (const [n, ls] of at) {
    for (const from of ls) {
      if (!label[from]) continue;
      const [x, z] = leave(from, n);
      let best = -1, bc = 0.82;
      for (const to of ls) {
        if (to === from) continue;
        const [u, v] = leave(to, n), c = -(x * u + z * v);
        if (c > bc) { bc = c; best = to; }
      }
      if (best >= 0 && !label[best] && !next[best] && !FREEWAY.has(kind[best])) { next[best] = label[from]; more = true; }
    }
  }
  for (let i = 0; i < next.length; i++) label[i] = next[i];
}

const names = [''], index = new Map([['', 0]]);
const link = label.map((k) => {
  if (!index.has(k)) {
    index.set(k, names.length);
    names.push([...spell.get(k)].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)[0][0].split(';')[0]);
  }
  return index.get(k);
});
fs.writeFileSync(path.join(ROOT, 'data/street-names.json'), JSON.stringify({ n: R.links.length, names, link }));
const byKind = {};
link.forEach((n, i) => { const k = byKind[kind[i] || 'bridge'] ??= [0, 0]; k[0]++; if (n) k[1]++; });
console.log(`${names.length - 1} streets; pieces named:`, Object.entries(byKind).map(([k, [a, b]]) => `${k} ${b}/${a}`).join(', '));
