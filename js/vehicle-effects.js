// [Mpls] What the player's tyres leave behind: black marks on the road and smoke, while they slide or spin.
import * as THREE from 'three/webgpu';
import { attribute, float, vec2, vec4, color, uniform, uv, length, smoothstep, mix, mrt, sin } from 'three/tsl';
import { cityUniforms } from './tsl-materials.js';

const MARKS = 480, PUFFS = 56, FADE = 26; // pieces of rubber laid down at most, clouds, seconds a mark lasts
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const keepGBuffer = mrt({ normal: vec4(0, 0, 0, 0), metalRough: vec4(0, 0, 0, 0) }); // reflections see the road beneath

export class VehicleEffects {
  constructor(scene) {
    this.now = 0;
    this.time = uniform(0);
    // marks: a ring of quads; each vertex has the time it was laid and how black it is
    const geo = this.markGeo = new THREE.BufferGeometry();
    this.markPos = new Float32Array(MARKS * 12);
    this.markInk = new Float32Array(MARKS * 16); // laid at, blackness, across -1..1, -
    this.markInk.fill(-1e3);
    const index = [];
    for (let i = 0; i < MARKS; i++) { const o = i * 4; index.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); }
    geo.setIndex(index);
    geo.setAttribute('position', new THREE.BufferAttribute(this.markPos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('ink', new THREE.BufferAttribute(this.markInk, 4).setUsage(THREE.DynamicDrawUsage));
    const ink = attribute('ink', 'vec4');
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    mat.colorNode = color(0x07080a);
    const age = this.time.sub(ink.x).div(FADE);
    mat.opacityNode = ink.y.mul(smoothstep(1, 0.35, age)).mul(smoothstep(1.0, 0.55, ink.z.abs())).mul(0.72);
    mat.mrtNode = keepGBuffer;
    this.marks = new THREE.Mesh(geo, mat);
    this.marks.frustumCulled = false;
    this.marks.renderOrder = 997;
    this.marks.name = 'SkidMarks';
    this.markNext = 0;
    this.trails = [null, null, null, null];

    // smoke: soft sprites that swell and drift off
    const puff = this.puffGeo = new THREE.PlaneGeometry(1, 1);
    this.puffPos = new Float32Array(PUFFS * 4); this.puffLook = new Float32Array(PUFFS * 4);
    puff.setAttribute('puffPos', new THREE.InstancedBufferAttribute(this.puffPos, 4).setUsage(THREE.DynamicDrawUsage)); // x, y, z, size
    puff.setAttribute('puffLook', new THREE.InstancedBufferAttribute(this.puffLook, 4).setUsage(THREE.DynamicDrawUsage)); // opacity, seed, whiteness, -
    const smoke = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false });
    const p = attribute('puffPos', 'vec4'), look = attribute('puffLook', 'vec4');
    smoke.positionNode = p.xyz;
    smoke.scaleNode = vec2(p.w, p.w);
    const q = uv().sub(0.5).mul(2), r = length(q);
    // a lumpy edge, different for each
    const lump = sin(q.x.mul(5).add(look.y.mul(40))).mul(sin(q.y.mul(6).sub(look.y.mul(23)))).mul(0.16).add(sin(q.x.sub(q.y).mul(4.3).add(look.y.mul(71))).mul(0.08));
    const day = mix(color(0xc4c7ca), color(0xdde9f8), look.z), dark = mix(color(0x3b4048), color(0x59636f), look.z); // smoke; powder and spray are whiter
    smoke.colorNode = mix(day, dark, smoothstep(0.55, 1.3, cityUniforms.uInteriorGlow)).mul(float(0.86).add(q.y.mul(0.14)));
    smoke.opacityNode = look.x.mul(smoothstep(1.0, 0.15, r.add(lump)));
    smoke.mrtNode = keepGBuffer;
    this.smoke = new THREE.InstancedMesh(puff, smoke, PUFFS);
    for (let i = 0; i < PUFFS; i++) this.smoke.setMatrixAt(i, new THREE.Matrix4());
    this.smoke.frustumCulled = false;
    this.smoke.renderOrder = 1001;
    this.smoke.name = 'TyreSmoke';
    this.puffs = Array.from({ length: PUFFS }, () => ({ life: 0 }));
    this.puffNext = 0;
    this.pending = 0;
    this.on = 0;
    scene.add(this.marks, this.smoke);
  }

  _mark(i, x, y, z, half, dirX, dirZ, black) {
    const last = this.trails[i];
    if (last && Math.hypot(x - last.x, z - last.z) < 0.28) return;
    const nx = dirZ * half, nz = -dirX * half, here = { x, y, z, nx, nz, black };
    this.trails[i] = here;
    if (!last || Math.hypot(x - last.x, z - last.z) > 4) return;
    const k = this.markNext; this.markNext = (k + 1) % MARKS;
    let o = k * 12, u = k * 16;
    for (const [t, side] of [[last, -1], [last, 1], [here, -1], [here, 1]]) {
      this.markPos[o++] = t.x + t.nx * side; this.markPos[o++] = t.y + 0.012; this.markPos[o++] = t.z + t.nz * side;
      this.markInk[u++] = this.now; this.markInk[u++] = t.black; this.markInk[u++] = side; this.markInk[u++] = 0;
    }
    this.dirty = true;
  }

  /** After the vehicle has moved: c the entity, d its drive (vehicle-drive.js). */
  update(dt, c, d, active, road = 'dry') {
    this.now += dt;
    this.time.value = this.now;
    const sin = Math.sin(c.heading), cos = Math.cos(c.heading), v = Math.hypot(c.speed, c.vx, c.vz);
    // how much each axle scrubs: sliding sideways, locked, or spinning
    const rear = active ? Math.max(clamp01((c.slipRear - 0.13) * 4) * clamp01(v / 6), c.wheelspin * (d.driven[1] ? 1 : 0)) : 0;
    const front = active ? Math.max(clamp01((c.slipFront - 0.2) * 3) * clamp01(v / 8), c.wheelspin * (d.driven[1] ? 0 : 1), c.braking > 0.9 && v > 14 ? 0.25 : 0) : 0;
    const dirX = v > 1 ? (sin * c.speed + c.vx) / v : sin, dirZ = v > 1 ? (cos * c.speed + c.vz) / v : cos;
    const half = d.tyre * 0.42;
    const loose = road === 'dry' ? 0 : road === 'snow' ? 1 : 0.7; // snow and water fly up whenever the wheels turn fast enough
    const thrown = active ? loose * clamp01((v - 5) / 22) * 0.75 : 0;
    for (let i = 0; i < 4; i++) {
      const slide = i < 2 ? front : rear, s = loose ? Math.max(slide, thrown * (i < 2 ? 0.6 : 1)) : slide;
      if (s < 0.12 || c.contact[i] <= 0) { this.trails[i] = null; continue; }
      const [x, z] = d.wheels[i];
      const wx = c.position.x + sin * z + cos * x, wz = c.position.z + cos * z - sin * x;
      // rubber on a dry road; a slide clears the snow down to the asphalt; water keeps no mark
      if (slide < 0.12 || road === 'wet') this.trails[i] = null;
      else this._mark(i, wx, c.ground[i], wz, half, dirX, dirZ, Math.min(1, slide * 0.9 + 0.1) * (loose ? 0.45 : 1));
      if (s > (loose ? 0.12 : 0.4)) {
        this.pending += dt * s * (loose ? 14 : 11);
        if (this.pending > 1) {
          this.pending -= 1;
          const q = this.puffs[this.puffNext]; this.puffNext = (this.puffNext + 1) % PUFFS;
          q.x = wx + (Math.random() - 0.5) * 0.3; q.y = c.ground[i] + 0.12; q.floor = q.y - 0.1; q.z = wz + (Math.random() - 0.5) * 0.3;
          q.vx = dirX * v * 0.14 + (Math.random() - 0.5) * 0.8; q.vz = dirZ * v * 0.14 + (Math.random() - 0.5) * 0.8;
          q.life = q.full = (0.9 + Math.random() * 0.9) * (loose ? 0.55 : 1); q.size = loose ? 0.35 : 0.5; q.grow = 1.5 + Math.random() * 1.2;
          q.a = loose ? 0.12 + 0.4 * s * loose : 0.34 * s; q.seed = Math.random(); q.white = loose; q.up = loose * (0.6 + 1.6 * Math.random()) * s;
          if (loose) { q.vx *= 2.4; q.vz *= 2.4; }
        }
      }
    }
    if (this.dirty) { this.markGeo.attributes.position.needsUpdate = this.markGeo.attributes.ink.needsUpdate = true; this.dirty = false; }
    let n = 0;
    for (const q of this.puffs) {
      if (q.life <= 0) continue;
      q.life -= dt;
      const t = clamp01(q.life / q.full);
      q.x += q.vx * dt; q.z += q.vz * dt; q.y += (0.35 + 0.5 * t + q.up * t) * dt; if (q.white) q.y = Math.max(q.y - (1 - t) * 1.1 * dt, q.floor); q.vx *= 1 - 1.6 * dt; q.vz *= 1 - 1.6 * dt;
      q.size += q.grow * dt;
      const o = n * 4;
      this.puffPos[o] = q.x; this.puffPos[o + 1] = q.y + q.size * 0.3; this.puffPos[o + 2] = q.z; this.puffPos[o + 3] = q.size;
      this.puffLook[o] = q.a * t * Math.min(1, (1 - t) * 8); this.puffLook[o + 1] = q.seed; this.puffLook[o + 2] = q.white;
      n++;
    }
    if (n || this.on) { this.puffGeo.attributes.puffPos.needsUpdate = this.puffGeo.attributes.puffLook.needsUpdate = true; }
    this.on = n;
    this.smoke.count = Math.max(1, n);
    if (!n) this.puffPos[3] = 0;
  }
}
