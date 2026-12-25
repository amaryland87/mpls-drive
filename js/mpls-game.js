// The game in Mpls Drive: rides, deliveries and street circuits on the real map, skills in between, and the money,
// experience, cars and best times they earn. This module is the rules and the state; it draws nothing itself. The
// screens (js/mpls-ui.js) read game.view and listen for events, js/mpls-markers.js puts the marks in the street and
// js/mpls-nav.js finds the way. Everything goes through `app` (js/main.js), so a script can play it: window.__mpls.game.
//
// The rules are forgiving on purpose: running late costs the tip before it costs the job, a crash costs a few dollars,
// and every job can be dropped or tried again at any moment.
import { RIDE_PLACES, KITCHENS, RIDERS, LINES, CIRCUITS, COLORS, levelOf } from './mpls-missions.js';
import { pointAt, progress } from './mpls-nav.js';
import { saveGame } from './mpls-save.js';
import { shortName } from './city-config.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
export const money = (n) => `$${Math.round(n).toLocaleString('en-US')}`;
export function clock(t, tenths = false) {
  t = Math.max(0, t);
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${tenths ? s.toFixed(1).padStart(4, '0') : String(Math.floor(s)).padStart(2, '0')}`;
}
const WHEELS = new Set(['car', 'cyclist']);
const STOP_SPEED = 2.6; // slow enough for someone to get in (m/s)

/**
 * app: { player(), surfaceY, traffic(), vehicles(), setVehicle(id, colour), travel({x, z, heading}) -> Promise, drive(),
 *   weather() -> { season, sky, grip } }
 * nav: js/mpls-nav.js; search: city/search.json; shops: data/shops.json or null; save: js/mpls-save.js loadGame()
 */
export function createGame({ app, nav, search, shops = null, save, markers, places, sound = () => {}, random = Math.random }) {
  const listeners = new Set();
  const emit = (type, data = {}) => { for (const fn of listeners) fn({ type, ...data }); };
  const pick = (list) => list[Math.floor(random() * list.length)];
  const line = (key, to) => pick(LINES[key]).replace(/\{to\}/g, to || '');
  let dirty = false;
  const store = () => { dirty = false; saveGame(save); };

  /* ------------------------------ Where things are ------------------------------ */
  const byName = new Map(search.pl.map((p) => [p[0], p]));
  const spot = ([name, label, what]) => {
    const p = byName.get(name), at = p && nav.stopNear(p[1], p[2]);
    return at && { ...at, label: label || name, what, street: shortName(at.name || '') };
  };
  const ridePlaces = RIDE_PLACES.map(spot).filter(Boolean);
  // data/shops.json (the storefronts on the buildings) adds more kitchens if it's there, a few blocks from each other
  const kitchens = KITCHENS.map(spot).filter(Boolean);
  // ({ kinds: [...], s: [[name, kind, x10, z10, facing, width]] })
  const FOOD = { restaurant: 'an order to go', cafe: 'coffee and a sandwich', fastfood: 'a sack of lunch', bakery: 'a box from the bakery' };
  for (const [name, kind, x10, z10] of Array.isArray(shops?.s) ? shops.s : []) {
    const what = FOOD[shops.kinds?.[kind]];
    if (!what || typeof name !== 'string' || !name || name.length > 34 || !Number.isFinite(x10) || !Number.isFinite(z10)) continue;
    if (kitchens.some((k) => k.label === name)) continue;
    const at = nav.stopNear(x10 / 10, z10 / 10, 80);
    if (at && !kitchens.some((k) => dist(k, at) < 320)) kitchens.push({ ...at, label: name, what, street: shortName(at.name || '') });
  }
  const streets = search.st.filter((s) => s[1].length >= 40);
  /** A real address, `near` to `far` metres from a point */
  function address(from, near, far) {
    for (let i = 0; i < 260; i++) {
      const [name, nums] = pick(streets), k = Math.floor(random() * (nums.length / 4)) * 4;
      const p = { x: nums[k + 1], z: nums[k + 2] }, d = dist(p, from);
      if (d < near || d > far) continue;
      const at = nav.stopNear(p.x, p.z, 60);
      if (at) return { ...at, label: `${nums[k]} ${shortName(name)}`, what: 'home', street: shortName(name) };
    }
    return null;
  }
  const between = (list, from, near, far) => list.filter((p) => { const d = dist(p, from); return d >= near && d <= far; });
  /** One of a list between two distances of a point, or the nearest past the first of them */
  const choose = (list, from, near, far) => {
    const ok = between(list, from, near, far);
    return ok.length ? pick(ok) : list.filter((p) => dist(p, from) >= near).sort((a, b) => dist(a, from) - dist(b, from))[0] || null;
  };

  // Circuits are laid out once, the first time they're asked for
  const circuits = CIRCUITS.map((c) => ({ ...c, route: undefined }));
  function layout(c) {
    if (c.route !== undefined) return c.route;
    c.route = nav.through(c.via, { prefer: c.prefer });
    if (!c.route) return null;
    const n = Math.max(4, Math.round(c.route.len / 360));
    c.gates = Array.from({ length: n }, (_, i) => {
      const s = c.route.len * (i + 1) / n, [x, z, heading] = pointAt(c.route, i === n - 1 ? s - 4 : s);
      const w = nav.nearest(x, z, { r: 30, heading })?.w || 11;
      return { s, x, z, heading, half: clamp(w / 2 + 1, 5, 12) };
    });
    const [x, z, heading] = pointAt(c.route, 2, undefined, 1);
    c.start = { x, z, heading, label: c.name };
    return c.route;
  }

  /* ------------------------------ State ------------------------------ */
  const view = { panel: null, turn: null, goal: null, prompt: null, combo: null, coach: null, hint: '' };
  let mission = null, last = null, streak = 0, route = null, routeGoal = null, at = 0, off = 0, routing = 0, asked = 0;
  let offers = null, offersAt = -1e9, clockT = 0, waypoint = null, held = false, tickT = 0, startT = 0;

  function earn(cash, xp, why) {
    const before = levelOf(save.xp).level;
    save.money = Math.max(0, save.money + Math.round(cash));
    save.xp += Math.round(xp);
    const now = levelOf(save.xp);
    dirty = true;
    emit('wallet', { cash: Math.round(cash), xp: Math.round(xp), why });
    if (now.level > before) {
      const cars = app.vehicles().filter((v) => { const u = unlockOf(v); return u.level > before && u.level <= now.level; });
      emit('level', { level: now.level, title: now.title, cars });
    }
  }

  /* ------------------------------ The way there ------------------------------ */
  function goTo(goal) {
    routeGoal = goal;
    at = 0; off = 0;
    if (!goal) { route = null; markers?.lay(null); return; }
    ask();
  }
  // Worked out between frames, not in one: a long way across town takes a few milliseconds
  function ask() {
    if (routing || !routeGoal) return;
    routing = 1; asked = clockT;
    setTimeout(() => {
      routing = 0;
      const p = app.player(), g = routeGoal;
      if (!g || g.fixed) return; // a circuit's own course isn't to be planned over
      const r = nav.route(p, g, { heading: p.mode === 'helicopter' ? null : p.heading });
      if (g !== routeGoal) return ask();
      route = r; at = 0; off = 0;
      view.turn = null;
    }, 0);
  }
  function follow(p, dt) {
    if (!routeGoal) { view.turn = null; view.goal = null; return; }
    const g = routeGoal, d = dist(p, g);
    view.goal = { x: g.x, z: g.z, y: g.y, label: g.label, d, color: g.color || COLORS.goal, kind: g.kind };
    if (!route) { view.turn = null; if (clockT - asked > 2.5) ask(); return; }
    const on = progress(route, p.x, p.z, at);
    at = on.s;
    off = on.d > 34 ? off + dt : 0;
    if (off > 1 && clockT - asked > 1.6 && !g.fixed) ask();
    let step = null;
    for (const s of route.steps) if (s.s > at + 2) { step = s; break; }
    const left = route.len - at;
    // The sign points to the turn once it's the next thing to do, and otherwise to keep on
    view.turn = step ? { kind: step.kind, name: shortName(step.name || ''), d: step.s - at, left }
      : { kind: 'arrive', name: g.label, d: left, left };
  }

  /* ------------------------------ Offers ------------------------------ */
  function makeRide(from, to, rider = pick(RIDERS)) {
    const km = dist(from, to) * 1.25 / 1000;
    return { type: 'ride', id: `ride-${from.label}-${to.label}`, title: to.label, from, to, rider, km, pay: Math.round(8 + km * 7), xp: Math.round(50 + km * 25) };
  }
  function makeDelivery(from) {
    const lvl = levelOf(save.xp).level, n = Math.min(4, 2 + Math.floor(lvl / 3)), stops = [];
    let at = from;
    for (let i = 0; i < n; i++) {
      const a = address(at, 350, 1500 + lvl * 80);
      if (a && !stops.some((s) => dist(s, a) < 120)) { stops.push(a); at = a; }
    }
    if (!stops.length) return null;
    let km = 0; [from, ...stops].reduce((a, b) => { km += dist(a, b) * 1.25 / 1000; return b; });
    return { type: 'delivery', id: `delivery-${from.label}`, title: from.label, from, stops, bag: from.what, km, pay: Math.round(10 + stops.length * 9 + km * 5), xp: Math.round(40 + stops.length * 35 + km * 12) };
  }
  function rideNear(p, near = 180, far = 1000) {
    const lvl = levelOf(save.xp).level, reach = 1700 + lvl * 350;
    for (let i = 0; i < 12; i++) {
      const home = random() < 0.3, from = home ? address(p, near, far) : choose(ridePlaces, p, near, far) || address(p, near, far);
      if (!from) continue;
      const to = random() < 0.28 && from.what !== 'home' ? address(from, 800, reach) : choose(ridePlaces.filter((q) => q !== from), from, 800, reach);
      if (to && dist(from, to) > 500) return makeRide(from, to);
    }
    return null;
  }
  /** What the phone lists: three rides, three deliveries and the circuits, made new when you've moved on or asked */
  function getOffers(fresh = false) {
    const p = app.player();
    if (!offers || fresh || clockT - offersAt > 150 || dist(p, offers.at) > 900) {
      const rides = [], runs = [], seen = new Set();
      for (let i = 0; i < 12 && rides.length < 3; i++) { const o = rideNear(p); if (o && !seen.has(o.from.label + o.to.label) && !rides.some((r) => r.from.label === o.from.label)) { seen.add(o.from.label + o.to.label); rides.push(o); } }
      const near = kitchens.slice().sort((a, b) => dist(a, p) - dist(b, p)).filter((k) => dist(k, p) > 25);
      for (const k of near.slice(0, 8)) { if (runs.length >= 3) break; const o = makeDelivery(k); if (o) runs.push(o); }
      offers = { at: { x: p.x, z: p.z }, rides, runs };
      offersAt = clockT;
    }
    return { rides: offers.rides, runs: offers.runs, circuits: circuits.map((c) => {
      const lvl = levelOf(save.xp).level, best = save.best[c.id] ?? null;
      return { type: 'race', id: c.id, title: c.name, blurb: c.blurb, level: c.level, locked: lvl < c.level, times: c.times, best, medal: medalOf(c, best), pay: c.pay, km: c.route ? c.route.len / 1000 : null };
    }) };
  }
  const medalOf = (c, t) => (t === null ? null : t <= c.times[0] ? 'gold' : t <= c.times[1] ? 'silver' : t <= c.times[2] ? 'bronze' : null);

  /* ------------------------------ Missions ------------------------------ */
  const goalAt = (s, label, kind, extra = {}) => ({ x: s.x, z: s.z, heading: s.heading, label, kind, r: 7, ...extra });
  function setStop(goal) {
    mission.goal = goal;
    mission.hold = 0;
    markers?.goal.hide();
    goTo(goal);
  }
  const secondsFor = (a, b, ease) => (nav.route(a, b, {})?.time ?? dist(a, b) / 8) * ease + 22;

  /** Begin a job: an offer from getOffers(), or { type: 'race', id } */
  function start(offer) {
    if (!offer) return false;
    if (offer.type === 'race' && levelOf(save.xp).level < (circuits.find((c) => c.id === offer.id)?.level ?? 1)) return false;
    end();
    app.drive();
    last = offer;
    waypoint = null;
    if (offer.type === 'ride') {
      mission = { type: 'ride', offer, phase: 'pickup', comfort: 1, time: null, total: 0, spoke: {}, cash: 0 };
      setStop(goalAt(offer.from, `Pick up ${offer.rider}`, 'ride', { color: COLORS.ride }));
      if (dist(app.player(), offer.from) < 9) mission.hold = 0.6;
    } else if (offer.type === 'delivery') {
      mission = { type: 'delivery', offer, phase: 'kitchen', n: 0, heat: 1, time: null, total: 0, tips: 0, spoke: {} };
      setStop(goalAt(offer.from, offer.from.label, 'delivery', { color: COLORS.delivery }));
    } else if (offer.type === 'race') {
      const c = circuits.find((q) => q.id === offer.id);
      if (!c || !layout(c)) { mission = null; return false; }
      mission = { type: 'race', offer: { ...offer, title: c.name }, c, phase: 'grid', gate: 0, t: 0, count: 3.6, said: 4, crashes: 0 };
      goTo({ ...goalAt(c.gates[0], 'Next gate', 'race'), fixed: true, color: COLORS.race });
      route = c.route; at = 0;
      held = true;
      const m = mission;
      m.placing = Promise.resolve(app.travel(c.start)).then(() => { if (mission === m) m.placed = true; });
    } else return false;
    mission.wx = conditions();
    offers = null;
    sound('start');
    emit('start', { mission });
    say(mission.type === 'delivery' ? line('order') : null, offer.from?.label);
    return true;
  }
  /** Clear the job away, with nothing earned */
  function end() {
    mission = null; held = false;
    view.panel = null;
    markers?.clear();
    goTo(null);
  }
  function cancel() {
    if (!mission) return false;
    const m = mission;
    if (coach) skipOnboard(); // they'd sooner look round first
    if (m.type === 'ride' && m.phase === 'ride') streak = 0;
    end();
    emit('cancel', { mission: m });
    return true;
  }
  function retry() {
    const o = mission?.offer ?? last;
    return o ? start(o) : false;
  }
  /** Another of the same kind, from where you are */
  function next() {
    const p = app.player(), kind = last?.type;
    if (kind === 'ride') return start(rideNear(p, 60, 700) || rideNear(p, 60, 2500));
    if (kind === 'delivery') { const k = kitchens.slice().sort((a, b) => dist(a, p) - dist(b, p)).filter((q) => q.label !== last.from.label && dist(q, p) > 40); return start(makeDelivery(pick(k.slice(0, 5)))); }
    const i = circuits.findIndex((c) => c.id === last?.id), lvl = levelOf(save.xp).level;
    const c = circuits.slice(i + 1).find((q) => q.level <= lvl) || circuits[0];
    return start({ type: 'race', id: c.id, title: c.name });
  }
  function finish(result) {
    const m = mission;
    end();
    if (result.ok) sound('done'); else sound('fail');
    emit('result', { mission: m, ...result });
    store();
  }
  let sayT = -1e9;
  function say(text, who) { if (text) { sayT = clockT; emit('say', { text, who }); } }

  /* The weather: slippery streets pay more, and everyone allows you longer. A job keeps the pay it was taken at. */
  function conditions() {
    const w = app.weather?.(), winter = w?.season === 'winter', wet = w?.sky === 'wet';
    const [name, bonus] = winter ? (wet ? ['Snow', 1.4] : ['Ice', 1.2]) : wet ? ['Rain', 1.2] : [null, 1];
    return { name, bonus, ease: 1 + (1 - (w?.grip ?? 1)) * 0.6 };
  }
  /** What a job comes to with the weather's pay on it, and the line about it for the results */
  const weathered = (m, cash, rows) => { const extra = Math.round(cash * (m.wx.bonus - 1)); if (extra) rows.push([`${m.wx.name} pay`, `+${money(extra)}`]); return Math.round(cash) + extra; };

  /* Rides */
  const mult = () => 1 + Math.min(10, streak) * 0.1;
  function rideStep(m, p, dt) {
    const o = m.offer;
    if (m.phase === 'pickup') {
      if (!arrived(m, p, dt, 1.1)) return;
      m.phase = 'ride';
      m.total = m.time = Math.round(secondsFor(o.from, o.to, 0.95) * conditions().ease);
      m.far = dist(o.from, o.to);
      sound('step');
      setStop(goalAt(o.to, o.to.label, 'ride', { color: COLORS.goal }));
      say(line('board', o.to.label), o.rider);
      emit('stop', { mission: m });
      return;
    }
    m.time -= dt;
    // How it feels in the back seat: hard stops, hard corners and knocks wear it down, an easy stretch brings some back
    const g = Math.max(0, Math.abs(feel.along) - 7.5) * 0.045 + Math.max(0, Math.abs(feel.across) - 9.5) * 0.03;
    m.comfort = clamp(m.comfort + (g ? -g * dt : 0.012 * dt), 0, 1);
    const left = dist(p, o.to) / m.far;
    if (g > 0.12) speak(m, 'rough', 9);
    if (!m.spoke.type && left < 0.72 && clockT - sayT > 6) speak(m, o.from.what === 'home' || random() < 0.7 ? o.to.what : o.from.what, 0, 'type');
    if (!m.spoke.smooth && left < 0.38 && m.comfort > 0.9 && clockT - sayT > 8) speak(m, 'smooth', 0, 'smooth');
    if (!m.spoke.slow && m.time < m.total * 0.2 && left > 0.25) speak(m, 'slow', 0, 'slow');
    if (m.time < 0 && !m.spoke.late) speak(m, 'late', 0, 'late');
    // Late costs the tip, and then half the fare; only much too late do they give up on you
    if (m.time < -m.total * 0.6 - 15) { streak = 0; say(line('fail'), o.rider); return finish({ ok: false, title: 'Your rider got out', note: 'You ran well past the time. The next one will be easier.', rows: [], cash: 0, xp: 0 }); }
    if (!arrived(m, p, dt, 0.9)) return;
    const late = m.time < 0, fare = late ? o.pay * 0.6 : o.pay;
    const tip = late ? 0 : o.pay * (0.55 * m.comfort ** 2 + 0.45 * clamp(m.time / m.total * 1.6, 0, 1));
    streak++;
    save.stats.rides++;
    save.stats.bestStreak = Math.max(save.stats.bestStreak, streak);
    const k = mult(), rows = [['Fare', money(fare)], ['Tip', late ? 'None, you were late' : money(tip)], ['Smooth driving', `${Math.round(m.comfort * 100)}%`], [`${streak} in a row`, `×${k.toFixed(1)}`]];
    const cash = weathered(m, (fare + tip) * k, rows), xp = Math.round(o.xp * (late ? 0.6 : 1) * (0.7 + 0.5 * m.comfort));
    say(line(m.comfort > 0.45 ? 'thanks' : 'thanksRough'), o.rider);
    earn(cash, xp, 'ride');
    finish({ ok: true, title: 'Ride complete', note: `${o.rider} to ${o.to.label}`, cash, xp, stars: late ? 3 : clamp(Math.round(2 + m.comfort * 3), 1, 5), rows });
  }
  function speak(m, key, gap, once = null) {
    if (once) { if (m.spoke[once]) return; m.spoke[once] = 1; }
    if (clockT - sayT < Math.max(gap, 3.5) || !LINES[key]) return;
    say(line(key, m.offer.to?.label), m.offer.rider);
  }
  /** Pulled up inside the stop's ring for a moment? */
  function arrived(m, p, dt, wait) {
    const g = m.goal, d = dist(p, g), ok = d < g.r + 2 && Math.abs(p.speed) < STOP_SPEED && WHEELS.has(p.mode);
    m.near = d < 45;
    m.hold = ok ? m.hold + dt : 0;
    m.slowDown = d < g.r + 6 && !ok;
    return m.hold >= wait;
  }

  /* Deliveries */
  function runStep(m, p, dt) {
    const o = m.offer;
    if (m.phase === 'kitchen') {
      if (!arrived(m, p, dt, 1.1)) return;
      m.phase = 'run';
      let t = 0; [o.from, ...o.stops].reduce((a, b) => { t += secondsFor(a, b, 0.85); return b; });
      m.total = m.time = Math.round(t * conditions().ease);
      return drop(m);
    }
    m.time -= dt;
    m.heat = clamp(m.heat - dt / (m.total * 1.9), 0, 1);
    if (Math.abs(feel.across) > 10.5 && clockT - sayT > 12) { m.heat = Math.max(0, m.heat - 0.04); say(line('spill')); }
    if (m.time < -m.total * 0.5 - 20) return finish({ ok: false, title: 'The food went cold', note: 'They made toast instead. Try the run again, or take another.', rows: [], cash: 0, xp: 0 });
    if (!arrived(m, p, dt, 0.8)) return;
    m.n++;
    m.tips += 3 + m.heat * 6;
    sound('step');
    say(line('drop'), o.stops[m.n - 1].label);
    emit('stop', { mission: m });
    if (m.n < o.stops.length) return drop(m);
    const late = m.time < 0, bonus = late ? 0 : o.pay * 0.5 * clamp(m.time / m.total * 1.8, 0, 1);
    const rows = [['Run', money(o.pay * (late ? 0.7 : 1))], ['Tips', money(m.tips)], ['Early', late ? 'No, late' : money(bonus)], ['Still hot', `${Math.round(m.heat * 100)}%`]];
    const cash = weathered(m, o.pay * (late ? 0.7 : 1) + m.tips + bonus, rows);
    save.stats.deliveries++;
    earn(cash, o.xp, 'delivery');
    finish({ ok: true, title: 'Run complete', note: `${o.stops.length} stops for ${o.from.label}`, cash, xp: o.xp, stars: clamp(Math.round(1 + m.heat * 2.6 + (late ? 0 : 1.6)), 1, 5), rows });
  }
  function drop(m) {
    const s = m.offer.stops[m.n];
    setStop(goalAt(s, s.label, 'delivery', { color: COLORS.goal }));
    if (m.n === 0) { sound('step'); emit('stop', { mission: m }); }
  }

  /* Circuits */
  function raceStep(m, p, dt) {
    const c = m.c;
    if (m.phase === 'grid') {
      if (!m.placed) return;
      m.count -= dt;
      const n = Math.ceil(m.count);
      if (n !== m.said && n <= 3) { m.said = n; if (n > 0) { sound('count'); emit('count', { n }); } }
      if (m.count <= 0) { m.phase = 'run'; held = false; sound('go'); emit('count', { n: 0 }); }
      return;
    }
    m.t += dt;
    const g = c.gates[m.gate], d = dist(p, g);
    m.s = at;
    // Far off the course: the way back to the gate; back on it, the course again
    if (off > 2.5 && route === c.route) { m.lost = true; routeGoal.fixed = false; ask(); }
    else if (m.lost && route !== c.route && progress(c.route, p.x, p.z, c.gates[m.gate].s - 180, 200, 260).d < 14) { m.lost = false; routeGoal.fixed = true; route = c.route; at = g.s - Math.min(180, d); off = 0; }
    if (d < g.half + 7) {
      m.gate++;
      const gold = c.times[0] * g.s / c.route.len;
      if (m.gate >= c.gates.length) return raceDone(m);
      sound('step');
      emit('gate', { n: m.gate, of: c.gates.length, delta: m.t - gold });
      m.delta = m.t - gold;
      m.lost = false;
      routeGoal = { ...goalAt(c.gates[m.gate], 'Next gate', 'race'), fixed: true, color: COLORS.race };
      if (route !== c.route) { route = c.route; at = g.s; }
    }
    if (m.t > c.times[2] * 2.5 + 60) finish({ ok: false, title: 'Out of time', note: 'The course has been handed back to the geese.', rows: [], cash: 0, xp: 0 });
  }
  function raceDone(m) {
    const c = m.c, t = m.t, before = save.best[c.id] ?? null, medal = medalOf(c, t), had = medalOf(c, before);
    const rank = { gold: 3, silver: 2, bronze: 1 }, up = (rank[medal] || 0) > (rank[had] || 0);
    // Full pay for a better medal than you had; a third for running it again
    const share = medal ? [0, 0.4, 0.65, 1][rank[medal]] : 0.12, rows = [];
    const cash = weathered(m, c.pay * share * (up || !before ? 1 : 0.35), rows), xp = Math.round(cash * 0.9 + 40);
    if (before === null || t < before) save.best[c.id] = Math.round(t * 10) / 10;
    save.stats.races++;
    earn(cash, xp, 'race');
    finish({ ok: true, title: medal ? `${medal[0].toUpperCase()}${medal.slice(1)} on ${c.name}` : `${c.name} finished`, note: before === null ? 'Your first time round.' : t < before ? `${(before - t).toFixed(1)} s off your best.` : `Your best is still ${clock(before, true)}.`,
      medal: medal || 'none', cash, xp, rows: [['Your time', clock(t, true)], ['Best', clock(save.best[c.id], true)], ['Gold', clock(c.times[0])], ['Silver', clock(c.times[1])], ['Bronze', clock(c.times[2])], ...rows] });
  }

  /* ------------------------------ Skills ------------------------------ */
  const feel = { along: 0, across: 0, speed: 0, heading: 0, first: true };
  let combo = null, passed = new WeakMap(), airT = 0, fastT = 0, driftT = 0, driftPts = 0;
  function score(name, pts) {
    if (!combo) combo = { pts: 0, kinds: new Set(), n: 0, t: 0, name: '' };
    combo.pts += pts;
    if (combo.name !== name || !combo.kinds.has(name)) combo.n++;
    combo.kinds.add(name);
    combo.name = name;
    combo.t = 2.8;
  }
  const comboMult = () => Math.min(5, 1 + (combo.n - 1) * 0.5);
  function skills(p, dt) {
    if (p.mode !== 'car' || held) { view.combo = null; combo = null; return; }
    const v = Math.abs(p.speed);
    // Sideways through a corner
    const slip = Math.atan2(Math.abs(p.side || 0), Math.max(2, v));
    if (v > 7 && slip > 0.2) { driftT += dt; driftPts = v * slip * 9 * dt; if (driftT > 0.35) score('Drift', driftPts); } else driftT = 0;
    // Wheels off the ground
    if (p.air > 0.35) { airT += dt; if (airT > 0.25) score('Air time', 160 * dt); } else airT = 0;
    // Quick, on a clear road
    if (v > 29) { fastT += dt; if (fastT > 2) score('Flat out', 22 * dt); } else fastT = 0;
    // Close past another car, without touching
    if (v > 11) for (const c of app.traffic()) {
      const dx = c.x - p.x, dz = c.z - p.z;
      if (dx * dx + dz * dz > 30) continue;
      const fwd = dx * Math.sin(p.heading) + dz * Math.cos(p.heading), side = Math.abs(dx * Math.cos(p.heading) - dz * Math.sin(p.heading));
      if (Math.abs(fwd) < 2.4 && side > 1.7 && side < 2.9 && clockT - (passed.get(c) ?? -99) > 5) { passed.set(c, clockT); score('Near miss', 60 + v * 3); sound('tick'); }
    }
    if (combo) {
      combo.t -= dt;
      if (combo.t <= 0) bank(); else view.combo = { name: combo.name, pts: Math.round(combo.pts), mult: comboMult(), t: combo.t / 2.8 };
    } else view.combo = null;
  }
  function bank() {
    const total = Math.round(combo.pts * comboMult());
    if (total >= 60) {
      save.stats.bestCombo = Math.max(save.stats.bestCombo, total);
      earn(total / 60, total / 14, 'skill');
      emit('combo', { total, kinds: [...combo.kinds] });
      sound('bank');
    }
    combo = null; view.combo = null;
  }
  let hurtT = -1e9;
  /** Something was hit: (the other's kind, how hard in m/s) */
  function hit(kind, speed) {
    if (kind === 'ground' || speed < 3) return;
    if (combo) { combo = null; view.combo = null; emit('combo-lost'); }
    if (mission?.type === 'ride' && mission.phase === 'ride') { mission.comfort = clamp(mission.comfort - clamp(speed / 45, 0.06, 0.3), 0, 1); speak(mission, 'rough', 5); }
    if (mission?.type === 'delivery' && mission.phase === 'run') { mission.heat = clamp(mission.heat - clamp(speed / 60, 0.04, 0.2), 0, 1); if (clockT - sayT > 6) say(line('spill')); }
    if (speed > 9 && clockT - hurtT > 8 && save.money > 0) {
      hurtT = clockT;
      const cost = Math.min(save.money, Math.round(4 + speed / 3));
      save.money -= cost; dirty = true;
      emit('wallet', { cash: -cost, xp: 0, why: 'repair' });
    }
  }

  /* ------------------------------ Starting a job from the street ------------------------------ */
  // The nearest places with work: a ring in the street by each
  const stands = [...ridePlaces.filter((p) => /hotel|stage|game|work|hospital/.test(p.what)).map((p) => ({ ...p, kind: 'ride' })), ...kitchens.map((p) => ({ ...p, kind: 'delivery' }))];
  let lines = null, nearT = 0, close = [];
  function starts(p, dt) {
    if (mission || view.coach) { view.prompt = null; markers?.starts.forEach((m) => m.hide()); return; }
    lines ??= circuits.map((c) => { const a = c.via[0], b = c.via[1], n = nav.nearest(a.x, a.z, { r: 200, heading: Math.atan2(b.x - a.x, b.z - a.z), routable: true, prefer: c.prefer }); return n && { x: n.x, z: n.z, label: c.name, kind: 'race', id: c.id, level: c.level }; }).filter(Boolean);
    nearT -= dt;
    if (nearT <= 0) { nearT = 0.5; close = [...stands, ...lines].map((s) => [dist(s, p), s]).filter(([d]) => d < 260).sort((a, b) => a[0] - b[0]).slice(0, 3); }
    markers?.starts.forEach((m, i) => { const s = close[i]?.[1]; if (s) m.show(s.x, s.z, 4.2, COLORS[s.kind]); else m.hide(); });
    const here = close.map(([, s]) => s).find((s) => dist(s, p) < 7.5);
    view.prompt = here && WHEELS.has(p.mode) && Math.abs(p.speed) < 6 ? { kind: here.kind, s: here,
      text: here.kind === 'ride' ? `Pick up a rider at ${here.label}` : here.kind === 'delivery' ? `Run an order for ${here.label}`
        : here.level > levelOf(save.xp).level ? `${here.label}: opens at level ${here.level}` : `Race the ${here.label.replace(/^The /, '')}`,
      locked: here.kind === 'race' && here.level > levelOf(save.xp).level } : null;
  }
  function interact() {
    const q = view.prompt;
    if (!q || q.locked) return false;
    if (q.kind === 'race') return start({ type: 'race', id: q.s.id, title: q.s.label });
    if (q.kind === 'delivery') return start(makeDelivery(q.s));
    const lvl = levelOf(save.xp).level, to = choose(ridePlaces.filter((r) => r.label !== q.s.label), q.s, 900, 1900 + lvl * 350);
    return start(to && makeRide(q.s, to));
  }

  /* ------------------------------ The first half-minute ------------------------------ */
  let coach = null;
  function onboard() { coach = { step: 0, t: 0, from: { ...app.player() }, driven: 0 }; }
  function skipOnboard() { coach = null; view.coach = null; save.onboarded = true; store(); }
  function coaching(p, dt) {
    if (!coach) { view.coach = null; return; }
    coach.t += dt;
    coach.driven += Math.abs(p.speed) * dt;
    const go = (n) => { coach.step = n; coach.t = 0; sound('tick'); };
    if (coach.step === 0 && (coach.driven > 45 || p.mode !== 'car')) go(1);
    else if (coach.step === 1 && (coach.t > 9 || slid)) go(2);
    else if (coach.step === 2 && !mission && !coach.given) {
      const o = rideNear(p, 160, 420) || rideNear(p, 160, 900);
      if (!o || !start(o)) return skipOnboard();
      coach.given = true;
    } else if (coach.step === 2 && mission?.phase === 'ride') go(3);
    else if (coach.step >= 2 && !mission) return skipOnboard();
    else if (coach.step === 3 && coach.t > 8) return skipOnboard();
    if (Math.abs(p.side || 0) > 2.5) slid = true;
    view.coach = coach && { step: coach.step, of: 4 };
  }
  let slid = false;

  /* ------------------------------ Every frame ------------------------------ */
  function update(dt) {
    if (!(dt > 0)) return;
    clockT += dt;
    const p = app.player();
    // How the car is being driven: smoothed acceleration along and across it (m/s2)
    if (!feel.first) {
      const k = 1 - Math.exp(-dt * 7), turn = p.heading - feel.heading;
      feel.along += ((Math.abs(p.speed) - Math.abs(feel.speed)) / dt - feel.along) * k;
      feel.across += ((turn - Math.round(turn / (Math.PI * 2)) * Math.PI * 2) / dt * p.speed - feel.across) * k;
      if (Math.abs(feel.along) > 60) feel.along = 0; // set down somewhere else
    }
    feel.first = false; feel.speed = p.speed; feel.heading = p.heading;
    save.stats.driven += Math.abs(p.speed) * dt / 1000;

    if (mission) {
      if (mission.type === 'ride') rideStep(mission, p, dt);
      else if (mission.type === 'delivery') runStep(mission, p, dt);
      else raceStep(mission, p, dt);
    } else if (waypoint) {
      if (routeGoal !== waypoint) goTo(waypoint);
      if (dist(p, waypoint) < 16) { emit('arrived', { label: waypoint.label }); waypoint = null; goTo(null); }
    } else if (routeGoal) goTo(null);
    coaching(p, dt);
    follow(p, dt);
    skills(p, dt);
    starts(p, dt);
    places?.update(p, dt);
    panel(p);
    tickT += dt;
    if (tickT > 1) { // the last ten seconds are counted out
      tickT = 0;
      if (mission?.time > 0 && mission.time < 10.5) sound('tick');
      startT++;
      if (dirty && startT % 5 === 0) store();
    }
    if (markers) {
      const g = mission?.goal;
      if (mission?.type === 'race') {
        const a = mission.c.gates[mission.gate], b = mission.c.gates[mission.gate + 1];
        if (a) markers.gates[0].show(a.x, a.z, a.heading, a.half, b ? COLORS.race : COLORS.goal); else markers.gates[0].hide();
        if (b) markers.gates[1].show(b.x, b.z, b.heading, b.half, '#2a6d8a'); else markers.gates[1].hide();
      } else if (g) markers.goal.show(g.x, g.z, g.r, g.color);
      else if (waypoint) markers.goal.show(waypoint.x, waypoint.z, 6, COLORS.goal);
      else markers.goal.hide();
      markers.lay(app.settings?.routeLine === false || p.mode === 'helicopter' ? null : route, at, p.y + 0.5);
      markers.tick(dt);
    }
  }

  /** The mission card: { kind, tag, title, sub, time, low, bars: [[name, share]], steps: [done, of], foot } */
  function panel(p) {
    const m = mission;
    if (!m) { view.panel = null; return; }
    const stopHint = m.slowDown ? 'Pull up inside the ring' : m.hold > 0 ? 'Hold it there' : null;
    if (m.type === 'ride') {
      const o = m.offer, riding = m.phase === 'ride';
      view.panel = { kind: 'ride', tag: riding ? 'Ride' : 'Pick up', title: riding ? o.to.label : `${o.rider} at ${o.from.label}`, sub: stopHint || (riding ? o.to.street && `on ${o.to.street}` : o.from.street && `on ${o.from.street}`) || '',
        time: riding ? m.time : null, low: riding && m.time < 15, late: riding && m.time < 0, bars: riding ? [['Comfort', m.comfort]] : [], foot: `${money(o.pay * m.wx.bonus)} fare${streak ? `, ×${mult().toFixed(1)} for ${streak} in a row` : ''}` };
    } else if (m.type === 'delivery') {
      const o = m.offer, run = m.phase === 'run', s = o.stops[m.n];
      view.panel = { kind: 'delivery', tag: run ? `Stop ${m.n + 1} of ${o.stops.length}` : 'Collect', title: run ? s.label : o.from.label, sub: stopHint || (run ? `with ${o.bag}` : `${o.bag}, on ${o.from.street}`),
        time: run ? m.time : null, low: run && m.time < 15, late: run && m.time < 0, bars: run ? [['Hot', m.heat]] : [], steps: [m.n, o.stops.length], foot: `${money(o.pay * m.wx.bonus)} and tips` };
    } else {
      const c = m.c, best = save.best[c.id];
      view.panel = { kind: 'race', tag: `Gate ${Math.min(m.gate + 1, c.gates.length)} of ${c.gates.length}`, title: c.name, sub: m.lost ? 'Off the course. Follow the line back.' : m.delta === undefined ? (best ? `Your best is ${clock(best, true)}` : `Gold is ${clock(c.times[0])}`) : `${m.delta > 0 ? '+' : '−'}${Math.abs(m.delta).toFixed(1)} s on gold`,
        time: m.t, race: true, ahead: m.delta < 0, bars: [], steps: [m.gate, c.gates.length], foot: `Gold ${clock(c.times[0])}, silver ${clock(c.times[1])}, bronze ${clock(c.times[2])}` };
    }
  }

  /* ------------------------------ Cars ------------------------------ */
  function unlockOf(v) {
    const u = v?.unlock;
    if (u === null || u === undefined || u === 0 || u === false || u === true) return { level: 1, price: 0 };
    if (typeof u === 'number') return u <= 20 ? { level: u, price: 0 } : { level: 1, price: u };
    if (typeof u === 'object') return { level: Number(u.level) || 1, price: Number(u.price ?? u.cost ?? u.money) || 0, note: u.note || u.text || '' };
    return { level: 1, price: 0, note: String(u) };
  }
  /** What stands between you and a car: { owned, level, price, can, why } */
  function carState(v) {
    const u = unlockOf(v), lvl = levelOf(save.xp).level, owned = save.cars.includes(v.id) || (u.level <= 1 && !u.price);
    const why = owned ? '' : lvl < u.level ? `Opens at level ${u.level}` : save.money < u.price ? `You need ${money(u.price - save.money)} more` : '';
    return { ...u, owned: owned || (!u.price && lvl >= u.level), can: !why, why };
  }
  function buyCar(id) {
    const v = app.vehicles().find((q) => q.id === id), s = v && carState(v);
    if (!s || s.owned || !s.can) return !!s?.owned;
    save.money -= s.price;
    save.cars.push(id);
    sound('money');
    emit('wallet', { cash: -s.price, xp: 0, why: 'car' });
    store();
    return true;
  }
  function useCar(id, color = 0) {
    const v = app.vehicles().find((q) => q.id === id);
    if (!v || !carState(v).owned) return false;
    save.car = id; save.color = color;
    app.setVehicle(id, color);
    store();
    return true;
  }

  if (places) {
    places.onFound = (P, n, of) => {
      save.found = [...places.known];
      earn(15, 75, 'place');
      sound('found');
      emit('found', { name: P.name, fact: P.fact, n, of });
      store();
    };
  }

  return {
    view, save, on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    update, offers: getOffers, start, cancel, retry, next, interact, hit, buyCar, useCar, carState, onboard, skipOnboard,
    get conditions() { return conditions(); }, circuits, layout, kitchens, ridePlaces,
    setWaypoint(w) { waypoint = w && { x: w.x, z: w.z, label: w.name || w.label || 'Your pin', kind: 'pin', color: COLORS.goal }; if (!mission) goTo(waypoint); },
    get waypoint() { return waypoint; },
    get mission() { return mission; }, get route() { return route; }, get along() { return at; }, get streak() { return streak; },
    get level() { return levelOf(save.xp); }, get held() { return held; }, get goal() { return mission?.goal ?? (mission?.type === 'race' ? routeGoal : waypoint); },
    /** For the map: where jobs start round here */
    get stands() { return [...stands, ...(lines || [])]; },
    store, earn, last: () => last, busy: () => !!coach
  };
}
