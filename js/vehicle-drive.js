// [Mpls] How the player's vehicles drive, without three.js, so that tools/test_vehicle.mjs can run it: an engine with
// gears, two axles on tyres that slip, weight that shifts, and four springs over the ground.
//
// The state lives on the entity itself (controllers.js): position, heading, speed along the heading, vx/vz (whatever it
// moves sideways, in the world), angularVel, and for the springs bodyPitch/bodyRoll (rotation.x: nose down, rotation.z:
// left side up) with pitchVel/rollVel/heaveVel. Collisions push those same numbers.

const G = 9.81, MPH = 0.44704;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const lerp = (a, b, t) => a + (b - a) * t;

/**
 * The numbers a vehicle drives by, from its entry in VEHICLES (mpls-vehicles.js) and its design's wheels.
 * v: { top mph, accel 0-60 mph in s, grip in g, mass kg, drive, brake g, lock rad, gears, boost, ride, tail }
 */
function createDrive(v, wheel) {
  const top = v.top * MPH, L = wheel.zf - wheel.zr;
  const front = v.drive === 'fwd' ? 0.6 : v.drive === 'awd' ? 0.55 : 0.52; // share of the weight on the front axle
  const d = {
    top, mass: v.mass, wheelbase: L, a: L * (1 - front), b: L * front, front,
    grip: v.grip * G, brake: (v.brake ?? 1.05) * G, lock: v.lock ?? 0.62,
    drive: v.drive, driven: v.drive === 'fwd' ? [1, 0] : v.drive === 'rwd' ? [0, 1] : [0.45, 0.55],
    cg: v.cg ?? 0.55, // height of the weight, m
    tail: v.tail ?? 1, // how readily the back steps out under power
    gears: v.gears ?? 6, reverse: v.reverse ?? 11, boost: v.boost ?? 0.45,
    wheels: [[wheel.x, wheel.zf], [-wheel.x, wheel.zf], [wheel.x, wheel.zr], [-wheel.x, wheel.zr]],
    r: wheel.r,
    // springs: so many oscillations a second, damped so that a kerb gives one nod
    k: (2 * Math.PI * (v.ride ?? 1.75)) ** 2, roll: v.rollStiff ?? 2.1,
    rolling: 0.12, coast: 0.75,
  };
  d.c = 2 * 0.5 * Math.sqrt(d.k);
  d.sag = G / d.k; // how far the springs sit in at rest
  // Top speed in each gear, closer together the higher
  d.speeds = Array.from({ length: d.gears }, (_, i) => (d.gears === 1 ? top * 1.2 : top * 1.04 * lerp(0.2, 1, (i / (d.gears - 1)) ** 0.92)));
  // Find the engine that does the 0-60 the entry promises and runs out of breath at the top speed it promises
  let lo = 5, hi = 900;
  const target = Math.min(60 * MPH, top * 0.8), want = v.accel * (target / (60 * MPH));
  d.launch = Math.min(d.grip * 0.92, (2.1 * target) / want);
  // what the driven wheels can put down, with the weight thrown back
  d.hook = 0.95 * d.grip * (v.drive === 'awd' ? 1 : v.drive === 'rwd' ? 1 - d.front + 0.1 : d.front - 0.08);
  for (let i = 0; i < 26; i++) {
    d.power = (lo + hi) / 2;
    d.drag = (Math.min(d.launch, d.power / top) * pull(top / d.speeds[d.gears - 1]) - d.rolling) / top ** 2;
    if (sprint(d, target) > want) lo = d.power; else hi = d.power;
  }
  return d;
}

function sprint(d, target) {
  const e = { gear: 1, shift: 0, rpm: 0 };
  let u = 0, t = 0;
  while (u < target && t < 60) { u += (Math.min(d.hook, engine(d, e, u, 1, 1 / 60)) - d.rolling - d.drag * u * u) / 60; t += 1 / 60; }
  return t;
}

/** How the engine pulls over its revs: strongest at three quarters. */
const pull = (rev) => 0.84 + 0.22 * Math.sin(Math.min(1, rev / 0.75) * Math.PI / 2) - 0.1 * Math.max(0, rev - 0.85) / 0.15;

/** The engine's push (m/s2) at speed u: the gearbox picks a gear, and lifts off while it changes. */
function engine(d, e, u, throttle, dt, slip = 0) {
  const at = (g) => Math.abs(u) / d.speeds[g - 1];
  if (e.gear < 1) e.gear = 1;
  if (e.shift > 0) e.shift -= dt;
  else if (e.gear < d.gears && at(e.gear) > 0.8 + 0.16 * throttle) { e.gear++; e.shift = 0.16; }
  else if (e.gear > 1 && at(e.gear - 1) < 0.52 + 0.26 * throttle) { e.gear--; e.shift = 0.1; }
  const x = clamp(at(e.gear) + slip, 0, 1.05);
  const rev = d.gears === 1 ? x : Math.max(x, throttle * 0.32); // the clutch (or the converter) slips off the line
  e.rpm = (e.rpm || 0) + (clamp(0.14 + 0.86 * rev, 0, 1) - (e.rpm || 0)) * (1 - Math.exp(-14 * dt));
  const lift = e.shift > 0 && d.gears > 1 ? 0.35 : 1;
  return throttle * Math.min(d.launch, d.power / Math.max(1, Math.abs(u))) * pull(rev) * lift;
}

/** What a tyre holds at a slip angle: up to a peak at 8 degrees, then gently less. Never a cliff. */
const slipCurve = (angle) => Math.sin(1.42 * Math.atan(14 * angle));

/** Everything stepVehicle needs on an entity, at rest. */
function restVehicle(c) {
  Object.assign(c, {
    speed: 0, vx: 0, vz: 0, angularVel: 0, steerAngle: 0, drift: 0,
    bodyPitch: 0, bodyRoll: 0, pitchVel: 0, rollVel: 0, heaveVel: 0,
    gear: 1, shift: 0, rpm: 0.14, boosting: 0, slipFront: 0, slipRear: 0, wheelspin: 0,
    air: 0, airTime: 0, landing: 0, accelX: 0, accelZ: 0, contact: c.contact || [0, 0, 0, 0], ground: null, braking: 0
  });
  c.boost ??= 1;
  return c;
}

/** Stands the vehicle on its springs on the ground under it: ground(x, z) -> y. */
function settle(d, c, ground) {
  const s = Math.sin(c.heading), k = Math.cos(c.heading);
  c.ground = d.wheels.map(([x, z]) => ground(c.position.x + s * z + k * x, c.position.z + k * z - s * x));
  const [fl, fr, rl, rr] = c.ground, zc = (d.wheels[0][1] + d.wheels[2][1]) / 2;
  c.bodyPitch = -Math.atan2((fl + fr - rl - rr) / 2, d.wheelbase);
  c.bodyRoll = Math.atan2((fl + rl - fr - rr) / 2, 2 * d.wheels[0][0]);
  c.position.y = (fl + fr + rl + rr) / 4 + zc * Math.sin(c.bodyPitch);
  c.pitchVel = c.rollVel = c.heaveVel = 0;
  c.air = c.airTime = 0;
}

/**
 * Moves the vehicle on by dt seconds.
 * input: { throttle -1..1, steer -1..1 (left +), handbrake 0..1, boost 0..1 }
 * env: { ground(x, z) -> height under a point, collide(c) after every short step, grip: 1 on a dry road, less in the wet and on snow }
 */
function stepVehicle(d, c, input, dt, env) {
  if (!c.ground) { if (c.boosting === undefined) restVehicle(c); settle(d, c, env.ground); }
  // Short steps keep grip, impacts and springs the same at any display rate
  const n = Math.max(1, Math.ceil(dt * 120 - 1e-6)), h = dt / n;
  c.landing = 0;
  for (let i = 0; i < n; i++) step(d, c, input, h, env);
}

function step(d, c, input, dt, env) {
  const sin = Math.sin(c.heading), cos = Math.cos(c.heading);
  let u = c.speed + c.vx * sin + c.vz * cos, v = c.vx * cos - c.vz * sin, r = c.angularVel;
  const throttle = input.throttle, hand = input.handbrake || 0;
  const wet = env.grip ?? 1, grip = d.grip * wet;
  const au = Math.abs(u);
  const onFront = ((c.contact[0] > 0) + (c.contact[1] > 0)) / 2, onRear = ((c.contact[2] > 0) + (c.contact[3] > 0)) / 2;

  // boost: a few seconds of it, back in ten; a good slide fills it faster
  const wantBoost = input.boost && throttle > 0 && u > -0.5 && c.boost > (c.boosting ? 0 : 0.08);
  c.boosting = wantBoost ? 1 : 0;
  c.boost = clamp(c.boost + (wantBoost ? -dt / 3.4 : dt * (0.1 + 0.16 * c.drift)), 0, 1);

  // ---- along: engine, brakes, rolling and air
  const braking = u * throttle < 0 && au > 0.3;
  const reversing = throttle < 0 && !braking;
  let push = 0;
  c.braking = braking ? Math.abs(throttle) : 0;
  if (!braking && throttle > 0) {
    push = engine(d, c, Math.max(0, u), throttle, dt, c.wheelspin * 0.4);
    if (c.boosting) push = push * (1 + d.boost) + d.boost * 1.2;
  } else if (reversing) {
    c.gear = -1; c.rpm += (0.14 + 0.6 * au / d.reverse - c.rpm) * (1 - Math.exp(-10 * dt));
    push = au < d.reverse ? throttle * Math.min(4.2, d.launch) : 0;
  } else engine(d, c, au, 0, dt);
  // The weight moves back under power and forward under the brakes, and the grip with it
  const shift = clamp((c.accelZ * d.cg) / (G * d.wheelbase), -0.22, 0.22);
  const loadF = d.front - shift, loadR = 1 - d.front + shift;
  const maxF = grip * loadF * onFront, maxR = grip * loadR * onRear;
  let fxF = push * d.driven[0], fxR = push * d.driven[1];
  // more than the tyres hold: the driven wheels spin
  const spinF = Math.max(0, Math.abs(fxF) - maxF * 0.95), spinR = Math.max(0, Math.abs(fxR) - maxR * 0.95);
  fxF = clamp(fxF, -maxF * 0.95, maxF * 0.95); fxR = clamp(fxR, -maxR * 0.95, maxR * 0.95);
  const spinning = clamp((spinF + spinR) / 2.5, 0, 1) * (throttle > 0.7 ? 1 : 0);
  c.wheelspin += (spinning - c.wheelspin) * (1 - Math.exp(-(spinning > c.wheelspin ? 12 : 5) * dt));
  let slow = 0;
  if (braking) slow = Math.min(Math.abs(throttle) * d.brake * wet, grip * 1.02) * (onFront + onRear) / 2;
  else if (!throttle) slow = d.coast * (onFront + onRear) / 2;
  slow += d.rolling + (hand ? hand * 4.2 * wet * onRear : 0);
  const drag = d.drag * u * au * (c.boosting ? 0.72 : 1);

  // ---- steering: full lock to park, just enough to use the tyres at speed; it helps to catch a slide
  const turn = d.wheelbase * grip * (1.12 + 0.35 * (1 - wet)); // (on snow the wheels can be turned further than they bite)
  const most = Math.min(d.lock, Math.atan(turn / Math.max(1, u * u)) + 0.055);
  const slide = au > 4 && u > 0 ? Math.atan2(v, u) : 0;
  const assist = clamp(slide * (hand ? 0.35 : 0.75), -0.5, 0.5);
  const wantSteer = clamp(input.steer * most + assist, -d.lock, d.lock);
  c.steerAngle += (wantSteer - c.steerAngle) * (1 - Math.exp(-(13 - 5 * clamp(au / 45, 0, 1)) * dt));
  const cd = Math.cos(c.steerAngle), sd = Math.sin(c.steerAngle);

  // ---- across: each axle's tyres push back against its sideways slip
  const iz = d.a * d.b * 1.15; // yaw inertia per mass
  const vF = (v + d.a * r) * cd - u * sd, uF = u * cd + (v + d.a * r) * sd, vR = v - d.b * r;
  // a slide deepens while the handbrake is on, and power holds it there; the tyres take it back within a second
  const slipR = Math.atan2(Math.abs(vR), Math.max(1.5, au)), slipF = Math.atan2(Math.abs(vF), Math.max(1.5, Math.abs(uF)));
  const hold = throttle > 0.35 && slipR > 0.14 && c.drift > 0.25 ? 0.6 : 0;
  const driftTo = au < 3 || !onRear ? 0 : hand ? hand : hold;
  c.drift += (driftTo - c.drift) * (1 - Math.exp(-(driftTo > c.drift ? 10 : 2 * wet * wet) * dt)); // snow takes its time to let go
  const share = (fx, max) => (max > 0 ? Math.sqrt(Math.max(0.16, 1 - (fx / max) ** 2)) : 0); // what driving or braking leaves for turning
  const brakeF = braking ? slow * 0.6 * 0.62 : 0, brakeR = braking ? slow * 0.4 * 0.62 : 0;
  const powerSlide = d.drive === 'fwd' ? 0 : c.wheelspin * 0.32 * d.tail;
  const latF = maxF * share(Math.abs(fxF) * 0.8 + brakeF, maxF);
  const latR = maxR * share(Math.abs(fxR) * 0.7 * d.tail + brakeR, maxR) * (1 - 0.62 * c.drift) * (1 - powerSlide) * 1.06;
  // (never more than stops the slip within the step: steady down to a standstill)
  const mF = 1 / (1 + (d.a * d.a) / iz), mR = 1 / (1 + (d.b * d.b) / iz);
  const fyF = -Math.sign(vF) * Math.min(latF * slipCurve(slipF), (Math.abs(vF) * mF * 0.45) / dt);
  const fyR = -Math.sign(vR) * Math.min(latR * slipCurve(slipR), (Math.abs(vR) * mR * 0.45) / dt);
  c.slipFront = onFront ? slipF : 0; c.slipRear = onRear ? slipR : 0;

  // ---- hills pull, though a vehicle left alone stays where it is
  const hill = (onFront + onRear) / 2 * G * 0.55 * Math.sin(c.bodyPitch);
  let ax = fxF * cd + fxR - fyF * sd - drag + (au > 0.4 || throttle ? hill : 0);
  const ay = fyF * cd + fyR + fxF * sd;
  r += ((d.a * (fyF * cd + fxF * sd) - d.b * fyR) / iz) * dt;
  // stability control: takes off yaw the front wheels did not ask for; it lets go for a slide on purpose
  if (onFront + onRear > 0) {
    const asked = clamp((u * Math.tan(clamp(c.steerAngle, -most, most))) / d.wheelbase, -grip / Math.max(3, au), grip / Math.max(3, au));
    r += (asked * (1 + 0.9 * c.drift) - r) * (1 - Math.exp(-(3.4 * wet - 2.4 * wet * c.drift) * dt));
    if (Math.abs(slide) > 0.75 && u > 0) r += slide * 2.6 * dt * (hand ? 0.4 : 1); // never quite round
  } else r *= 1 - 0.3 * dt;
  let nu = u + ax * dt;
  // resistance never turns it round
  nu = Math.sign(nu) * Math.max(0, Math.abs(nu) - slow * dt);
  if (!throttle && Math.abs(nu) < 0.05) nu = 0;
  if (c.boosting && nu > d.top * 1.15) nu = Math.min(nu, Math.max(u - 0.5 * dt, d.top * 1.15));
  const nv = v + ay * dt;
  c.accelZ += ((nu - u) / dt - c.accelZ) * (1 - Math.exp(-12 * dt));
  c.accelX += (ay - c.accelX) * (1 - Math.exp(-12 * dt));

  // ---- turning the body does not turn its momentum
  const wx = sin * nu + cos * nv, wz = cos * nu - sin * nv;
  c.angularVel = r;
  c.heading += r * dt;
  const s2 = Math.sin(c.heading), c2 = Math.cos(c.heading);
  c.speed = wx * s2 + wz * c2;
  const side = wx * c2 - wz * s2;
  c.vx = c2 * side; c.vz = -s2 * side;
  c.position.x += wx * dt; c.position.z += wz * dt;
  if (env.collide) env.collide(c);
  springs(d, c, dt, env.ground, au);
}

/** The body on its four springs. The wheels follow the ground (a kerb within a tyre's length); past their droop they hang. */
function springs(d, c, dt, ground, speed) {
  const s = Math.sin(c.heading), k = Math.cos(c.heading), sp = Math.sin(c.bodyPitch), sr = Math.sin(c.bodyRoll);
  const p = c.position, zc = (d.wheels[0][1] + d.wheels[2][1]) / 2;
  const climb = Math.max(1.6, speed * 0.42) * dt; // a wheel rolls up a step rather than jumping onto it
  let heave = -G, pitch = 0, roll = 0, down = 0, over = 0;
  for (let i = 0; i < 4; i++) {
    const [x, z] = d.wheels[i];
    const y = ground(p.x + s * z + k * x, p.z + k * z - s * x);
    const corner = p.y - z * sp + x * sr;
    if (y - corner > 1.2) { settle(d, c, ground); return; } // put somewhere else altogether
    const was = c.ground[i];
    const g = y > was ? Math.min(y, Math.max(was + climb, corner - d.sag - 0.3)) : Math.max(y, was - Math.max(climb, 0.02 + speed * 0.4 * dt));
    c.ground[i] = g;
    const rate = (g - was) / dt - (c.heaveVel - z * Math.cos(c.bodyPitch) * c.pitchVel + x * Math.cos(c.bodyRoll) * c.rollVel);
    const comp = d.sag + g - corner; // the spring's length taken up
    if (comp <= 0) { c.contact[i] = 0; continue; }
    let f = d.k * comp + clamp(d.c * rate, -14, 34);
    if (comp > d.sag + 0.09) f += (comp - d.sag - 0.09) * d.k * 5; // bump stop
    f = Math.max(0, f) / 4;
    c.contact[i] = f;
    down++;
    heave += f;
    pitch -= f * (z - zc);
    roll += f * x;
    over = Math.max(over, g - corner);
  }
  const ix = 1.45, iz = 0.62; // how far out its weight sits, squared, along and across
  // braking dips the nose, turning leans it out; an anti-roll bar stands against the lean
  pitch -= (down / 4) * c.accelZ * d.cg * 0.62;
  roll += (down / 4) * c.accelX * d.cg * 0.5;
  if (down === 4 || down === 0) {
    const [fl, fr, rl, rr] = c.ground, plane = Math.atan2((fl + rl - fr - rr) / 2, 2 * d.wheels[0][0]);
    if (down) roll += (plane - c.bodyRoll) * d.k * d.roll * 0.3 * iz - c.rollVel * 1.6;
  }
  const hit = c.heaveVel;
  if (!down) { c.airTime += dt; c.air = 1; } else {
    if (c.air && c.airTime > 0.12) c.landing = Math.max(c.landing, -hit);
    c.air = 0; c.airTime = 0;
  }
  c.heaveVel += heave * dt;
  c.pitchVel += (pitch / (ix * d.wheelbase * 0.42)) * dt;
  c.rollVel += (roll / iz) * dt;
  if (!down) { c.pitchVel *= 1 - 0.8 * dt; c.rollVel *= 1 - 0.8 * dt; }
  p.y += c.heaveVel * dt;
  c.bodyPitch = clamp(c.bodyPitch + c.pitchVel * dt, -0.6, 0.6);
  c.bodyRoll = clamp(c.bodyRoll + c.rollVel * dt, -0.5, 0.5);
  // the ground itself: never down through it
  if (over > 0.17) { p.y += over - 0.17; if (c.heaveVel < 0) c.heaveVel *= 0.2; }
}

/** How far wheel i stands above (+) or hangs below (-) its place in the body. */
function wheelTravel(d, c, i) {
  const [x, z] = d.wheels[i];
  return clamp(c.ground[i] - (c.position.y - z * Math.sin(c.bodyPitch) + x * Math.sin(c.bodyRoll)), -0.11, 0.13);
}

export { createDrive, stepVehicle, restVehicle, settle, wheelTravel, G, MPH };
