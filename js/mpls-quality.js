// How much the picture costs: the levels behind the quality setting, and the automatic one, which steps down when the
// frame rate stays low and back up when there's room. main.js applies them (setQuality).

// budget: the most pixels to render (the browser scales the picture up to the window); shadow: shadow map tile
export const LEVELS = [
  { id: 'lowest', budget: 0.62e6, shadow: 1024, ssr: false, bloom: false },
  { id: 'low', budget: 1.1e6, shadow: 1024, ssr: false, bloom: false },
  { id: 'medium', budget: 2.4e6, shadow: 2048, ssr: true, bloom: true },
  { id: 'high', budget: 4.4e6, shadow: 3072, ssr: true, bloom: true }
];
export const levelIndex = (id) => Math.max(0, LEVELS.findIndex((l) => l.id === id));

/** Rendered pixels per CSS pixel for a window: as sharp as the screen can show, up to 2, within the level's budget */
export function pixelRatio(level, w, h, screenRatio = 1, lowPower = false) {
  const budget = level.budget * (lowPower ? 0.45 : 1), most = Math.max(1, Math.min(2, screenRatio || 1));
  return Math.max(0.5, Math.min(most, Math.sqrt(budget / Math.max(1, w * h))));
}

const WINDOW = 1.5;     // seconds a frame rate is averaged over
const SLOW = 47, FAST = 57;
/**
 * Automatic quality. frame(dt) takes each frame's real time in seconds and returns the level to change to, or null.
 * Down after four and a half slow seconds, up only after fifteen quick ones; a level that has just proved too much is
 * left alone for two minutes, then four, then eight. If stepping down doesn't help (the screen or a battery saver holds
 * the frames back, not the drawing), it goes back up and stays there.
 */
export class AutoQuality {
  constructor(start = 2, { low = 0, high = LEVELS.length - 1 } = {}) {
    this.level = start; this.low = low; this.high = high;
    this.barred = new Map(); // level -> [until, how long]
    this.now = 0;
    this.settle(5);
    this.before = null; this.capped = 0;
  }
  settle(s) { this.quiet = this.now + s; this.t = 0; this.n = 0; this.slow = 0; this.fast = 0; }
  frame(dt) {
    if (!(dt > 0) || dt > 0.5) { this.t = this.n = 0; return null; } // the tab was away, or the disk was busy
    this.now += dt;
    if (this.now < this.quiet) return null;
    this.t += dt; this.n++;
    if (this.t < WINDOW) return null;
    const fps = this.n / this.t;
    this.t = this.n = 0;
    if (this.before) {
      const { fps: was, level } = this.before;
      this.before = null;
      if (was > 24 && fps < was * 1.08) { this.capped = was; this.level = level; this.settle(4); return level; }
    }
    const slowAt = this.capped ? this.capped * 0.8 : SLOW;
    if (fps < slowAt) { this.slow++; this.fast = 0; } else if (fps > FAST) { this.fast++; this.slow = 0; } else { this.slow = Math.max(0, this.slow - 1); this.fast = 0; }
    if (this.slow >= 3 && this.level > this.low) {
      const last = this.barred.get(this.level)?.[1] || 60;
      this.barred.set(this.level, [this.now + last * 2, last * 2]);
      this.before = { fps, level: this.level };
      this.level--;
      this.settle(3);
      return this.level;
    }
    if (this.fast >= 10 && this.level < this.high && this.now > (this.barred.get(this.level + 1)?.[0] ?? 0)) {
      this.level++;
      this.settle(3);
      return this.level;
    }
    return null;
  }
}
