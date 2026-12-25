// Plays the game without a browser, on the real streets: one of every kind of job, teleporting from stop to stop, and
// checks what it pays, what it saves, and the ways of dropping, failing and starting again.
//
//   node tools/test_game.mjs [--shops path/to/shops.json]
import { readFileSync, existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import assert from 'node:assert/strict';

// The one thing on the way that comes from three.js's CDN (triangulation) isn't used here
registerHooks({ load(url, ctx, next) {
  return url.endsWith('/mpls-shapeutils.js') ? { format: 'module', shortCircuit: true, source: 'export class ShapeUtils {} export class Vector2 {}' } : next(url, ctx);
} });
const box = new Map();
globalThis.localStorage = { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, String(v)), removeItem: (k) => box.delete(k) };

const root = new URL('../', import.meta.url), json = (p) => (existsSync(p) ? JSON.parse(readFileSync(p)) : null), at = (p) => new URL(p, root);
const { createNav, pointAt } = await import(at('js/mpls-nav.js'));
const { createGame } = await import(at('js/mpls-game.js'));
const { loadGame, loadSettings, saveSettings, hasGame, freshGame } = await import(at('js/mpls-save.js'));
const { setStreets, roadOf } = await import(at('js/mpls-streets.js'));
const { AutoQuality, LEVELS, pixelRatio } = await import(at('js/mpls-quality.js'));

const graph = json(at('data/roads.json'));
setStreets(graph);
const nav = createNav(graph, json(at('data/street-names.json')));
const search = json(at('city/search.json'));
const arg = process.argv.indexOf('--shops'), shops = json(arg > 0 ? process.argv[arg + 1] : at('data/shops.json'));

let seed = 7;
const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const P = { x: -900, y: 0, z: -1300, heading: 0, speed: 0, side: 0, air: 0, mode: 'car' };
const GARAGE = [{ id: 'first', name: 'First', unlock: null }, { id: 'paid', name: 'Paid', unlock: { price: 50 } }, { id: 'later', name: 'Later', unlock: { level: 4, price: 100 } }];
let car = null, cars = [];
const app = { player: () => ({ ...P }), traffic: () => cars, vehicles: () => GARAGE, setVehicle: (id) => { car = id; }, drive: () => { P.mode = 'car'; }, settings: {},
  travel: async (to) => put(to) };
const put = (to, speed = 0) => { P.x = to.x; P.z = to.z; P.heading = to.heading ?? P.heading; P.speed = speed; };
const fresh = () => { box.clear(); const save = loadGame(), g = createGame({ app, nav, search, shops, save, random }), events = []; g.on((e) => events.push(e)); return { g, save, events, last: (t) => events.filter((e) => e.type === t).at(-1) }; };
/** Runs the game's clock, letting the route planner in between frames */
async function run(g, seconds, dt = 1 / 30) { for (let t = 0; t < seconds; t += dt) { g.update(dt); if ((t / dt | 0) % 5 === 0) await new Promise((r) => setImmediate(r)); } await new Promise((r) => setTimeout(r, 2)); g.update(dt); }

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test('the places and kitchens all have a spot on a street', () => {
  const { g } = fresh();
  assert.ok(g.ridePlaces.length >= 55, `${g.ridePlaces.length} places`);
  assert.ok(g.kitchens.length >= 24, `${g.kitchens.length} kitchens`);
  for (const p of [...g.ridePlaces, ...g.kitchens]) { assert.ok(Number.isFinite(p.x + p.z + p.heading), p.label); assert.ok(p.label, 'a name'); }
  const runs = Array.from({ length: 40 }, () => g.offers(true).runs).flat(2).flatMap((o) => o.stops);
  const off = [...g.ridePlaces, ...g.kitchens, ...runs].filter((p) => !roadOf(p.x, p.z));
  assert.deepEqual(off.map((p) => p.label), [], 'every stop is in the roadway');
  console.log(`    ${g.ridePlaces.length} places to ride to, ${g.kitchens.length} kitchens`);
});
test('a ride: picked up, dropped off, paid and saved', async () => {
  const { g, save, last } = fresh();
  const o = g.offers().rides[0];
  assert.ok(o && o.from.label !== o.to.label);
  assert.ok(g.start(o));
  await run(g, 0.5);
  assert.equal(g.mission.phase, 'pickup');
  assert.ok(g.route?.len > 0, 'a route to the rider');
  put(o.from, 20); await run(g, 1.5);
  assert.equal(g.mission.phase, 'pickup', 'driving past doesn’t count');
  put(o.from); await run(g, 2);
  assert.equal(g.mission.phase, 'ride');
  assert.ok(g.view.turn, 'a next turn'); assert.ok(g.view.panel.time > 20, 'time to get there');
  put(o.to); await run(g, 1.5);
  assert.equal(g.mission, null);
  const r = last('result');
  assert.ok(r.ok && r.cash >= o.pay && save.money === r.cash && save.xp === r.xp, 'paid');
  assert.equal(save.stats.rides, 1); assert.equal(g.streak, 1);
  const back = loadGame();
  assert.equal(back.money, save.money); assert.equal(back.xp, save.xp); assert.equal(back.stats.rides, 1);
});
test('rain, ice and snow pay more and allow longer', async () => {
  const pays = {}, times = {}, o = fresh().g.offers().rides[0];
  for (const [name, wx] of [['dry', { season: 'summer', sky: 'clear', grip: 1 }], ['Rain', { season: 'fall', sky: 'wet', grip: 0.82 }], ['Ice', { season: 'winter', sky: 'clear', grip: 0.74 }], ['Snow', { season: 'winter', sky: 'wet', grip: 0.6 }]]) {
    app.weather = () => wx;
    const { g, last } = fresh();
    g.start(o); put(o.from); await run(g, 3);
    assert.equal(g.mission.phase, 'ride');
    times[name] = g.mission.total; put(o.to); await run(g, 3);
    const e = last('result');
    assert.ok(e.ok); pays[name] = e.cash / o.pay;
    assert.equal(e.rows.some(([k]) => k === `${name} pay`), name !== 'dry');
  }
  delete app.weather;
  assert.ok(pays.Snow > pays.Ice && pays.Ice > pays.dry && pays.Rain > pays.dry, JSON.stringify(pays));
  assert.ok(times.Snow > times.Rain && times.Rain > times.dry, JSON.stringify(times));
});

test('a second ride pays the streak, dropping one ends it', async () => {
  const { g, last } = fresh();
  for (let i = 0; i < 2; i++) { const o = g.offers(true).rides[0]; g.start(o); put(o.from); await run(g, 2); put(o.to); await run(g, 1.5); }
  assert.equal(g.streak, 2);
  assert.ok(last('result').rows.some(([k, v]) => k === '2 in a row' && v === '×1.2'));
  const o = g.offers(true).rides[0]; g.start(o); put(o.from); await run(g, 2);
  assert.ok(g.cancel()); assert.equal(g.streak, 0); assert.equal(g.mission, null); assert.equal(g.view.panel, null);
  assert.ok(g.retry()); assert.equal(g.mission.offer, o, 'the same ride again');
});
test('a very late rider gets out, and nothing is lost', async () => {
  const { g, save, last } = fresh();
  const o = g.offers().rides[0]; g.start(o); put(o.from); await run(g, 2);
  put({ x: (o.from.x + o.to.x) / 2, z: (o.from.z + o.to.z) / 2 + 60 }, 3);
  await run(g, g.mission.total * 1.7 + 30, 0.25);
  assert.equal(last('result').ok, false); assert.equal(save.money, 0);
});
test('a delivery: every stop, tips, saved', async () => {
  const { g, save, last, events } = fresh();
  const o = g.offers().runs[0];
  assert.ok(o.stops.length >= 2); assert.ok(o.stops.every((s) => /^\d+ /.test(s.label)), 'real addresses');
  g.start(o); put(o.from); await run(g, 2);
  assert.equal(g.mission.phase, 'run');
  for (const s of o.stops) { assert.equal(g.goal.label, s.label); put(s); await run(g, 1.4); }
  assert.ok(last('result').ok && save.money > o.pay); assert.equal(save.stats.deliveries, 1);
  assert.equal(events.filter((e) => e.type === 'stop').length, o.stops.length + 1);
  assert.equal(loadGame().stats.deliveries, 1);
});
test('every circuit: gates in order, a medal, a best time that only gets better', async () => {
  const { g, save, last } = fresh();
  save.xp = 30000;
  for (const c of g.circuits) {
    assert.ok(g.start({ type: 'race', id: c.id }), c.name);
    await run(g, 0.2); assert.ok(g.held, 'held on the grid'); assert.equal(g.route, c.route, 'the course is the way to go');
    await run(g, 4); assert.equal(g.mission.phase, 'run'); assert.ok(!g.held);
    const lap = async (dt) => { for (let s = 0; g.mission && s <= c.route.len + 30; s += 12) { put({ ...xy(pointAt(c.route, s)) }, 12 / dt); g.update(dt); if (s % 240 === 0) await new Promise((r) => setImmediate(r)); } };
    const xy = ([x, z, heading]) => ({ x, z, heading });
    await lap(c.times[0] * 0.95 / (c.route.len / 12));
    const r = last('result');
    assert.ok(r.ok && r.mission.c.id === c.id, `${c.name} finished`); assert.equal(r.medal, 'gold', `${c.name}: ${save.best[c.id]}`);
    const best = save.best[c.id];
    g.retry(); await run(g, 4.2); await lap(c.times[2] * 0.97 / (c.route.len / 12));
    assert.equal(last('result').medal, 'bronze'); assert.equal(save.best[c.id], best);
  }
  assert.deepEqual(Object.keys(loadGame().best).sort(), g.circuits.map((c) => c.id).sort());
});
test('a circuit above your level stays shut', () => {
  const { g } = fresh();
  assert.equal(g.start({ type: 'race', id: 'rounds' }), false); assert.equal(g.mission, null);
  assert.ok(g.offers().circuits.find((c) => c.id === 'rounds').locked);
});
test('a job from the ring in the street', async () => {
  const { g } = fresh();
  const s = g.kitchens[0]; put(s); await run(g, 1);
  assert.equal(g.view.prompt?.kind, 'delivery'); assert.ok(g.interact()); assert.equal(g.mission.offer.from.label, s.label);
});
test('drifts, near misses and a crash', async () => {
  const { g, save, last } = fresh();
  put({ x: -900, z: -1300, heading: 0 }, 18); P.side = 9; await run(g, 1.5); P.side = 0;
  cars = [{ x: P.x + 2.2, z: P.z }]; await run(g, 0.2); cars = [];
  assert.ok(g.view.combo.mult > 1, 'two kinds multiply'); await run(g, 3.2);
  assert.deepEqual(last('combo').kinds, ['Drift', 'Near miss']); assert.ok(save.money > 0);
  P.side = 9; await run(g, 1); P.side = 0; g.hit('car', 12);
  assert.ok(last('combo-lost')); assert.equal(g.view.combo, null); assert.ok(last('wallet').cash < 0, 'a small bill');
  put(P, 0);
});
test('a pin on the map, reached', async () => {
  const { g, last } = fresh();
  g.setWaypoint({ x: 1000, z: 500, name: 'Somewhere' }); await run(g, 0.5);
  assert.ok(g.route?.len > 100); assert.equal(g.view.goal.label, 'Somewhere');
  put({ x: 1000, z: 500 }); await run(g, 0.2); assert.equal(last('arrived').label, 'Somewhere'); assert.equal(g.waypoint, null);
});
test('cars: bought once, by level and price, remembered', () => {
  const { g, save } = fresh();
  assert.equal(g.buyCar('paid'), false); save.money = 60;
  assert.ok(g.buyCar('paid')); assert.equal(save.money, 10); assert.ok(g.useCar('paid', 2)); assert.equal(car, 'paid');
  save.money = 500; assert.equal(g.buyCar('later'), false, 'the level first'); assert.equal(g.useCar('later'), false);
  save.xp = 5000; assert.ok(g.buyCar('later'));
  const s = loadGame(); assert.deepEqual(s.cars, ['paid', 'later']); assert.equal(s.car, 'paid'); assert.equal(s.color, 2);
});
test('the first half-minute, and skipping it', async () => {
  const { g, save } = fresh();
  g.onboard(); put({ x: -900, z: -1300 }, 10); await run(g, 5); assert.equal(g.view.coach.step, 1);
  await run(g, 9.6); assert.equal(g.view.coach.step, 2); await run(g, 0.4); assert.equal(g.mission?.type, 'ride');
  g.cancel(); await run(g, 1); assert.equal(g.mission, null, 'no second ride pushed on them'); assert.ok(save.onboarded && loadGame().onboarded);
});
test('damaged and foreign saves fall back', () => {
  for (const bad of ['{', 'null', '[]', '{"version":99,"money":5}', '{"version":1,"money":"lots","xp":-4,"cars":[1,"a","a"],"best":{"isles":"x","river":400},"stats":null}']) {
    box.clear(); box.set('mpls-game', bad); box.set('mpls-settings', bad);
    const g = loadGame(); assert.ok(g.money === 0 && g.xp === 0); assert.deepEqual(Object.keys(g).sort(), Object.keys(freshGame()).sort());
    assert.equal(loadSettings().quality, 'auto');
  }
  assert.deepEqual(loadGame().cars, ['a']); assert.deepEqual(loadGame().best, { river: 400 });
  const s = loadSettings(); s.quality = 'low'; s.volume = 0; saveSettings(s); assert.equal(loadSettings().quality, 'low'); assert.equal(loadSettings().volume, 0);
  const keep = globalThis.localStorage; globalThis.localStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  assert.equal(loadGame().money, 0); assert.equal(hasGame(), false); assert.equal(saveSettings(s), false); globalThis.localStorage = keep;
});
test('automatic quality: down when slow, no flapping, back up', () => {
  const play = (q, fps, s) => { const moves = []; for (let t = 0; t < s; t += 1 / fps(q.level)) { const m = q.frame(1 / fps(q.level)); if (m !== null) moves.push(m); } return moves; };
  let q = new AutoQuality(2); assert.deepEqual(play(q, () => 60, 60), [3]);
  q = new AutoQuality(2); const slow = play(q, (l) => [90, 60, 38, 25][l], 110); assert.equal(slow[0], 1); assert.ok(slow.length <= 2, `${slow}`);
  q = new AutoQuality(2); const capped = play(q, () => 30, 120); assert.ok(capped.length <= 2 && q.level === 2, 'a 30 fps cap isn’t the drawing’s fault');
  q = new AutoQuality(2); assert.deepEqual(play(q, () => 53, 120), []);
  assert.ok(pixelRatio(LEVELS[2], 1920, 1080, 1) === 1 && pixelRatio(LEVELS[1], 1920, 1080, 1) < 0.8 && pixelRatio(LEVELS[3], 390, 844, 3) === 2);
});

let failed = 0;
for (const [name, fn] of tests) {
  try { cars = []; Object.assign(P, { x: -900, z: -1300, heading: 0, speed: 0, side: 0, air: 0, mode: 'car' }); await fn(); console.log(`ok   ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}\n    ${e.stack.split('\n').slice(0, 5).join('\n    ')}`); }
}
console.log(failed ? `${failed} of ${tests.length} failed` : `all ${tests.length} passed`);
process.exit(failed ? 1 : 0);
