// The screens of Mpls Drive and what the HUD shows: the title over a live shot of the street, the menu, the phone (jobs
// and places), the garage, settings, the results card and photo mode; and while driving the job card, the next turn, the
// speed, the way to the stop and the news. It reads the game (js/mpls-game.js) and never decides anything about it.
// index.html has the HUD's own elements; the screens are built here when they're first opened, and css/menus.css with
// them, so none of it costs the first frame anything.
import * as THREE from 'three/webgpu';
import { clock, money } from './mpls-game.js';
import { hasGame, freshGame, saveGame } from './mpls-save.js';
import { SEASONS, SKIES } from './mpls-weather.js';
import { isTypingInField, NYC_LANDMARKS } from './city-config.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const MILE = 1609.344, FOOT = 0.3048;

/** An element: h('button', { class, onclick, 'aria-label' }, children...). Text stays text, whatever's in it. */
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') el.style.cssText = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(3).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}
const icon = (name, cls = '') => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  svg.setAttribute('class', `icon ${cls}`.trim());
  svg.setAttribute('aria-hidden', 'true');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
};
// Written only when it changes: the HUD runs every frame
const text = (el, v) => { v = String(v); if (el && el._t !== v) { el._t = v; el.textContent = v; } };
const show = (el, on) => { if (el && el.hidden === !!on) el.hidden = !on; };
const attr = (el, k, v) => { if (el && el[`_${k}`] !== v) { el[`_${k}`] = v; el.style.setProperty(k, v); } };

const HINTS = {
  person: [[['W', 'S'], 'Walk'], [['A', 'D'], 'Turn'], [['Space'], 'Jump'], [['2'], 'Back to the car']],
  car: [[['W', 'S'], 'Go, stop'], [['A', 'D'], 'Steer'], [['Space'], 'Drift'], [['J'], 'Phone'], [['M'], 'Map']],
  cyclist: [[['W', 'S'], 'Pedal, brake'], [['A', 'D'], 'Lean'], [['J'], 'Phone'], [['M'], 'Map']],
  helicopter: [[['W', 'S'], 'Pitch'], [['A', 'D'], 'Turn'], [['Space', 'E'], 'Up'], [['Q', 'C'], 'Down']]
};
const FULL_SCALE = { person: 8.2, car: 40, cyclist: 19, helicopter: 52 }; // m/s at the end of the dial
const TIMES = [['golden', 'Golden hour'], ['midday', 'Midday'], ['twilight', 'Twilight'], ['midnight', 'Night']];
const skyName = (id, season) => (id === 'wet' && season === 'winter' ? 'Snow' : SKIES.find(([k]) => k === id)?.[1]);
const TRAVEL = { downtown: 'Nicollet Mall', ids: 'IDS Center', stadium: 'U.S. Bank Stadium', stonearch: 'Mill City and the Stone Arch', stanthony: 'St. Anthony Main', uptown: 'Uptown', bdemakaska: 'Bde Maka Ska', minnehaha: 'Minnehaha Falls' };
const CAMERAS = { chase: 'Behind the car', action: 'Low and close', pov: 'From the driver’s seat', stoneArch: 'Stone Arch Bridge', nicollet: 'Nicollet Mall', stadium: 'The stadium’s prow', foshay: 'Foshay Tower deck', loring: 'Loring Park', riverfront: 'Over the river', drone: 'Aerial tour' };
const CONTROLS = [
  ['Drive', [['W S or arrows', 'Go, brake and reverse', 'RT LT'], ['A D or arrows', 'Steer', 'Left stick'], ['Space', 'Handbrake, to drift', 'A'], ['Shift', 'Boost', 'B'], ['B', 'Horn', ''], ['R', 'Back on the street, or start a circuit again', 'D-pad right']]],
  ['Look', [['Drag', 'Look round', 'Right stick'], ['Wheel', 'Nearer or further', ''], ['V', 'Next camera', 'Y'], ['H', 'Hide everything', ''], ['P', 'Photo mode', '']]],
  ['Jobs', [['J or Tab', 'Phone', 'D-pad left'], ['F or Enter', 'Take the job you’re parked at', 'X'], ['M', 'Map', 'Back'], ['Backspace', 'Drop the job', ''], ['Esc', 'Menu', 'Start']]],
  ['Get about', [['1 2 3 4', 'Walk, drive, cycle, fly', 'LB RB'], ['G', 'Garage', ''], ['N', 'Sound on or off', '']]]
];

export function createUI(app, game) {
  const { settings, controllerManager, cameraSystem, audioSystem, mapSystem, save = game.save } = app;
  const body = document.body, root = $('screens'), titleEl = $('title-screen'), titleBody = $('title-body');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  let input = 'keys', pace = 1, title = false, photo = null, fading = 0;
  const stack = []; // the open screens, the last on top: { name, el, build, done }

  const metric = () => settings.units === 'kmh';
  const speedOf = (ms) => Math.round(Math.abs(ms) * (metric() ? 3.6 : 2.23694));
  /** A distance as a sign would put it */
  function far(m) {
    if (metric()) return m < 950 ? `${Math.max(0, Math.round(m / 10) * 10)} m` : `${(m / 1000).toFixed(1)} km`;
    if (m < 290) { const f = m / FOOT; return `${Math.round(f / (f < 200 ? 10 : 50)) * (f < 200 ? 10 : 50)} ft`; }
    return `${(m / MILE).toFixed(1)} mi`;
  }
  const key = (keys, pad) => h('kbd', {}, input === 'pad' && pad ? pad : keys);

  /* ------------------------------ Screens ------------------------------ */
  const blocking = () => title || stack.length > 0 || !!photo || fading > 0;
  const top = () => stack[stack.length - 1];
  function refreshState() {
    const open = title || stack.length > 0;
    body.classList.toggle('menu-open', open);
    app.touchControls.setEnabled(!open && !photo && !mapSystem.isFullMapOpen);
    app.gamepadControls.setEnabled(!open && !photo && !mapSystem.isFullMapOpen);
    controllerManager.resetInput();
    if (titleBody) titleBody.inert = stack.length > 0;
    titleEl?.classList.toggle('under', stack.length > 0);
    for (const s of stack) s.el.inert = s !== top();
  }
  /** Put a screen up. build(el) fills it, and again when the screen's own state changes (redraw) */
  function open(name, build, { cls = '', label = name, done = null } = {}) {
    if (top()?.name === name) return;
    const el = h('section', { class: `screen ${name} ${cls}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': label });
    const s = { name, el, build, done, from: document.activeElement, at: performance.now() };
    stack.push(s);
    el.append(...build());
    root.append(el);
    refreshState();
    focusFirst(el);
    return s;
  }
  function close(all = false) {
    while (stack.length) {
      const s = stack.pop();
      s.done?.();
      s.el.remove();
      if (!all) { refreshState(); if (blocking()) (s.from?.isConnected ? s.from : focusables()[0])?.focus({ preventScroll: true }); else document.activeElement?.blur?.(); return; }
    }
    refreshState();
    document.activeElement?.blur?.();
  }
  function redraw(focus) {
    const s = top();
    if (!s) return;
    const list = s.el.querySelector('[data-scroll]'), y = list?.scrollTop || 0, id = focus || document.activeElement?.dataset?.id;
    s.el.replaceChildren(...s.build());
    const again = s.el.querySelector('[data-scroll]');
    if (again) again.scrollTop = y;
    (id && s.el.querySelector(`[data-id="${CSS.escape(id)}"]`) || s.el.querySelector('[data-first]'))?.focus({ preventScroll: true });
  }
  const focusables = () => [...(top()?.el || photo?.el || (mapSystem.isFullMapOpen ? $('fullmap-modal') : titleBody) || root).querySelectorAll('button:not(:disabled), input, a[href]')].filter((e) => e.offsetParent !== null);
  const focusFirst = (el) => (el.querySelector('[data-first]') || el.querySelector('.sheet-body button:not(:disabled)') || el.querySelector('button:not(:disabled)'))?.focus({ preventScroll: true });
  /** Moves the focus the way an arrow key or a D-pad points: to the nearest thing over there */
  function move(dir) {
    input = dir === 'key' ? input : 'pad';
    return step(dir);
  }
  function step(dir) {
    if (dir === 'back') return back();
    const all = focusables(), on = all.includes(document.activeElement) ? document.activeElement : null;
    if (dir === 'ok') { on?.click(); return; }
    if (!on) { focusFirst(top()?.el || photo?.el || titleBody || root); return; }
    if (on.type === 'range' && (dir === 'left' || dir === 'right')) {
      if (dir === 'left') on.stepDown(1); else on.stepUp(1);
      on.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    const a = on.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2;
    let best = null, bd = Infinity;
    for (const el of all) {
      if (el === on) continue;
      const b = el.getBoundingClientRect(), dx = b.left + b.width / 2 - ax, dy = b.top + b.height / 2 - ay;
      const gapX = Math.max(0, b.left - a.right, a.left - b.right), gapY = Math.max(0, b.top - a.bottom, a.top - b.bottom);
      const [along, gap, side] = dir === 'up' ? [-dy, gapY, gapX] : dir === 'down' ? [dy, gapY, gapX] : dir === 'left' ? [-dx, gapX, gapY] : [dx, gapX, gapY];
      if (along < 4 || (gap === 0 && side > 0)) continue;
      const d = gap + side * 3.5 + Math.abs(dir === 'up' || dir === 'down' ? dx : dy) * 0.12;
      if (d < bd) { bd = d; best = el; }
    }
    if (best) { best.focus({ preventScroll: true }); best.scrollIntoView({ block: 'nearest', inline: 'nearest' }); app.sound('tick'); }
  }
  function back() {
    if (mapSystem.isFullMapOpen) mapSystem.toggleFullMap(false);
    else if (photo) endPhoto();
    else if (stack.length) close();
  }
  /** Out of every menu and back to the street */
  function resume() {
    if (title) leaveTitle();
    close(true);
  }

  const btn = (label, onclick, props = {}) => h('button', { type: 'button', onclick, ...props }, label);
  const head = (name, note) => h('header', { class: 'screen-head' }, h('div', {}, h('h2', {}, name), note && h('p', {}, note)),
    btn(icon('close'), () => close(), { class: 'icon-btn', 'aria-label': 'Close', title: 'Close [Esc]' }));
  /** A row of choices, one of them on */
  const choice = (name, list, value, set) => h('div', { class: 'seg', role: 'radiogroup', 'aria-label': name },
    list.map(([v, label]) => btn(label, () => { set(v); redraw(`${name}-${v}`); }, { role: 'radio', 'aria-checked': String(v === value), class: v === value ? 'on' : '', 'data-id': `${name}-${v}` })));

  /* The menu's rows are plain type; the one you're on is a street sign */
  const row = (label, onclick, { sub, first, id, disabled } = {}) => btn([h('span', { class: 'row-name' }, label), sub && h('span', { class: 'row-sub' }, sub)], onclick,
    { class: 'menu-row', 'data-first': first, 'data-id': id || label, disabled });

  /* ------------------------------ Title ------------------------------ */
  function showTitle() {
    title = true;
    const played = hasGame() && (save.onboarded || save.xp > 0), lvl = game.level;
    titleBody.replaceChildren(h('nav', { class: 'menu', 'aria-label': 'Main menu' },
      played ? row('Continue', () => leaveTitle(), { first: true, sub: `Level ${lvl.level}, ${money(save.money)}` })
        : row('Play', () => { leaveTitle(); game.onboard(); }, { first: true, sub: 'Pick up your first rider' }),
      played ? row('Take a job', () => openPhone(), { sub: 'Rides, orders and circuits' })
        : row('Free roam', () => { leaveTitle(); game.skipOnboard(); }, { sub: 'Just drive' }),
      row('Garage', openGarage), row('Settings', openSettings)));
    titleBody.classList.add('in');
    refreshState();
    focusFirst(titleBody);
  }
  function leaveTitle() {
    if (!title) return;
    title = false;
    titleEl.classList.add('gone');
    setTimeout(() => titleEl.remove(), 600);
    handBack();
    refreshState();
    document.activeElement?.blur?.();
    hintUntil = performance.now() + 14000;
  }

  /* ------------------------------ The weather ------------------------------ */
  const skies = () => SKIES.map(([id]) => [id, skyName(id, app.weather().season)]);
  function setWeather(next) {
    app.selectWeather(next);
    settings.season = app.weather().season; settings.sky = app.weather().sky;
    app.saveSettings();
  }
  /** A small mark by the money, when it's anything but a clear summer's day */
  function weatherChanged() {
    const { season, sky } = app.weather(), el = $('hud-weather');
    const id = sky === 'wet' ? (season === 'winter' ? 'snow' : 'rain') : sky === 'cloudy' ? 'cloud' : season === 'winter' ? 'snow' : season === 'fall' ? 'leaf' : null;
    const pays = game.conditions;
    show(el, !!id);
    if (id) { el.replaceChildren(icon(id)); el.title = `${SEASONS.find(([k]) => k === season)[1]}, ${skyName(sky, season).toLowerCase()}${pays.name ? `: jobs pay ${Math.round((pays.bonus - 1) * 100)}% more` : ''}`; }
  }

  /* ------------------------------ The menu ------------------------------ */
  function openMenu() {
    open('pause', () => {
      const m = game.mission;
      return [h('div', { class: 'menu-side' }, h('h2', { class: 'menu-title' }, 'Paused'),
        h('nav', { class: 'menu', 'aria-label': 'Menu' },
          row('Keep driving', () => resume(), { first: true }),
          m && row(m.type === 'race' ? 'Restart the circuit' : 'Start the job again', () => { resume(); game.retry(); }),
          m && row('Drop the job', () => { resume(); game.cancel(); }),
          row('Phone', () => openPhone()), row('Map', () => { close(true); mapSystem.toggleFullMap(true); }),
          !m && row('Garage', openGarage), row('Photo mode', startPhoto), row('Settings', openSettings), row('Controls', openControls))),
      h('div', { class: 'panel menu-card' },
        h('h3', {}, 'Time of day'), choice('time', TIMES, app.lightingSystem.activePresetId, (v) => app.selectTime(v)),
        h('h3', {}, 'Season'), choice('season', SEASONS, app.weather().season, (v) => setWeather({ season: v })),
        h('h3', {}, 'Weather'), choice('sky', skies(), app.weather().sky, (v) => setWeather({ sky: v })),
        h('h3', {}, 'Camera'), h('div', { class: 'chips' }, app.CAMERA_PRESETS.map((c) => btn(CAMERAS[c.id] || c.name, () => { app.selectCamera(c.id, true); redraw(`cam-${c.id}`); },
          { class: cameraSystem.activePresetId === c.id ? 'chip on' : 'chip', 'aria-pressed': String(cameraSystem.activePresetId === c.id), 'data-id': `cam-${c.id}` }))),
        h('h3', {}, 'Go straight to'), h('div', { class: 'chips' }, Object.entries(app.TELEPORT_LOCATIONS).map(([id, at]) => btn(TRAVEL[id] || id, () => { resume(); app.travel(at, false); }, { class: 'chip', disabled: !!m }))),
        m && h('p', { class: 'note' }, 'You can jump across town once the job is done.'))];
    }, { label: 'Paused' });
  }
  function openControls() {
    open('controls', () => [h('div', { class: 'panel sheet' }, head('Controls'),
      h('div', { class: 'sheet-body two', 'data-scroll': true }, CONTROLS.map(([name, list]) => h('section', {}, h('h3', {}, name),
        list.filter(([k]) => k !== 'Shift' || 'boost' in controllerManager.keys).map(([k, what, pad]) => h('div', { class: 'key-row' }, h('span', { class: 'keys' }, h('kbd', {}, k), pad && h('kbd', { class: 'pad', title: 'Gamepad' }, pad)), h('span', {}, what)))))))]);
  }

  /* ------------------------------ Settings ------------------------------ */
  let wiping = false;
  function openSettings() {
    wiping = false;
    const put = (k, v) => { settings[k] = v; app.saveSettings(); apply(k); };
    const line = (name, note, control) => h('div', { class: 'set-row' }, h('div', {}, h('div', { class: 'set-name' }, name), note && h('p', {}, note)), control);
    const toggle = (k, name, note, flip = false) => line(name, note, btn(h('span', { class: 'knob' }), () => { put(k, !settings[k]); redraw(k); },
      { class: 'switch', role: 'switch', 'aria-checked': String(!!settings[k]), 'aria-label': name, 'data-id': k }));
    const slider = (k, name, note) => line(name, note, h('input', { type: 'range', min: 0, max: 100, step: 5, value: Math.round(settings[k] * 100), 'aria-label': name, 'data-id': k, style: `--v:${settings[k] * 100}%`,
      oninput: (e) => { e.target.style.setProperty('--v', `${e.target.value}%`); put(k, e.target.value / 100); } }));
    open('settings', () => [h('div', { class: 'panel sheet' }, head('Settings'), h('div', { class: 'sheet-body', 'data-scroll': true },
      h('h3', {}, 'Picture'),
      line('Quality', settings.quality === 'auto' ? `Auto follows your frame rate. Now ${app.quality === 'lowest' ? 'low' : app.quality}.` : 'Lower it if driving feels choppy.',
        choice('quality', [['auto', 'Auto'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']], settings.quality, (v) => put('quality', v))),
      toggle('fps', 'Show frame rate'),
      h('h3', {}, 'The city'),
      line('Time of day', null, choice('time', TIMES, app.lightingSystem.activePresetId, (v) => app.selectTime(v))),
      line('Season', null, choice('season', SEASONS, app.weather().season, (v) => setWeather({ season: v }))),
      line('Weather', 'Rain, snow and ice are slippery, and jobs pay more.', choice('sky', skies(), app.weather().sky, (v) => setWeather({ sky: v }))),
      h('h3', {}, 'Driving'),
      line('Units', null, choice('units', [['mph', 'mph, feet'], ['kmh', 'km/h, meters']], settings.units, (v) => put('units', v))),
      toggle('routeLine', 'Route on the street', 'The blue line and arrows ahead of the car.'),
      toggle('radarTurns', 'Radar turns with you', 'Off keeps north at the top.'),
      toggle('hints', 'Show the keys', 'Along the bottom, when you set off.'),
      h('h3', {}, 'Camera and sound'),
      slider('volume', 'Volume'), slider('shake', 'Camera shake'), toggle('invertY', 'Invert looking up and down'),
      h('h3', {}, 'Your game'),
      line(wiping ? 'Erase everything?' : 'Start over', 'Money, levels, cars, best times and places found.', wiping
        ? h('div', { class: 'pair' }, btn('Erase it', wipe, { class: 'btn btn-small btn-bad', 'data-id': 'wipe' }), btn('Keep it', () => { wiping = false; redraw('wipe'); }, { class: 'btn btn-small btn-quiet' }))
        : btn('Erase progress', () => { wiping = true; redraw('wipe'); }, { class: 'btn btn-small btn-quiet', 'data-id': 'wipe' }))))]);
  }
  function wipe() {
    wiping = false;
    game.cancel();
    const fresh = freshGame();
    for (const k of Object.keys(save)) delete save[k];
    Object.assign(save, fresh, { onboarded: true });
    saveGame(save);
    app.placesForget?.();
    if (title) showTitle();
    close();
    toast('Fresh start', 'Your money, cars and times are back to nothing.');
  }
  function apply(k) {
    const all = !k;
    if (all || k === 'volume') audioSystem.setVolume(settings.volume);
    if (k === 'quality') app.chooseQuality(settings.quality);
    if (all || k === 'invertY') cameraSystem.invertY = settings.invertY;
    if (all || k === 'shake') cameraSystem.shakeScale = reduced.matches ? 0 : settings.shake;
    if (all || k === 'units') { text($('hud-unit'), metric() ? 'km/h' : 'mph'); ticks(); }
    if (all || k === 'radarTurns') mapSystem.turns = settings.radarTurns;
    if (all || k === 'fps') show($('hud-fps-box'), settings.fps);
    if (all || k === 'hints') hints();
    if (all) weatherChanged();
  }

  /* ------------------------------ The phone ------------------------------ */
  let tab = 'rides';
  const km = (v) => far(v * 1000);
  function take(offer) { resume(); game.start(offer); }
  const card = (cls, onclick, main, side, props = {}) => btn([h('span', { class: 'card-main' }, main), h('span', { class: 'card-side' }, side)], onclick, { class: `card ${cls}`, ...props });
  function phoneList() {
    const m = game.mission, p = app.player(), away = (s) => far(Math.hypot(s.x - p.x, s.z - p.z));
    if (tab === 'places') {
      const list = NYC_LANDMARKS.map((l) => ({ l, d: Math.hypot(l.x - p.x, l.z - p.z), got: save.found.includes(l.name) })).sort((a, b) => a.got - b.got || a.d - b.d);
      return list.map(({ l, d, got }) => card(got ? 'place got' : 'place', () => { resume(); mapSystem.setPin({ x: l.x, z: l.z, name: l.name }); },
        [h('b', {}, l.name), h('span', {}, got ? app.factOf(l.name) : `${far(d)} away`)], got ? icon('check') : h('span', { class: 'go' }, 'Route'), { 'data-id': l.name }));
    }
    const offers = game.offers();
    if (tab === 'rides') return offers.rides.map((o) => card('ride', () => take(o), [h('b', {}, o.to.label), h('span', {}, `${o.rider}, at ${o.from.label}`), h('span', { class: 'dim' }, `${away(o.from)} away, then ${km(o.km)}`)], [h('span', { class: 'pay' }, money(o.pay * game.conditions.bonus)), h('span', { class: 'dim' }, 'plus tip')], { 'data-id': o.id }));
    if (tab === 'runs') return offers.runs.map((o) => card('delivery', () => take(o), [h('b', {}, o.from.label), h('span', {}, `${o.bag[0].toUpperCase()}${o.bag.slice(1)}`), h('span', { class: 'dim' }, `${away(o.from)} away, ${o.stops.length} stops, ${km(o.km)}`)], [h('span', { class: 'pay' }, money(o.pay * game.conditions.bonus)), h('span', { class: 'dim' }, 'plus tips')], { 'data-id': o.id }));
    return offers.circuits.map((o) => card(`race${o.locked ? ' locked' : ''}`, () => take(o), [h('b', {}, o.title), h('span', {}, o.blurb), h('span', { class: 'dim' }, o.locked ? `Opens at level ${o.level}` : o.best ? `Best ${clock(o.best, true)}, gold ${clock(o.times[0])}` : `Gold ${clock(o.times[0])}, silver ${clock(o.times[1])}, bronze ${clock(o.times[2])}`)],
      [o.locked ? icon('lock') : h('span', { class: `medal ${o.medal || 'none'}`, 'aria-label': o.medal ? `${o.medal} medal` : 'No medal yet' }), !o.locked && h('span', { class: 'pay' }, money(o.pay * game.conditions.bonus))], { 'data-id': o.id, disabled: o.locked || (!!m && false) }));
  }
  function openPhone(which) {
    if (photo) return;
    if (top()?.name === 'phone') return close();
    if (which) tab = which;
    open('phone', () => {
      const m = game.mission, l = game.level, v = game.view.panel;
      return [h('div', { class: 'panel device' },
        h('header', { class: 'device-head' }, h('div', {}, h('div', { class: 'big' }, money(save.money)), h('div', { class: 'dim' }, `Level ${l.level}, ${l.title.toLowerCase()}`)),
          btn(icon('close'), () => close(), { class: 'icon-btn', 'aria-label': 'Close' })),
        h('div', { class: 'xp', title: l.to ? `${(l.to - save.xp).toLocaleString('en-US')} to the next level` : 'Top level' }, h('span', { style: `transform:scaleX(${l.share})` })),
        m && h('div', { class: 'now' }, h('div', {}, h('span', { class: 'dim' }, 'On the job'), h('b', {}, v?.title || m.offer.title)), h('div', { class: 'pair' }, btn('Start again', () => { resume(); game.retry(); }, { class: 'btn btn-small btn-quiet' }), btn('Drop it', () => { game.cancel(); redraw(); }, { class: 'btn btn-small btn-quiet' }))),
        h('div', { class: 'device-list', role: 'tabpanel', 'aria-label': 'Offers', 'data-scroll': true }, game.conditions.name && tab !== 'places' && h('p', { class: 'note wx' }, icon(game.conditions.name === 'Rain' ? 'rain' : 'snow'), `${{ Rain: 'Rain', Snow: 'Snow', Ice: 'Icy streets' }[game.conditions.name]}: jobs pay ${Math.round((game.conditions.bonus - 1) * 100)}% more.${tab === 'circuits' ? ' Medal times are for dry streets.' : ' You get longer, too.'}`),
          phoneList().map((c, i) => { if (!i) c.dataset.first = ''; return c; }),
          (tab === 'rides' || tab === 'runs') && btn('Look for others', () => { game.offers(true); redraw('others'); }, { class: 'btn btn-quiet more', 'data-id': 'others' }),
          tab === 'places' && h('p', { class: 'note' }, `${save.found.length} of ${NYC_LANDMARKS.length} found. Drive up to one to add it.`)),
        h('div', { class: 'tabs', role: 'tablist' }, [['rides', 'Rides', 'hand'], ['runs', 'Orders', 'bag'], ['circuits', 'Circuits', 'flag'], ['places', 'Places', 'pin']].map(([id, name, ic]) =>
          btn([icon(ic), h('span', {}, name)], () => { tab = id; redraw(`tab-${id}`); top().el.querySelector('[data-scroll]').scrollTop = 0; }, { role: 'tab', 'aria-selected': String(tab === id), class: tab === id ? 'on' : '', 'data-id': `tab-${id}` }))))];
    }, { label: 'Phone' });
  }

  /* ------------------------------ The garage ------------------------------ */
  let shown = 0, tint = 0;
  const cars = () => { const list = app.vehicles(); return list.length ? list : [{ id: 'stock', name: 'Your car', class: 'Sedan', blurb: 'It starts in January. What more do you want?', colors: [] }]; };
  function openGarage() {
    if (photo) return;
    app.drive();
    const list = cars(), now = controllerManager.getVehicle?.()?.id ?? controllerManager.getVehicle?.();
    shown = Math.max(0, list.findIndex((v) => v.id === (save.car || now)));
    tint = save.color || 0;
    spin = 0;
    const look = () => { const v = list[shown]; if (v.id !== 'stock') app.setVehicle(v.id, tint); };
    const swatch = (c) => (typeof c === 'number' ? `#${c.toString(16).padStart(6, '0')}` : typeof c === 'string' ? c : c?.hex || c?.color || c?.value || '#888');
    // Each spec's number, and it as a share of the best in the garage (quicker to 60 is a longer bar)
    const share = (v, k) => { const all = list.map((q) => Number(q[k])).filter(Number.isFinite), hi = Math.max(...all), lo = Math.min(...all), n = Number(v[k]); return Number.isFinite(n) ? 0.12 + 0.88 * (hi > lo ? (k === 'accel' ? hi - n : n - lo) / (hi - lo) : 1) : null; };
    const SPECS = [['Top speed', 'top', (n) => (metric() ? `${Math.round(n * 1.609)} km/h` : `${n} mph`)], [metric() ? '0 to 100' : '0 to 60', 'accel', (n) => `${n.toFixed(1)} s`], ['Grip', 'grip', (n) => `${n.toFixed(2)} g`],
      ['Weight', 'mass', (n) => (metric() ? `${n.toLocaleString('en-US')} kg` : `${(Math.round(n * 2.2046 / 50) * 50).toLocaleString('en-US')} lb`)]];
    open('garage', () => {
      const v = list[shown], s = game.carState(v), using = v.id === 'stock' || (save.car ? save.car === v.id : now === v.id || shown === 0);
      const price = s.price ? money(s.price) : 'Free';
      const flip = (d) => { shown = (shown + d + list.length) % list.length; tint = list[shown].id === save.car ? save.color : 0; look(); redraw(d < 0 ? 'prev' : 'next'); };
      return [h('div', { class: 'garage-name' }, h('h2', {}, v.name), h('p', {}, v.class || '')),
        h('div', { class: 'panel garage-card' },
          h('div', { class: 'garage-top' }, h('div', { class: 'big' }, money(save.money)), btn(icon('close'), () => close(), { class: 'icon-btn', 'aria-label': 'Close' })),
          v.blurb && h('p', {}, v.blurb),
          h('div', { class: 'specs' }, SPECS.map(([name, k, put]) => { const f = share(v, k); return f !== null && h('div', { class: 'spec' }, h('span', {}, name), h('span', { class: 'meter' }, h('span', { style: `transform:scaleX(${f.toFixed(3)})` })), h('b', {}, put(Number(v[k])))); })),
          v.colors?.length > 1 && h('div', { class: 'swatches', role: 'radiogroup', 'aria-label': 'Color' }, v.colors.map((c, i) => btn('', () => { tint = i; look(); if (s.owned && using) game.useCar(v.id, i); redraw(`col-${i}`); },
            { class: i === tint ? 'swatch on' : 'swatch', role: 'radio', 'aria-checked': String(i === tint), 'aria-label': v.colorNames?.[i] || `Color ${i + 1}`, title: v.colorNames?.[i], style: `--c:${swatch(c)}`, 'data-id': `col-${i}` }))),
          using ? h('div', { class: 'garage-state' }, icon('check'), 'You’re driving this one')
            : s.owned ? btn('Drive this one', () => { game.useCar(v.id, tint); close(); }, { class: 'btn wide', 'data-id': 'use', 'data-first': true })
              : btn(s.can ? `Buy it for ${price}` : s.why, () => { if (game.buyCar(v.id)) { game.useCar(v.id, tint); redraw('use'); } }, { class: `btn wide${s.can ? '' : ' btn-quiet'}`, disabled: !s.can, 'data-id': 'buy', 'data-first': s.can }),
          list.length > 1 && h('div', { class: 'garage-nav' }, btn('Back', () => flip(-1), { class: 'btn btn-quiet', 'data-id': 'prev' }), h('span', {}, `${shown + 1} of ${list.length}`), btn('Next', () => flip(1), { class: 'btn btn-quiet', 'data-id': 'next', 'data-first': !s.can || using })))];
    }, { label: 'Garage', done: () => {
      // Back into the car that's yours: looking isn't buying
      if (list[0].id !== 'stock') app.setVehicle(save.car || now || list[0].id, save.car ? save.color : 0);
      if (!title) handBack();
    } });
  }

  /* ------------------------------ Results ------------------------------ */
  function results(e) {
    app.gamepadControls.reset?.();
    const again = { ride: 'Another ride', delivery: 'Another order', race: 'Next circuit' }[e.mission.type];
    // Keys still held from the driving mustn't press a button that has only just come up
    const ready = (fn) => () => { if (performance.now() - born > 450) { resume(); fn?.(); } };
    const born = performance.now();
    open('results', () => [h('div', { class: `panel result ${e.ok ? 'ok' : 'bad'}` },
      e.medal ? h('span', { class: `medal large ${e.medal}`, 'aria-hidden': 'true' }) : e.ok && h('div', { class: 'stars', 'aria-label': `${e.stars} of 5 stars` }, Array.from({ length: 5 }, (_, i) => icon('star', i < e.stars ? 'on' : ''))),
      h('h2', {}, e.title), e.note && h('p', {}, e.note),
      e.rows.length > 0 && h('dl', {}, e.rows.map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v)))),
      e.ok && h('div', { class: 'earned' }, h('span', { class: 'big' }, `+${money(e.cash)}`), h('span', { class: 'dim' }, `${e.xp} XP`)),
      h('div', { class: 'result-actions' }, btn(e.ok ? again : 'Try again', ready(() => (e.ok ? game.next() : game.retry())), { class: 'btn wide', 'data-first': true }),
        e.ok && e.mission.type === 'race' && btn('Run it again', ready(() => game.retry()), { class: 'btn btn-quiet wide' }),
        btn('Keep driving', ready(), { class: 'btn btn-quiet wide' })))], { label: e.title });
  }

  /* ------------------------------ Photo mode ------------------------------ */
  const held = new Set();
  function startPhoto() {
    if (photo) return;
    if (title) leaveTitle();
    close(true);
    const cam = cameraSystem.camera, d = new THREE.Vector3();
    cam.getWorldDirection(d);
    const pad = h('div', { class: 'photo-pad' }), bar = h('div', { class: 'panel photo-bar' }), el = h('section', { class: 'photo', 'aria-label': 'Photo mode' }, pad, bar);
    photo = { el, pos: cam.position.clone(), yaw: Math.atan2(d.x, d.z), pitch: Math.asin(clamp(d.y, -1, 1)), fov: cam.fov, home: { ...app.player() }, push: 0 };
    const zoom = h('input', { type: 'range', min: 15, max: 90, step: 1, value: Math.round(photo.fov), 'aria-label': 'Zoom', oninput: (e) => { photo.fov = Number(e.target.value); } });
    const draw = () => {
      bar.replaceChildren(h('div', { class: 'photo-scene' }, choicePlain(TIMES, app.lightingSystem.activePresetId, (v) => { app.selectTime(v); draw(); }),
        choicePlain(SEASONS, app.weather().season, (v) => { setWeather({ season: v }); draw(); }), choicePlain(skies(), app.weather().sky, (v) => { setWeather({ sky: v }); draw(); })), h('label', { class: 'photo-zoom' }, 'Zoom', zoom),
        btn('Save picture', savePhoto, { class: 'btn', 'data-first': true }), btn('Done', endPhoto, { class: 'btn btn-quiet' }));
    };
    const choicePlain = (list, value, set) => h('div', { class: 'seg' }, list.map(([v, label]) => btn(label, () => set(v), { class: v === value ? 'on' : '', 'aria-pressed': String(v === value) })));
    draw();
    const touches = new Map();
    pad.addEventListener('pointerdown', (e) => { pad.setPointerCapture(e.pointerId); touches.set(e.pointerId, [e.clientX, e.clientY]); });
    pad.addEventListener('pointermove', (e) => {
      const was = touches.get(e.pointerId);
      if (!was) return;
      const dx = e.clientX - was[0], dy = e.clientY - was[1], other = [...touches].find(([id]) => id !== e.pointerId)?.[1];
      if (other) photo.push += (Math.hypot(e.clientX - other[0], e.clientY - other[1]) - Math.hypot(was[0] - other[0], was[1] - other[1])) * 0.03; // a pinch goes forward
      else { photo.yaw += dx * 0.004 * photo.fov / 55; photo.pitch = clamp(photo.pitch + dy * 0.004 * photo.fov / 55, -1.4, 1.4); }
      touches.set(e.pointerId, [e.clientX, e.clientY]);
    });
    for (const t of ['pointerup', 'pointercancel']) pad.addEventListener(t, (e) => touches.delete(e.pointerId));
    pad.addEventListener('wheel', (e) => { e.preventDefault(); photo.fov = clamp(photo.fov + e.deltaY * 0.03, 15, 90); zoom.value = photo.fov; }, { passive: false });
    root.append(el);
    body.classList.add('photo-mode');
    refreshState();
    toast('Photo mode', app.touchControls.available ? 'Drag to look, pinch to move.' : 'Drag to look. W A S D to move, Q and E for down and up.', { photo: true });
  }
  function endPhoto() {
    if (!photo) return;
    photo.el.remove();
    for (const el of document.querySelectorAll('.toast.always')) el.remove(); // how to take a picture
    photo = null;
    held.clear();
    body.classList.remove('photo-mode');
    handBack();
    refreshState();
  }
  function savePhoto() {
    app.snap = (canvas) => canvas.toBlob((blob) => {
      if (!blob) return toast('That picture didn’t save', 'Your browser kept it to itself. A screenshot will work.', { photo: true });
      const a = h('a', { href: URL.createObjectURL(blob), download: 'mpls-drive.png' });
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      toast('Picture saved', null, { photo: true });
    }, 'image/png');
  }

  /* ------------------------------ Cameras of our own ------------------------------ */
  let spin = 0, shotT = 0, offsetOn = false;
  const eye = new THREE.Vector3(), aim = new THREE.Vector3();
  /** The follow camera takes over again from behind the car */
  function handBack() {
    if (offsetOn) { cameraSystem.camera.clearViewOffset(); offsetOn = false; }
    app.selectCamera(cameraSystem.activePresetId, true);
  }
  const shiftView = (x, y) => { const c = cameraSystem.camera, w = innerWidth, t = innerHeight; c.setViewOffset(w, t, Math.round(w * x), Math.round(t * y), w, t); offsetOn = true; };
  function camera(sys, dt) {
    const c = sys.camera, narrow = innerWidth < 760;
    if (photo) {
      const P = photo, pads = navigator.getGamepads?.() || [], pad = [...pads].find((g) => g?.connected && g.axes.length >= 4), ax = (i) => (pad && Math.abs(pad.axes[i]) > 0.15 ? pad.axes[i] : 0);
      const on = (...k) => (k.some((q) => held.has(q)) ? 1 : 0), v = (on('ShiftLeft', 'ShiftRight') ? 22 : 7) * dt;
      P.yaw -= ax(2) * dt * 1.6; P.pitch = clamp(P.pitch - ax(3) * dt * 1.2, -1.4, 1.4);
      const f = (on('KeyW', 'ArrowUp') - on('KeyS', 'ArrowDown') - ax(1)) * v + P.push, s = (on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft') + ax(0)) * v, u = (on('KeyE') - on('KeyQ')) * v;
      P.push = 0;
      const sy = Math.sin(P.yaw), cy = Math.cos(P.yaw), cp = Math.cos(P.pitch), sp = Math.sin(P.pitch);
      P.pos.x += sy * cp * f - cy * s; P.pos.y += sp * f + u; P.pos.z += cy * cp * f + sy * s;
      const dx = P.pos.x - P.home.x, dz = P.pos.z - P.home.z, d = Math.hypot(dx, dz);
      if (d > 160) { P.pos.x = P.home.x + dx * 160 / d; P.pos.z = P.home.z + dz * 160 / d; }
      P.pos.y = clamp(P.pos.y, app.surfaceY(P.pos.x, P.pos.z, P.pos.y + 1) + 0.35, P.home.y + 160);
      eye.copy(P.pos); aim.set(P.pos.x + sy * cp, P.pos.y + sp, P.pos.z + cy * cp);
      c.fov = P.fov;
    } else if (title || stack.some((s) => s.name === 'garage')) {
      const e = controllerManager.getActiveEntity(), p = e.position, garage = stack.some((s) => s.name === 'garage'), size = e.type === 'helicopter' ? 2.2 : e.type === 'car' ? clamp((vehicle()?.chase?.[0] || 6.7) / 6.7, 0.9, 2.2) : 0.62;
      shotT += dt;
      // Low over the street off the front corner, drifting; the garage walks right round the car
      const still = reduced.matches, a = garage ? e.heading + 0.6 + (spin += still ? 0 : dt * 0.22) : e.heading + 0.52 + (still ? 0 : Math.sin(shotT * 0.09) * 0.28);
      const r = (garage ? 6.6 : 7.4) * size * (narrow ? 1.7 : 1), up = (garage ? 1.75 : 1.15 + (still ? 0 : (1 - Math.cos(shotT * 0.13)) * 0.7)) * Math.max(0.85, size);
      eye.set(p.x + Math.sin(a) * r, p.y + up, p.z + Math.cos(a) * r);
      eye.y = Math.max(eye.y, app.surfaceY(eye.x, eye.z, eye.y + 1) + 0.5);
      aim.set(p.x, p.y + (garage ? 0.62 : 1.0) * Math.max(0.8, size), p.z);
      c.fov = garage ? 42 : 46;
      if (narrow) shiftView(0, garage ? 0.2 : -0.2); else shiftView(garage ? 0.13 : -0.17, garage ? 0 : -0.05);
    } else return;
    sys.currentPos.copy(eye); sys.currentLookAt.copy(aim);
    c.position.copy(eye);
    c.lookAt(aim);
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
  }

  /* ------------------------------ News ------------------------------ */
  function toast(name, note, { cls = '', time = 3600, photo: always = false } = {}) {
    const box = $('hud-toasts');
    while (box.children.length > 1) box.firstChild.remove();
    const el = h('div', { class: `toast ${cls}` }, h('b', {}, name), note && h('span', {}, note));
    if (always) el.classList.add('always');
    box.append(el);
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 320); }, time);
  }
  let sayOff = 0, delta = null;
  const say = $('hud-say'), wallet = $('hud-wallet'), count = $('hud-count');
  game.on((e) => {
    if (e.type === 'say') {
      say.replaceChildren(...(e.who ? [h('b', {}, e.who)] : []), e.text);
      say.classList.add('show');
      clearTimeout(sayOff);
      sayOff = setTimeout(() => say.classList.remove('show'), 2600 + e.text.length * 55);
    } else if (e.type === 'result') { results(e); }
    else if (e.type === 'count') {
      text(count, e.n || 'Go'); count.classList.toggle('go', !e.n); show(count, true);
      if (!e.n) setTimeout(() => show(count, false), 750);
    } else if (e.type === 'wallet' && e.cash) {
      delta?.remove();
      const d = delta = h('span', { class: `wallet-delta ${e.cash < 0 ? 'less' : ''}` }, `${e.cash < 0 ? '−' : '+'}${money(Math.abs(e.cash))}${e.why === 'repair' ? ' for the bodywork' : ''}`);
      wallet.append(d);
      setTimeout(() => d.remove(), 2400);
    } else if (e.type === 'level') later.push(() => toast(`Level ${e.level}: ${e.title}`, e.cars.length ? `${e.cars.map((c) => c.name).join(' and ')} ${e.cars.length > 1 ? 'are' : 'is'} in the garage for you.` : null, { time: 5200 }));
    else if (e.type === 'found') toast(e.name, `${e.fact ? `${e.fact} ` : ''}${e.n} of ${e.of} places found.`, { cls: 'place', time: 7500 });
    else if (e.type === 'arrived') toast(`You’re at ${e.label}`);
    else if (e.type === 'cancel') { show(count, false); say.classList.remove('show'); toast('Job dropped', 'No harm done. There are more on the phone.'); }
    else if (e.type === 'combo-lost') toast('Combo lost');
    else if (e.type === 'start') show(count, false);
  });
  const later = []; // news that waits for the results card to go

  let fadeOff = null;
  /** The dip to dark over a jump across town */
  function fade(on) {
    fading = Math.max(0, fading + (on ? 1 : -1));
    $('screen-fade').classList.toggle('on', fading > 0);
    clearTimeout(fadeOff);
    return new Promise((r) => { fadeOff = setTimeout(r, app.DEBUG ? 0 : on ? 300 : 0); if (app.DEBUG) r(); });
  }

  /* ------------------------------ The HUD ------------------------------ */
  const el = Object.fromEntries(['hud-mission', 'hud-coach', 'hud-turn', 'hud-money', 'hud-level', 'hud-xp', 'hud-fps', 'hud-prompt', 'hud-controls-hint', 'hud-combo', 'hud-speed', 'hud-speed-meter', 'hud-boost', 'hud-gear', 'hud-altitude', 'hud-active-mode', 'hud-goal', 'hud-cluster', 'hud-location', 'dial-ticks'].map((id) => [id, $(id)]));
  let hintUntil = performance.now() + 14000, slowT = 0, frames = 0, frameT = 0, mode = controllerManager.activeMode;

  function ticks() {
    const NS = 'http://www.w3.org/2000/svg', g = el['dial-ticks'], full = fullScale();
    const unit = metric() ? 3.6 : 2.23694, max = full * unit, by = max > 160 ? 40 : max > 60 ? 20 : max > 25 ? 10 : 5;
    g.replaceChildren();
    for (let v = 0; v <= max + 0.01; v += by) {
      const a = (225 - 270 * v / max) * Math.PI / 180, l = document.createElementNS(NS, 'line');
      for (const [k, r, f] of [['x1', 84, Math.cos], ['x2', 90, Math.cos]]) l.setAttribute(k, (100 + f(a) * r).toFixed(1));
      for (const [k, r] of [['y1', 84], ['y2', 90]]) l.setAttribute(k, (100 - Math.sin(a) * r).toFixed(1));
      g.append(l);
    }
  }
  const vehicle = () => { const v = controllerManager.getVehicle?.(); return v && typeof v === 'object' ? v : app.vehicles().find((q) => q.id === (v ?? save.car)) || null; };
  function fullScale() {
    const top = mode === 'car' ? Number(vehicle()?.top) : NaN; // mph (js/mpls-vehicles.js)
    return top > 20 ? top * 1.08 / 2.23694 : FULL_SCALE[mode] || 40;
  }
  function hints() {
    el['hud-controls-hint'].replaceChildren(...(settings.hints ? HINTS[mode] || [] : []).map(([keys, what]) => h('span', { class: 'hint' }, keys.map((k) => h('kbd', {}, k)), h('span', { class: 'hint-label' }, what))));
    hintUntil = performance.now() + 14000;
  }
  function modeChanged(m) {
    mode = m;
    hints(); ticks();
    text(el['hud-active-mode'], m === 'car' ? vehicle()?.name || '' : { person: 'On foot', cyclist: 'By bike', helicopter: 'In the air' }[m]);
    el['hud-active-mode'].classList.add('show');
    setTimeout(() => el['hud-active-mode'].classList.remove('show'), 3200);
  }

  /* The job card: built when the kind of job changes, then filled in */
  let mk = '', parts = null;
  function missionCard(v) {
    const box = el['hud-mission'], on = !!v;
    show(box, on);
    body.classList.toggle('mission-on', on);
    if (!v) { mk = ''; return; }
    const kind = `${v.kind}|${v.bars.map((b) => b[0])}|${v.steps?.[1]}|${input}`;
    if (kind !== mk) {
      mk = kind;
      const p = parts = { tag: h('span', { class: 'mission-tag' }), time: h('span', { class: 'mission-time' }), title: h('div', { class: 'mission-title' }), sub: h('div', { class: 'mission-sub' }), foot: h('div', { class: 'mission-foot' }),
        bars: v.bars.map(([name]) => { const f = h('span'); return { f, el: h('div', { class: 'mission-bar' }, h('span', {}, name), h('span', { class: 'meter' }, f)) }; }), steps: v.steps && Array.from({ length: v.steps[1] }, () => h('span')) };
      box.style.setProperty('--c', { ride: '#ffbe55', delivery: '#ff7c61', race: '#4fd0f5' }[v.kind]);
      box.replaceChildren(h('div', { class: 'mission-top' }, p.tag, p.time), p.title, p.sub, ...p.bars.map((b) => b.el), ...(p.steps ? [h('div', { class: 'mission-steps' }, p.steps)] : []), p.foot,
        h('div', { class: 'mission-keys' }, btn([key('R', '▸'), v.kind === 'race' ? 'Restart' : 'Back on the street'], () => again()), btn([key('⌫', 'Menu'), 'Drop it'], () => game.cancel())));
    }
    const p = parts;
    text(p.tag, v.tag); text(p.title, v.title); text(p.sub, v.sub); text(p.foot, v.foot);
    text(p.time, v.time === null ? '' : v.race ? clock(v.time, true) : v.time < 0 ? `−${clock(-v.time)}` : clock(v.time));
    p.time.className = `mission-time${v.late ? ' late' : v.low ? ' low' : v.ahead ? ' ahead' : ''}`;
    v.bars.forEach(([, share], i) => { attr(p.bars[i].f, 'transform', `scaleX(${share.toFixed(2)})`); attr(p.bars[i].f, 'background', share < 0.3 ? 'var(--bad)' : 'var(--mint)'); });
    p.steps?.forEach((s, i) => s.classList.toggle('on', i < v.steps[0]));
  }
  const COACH = [
    ['Take it for a spin', () => (body.classList.contains('touch-enabled') ? 'Push the stick up to go and lean it to steer.' : input === 'pad' ? 'The right trigger goes, the left one stops, the left stick steers.' : 'W and S to go and stop, A and D to steer.')],
    ['Slide a corner', () => { const boost = 'boost' in controllerManager.keys; return body.classList.contains('touch-enabled') ? `Hold Drift while you turn.${boost ? ' Boost is for the straights.' : ''}` : input === 'pad' ? `Hold A while you turn.${boost ? ' B is the boost.' : ''}` : `Hold Space while you turn.${boost ? ' Shift is the boost.' : ''}`; }],
    ['Your first rider is waiting', () => 'Follow the blue line and stop inside the ring.'],
    ['Drive it like you know them', () => `Easy on the corners and the tip goes up. ${body.classList.contains('touch-enabled') ? 'More jobs are on the phone, up top.' : input === 'pad' ? 'D-pad left opens the phone.' : 'J opens the phone, M the map.'}`]
  ];
  let coachKey = '';
  function coachCard(c) {
    show(el['hud-coach'], !!c && !(c.step > 1 && innerHeight < 480));
    const k = c ? `${c.step}|${input}` : '';
    if (k === coachKey) return;
    coachKey = k;
    if (c) el['hud-coach'].replaceChildren(h('div', { class: 'coach-title' }, COACH[c.step][0]), h('p', {}, COACH[c.step][1]()),
      h('div', { class: 'coach-foot' }, h('div', { class: 'coach-dots', 'aria-hidden': 'true' }, COACH.map((_, i) => h('span', { class: i <= c.step ? 'on' : '' }))), btn('Skip', () => game.skipOnboard(), { class: 'coach-skip' })));
  }
  const TURN = { left: ['right', 1], right: ['right', 0], 'slight-left': ['slight-right', 1], 'slight-right': ['slight-right', 0], 'sharp-left': ['sharp-right', 1], 'sharp-right': ['sharp-right', 0], uturn: ['uturn', 0], straight: ['straight', 0], arrive: ['arrive', 0] };
  let turnKey = '', turnParts = null;
  function turnSign(t, racing) {
    const on = !!t && t.d > 0 && !(racing && (t.kind === 'straight' || t.kind === 'arrive'));
    show(el['hud-turn'], on);
    if (!on) return;
    const k = `${t.kind}|${t.name}`;
    if (k !== turnKey) {
      turnKey = k;
      const [ic, flip] = TURN[t.kind] || TURN.straight;
      turnParts = h('div', { class: 'guide-dist' });
      el['hud-turn'].replaceChildren(icon(`t-${ic}`, flip ? 'flip' : ''), h('div', { class: 'guide-text' }, h('div', { class: 'guide-name' }, t.name || (t.kind === 'arrive' ? 'Your stop' : 'Next street')), turnParts));
    }
    text(turnParts, t.d < 12 ? 'Now' : `${t.kind === 'arrive' ? 'In ' : ''}${far(t.d)}`);
    el['hud-turn'].classList.toggle('soon', t.d < 90);
  }
  function combo(c) {
    show(el['hud-combo'], !!c);
    if (!c) return;
    const box = el['hud-combo'];
    if (!box._p) { const name = h('div', { class: 'combo-name' }), pts = h('span'), x = h('small'), f = h('span'); box._p = { name, pts, x, f }; box.append(name, h('div', { class: 'combo-pts' }, pts, x), h('div', { class: 'meter' }, f)); }
    text(box._p.name, c.name); text(box._p.pts, c.pts.toLocaleString('en-US')); text(box._p.x, c.mult > 1 ? `×${c.mult}` : '');
    attr(box._p.f, 'transform', `scaleX(${c.t.toFixed(2)})`);
  }
  let promptKey = '';
  function prompt(q) {
    show(el['hud-prompt'], !!q);
    const k = q ? `${q.text}|${input}` : '';
    if (k === promptKey) return;
    promptKey = k;
    if (!q) return;
    el['hud-prompt'].style.setProperty('--c', { ride: '#ffbe55', delivery: '#ff7c61', race: '#4fd0f5' }[q.kind]);
    el['hud-prompt'].disabled = !!q.locked;
    el['hud-prompt'].replaceChildren(...(q.locked ? [icon('lock')] : [key('F', 'X')]), q.text);
  }
  el['hud-prompt'].addEventListener('click', () => game.interact());

  const at = new THREE.Vector3();
  function goalPin(g, player) {
    const box = el['hud-goal'];
    show(box, !!g && g.d > 14);
    if (!g || g.d <= 14) return;
    const cam = cameraSystem.camera, w = innerWidth, t = innerHeight;
    let y = app.surfaceY(g.x, g.z, player.y + 8);
    if (!Number.isFinite(y)) y = player.y;
    at.set(g.x, y + 3.2 + Math.min(14, g.d * 0.02), g.z).applyMatrix4(cam.matrixWorldInverse);
    const behind = at.z > -0.5, k = cam.projectionMatrix.elements, f = Math.max(0.5, Math.abs(at.z));
    let x = at.x * k[0] / f, v = -at.y * k[5] / f; // -1..1 across the screen, down positive
    if (behind) v = Math.max(v, 0.9);
    const L = 1 - 2 * 46 / w, T = 1 - 2 * 110 / t, out = behind || Math.abs(x) > L || Math.abs(v) > T;
    if (out) {
      const s = Math.max(Math.abs(x) / L, Math.abs(v) / T) || 1;
      if (behind && Math.abs(x) < 0.02) x = 0.02;
      x /= s; v /= s;
    }
    if (t > w && v > 0.55 && body.classList.contains('touch-enabled')) { v = 0.42; if (Math.abs(x) < 0.5) x = x < 0 ? -L : L; } // (clear of the stick and the dial, on a phone held upright)
    box.style.transform = `translate(${((x + 1) * w / 2).toFixed(1)}px, ${((v + 1) * t / 2).toFixed(1)}px)`;
    box.classList.toggle('edge', out);
    if (out) attr(box.firstElementChild, 'transform', `rotate(${(Math.atan2(x * w, -v * t) * 180 / Math.PI).toFixed(0)}deg)`);
    attr(box, '--c', g.color);
    text(box.lastElementChild, far(g.d));
  }

  let locText = null;
  const placeNames = new Set(NYC_LANDMARKS.map((l) => l.name));
  function whereabouts(label) {
    if (label === locText) return;
    locText = label;
    const cut = label.indexOf(' · '), place = cut >= 0 ? label.slice(0, cut) : placeNames.has(label) || label === 'Minneapolis' ? label : '', streets = cut >= 0 ? label.slice(cut + 3) : place ? '' : label;
    el['hud-location'].replaceChildren(...(place ? [h('div', { class: 'location-place' }, place)] : []), ...(streets ? [h('div', { class: 'location-signs' }, streets.split(' & ').map((s) => h('span', { class: 'street-sign' }, s)))] : []));
  }

  let shownMoney = save.money;
  /** After each frame is drawn */
  function draw(dt) {
    if (later.length && !blocking()) later.shift()();
    if (photo || title) return;
    const p = app.player(), e = controllerManager.getActiveEntity(), v = game.view, now = performance.now(), speed = Math.abs(p.speed);
    if (!stack.length) {
      text(el['hud-speed'], speedOf(speed));
      const share = clamp(speed / fullScale(), 0, 1);
      attr(el['hud-speed-meter'], 'stroke-dasharray', `${(share * 100).toFixed(1)} 200`);
      el['hud-speed-meter'].classList.toggle('hot', share > 0.86);
      const boost = Number.isFinite(e.boost) ? clamp(e.boost, 0, 1) : null;
      el['hud-cluster'].classList.toggle('no-boost', boost === null);
      if (boost !== null) attr(el['hud-boost'], 'stroke-dasharray', `${(boost * 100).toFixed(1)} 200`);
      if (mode === 'car') { const g = e.gear; text(el['hud-gear'], g === undefined ? (p.speed < -0.4 ? 'R' : 'D') : g === 0 ? 'N' : g < 0 ? 'R' : g); }
      else if (mode === 'helicopter') text(el['hud-altitude'], Math.max(0, Math.round((p.y - app.surfaceY(p.x, p.z, p.y)) / FOOT)).toLocaleString('en-US'));
      missionCard(v.panel);
      coachCard(v.coach);
      turnSign(v.turn, game.mission?.type === 'race');
      combo(v.combo);
      prompt(v.prompt);
      goalPin(v.goal, p);
      const fast = speed > 9 || (body.classList.contains('driving-fast') && speed > 5);
      body.classList.toggle('driving-fast', fast);
      el['hud-controls-hint'].classList.toggle('faded', now > hintUntil || !!v.prompt || !!v.coach || !!game.mission);
    }
    if (shownMoney !== save.money) { const d = save.money - shownMoney; shownMoney = Math.abs(d) < 1 ? save.money : shownMoney + d * Math.min(1, dt * 7); if (Math.abs(save.money - shownMoney) < 0.6) shownMoney = save.money; }
    slowT -= dt;
    if (slowT <= 0) {
      slowT = 0.25;
      const where = cameraSystem.getActivePreset().category === 'follow' ? p : cameraSystem.currentPos, l = game.level;
      whereabouts(app.getLocationLabel(where.x, where.z));
      text(el['hud-level'], l.level);
      attr(el['hud-xp'], 'transform', `scaleX(${l.share.toFixed(3)})`);
    }
    text(el['hud-money'], money(shownMoney));
  }

  /** Before each frame: how fast the city runs, 0 (a menu is up) to 1 */
  function tick(dt, raw) {
    if (settings.fps) { frames++; frameT += Math.max(0, raw); if (frameT > 0.5) { text(el['hud-fps'], Math.round(frames / frameT)); frames = 0; frameT = 0; } }
    const paused = (stack.length > 0 && !title) || !!photo || mapSystem.isFullMapOpen;
    pace = paused ? Math.max(0, pace - dt * 4) : Math.min(1, pace + dt * 5);
    audioSystem.duck = paused ? 0.25 : title ? 0.6 : 1;
    return pace;
  }

  /** R: a circuit from the start line; otherwise back on the street, for when you're stuck */
  function again() {
    if (blocking()) return;
    if (game.mission?.type === 'race') game.retry();
    else { const p = app.player(); app.teleportTo(p.x, p.z, p.heading); }
  }
  const toggleMenu = () => { if (mapSystem.isFullMapOpen) mapSystem.toggleFullMap(false); else if (photo) endPhoto(); else if (stack.length) close(); else if (!title) openMenu(); };

  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key !== 'Shift') input = 'keys';
    if (e.code === 'Escape') { if (!e.repeat && !(title && !stack.length)) { e.preventDefault(); toggleMenu(); } return; }
    if (mapSystem.isFullMapOpen) return;
    if (photo) {
      if (/^(Key[WASDQE]|Arrow|Shift)/.test(e.code)) { held.add(e.code); e.preventDefault(); } else if (e.code === 'KeyP' && !e.repeat) endPhoto();
      return;
    }
    if (blocking()) {
      const dir = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }[e.code];
      if (dir && !(e.target.type === 'range' && (dir === 'left' || dir === 'right'))) { e.preventDefault(); step(dir); }
      else if (e.code === 'Tab') { // the focus stays in the screen
        const all = focusables(), i = all.indexOf(document.activeElement);
        e.preventDefault();
        all[(i + (e.shiftKey ? -1 : 1) + all.length) % all.length]?.focus();
      } else if (e.code === 'KeyJ' && top()?.name === 'phone') close();
      return;
    }
    if (isTypingInField(e) || e.repeat) return;
    const act = { KeyJ: () => openPhone(), Tab: () => openPhone(), KeyP: startPhoto, KeyG: () => { if (!game.mission) openGarage(); else toast('Finish or drop the job first'); },
      KeyF: () => game.interact(), Enter: () => game.interact(), KeyR: again, Backspace: () => game.cancel() }[e.code];
    if (act) { e.preventDefault(); act(); }
  });
  window.addEventListener('keyup', (e) => held.delete(e.code));
  window.addEventListener('blur', () => held.clear());
  window.addEventListener('gamepadconnected', () => { input = 'pad'; });
  document.addEventListener('visibilitychange', () => { if (document.hidden && !app.DEBUG && !blocking() && !mapSystem.isFullMapOpen && game.mission) openMenu(); });
  $('btn-phone').addEventListener('click', () => openPhone());
  $('btn-open-map').addEventListener('click', () => mapSystem.toggleFullMap(true));
  $('btn-menu').addEventListener('click', openMenu);
  if ('onVehicleChange' in controllerManager) {
    const others = controllerManager.onVehicleChange;
    controllerManager.onVehicleChange = (...a) => { others?.(...a); ticks(); if (!stack.length) modeChanged(mode); };
  }

  apply();
  hints(); ticks();

  return {
    get blocking() { return blocking(); },
    get pace() { return pace; },
    get camera() { return photo || title || stack.some((s) => s.name === 'garage') ? camera : null; },
    get screen() { return photo ? 'photo' : top()?.name || (title ? 'title' : null); },
    tick, draw, move, again, toggleMenu, openMenu, openPhone, openGarage, openSettings, openControls, startPhoto, endPhoto, weatherChanged, close, resume, toast, fade, modeChanged,
    cameraChanged(preset) { if (preset.category === 'scenic' && !stack.length) toast(CAMERAS[preset.id] || preset.name, 'V for the next view', { time: 2200 }); },
    mapToggled() { refreshState(); },
    /** Once the first frame is on the screen: the title, or straight on without one (#debug) */
    async begin() {
      const link = h('link', { rel: 'stylesheet', href: new URL('../css/menus.css', import.meta.url).href });
      await new Promise((r) => { link.onload = link.onerror = r; document.head.append(link); });
      if (titleEl?.isConnected) showTitle(); else modeChanged(mode);
    }
  };
}
