// The city's named shops, restaurants, bars, banks and theatres, each on the wall of the building it's in, and the
// Minneapolis Skyway's bridges: data/shops.json, from OpenStreetMap (ODbL).
//
//   node tools/bake_shops.mjs pois.json skyways.json data/shops.json
//
// pois.json: Overpass "out tags center" of the map's named shop=*, and amenity= restaurant, cafe, bar, bank... .
// skyways.json: Overpass "out tags geom" of its way[highway][bridge] footways. Both are read, never fetched, here.
//
// Out: { note, kinds, s: [[name, kind, x*10, z*10, facing*100, width*10], ...], h: [[x*10, z*10] of
// each house record that's really a shop, ...], sky: [[x*10, z*10, ...], ...] }: a
// shop's middle on its wall, the way the wall faces (atan2(nx, nz)) and the width it takes up. The game finds the
// wall again by that point (js/mpls-shops.js), so nothing here depends on the tiles' building order.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ringsOf, streetsOf, Neighbours, wallsOf, inRing, shopOfHouse } from '../js/mpls-walls.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [pois, sky, out] = process.argv.slice(2);
const read = (f) => JSON.parse(fs.readFileSync(f));
const LAT0 = 44.966, LON0 = -93.259;                      // (js/mpls-geo.js cityXZ, which can't be imported outside a browser)
const cityXZ = (lat, lon) => [(lon - LON0) * 111320 * Math.cos(LAT0 * Math.PI / 180), -(lat - LAT0) * 110574];

// What a shop looks like inside and out (js/mpls-shops.js KIND has the same names), and how wide it likes to be.
const KINDS = { cafe: 7, restaurant: 9, fastfood: 7.5, bar: 9, bakery: 6.5, grocery: 9, market: 24, liquor: 8, clothes: 8, salon: 5.5, barber: 5,
  books: 7, bank: 10, office: 7, studio: 8, laundry: 7, pharmacy: 11, jewel: 5.5, theatre: 15, furniture: 9, gallery: 7, hardware: 9,
  bike: 8, auto: 11, tattoo: 5.5, florist: 6, phone: 6, dept: 26, gift: 6.5, pet: 7, tobacco: 5.5, fuel: 9 };
const OF = {
  amenity: { restaurant: 'restaurant', fast_food: 'fastfood', cafe: 'cafe', bar: 'bar', pub: 'bar', nightclub: 'bar', bank: 'bank',
    theatre: 'theatre', cinema: 'theatre', pharmacy: 'pharmacy', ice_cream: 'cafe', fuel: 'fuel' },
  shop: { hairdresser: 'salon', beauty: 'salon', massage: 'salon', cosmetics: 'jewel', convenience: 'grocery', supermarket: 'market', grocery: 'grocery',
    greengrocer: 'grocery', deli: 'grocery', butcher: 'grocery', health_food: 'grocery', farm: 'grocery', seafood: 'grocery', spices: 'grocery',
    wholesale: 'market', garden_centre: 'market', doityourself: 'market', mall: 'dept', department_store: 'dept', general: 'dept', variety_store: 'market',
    clothes: 'clothes', shoes: 'clothes', second_hand: 'clothes', charity: 'clothes', boutique: 'clothes', fashion_accessories: 'clothes', leather: 'clothes',
    fabric: 'clothes', tailor: 'clothes', wigs: 'salon', baby_goods: 'clothes', workwear: 'clothes', bakery: 'bakery', pastry: 'bakery',
    confectionery: 'bakery', coffee: 'cafe', tea: 'cafe', chocolate: 'bakery', alcohol: 'liquor', beverages: 'liquor', tobacco: 'tobacco', 'e-cigarette': 'tobacco',
    cannabis: 'tobacco', jewelry: 'jewel', optician: 'jewel', watches: 'jewel', hearing_aids: 'jewel', tattoo: 'tattoo', piercing: 'tattoo', books: 'books', music: 'books',
    stationery: 'books', games: 'books', toys: 'books', newsagent: 'books', collector: 'books', copyshop: 'office', printing: 'office',
    travel_agency: 'office', funeral_directors: 'office', estate_agent: 'office', money_lender: 'bank', pawnbroker: 'bank', mobile_phone: 'phone', computer: 'phone',
    electronics: 'phone', telecommunication: 'phone', dry_cleaning: 'laundry', laundry: 'laundry', florist: 'florist', houseplant: 'florist', furniture: 'furniture',
    interior_decoration: 'furniture', bed: 'furniture', antiques: 'furniture', carpet: 'furniture', kitchen: 'furniture', houseware: 'furniture',
    lighting: 'furniture', tiles: 'furniture', art: 'gallery', frame: 'gallery', craft: 'gallery', photo: 'gallery', bicycle: 'bike', sports: 'bike', outdoor: 'bike',
    skate: 'bike', scuba_diving: 'bike', hardware: 'hardware', paint: 'hardware', locksmith: 'hardware', repair: 'hardware', car_repair: 'auto',
    car: 'auto', car_parts: 'auto', tyres: 'auto', motorcycle: 'auto', storage_rental: 'office', pet: 'pet', pet_grooming: 'pet', chemist: 'pharmacy',
    medical_supply: 'pharmacy', nutrition_supplements: 'pharmacy', hifi: 'phone', musical_instrument: 'books' },
};
const kindOf = (t) => {
  if (t.shop === 'hairdresser' && /barber/i.test(t.name)) return 'barber';
  if (t.shop && t.shop !== 'no') return t.shop === 'vacant' ? null : OF.shop[t.shop.split(';')[0]] || 'gift';
  return OF.amenity[t.amenity] || null;
};

/* ------------------------------ The city ------------------------------ */
const idx = read(path.join(ROOT, 'city/index.json')), graph = read(path.join(ROOT, 'data/roads.json'));
const streets = streetsOf(graph), near = new Neighbours(), all = [];
for (const f of fs.readdirSync(path.join(ROOT, 'city/t')).filter((f) => f.endsWith('.json'))) {
  const data = read(path.join(ROOT, 'city/t', f));
  for (const b of data.b) {
    const it = { rings: ringsOf(b), H: b[2] / 10, H0: b[3] / 10 };
    near.add(it);
    all.push(it);
  }
  // (and the small ones baked as houses: one with a shop in it is a shop, and listed as such)
  for (let i = 0; i < data.h.length; i += 12) {
    const h = data.h.slice(i, i + 12), b = shopOfHouse(h);
    const it = { rings: ringsOf(b), H: b[2] / 10, H0: 0, house: h };
    near.add(it);
    all.push(it);
  }
}
// Street names, for a shop whose address says which of a corner building's streets it's on (search.json's points)
const ABBR = (s) => s.toLowerCase().replace(/\bst\b\.?/, 'street').replace(/\bave?\b\.?/, 'avenue').replace(/[^a-z0-9 ]/g, '').trim();
const named = new Map();
for (const [name, ...runs] of read(path.join(ROOT, 'city/search.json')).st) {
  const pts = [];
  for (const r of runs) for (let k = 0; k + 3 < r.length; k += 4) pts.push([r[k + 1], r[k + 2]]);
  named.set(ABBR(name), pts);
}
const onStreet = (name, front) => {
  const pts = named.get(ABBR(name || ''));
  if (!pts || !front) return false;
  return pts.some(([x, z]) => Math.hypot(x - front.x, z - front.z) < 60)
    && !pts.every(([x, z]) => Math.hypot(x - front.x, z - front.z) > 60 || Math.abs((x - front.x) * front.nx + (z - front.z) * front.nz) > 22);
};

/* ------------------------------ The shops ------------------------------ */
const why = { kind: 0, upstairs: 0, outside: 0, nobuilding: 0, full: 0, twice: 0 };
const seen = new Map(), shops = [];
for (const e of read(pois).elements) {
  const t = e.tags || {}, name = (t.name || '').trim();
  const kind = kindOf(t);
  if (!name || !kind) { why.kind++; continue; }
  if (+t.level >= 1 || +t.layer >= 1) { why.upstairs++; continue; }          // on the skyways' floor, or above
  const [x, z] = cityXZ(e.lat ?? e.center.lat, e.lon ?? e.center.lon);
  if (x < idx.bounds[0] || x > idx.bounds[1] || z < idx.bounds[2] || z > idx.bounds[3]) { why.outside++; continue; }
  if ((seen.get(name) || []).some((q) => Math.hypot(q[0] - x, q[1] - z) < 40)) { why.twice++; continue; }
  (seen.get(name) || seen.set(name, []).get(name)).push([x, z]);
  shops.push({ name, kind, x, z, street: t['addr:street'], area: e.type !== 'node' });
}
// A wall can only hold so many metres of shop: each asks for the best wall left with room for it.
const MIN = 3.4;
const wallsCache = new Map();
const walls = (it) => wallsCache.get(it) || wallsCache.set(it, wallsOf(it, streets, near)).get(it);
function choices(s) {
  const c = [];
  for (const it of all) {
    const B = it.box;
    if (it.H0 >= 2.5 || it.H < 2.8 || s.x < B[0] - 14 || s.x > B[2] + 14 || s.z < B[1] - 14 || s.z > B[3] + 14) continue;
    const inside = inRing(s.x, s.z, it.rings[0]);
    for (const w of walls(it)) {
      if (w.len < MIN || w.over > 3) continue;
      const t = Math.max(0, Math.min(w.len, (s.x - w.a[0]) * w.ux + (s.z - w.a[1]) * w.uz));
      const d = Math.hypot(s.x - w.a[0] - w.ux * t, s.z - w.a[1] - w.uz * t);
      if (!inside && d > (it.house ? 4 : 12)) continue;
      let cost = d + (inside ? 0 : 9) + (w.front ? 0 : 30) + (it.H < 3.6 ? 12 : 0) + (w.len < 5 ? 5 : 0) + (it.house && !inside ? 6 : 0);
      if (w.front && s.street && onStreet(s.street, { ...w.front, nx: w.nx, nz: w.nz })) cost -= 18;
      c.push({ w, it, t, cost });
    }
  }
  return c.sort((a, b) => a.cost - b.cost);
}
const placed = [], houses = new Set();
shops.sort((a, b) => a.name.localeCompare(b.name));
for (const s of shops) s.c = choices(s);
shops.sort((a, b) => (a.c[0]?.cost ?? 1e9) - (b.c[0]?.cost ?? 1e9));
for (const s of shops) {
  if (!s.c.length) { why.nobuilding++; if (process.env.LIST) console.log(s.name, s.kind, s.x | 0, s.z | 0); continue; }
  const pick = s.c.slice(0, 12).find((q) => q.cost < s.c[0].cost + 40 && q.w.shops.length * MIN + MIN <= q.w.len - 0.4);
  if (!pick) { why.full++; continue; }
  pick.w.shops.push({ s, t: pick.t });
  placed.push(pick.w);
  if (pick.it.house) houses.add(pick.it.house);
}
const rows = [], kinds = Object.keys(KINDS);
for (const w of new Set(placed)) {
  const L = w.len - 0.4, S = w.shops.sort((a, b) => a.t - b.t);
  // their widths, squeezed to fit; then along the wall from where they'd like to be, pushed apart
  const want = S.map((q) => Math.min(L, KINDS[q.s.kind]));
  const over = want.reduce((a, b) => a + b, 0) - L;
  if (over > 0) {
    const slack = want.reduce((a, b) => a + Math.max(0, b - MIN), 0);
    for (let k = 0; k < want.length; k++) want[k] -= Math.max(0, want[k] - MIN) * Math.min(1, over / Math.max(1e-6, slack));
  }
  const at = S.map((q, k) => Math.max(want[k] / 2, Math.min(L - want[k] / 2, q.t - 0.2)));
  for (let k = 1; k < at.length; k++) at[k] = Math.max(at[k], at[k - 1] + (want[k - 1] + want[k]) / 2);
  let end = L;
  for (let k = at.length - 1; k >= 0; k--) { at[k] = Math.min(at[k], end - want[k] / 2); end = at[k] - want[k] / 2; }
  S.forEach((q, k) => {
    const t = at[k] + 0.2;
    rows.push([q.s.name, kinds.indexOf(q.s.kind), Math.round((w.a[0] + w.ux * t) * 10), Math.round((w.a[1] + w.uz * t) * 10),
      Math.round(Math.atan2(w.nx, w.nz) * 100), Math.floor(want[k] * 10)]);
  });
}
rows.sort((a, b) => a[2] - b[2] || a[3] - b[3]);

/* ------------------------------ The skyways ------------------------------ */
const skyways = [];
for (const e of read(sky).elements) {
  const t = e.tags || {};
  if (!e.geometry || !(t.bridge === 'covered' || t.indoor === 'yes' || t.covered === 'yes') || +t.level >= 5) continue;
  const p = e.geometry.map((g) => cityXZ(g.lat, g.lon));
  const len = p.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - p[i][0], q[1] - p[i][1]), 0);
  if (len < 6) continue;
  skyways.push(p.flat().map((v) => Math.round(v * 10)));
}
fs.writeFileSync(out, JSON.stringify({ note: 'OpenStreetMap contributors (ODbL). Made by tools/bake_shops.mjs.', kinds, s: rows, h: [...houses].map((h) => [h[0], h[1]]), sky: skyways })
  .replace(/\],\[/g, '],\n['));
console.log('shops', rows.length, 'of', read(pois).elements.length, why, 'on', new Set(placed).size, 'walls,', houses.size, 'of them baked as houses; facing a street', placed.filter((w) => w.front).length, 'skyways', skyways.length);
