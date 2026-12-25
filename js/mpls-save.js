// What Mpls Drive remembers on this device: the settings, and the player's money, experience, cars and best times.
// Each is one versioned entry in localStorage. Anything missing, damaged or from a later version falls back to the
// default field by field, so a bad entry never keeps the game from starting; with storage blocked it all still plays.

const SETTINGS_KEY = 'mpls-settings', GAME_KEY = 'mpls-game', FOUND_KEY = 'mpls-found';
export const VERSION = 1;

const read = (key) => { try { const v = JSON.parse(localStorage.getItem(key)); return v && typeof v === 'object' ? v : null; } catch { return null; } };
const write = (key, v) => { try { localStorage.setItem(key, JSON.stringify(v)); return true; } catch { return false; } };

export const SETTINGS = {
  quality: 'auto',      // auto | low | medium | high
  season: 'summer',     // summer | fall | winter (js/mpls-weather.js)
  sky: 'clear',         // clear | cloudy | wet: rain, or snow in winter
  volume: 0.8,          // 0..1
  units: 'mph',         // mph | kmh
  shake: 1,             // camera shake, 0..1
  invertY: false,       // look up by pulling down
  routeLine: true,      // the route on the street
  radarTurns: true,     // the radar turns with you; false: north stays up
  hints: true,          // the keys along the bottom
  fps: false            // frames per second in the corner
};
const CHOICES = { quality: ['auto', 'low', 'medium', 'high'], units: ['mph', 'kmh'], season: ['summer', 'fall', 'winter'], sky: ['clear', 'cloudy', 'wet'] };

export function loadSettings() {
  const s = { ...SETTINGS }, saved = read(SETTINGS_KEY);
  for (const k of Object.keys(SETTINGS)) {
    const v = saved?.[k];
    if (typeof v !== typeof SETTINGS[k]) continue;
    if (CHOICES[k] ? !CHOICES[k].includes(v) : typeof v === 'number' && !(v >= 0 && v <= 1)) continue;
    s[k] = v;
  }
  return s;
}
export const saveSettings = (s) => write(SETTINGS_KEY, { version: VERSION, ...s });

export const freshGame = () => ({ version: VERSION, money: 0, xp: 0, cars: [], car: null, color: 0, best: {}, found: [], onboarded: false,
  stats: { rides: 0, deliveries: 0, races: 0, bestStreak: 0, bestCombo: 0, driven: 0 } });

const num = (v, lo = 0, hi = 1e9) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : null);
const strings = (v) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string' && x.length < 80))] : []);
export function loadGame() {
  const g = freshGame(), s = read(GAME_KEY);
  // The places found by the versions before there was a game
  let old = null;
  try { old = JSON.parse(localStorage.getItem(FOUND_KEY)); } catch { /* nothing to bring over */ }
  g.found = strings(old);
  if (!s || !(s.version <= VERSION)) return g;
  g.money = num(s.money) ?? 0;
  g.xp = num(s.xp) ?? 0;
  g.cars = strings(s.cars);
  g.car = typeof s.car === 'string' ? s.car : null;
  g.color = num(s.color, 0, 64) ?? 0;
  g.found = strings([...g.found, ...strings(s.found)]);
  g.onboarded = s.onboarded === true;
  if (s.best && typeof s.best === 'object') for (const [k, v] of Object.entries(s.best)) if (num(v, 1, 36000) !== null) g.best[k] = num(v, 1, 36000);
  if (s.stats && typeof s.stats === 'object') for (const k of Object.keys(g.stats)) g.stats[k] = num(s.stats[k]) ?? 0;
  return g;
}
export const saveGame = (g) => write(GAME_KEY, g) && write(FOUND_KEY, g.found);
/** Has this device played before? (the title offers Continue) */
export const hasGame = () => !!read(GAME_KEY);
