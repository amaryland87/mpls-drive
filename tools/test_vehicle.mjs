// The player's vehicles on a test track, without rendering: node tools/test_vehicle.mjs
// 0-60 and top speed against what VEHICLES says, braking, cornering, a handbrake turn, a kerb, a drop, a hill, and the
// same drive at 20, 60 and 144 frames a second.
import { createDrive, stepVehicle, restVehicle, settle, wheelTravel, MPH } from '../js/vehicle-drive.js';
import { VEHICLES } from '../js/vehicle-list.js';
import { DESIGNS } from '../js/vehicle-designs.js';

let failed = 0;
const check = (name, ok, detail = '') => { if (!ok) { failed++; console.log('  FAIL', name, detail); } };
const flat = () => 0;
const start = (d, ground = flat) => { const c = restVehicle({ position: { x: 0, y: 0, z: 0 }, heading: 0, contact: [0, 0, 0, 0] }); settle(d, c, ground); return c; };
const none = { throttle: 0, steer: 0, handbrake: 0, boost: 0 };
/** Drives until done(c, t) or the time is up. input: an object or (t, c) => object. */
function drive(d, c, input, seconds, { fps = 60, ground = flat, grip = 1, done = null, each = null } = {}) {
  const dt = 1 / fps;
  let t = 0;
  while (t < seconds - 1e-9) {
    stepVehicle(d, c, { ...none, ...(typeof input === 'function' ? input(t, c) : input) }, dt, { ground, grip });
    t += dt;
    if (each) each(c, t);
    if (done && done(c, t)) return t;
  }
  return t;
}
const finite = (c) => [c.position.x, c.position.y, c.position.z, c.heading, c.speed, c.vx, c.vz, c.bodyPitch, c.bodyRoll].every(Number.isFinite);

console.log('vehicle     0-60 s  (said)  top mph (said)  60-0 m   turn g  U-turn m  slide');
for (const v of VEHICLES) {
  const d = createDrive(v, DESIGNS[v.id].wheel), row = [];
  const to = (mph, fps = 60) => { const c = start(d); return drive(d, c, { throttle: 1 }, 60, { fps, done: (q) => q.speed >= mph * MPH }); };
  const mark = Math.min(60, v.top * 0.8), t60 = to(mark) * (60 / mark);
  check(v.id + ' 0-60', Math.abs(t60 - v.accel) < v.accel * 0.12 + 0.15, `${t60.toFixed(2)} for ${v.accel}`);
  let c = start(d);
  drive(d, c, { throttle: 1 }, 130);
  const top = c.speed / MPH;
  check(v.id + ' top', Math.abs(top - v.top) < v.top * 0.06, top.toFixed(1));
  // braking from 60
  c = start(d); c.speed = 60 * MPH;
  drive(d, c, { throttle: -1 }, 12, { done: (q) => q.speed <= 0.3 });
  const stop = c.position.z;
  check(v.id + ' brakes', stop < (v.mass > 7000 ? 75 : 50), stop.toFixed(1));
  check(v.id + ' brakes straight', Math.abs(c.position.x) < 0.05 && Math.abs(c.heading) < 0.01);
  // steady corner at 40 mph, full lock held: how hard it turns, without spinning
  c = start(d); c.speed = 40 * MPH;
  let g = 0, slip = 0;
  drive(d, c, { throttle: 0.5, steer: 1 }, 5, { each: (q, t) => { if (t > 1) { g = Math.max(g, Math.abs(q.angularVel * q.speed) / 9.81); slip = Math.max(slip, Math.abs(Math.atan2(q.vx * Math.cos(q.heading) - q.vz * Math.sin(q.heading), q.speed))); } } });
  check(v.id + ' corners', g > v.grip * 0.55 && c.speed > 3 && finite(c), `${g.toFixed(2)} g, ${(c.speed / MPH).toFixed(0)} mph`);
  check(v.id + ' keeps its nose ahead', slip < 0.55, slip.toFixed(2));
  // turning round in a street from a walking pace
  c = start(d);
  let far = 0;
  drive(d, c, (t, q) => ({ throttle: q.speed < 4 ? 0.6 : 0, steer: 1 }), 20, { done: (q) => { far = Math.max(far, q.position.x); return q.heading > Math.PI; } });
  check(v.id + ' turns round', far < (v.mass > 5000 ? 27 : 14), far.toFixed(1));
  // handbrake turn at 45 mph: comes well round, and drives out of it
  c = start(d); c.speed = 45 * MPH;
  let most = 0;
  drive(d, c, (t) => (t < 0.9 ? { throttle: 0.4, steer: 1, handbrake: 1 } : { throttle: 0.8 }), 4.5, { each: (q) => { most = Math.max(most, Math.abs(q.slipRear)); } });
  const left = Math.abs(Math.atan2(c.vx * Math.cos(c.heading) - c.vz * Math.sin(c.heading), Math.abs(c.speed)));
  check(v.id + ' slides', most > 0.2 && most < 1.56, most.toFixed(2)); check(v.id + ' catches the slide', left < 0.12 && c.speed > 2, `${left.toFixed(2)} ${c.speed.toFixed(1)}`);
  // full throttle and lock from a standstill: power may push it wide but not round
  c = start(d); let worst = 0;
  drive(d, c, { throttle: 1, steer: 1, boost: 1 }, 6, { each: (q) => { if (q.speed > 4) worst = Math.max(worst, q.slipRear); } });
  check(v.id + ' forgives', worst < (v.drive === 'rwd' ? 0.8 : 0.6) && c.speed > 3, `${worst.toFixed(2)} ${c.speed.toFixed(1)}`);

  // the same 12 s drive at three frame rates ends in the same place
  const ends = [20, 60, 144].map((fps) => {
    const q = start(d);
    drive(d, q, (t) => ({ throttle: t < 5 ? 1 : t < 8 ? 0.4 : -0.6, steer: t > 2 && t < 4 ? 0.5 : t > 6 && t < 7 ? -0.6 : 0, handbrake: 0 }), 10, { fps });
    check(`${v.id} finite at ${fps}`, finite(q));
    return q;
  });
  const spread = Math.max(...ends.map((q) => Math.hypot(q.position.x - ends[1].position.x, q.position.z - ends[1].position.z)));
  check(v.id + ' same at any frame rate', spread < 14, spread.toFixed(1) + ' m apart');

  // falling snow (grip 0.6): longer to stop, slides sooner, and still comes home from a full-lock corner and a handbrake turn
  const dryStop = stop;
  c = start(d); c.speed = 60 * MPH;
  drive(d, c, { throttle: -1 }, 20, { grip: 0.6, done: (q) => q.speed <= 0.3 });
  check(v.id + ' brakes on snow', c.position.z > dryStop * 1.3 && c.position.z < dryStop * 2.2, c.position.z.toFixed(0));
  for (const hand of [0, 1]) {
    c = start(d); c.speed = 35 * MPH;
    drive(d, c, (t) => (t < 1 ? { throttle: 0.6, steer: 1, handbrake: hand } : { throttle: 0.5 }), 6, { grip: 0.6 });
    const left = Math.abs(Math.atan2(c.vx * Math.cos(c.heading) - c.vz * Math.sin(c.heading), Math.abs(c.speed)));
    check(`${v.id} drivable on snow (${hand ? 'handbrake' : 'steering'})`, left < 0.15 && c.speed > 2, `${left.toFixed(2)} ${c.speed.toFixed(1)}`);
  }

  // a 12 cm kerb at 30 mph: the body rises over it, never a jump between frames, and no wheel under the ground
  for (const fps of [20, 60, 144]) {
    const kerb = (x, z) => (z > 20 ? 0.12 : 0);
    const q = start(d, kerb); q.speed = 30 * MPH;
    let jump = 0, last = q.position.y, high = 0, sunk = 0;
    drive(d, q, { throttle: 0.3 }, 3.5, { fps, ground: kerb, each: (e) => {
      jump = Math.max(jump, Math.abs(e.position.y - last) * fps / 60); last = e.position.y; high = Math.max(high, e.position.y);
      for (let i = 0; i < 4; i++) { const [x, z] = d.wheels[i]; const body = e.position.y - z * Math.sin(e.bodyPitch) + x * Math.sin(e.bodyRoll); sunk = Math.max(sunk, e.ground[i] - body - wheelTravel(d, e, i)); }
    } });
    check(`${v.id} kerb at ${fps}: smooth`, jump < 0.05, jump.toFixed(3)); check(`${v.id} kerb at ${fps}: on top`, Math.abs(q.position.y - 0.12) < 0.01, q.position.y.toFixed(3));
    check(`${v.id} kerb at ${fps}: no leap`, high < 0.24, high.toFixed(3)); check(`${v.id} kerb at ${fps}: wheels`, sunk < 0.04, sunk.toFixed(3));
  }
  // off a 3 m drop at 45 mph: it flies, lands and settles; never lower than the ground
  for (const fps of [20, 60, 144]) {
    const drop = (x, z) => (z > 20 ? -3 : 0);
    const q = start(d, drop); q.speed = 45 * MPH;
    let air = 0, low = 0, hit = 0, fell = 0, last = 0;
    drive(d, q, {}, 4, { fps, ground: drop, each: (e) => { air = Math.max(air, e.airTime); low = Math.min(low, e.position.y); hit = Math.max(hit, e.landing); fell = Math.max(fell, (last - e.position.y) * fps); last = e.position.y; } });
    // (the long ones tip over the edge, one axle at a time)
    check(`${v.id} drop at ${fps}: flies`, d.wheelbase > 4 || (air > 0.4 && air < 1.2), air.toFixed(2)); check(`${v.id} drop at ${fps}: falls, not teleports`, fell < 9.5, fell.toFixed(1));
    check(`${v.id} drop at ${fps}: lands`, (d.wheelbase > 4 || hit > 3) && low > -3.2 && Math.abs(q.position.y + 3) < 0.02, `${hit.toFixed(1)} ${low.toFixed(2)} ${q.position.y.toFixed(2)}`);
  }
  // stands along and across a 10 % hill, all wheels on it, and stays there
  for (const heading of [0, Math.PI / 2, 0.7]) {
    const hill = (x, z) => z * 0.1;
    const q = restVehicle({ position: { x: 0, y: 0, z: 0 }, heading, contact: [0, 0, 0, 0] });
    settle(d, q, hill);
    drive(d, q, {}, 4, { ground: hill });
    const gap = Math.max(...[0, 1, 2, 3].map((i) => Math.abs(wheelTravel(d, q, i))));
    check(`${v.id} hill at ${heading.toFixed(1)}`, gap < 0.02 && Math.hypot(q.position.x, q.position.z) < 0.02, `${gap.toFixed(3)} ${q.position.z.toFixed(2)}`);
  }
  console.log(v.id.padEnd(10), t60.toFixed(1).padStart(6), String(v.accel).padStart(8), top.toFixed(0).padStart(8), String(v.top).padStart(6), stop.toFixed(0).padStart(8), g.toFixed(2).padStart(8), far.toFixed(1).padStart(8), most.toFixed(2).padStart(8));
}
console.log(failed ? `${failed} checks failed` : 'all checks passed');
process.exit(failed ? 1 : 0);
