// The game's own few sounds, made on the city's audio (audio-system.js) so they share its volume and mute: short
// struck notes, nothing recorded. Each is a list of [frequency, start (s), length (s), loudness, wave].
const TUNES = {
  found: [[660, 0, 0.5, 0.18, 'triangle'], [880, 0.09, 0.5, 0.18, 'triangle'], [1320, 0.18, 0.55, 0.18, 'triangle']],
  start: [[392, 0, 0.25, 0.14, 'triangle'], [587, 0.1, 0.4, 0.16, 'triangle']],
  step: [[784, 0, 0.16, 0.13, 'triangle'], [1047, 0.07, 0.3, 0.14, 'triangle']],
  done: [[523, 0, 0.3, 0.15, 'triangle'], [659, 0.1, 0.3, 0.15, 'triangle'], [784, 0.2, 0.3, 0.15, 'triangle'], [1047, 0.32, 0.8, 0.18, 'triangle']],
  fail: [[330, 0, 0.3, 0.13, 'triangle'], [247, 0.16, 0.6, 0.13, 'triangle']],
  count: [[440, 0, 0.18, 0.14, 'square']],
  go: [[880, 0, 0.5, 0.12, 'square']],
  bank: [[1175, 0, 0.12, 0.08, 'triangle'], [1568, 0.06, 0.25, 0.08, 'triangle']],
  tick: [[1200, 0, 0.05, 0.05, 'sine']],
  money: [[1319, 0, 0.1, 0.1, 'triangle'], [1760, 0.08, 0.35, 0.1, 'triangle']]
};
export function createSounds(audio) {
  return function play(name) {
    const ctx = audio?.context, out = audio?.mix, tune = TUNES[name];
    if (!tune || !ctx || !out || !audio.enabled || ctx.state !== 'running') return;
    for (const [f, at, len, gain, wave] of tune) {
      const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + at;
      o.type = wave;
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(gain * (wave === 'square' ? 0.35 : 1), t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t + len);
      o.connect(g).connect(out);
      o.start(t);
      o.stop(t + len + 0.05);
    }
  };
}
