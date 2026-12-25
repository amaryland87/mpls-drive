// The big ones: city bus, snowplough and ambulance. Same kit as the cars (vehicle-build.js), with boxes for bodies.
import { PICTURES, lampRound } from './vehicle-build.js';

const span = (a, b, n) => Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));

// ---------------------------------------------------------------- low-floor city bus, 12.2 m

const bus = {
  name: 'bus', z0: -6.1, z1: 6.1, edge0: 2.5, cell: { 0: 1.4, 1: 0.7, 2: 0.3 }, reachF: 1.5, reachR: 1.5,
  wheel: { r: 0.49, w: 0.3, rim: 0.6, zf: 3.35, zr: -3.3, x: 1.08, style: 'truck', finish: 'silver' },
  half: 1.275, sill: 0.34, shoulder: 0.95, edge: 2.86, crown: 0.13, tumble: 0.17, tuck: 0.03, lowRound: 9, upRound: 9,
  nose: { W: [0.3, 1.12, 2.4], E: [0.35, 2.72, 2.2], C: [0.35, 0.06, 2], B: [0.25, 0.42, 2], bow: 0.13, fade: 1.0, lean: [[0.4, 0], [1.1, 0.02], [2.9, -0.16]] },
  tail: { W: [0.14, 1.18, 2.4], E: [0.16, 2.78, 2.2], C: [0.16, 0.08, 2], B: [0.1, 0.44, 2], bow: 0.03, fade: 0.5, lean: 0 },
  collide: [1.275, 6.1], height: 3.15, label: 'bus',
  build(b) {
    const { m, fine } = b;
    b.arches({ gap: 0.09, square: 2.6, lip: 0.05, name: 'navy' });
    // white, a deep blue skirt climbing towards the back, a yellow line along it
    const wave = (w) => 0.98 + 1.55 * Math.max(0, Math.min(1, (-1.6 - w) / 3.4)) ** 1.6;
    b.h.cut(['side', 'front', 'rear'], (x, y, z, nx, ny, nz, w) => y - wave(w) - 0.07, 'yellow');
    b.h.cut(['yellow'], (x, y, z, nx, ny, nz, w) => y - wave(w), 'navy');
    const all = ['side', 'top', 'front', 'rear', 'yellow', 'navy'];
    // windows: a dark band along the side, panes with thin frames in it
    b.cut('side', [[-4.6, 1.2], [4.75, 1.2], [4.75, 2.42], [-4.6, 2.42]], 'band', 0.08, all);
    b.names.band = 'seal';
    const edges = b.detail ? [-4.55, -3.35, -2.0, -0.62, 0.76, 2.14, 3.5, 4.7] : [-4.55, 4.7];
    for (let i = 0; i + 1 < edges.length; i++) b.cut('side', [[edges[i] + 0.035, 1.25], [edges[i + 1] - 0.035, 1.25], [edges[i + 1] - 0.035, 2.37], [edges[i] + 0.035, 2.37]], 'busPane', fine ? 0.06 : 0, ['band']);
    b.names.busPane = 'bus';
    if (fine) for (let i = 0; i + 1 < edges.length; i++) b.strip('side', [[edges[i] + 0.05, 2.05], [edges[i + 1] - 0.05, 2.05]], 0.012, 0.006, 'seal', { out: 0.003, n: 1 });
    // front: one deep windscreen, the destination over it, round lamps low down
    b.cut('front', [[-1.02, 1.12], [1.02, 1.12], [1.12, 1.3], [1.12, 2.74], [-1.12, 2.74], [-1.12, 1.3]], 'mask', 0.1, all);
    b.names.mask = 'seal';
    b.cut('front', [[-1.0, 1.17], [1.0, 1.17], [1.07, 1.33], [1.07, 2.36], [-1.07, 2.36], [-1.07, 1.33]], 'busPane', 0.08, ['mask']);
    const zf = b.on('front', [[0, 2.53]], 0)[0];
    if (zf) b.board([0, 2.54, zf[2] + 0.012], 0.86, 0.108, PICTURES.bus, 'z', 'decalLit');
    for (const u of [0.72, 0.93]) lampRound(b, 'front', u, 0.78, 0.085, { ring: 'housing' });
    b.cut('front', [[1.06, 0.7], [1.18, 0.7], [1.18, 0.86], [1.06, 0.86]], 'turnFront', 0.02, all);
    b.cut('front', [[-1.3, 0.3], [1.3, 0.3], [1.3, 0.62], [-1.3, 0.62]], 'clad', 0, all);
    if (!b.detail) b.cut('front', [[0.62, 0.7], [1.0, 0.7], [1.0, 0.86], [0.62, 0.86]], 'lens', 0, all);
    if (fine) {
      for (const [x0, x1] of [[0.9, 0.12], [-0.12, -0.9]]) m.tube(b.on('front', [[Math.abs(x0), 1.2], [Math.abs(x1), 1.62]], 0.02).map((p) => [Math.sign(x0 + x1) * p[0], p[1], p[2]]), 0.008, 0.008, 'rubber');
      // the rack for two bicycles, folded up
      for (const y of [0.55, 1.02]) m.tube([[-0.72, y, 6.2], [0.72, y, 6.2]], 0.014, 0.014, 'steel', { sides: 6 });
      for (const x of [-0.72, -0.3, 0.3, 0.72]) m.tube([[x, 0.55, 6.2], [x, 1.02, 6.2]], 0.011, 0.011, 'steel', { sides: 5 });
    }
    // doors, on the kerb side only
    if (b.detail) {
      for (const z of [4.62, -0.6]) {
        const w = 0.6, X = -1.282;
        m.box([X, 1.4, z], [0.012, 1.02, w], 'seal', { r: 0.004 });
        for (const k of [-1, 1]) {
          m.box([X - 0.006, 1.46, z + k * w * 0.49], [0.012, 0.88, w * 0.44], 'bus', { r: 0.004 });
          if (fine) m.tube([[X - 0.03, 1.0, z + k * 0.07], [X - 0.03, 1.5, z + k * 0.07]], 0.01, 0.01, 'yellow', { sides: 5 });
        }
      }
      // mirrors on arms, the name and the fleet's number over the windows, the route by the door
      m.box([1.42, 2.1, 6.12], [0.09, 0.2, 0.07], 'clad', { r: 0.03, mirror: true });
      m.tube([[1.2, 2.55, 6.02], [1.36, 2.5, 6.14], [1.42, 2.28, 6.14]], 0.018, 0.018, 'clad', { mirror: true });
      b.board([1.282, 0.72, 1.55], 1.2, 0.12, PICTURES.busSide, 'x');
      b.board([-1.291, 2.55, 3.4], 0.5, 0.08, PICTURES.bus, '-x', 'decalLit');
    }
    // back: engine grille, lamps in columns, the route number
    b.cut('rear', [[-0.8, 0.95], [0.8, 0.95], [0.8, 1.7], [-0.8, 1.7]], 'vent', 0.04, all);
    b.names.vent = 'mesh';
    if (fine) for (const y of span(1.02, 1.64, 9)) b.strip('rear', [[-0.78, y], [0.78, y]], 0.018, 0.012, 'gun', { out: 0.004, n: 2, mirror: false });
    b.cut('rear', [[-0.95, 0.42], [0.95, 0.42], [1.2, 0.62], [-1.2, 0.62]], 'clad', 0, all);
    const lamps = [[0.75, 'tail'], [0.95, 'brake'], [1.15, 'turnTail'], [1.35, 'reverse']];
    for (const [v, mat] of lamps) {
      if (b.detail) { const p = b.on('rear', [[1.05, v]], 0)[0]; if (p) m.lathe([[0.075, 0.03], [0.075, -0.012], [0.045, -0.02], [0.0001, -0.022]].reverse(), [p[0], p[1], p[2]], 'z', mat, { seg: fine ? 16 : 8, mirror: true }); }
      else b.cut('rear', [[0.96, v - 0.09], [1.14, v - 0.09], [1.14, v + 0.09], [0.96, v + 0.09]], mat, 0, all);
    }
    if (b.detail) {
      b.board([0.55, 2.35, -6.115], 0.4, 0.085, PICTURES.bus, '-z', 'decalLit');
      // air conditioning and the hump of the batteries on the roof
      m.box([0, 3.06, -3.7], [0.86, 0.11, 1.5], 'white', { r: 0.06, taper: [0.94, 0.96] });
      m.box([0, 3.05, 1.2], [0.8, 0.09, 1.3], 'white', { r: 0.06, taper: [0.94, 0.96] });
      if (fine) for (const x of [-0.45, 0, 0.45]) m.cylinder([x, 3.175, -3.7], 0.2, 0.008, 'y', 'mesh', { seg: 14 });
    }
    b.plates(null, 0.7);
    b.eye = [0.55, 1.95, 6.28];
  },
};

// ---------------------------------------------------------------- the city's snowplough: a bonneted dump truck

const plow = {
  name: 'plow', z0: 0.62, z1: 3.62, edge0: 1.0, cell: { 0: 0.6, 1: 0.3, 2: 0.13 }, reachF: 0.8, reachR: 0.5,
  wheel: { r: 0.52, w: 0.32, rim: 0.56, zf: 2.7, zr: -2.2, x: 0.98, style: 'truck', finish: 'silver' },
  half: [[3.62, 0.86], [2.9, 0.98], [2.0, 1.06], [0.62, 1.08]], sill: [[3.62, 0.72], [0.62, 0.68]], shoulder: [[3.62, 1.1], [0.62, 1.2]],
  edge: [[3.62, 1.56], [2.1, 1.74], [0.62, 1.78]], crown: [[3.62, 0.08], [2.3, 0.09], [2.0, 0.02], [0.62, 0.01]],
  tumble: [[3.62, 0.16], [2.2, 0.13], [1.9, 0.08], [0.62, 0.05]], tuck: 0.04, lowRound: 5, upRound: 4,
  nose: { W: [0.3, 0.72, 2.4], E: [0.25, 1.44, 2.2], C: [0.25, 0.04, 2], B: [0.1, 0.8, 2], bow: 0.08, fade: 0.8, lean: [[0.7, 0.02], [1.5, -0.03]] },
  tail: {},
  dent: (x, y, z, side) => (side && z < 3.35 ? 0.07 * Math.max(0, 1 - Math.hypot(z - 2.7, (y - 0.7) * 0.9) / 0.95) : 0), // wings over the wheels
  cab: {
    top: [[2.12, 1.77], [1.98, 2.1], [1.84, 2.4], [1.7, 2.58], [1.45, 2.68], [1.0, 2.72], [0.72, 2.7], [0.66, 2.55], [0.63, 1.8]],
    rail: [[2.12, 1.74], [1.98, 2.02], [1.84, 2.29], [1.7, 2.45], [1.45, 2.54], [1.0, 2.57], [0.72, 2.55], [0.66, 2.42], [0.63, 1.78]],
    railX: [[2.12, 0.94], [1.7, 0.88], [0.7, 0.88], [0.63, 0.98]],
    head: 1.72, back: 0.7, inset: 0.02, bulge: 0.012, round: 3.6, belt: false, shelf: 0.1, bowF: 0.06, bowR: 0,
  },
  collide: [1.3, 4.55], height: 2.95, label: 'plow',
  build(b) {
    const { m, fine } = b;
    b.arches({ gap: 0.09, square: 2.2, clad: 0.05 });
    b.grille([[-0.5, 0.86], [0.5, 0.86], [0.56, 1.42], [-0.56, 1.42]], { bars: 9, r: 0.05, bar: [0.009, 0.012], mat: 'chrome', depth: 0.06 });
    b.cut('front', [[0.66, 1.0], [0.98, 1.02], [0.98, 1.24], [0.66, 1.22]], 'lens', 0.03);
    b.cut('front', [[1.0, 1.02], [1.12, 1.02], [1.12, 1.24], [1.0, 1.24]], 'turnFront', 0.02);
    b.gap('side', [[2.02, 1.7], [2.02, 0.68]], 0.006, undefined, true);
    b.door([[1.94, 1.75], [1.94, 0.95], [1.88, 0.76], [0.84, 0.76], [0.84, 1.78]], 0.05);
    b.handle(0.98, 1.5, { mat: 'clad' });
    b.windows({ end: [[0.86, 1.6], [0.86, 2.7]], sill: 0.05, frame: 0.05, front: { side: 0.06, top: 0.08 }, back: { side: 0.16, top: 0.1, bottom: 0.4 } });
    b.mirror(1.88, { size: [0.09, 0.22, 0.05], out: 0.2, mat: 'clad', y: 1.86, turnLamp: false });
    if (b.detail) {
      // chassis, tanks, steps, the stack behind the cab
      m.box([0.42, 0.76, -0.5], [0.05, 0.13, 3.9], 'dark', { r: 0.01, mirror: true });
      m.box([0, 0.62, 2.7], [0.8, 0.06, 0.06], 'dark', { r: 0.01 }); m.box([0, 0.55, -2.2], [0.8, 0.09, 0.12], 'dark', { r: 0.02 });
      m.cylinder([0.86, 0.72, 0.25], 0.26, 0.42, 'z', 'chrome', { seg: fine ? 20 : 10, mirror: true });
      m.box([1.06, 0.62, 1.35], [0.09, 0.03, 0.35], 'steel', { r: 0.008, mirror: true });
      m.tube([[-1.0, 0.9, 0.42], [-1.0, 2.75, 0.42], [-1.0, 2.95, 0.34]], 0.06, 0.06, 'chrome', { sides: fine ? 12 : 6 });
      // second wheels of the back axle: only their outsides are ever seen
      m.lathe([[0.3, -0.13], [0.49, -0.14], [0.52, -0.08], [0.52, 0.1], [0.3, 0.12]], [0.66, 0.52, -2.2], 'x', 'tyre', { seg: fine ? 24 : 10, mirror: true });
    } else m.box([0, 0.76, -0.8], [0.45, 0.13, 3.4], 'dark', { r: 0 });
    // the dump body: sloped sides with ribs, a cab shield, salt heaped in it
    const z0 = -4.15, z1 = 0.42, y0 = 1.14, y1 = 2.24, xa = 0.98, xb = 1.24;
    m.sheet([[[xa, y0, z1], [xa, y0, z0]], [[xb, y0 + 0.42, z1], [xb, y0 + 0.42, z0]], [[xb, y1, z1], [xb, y1, z0]]], 'orange', { mirror: true });
    m.sheet([[[xb - 0.05, y1, z1], [xb - 0.05, y1, z0]], [[xb - 0.05, y0 + 0.5, z1], [xb - 0.05, y0 + 0.5, z0]]], 'steel', { mirror: true });
    for (const [z, flip] of [[z1, false], [z0, true]]) m.sheet([[[0, y0, z], [xa, y0, z]], [[0, y0 + 0.42, z], [xb, y0 + 0.42, z]], [[0, y1, z], [xb, y1, z]]], 'orange', { mirror: true, two: true, flip });
    m.sheet([[[0, y0, z0], [xa, y0, z0]], [[0, y0, z1], [xa, y0, z1]]], 'dark', { mirror: true, two: true });
    m.box([xb - 0.015, y1, (z0 + z1) / 2], [0.06, 0.045, (z1 - z0) / 2 + 0.03], 'orange', { r: fine ? 0.012 : 0, mirror: true });
    const heap = (x, z) => y1 - 0.24 + 0.42 * Math.max(0, 1 - (x / 1.25) ** 2) * Math.max(0, 1 - Math.abs((z + 1.9) / 2.3) ** 2.4);
    const nx = fine ? 6 : 2, nz = fine ? 14 : 4;
    m.sheet(span(z0, z1, nz + 1).map((z) => span(0, xb - 0.05, nx + 1).map((x) => [x, heap(x, z), z])), 'salt', { mirror: true, two: true });
    if (b.detail) {
      for (const z of span(z0 + 0.2, z1 - 0.2, fine ? 8 : 5)) m.box([xb + 0.02, 1.9, z], [0.03, 0.34, 0.045], 'orange', { r: 0, mirror: true });
      m.box([0, y1 + 0.42, 0.72], [1.1, 0.02, 0.5], 'orange', { r: 0.006 });
      m.sheet([[[0, y1, z1 + 0.002], [xb, y1, z1 + 0.002]], [[0, y1 + 0.43, z1 - 0.02], [1.1, y1 + 0.43, z1 - 0.02]]], 'orange', { mirror: true, two: true });
      // spreader at the back
      m.box([0, 0.98, -4.32], [0.92, 0.12, 0.16], 'steel', { r: 0.02 });
      m.cylinder([0, 0.55, -4.4], 0.28, 0.02, 'y', 'steel', { seg: fine ? 16 : 8 });
      b.board([0, 1.72, z0 - 0.012], 0.95, 0.24, PICTURES.chevrons, '-z');
      m.box([0.9, 0.98, -4.5], [0.13, 0.05, 0.02], 'tail', { r: 0.01, mirror: true }); m.box([0.62, 0.98, -4.5], [0.1, 0.05, 0.02], 'turn', { r: 0.01, mirror: true });
      m.box([0.42, 0.98, -4.5], [0.06, 0.05, 0.02], 'reverse', { r: 0.01, mirror: true });
      // beacons
      m.box([0, 2.79, 1.15], [0.66, 0.02, 0.1], 'seal', { r: 0.006 });
      m.box([0.46, 2.85, 1.15], [0.17, 0.055, 0.09], 'amber', { r: 0.03, mirror: true });
      m.cylinder([1.18, y1 + 0.12, z0 + 0.12], 0.05, 0.07, 'y', 'amber', { seg: 10, mirror: true });
    } else m.box([0.7, 1.1, z0 - 0.02], [0.3, 0.08, 0.02], 'tail', { r: 0, mirror: true });
    // the blade: a curled mouldboard, angled to throw the snow to the kerb, on its push frame
    const turn = 0.2, at = (x, y, z) => { const c = Math.cos(turn), s = Math.sin(turn); return [x * c + z * s, y, 4.12 + z * c - x * s]; };
    const curl = fine ? [0, 0.18, 0.36, 0.55, 0.75, 1] : [0, 0.5, 1];
    const prof = (t) => [0.14 + t * (1.02), 0.16 * (Math.abs(t - 0.42) / 0.5) ** 2 - 0.02]; // height, forward
    const xs = [-1.62, 0, 1.62];
    m.sheet(curl.map((t) => xs.map((x) => at(x, prof(t)[0] + (x < 0 ? 0 : 0.12 * t * (x / 1.62)), prof(t)[1]))), 'orange', { two: true });
    m.tube(xs.map((x) => at(x, 0.12, 0.15)), 0.02, 0.07, 'steel', { up: [0, 1, 0] });
    if (b.detail) {
      for (const x of fine ? span(-1.45, 1.45, 7) : [-1.2, 0, 1.2]) m.tube(curl.map((t) => at(x, prof(t)[0], prof(t)[1] - 0.05)), 0.018, 0.045, 'clad', { up: [0, 0, 1] });
      m.tube([[-0.42, 0.62, 3.5], at(-0.7, 0.5, -0.1)], 0.05, 0.05, 'dark'); m.tube([[0.42, 0.62, 3.5], at(0.7, 0.5, -0.1)], 0.05, 0.05, 'dark');
      m.tube([[0, 1.1, 3.62], at(0, 0.85, -0.06)], 0.035, 0.035, 'steel', { sides: 8 });
      m.box([0, 0.82, 3.72], [0.62, 0.16, 0.06], 'clad', { r: 0.02 });
      // lamps above the blade, flags at its ends
      m.tube([[0.72, 0.95, 3.7], [0.72, 1.72, 3.72]], 0.02, 0.02, 'clad', { mirror: true });
      m.box([0.72, 1.76, 3.74], [0.13, 0.08, 0.06], 'clad', { r: 0.02, mirror: true }); m.box([0.72, 1.76, 3.795], [0.105, 0.06, 0.012], 'lens', { r: 0.01, mirror: true });
      if (fine) for (const x of [-1.58, 1.58]) { const p = at(x, 1.2, 0.14); m.tube([p, [p[0], p[1] + 0.55, p[2]]], 0.012, 0.012, 'steel', { sides: 4 }); m.box([p[0], p[1] + 0.48, p[2]], [0.012, 0.08, 0.1], 'orange', { r: 0 }); }
    }
    b.plates(null, null);
    b.interior({ rows: [[1.05, 2]], x: 0.45, floor: 0.95, seatY: 1.42 });
  },
};

// ---------------------------------------------------------------- ambulance: a box behind a van's cab

const ambulance = {
  name: 'ambulance', z0: 0.5, z1: 3.4, edge0: 1.2, cell: { 0: 0.6, 1: 0.27, 2: 0.115 }, reachR: 0.4,
  wheel: { r: 0.39, w: 0.25, rim: 0.6, zf: 2.4, zr: -1.75, x: 0.88, style: 'steel', finish: 'silver' },
  half: [[3.4, 0.99], [2.4, 1.02], [0.5, 1.02]], sill: 0.4, shoulder: [[3.4, 0.86], [2, 1.1], [0.5, 1.15]],
  edge: [[3.4, 1.04], [2.9, 1.16], [2.4, 1.24], [0.5, 1.28]], crown: [[3.4, 0.05], [2.4, 0.02], [0.5, 0.01]],
  tumble: [[3.4, 0.12], [2.3, 0.06], [0.5, 0.03]], tuck: 0.05, lowRound: 4, upRound: 4,
  nose: { W: [0.36, 0.74, 2.5], E: [0.26, 0.98, 2.3], C: [0.26, 0.02, 2], B: [0.16, 0.48, 2], S: [0.3, 0.8, 2], bow: 0.12, lean: [[0.45, 0], [1.05, -0.07]] },
  tail: {},
  cab: {
    top: [[2.62, 1.24], [2.35, 1.5], [2.0, 1.84], [1.75, 2.05], [1.5, 2.17], [1.1, 2.22], [0.6, 2.22], [0.52, 2.1], [0.5, 1.3]],
    rail: [[2.62, 1.22], [2.35, 1.42], [2.0, 1.73], [1.75, 1.93], [1.5, 2.04], [1.1, 2.08], [0.6, 2.08], [0.52, 1.98], [0.5, 1.28]],
    railX: [[2.62, 0.92], [1.6, 0.84], [0.5, 0.84]],
    head: 1.7, back: 0.55, inset: 0.01, bulge: 0.02, round: 3.2, belt: 'seal', shelf: 0.1, bowR: 0,
  },
  collide: [1.14, 3.42], height: 2.86, label: 'ambulance',
  build(b) {
    const { m, fine } = b;
    b.arches({ gap: 0.055, square: 2.1, clad: 0.03 });
    b.cladding([[3.4, 0.56], [2.9, 0.52], [0.5, 0.5]]);
    b.strip('front', [[0.62, 1.0], [1.05, 1.03]], 0.009, 0.006, 'drl', { out: -0.002, n: 6 });
    b.lamp('front', [[0.58, 0.8], [0.98, 0.83], [1.2, 1.02], [1.14, 1.06], [0.6, 0.98]], { r: 0.03, depth: 0.05, inside: 'reflector', flat: 'lens' });
    if (b.detail) { const p = b.on('front', [[0.78, 0.89]], 0)[0]; if (p) m.box([p[0], p[1], p[2] - 0.03], [0.11, 0.045, 0.012], 'lens', { r: 0.01, mirror: true }); }
    b.grille([[-0.52, 0.72], [0.52, 0.72], [0.55, 0.98], [-0.55, 0.98]], { bars: 5, r: 0.03, bar: [0.01, 0.012], mat: 'chrome' });
    b.cut('front', [[-1, 0.5], [1.3, 0.5], [1.3, 0.62], [-1, 0.62]], 'clad');
    b.h.cut(['side'], (x, y) => Math.max(y - 1.0, 0.82 - y), 'redPaint');
    b.door([[2.32, 1.26], [2.36, 0.85], [2.05, 0.6], [1.0, 0.6], [1.0, 1.28]]);
    b.handle(1.16, 1.1, { mat: 'clad' });
    b.windows({ end: [[1.02, 1.2], [1.02, 2.2]], front: { side: 0.05, top: 0.08 }, sill: 0.05, frame: 0.05, back: false });
    b.mirror(2.12, { size: [0.1, 0.16, 0.07], out: 0.16, mat: 'clad', y: 1.38 });
    // the module
    const W = 1.14, za = -3.38, zb = 0.72, ya = 0.5, yb = 2.7, zc = (za + zb) / 2, L = (zb - za) / 2;
    m.box([0, (ya + yb) / 2 + 0.16, zc], [W, (yb - ya) / 2 - 0.16, L], 'white', { r: fine ? 0.05 : 0 });
    m.box([W - 0.03, 0.68, -0.35], [0.03, 0.2, 1.0], 'white', { r: 0, mirror: true }); m.box([W - 0.03, 0.68, -2.86], [0.03, 0.2, 0.5], 'white', { r: 0, mirror: true });
    m.box([0, 0.68, za + 0.03], [W, 0.2, 0.03], 'white', { r: 0 });
    m.box([0, 0.58, -1.3], [0.9, 0.06, 2.2], 'dark', { r: 0 });
    m.box([W + 0.002, 1.08, zc], [0.004, 0.1, L - 0.04], 'redPaint', { r: 0, mirror: true });
    m.box([0, 0.5, za - 0.1], [0.95, 0.035, 0.14], 'steel', { r: 0.01 });
    if (b.detail) {
      b.board([W + 0.008, 1.72, -1.95], 0.36, 0.36, PICTURES.star, 'x');
      b.board([W + 0.008, 1.72, -0.72], 0.8, 0.1, PICTURES.ambulance, 'x');
      b.board([0, 2.45, zb + 0.052 + 0.004], 0.7, 0.085, PICTURES.ambulance, 'z');
      b.board([0, 1.05, za - 0.008], 1.04, 0.46, PICTURES.chevrons, '-z');
      // doors at the back, lamps along the top edge
      for (const k of [-1, 1]) { m.box([k * 0.36, 1.98, za - 0.004], [0.24, 0.26, 0.008], 'seal', { r: 0.004 }); m.box([k * 0.36, 1.98, za - 0.012], [0.21, 0.23, 0.006], 'darkGlass', { r: 0.004 }); }
      if (fine) { m.box([0, 1.5, za - 0.002], [0.004, 0.95, 0.004], 'gap', { r: 0 }); m.box([0.08, 1.4, za - 0.02], [0.012, 0.12, 0.014], 'chrome', { r: 0.004, mirror: true }); }
      for (const [z, mat] of [[-3.15, 'red'], [-1.3, 'blue'], [0.45, 'red']]) m.box([W + 0.012, 2.5, z], [0.016, 0.07, 0.14], mat, { r: 0.01, mirror: true });
      for (const [x, mat] of [[0.92, 'red'], [0.66, 'blue']]) { m.box([x, 2.5, za - 0.014], [0.11, 0.06, 0.016], mat, { r: 0.01, mirror: true }); }
      m.box([0.72, 2.32, 1.12], [0.24, 0.05, 0.12], 'red', { r: 0.03 }); m.box([-0.72, 2.32, 1.12], [0.24, 0.05, 0.12], 'blue', { r: 0.03 }); m.box([0, 2.28, 1.12], [1.0, 0.02, 0.12], 'seal', { r: 0.006 });
    }
    for (const [y, mat] of [[0.72, 'tail'], [0.86, 'turnTail'], [1.0, 'reverse']]) m.box([1.02, y, za - 0.018], [0.07, 0.055, 0.016], mat, { r: fine ? 0.01 : 0, mirror: true });
    b.plates(0.6, null);
    b.interior({ rows: [[1.25, 2]], x: 0.45, floor: 0.62, seatY: 0.95 });
  },
};

export { bus, plow, ambulance };
