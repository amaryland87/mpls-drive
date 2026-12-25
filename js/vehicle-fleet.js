// [Mpls] The vehicles of the traffic, drawn: one instanced mesh per kind near by, a plainer one far off, and their
// wheels. traffic.js drives them and hands them over every frame.
import * as THREE from 'three/webgpu';
import { DESIGNS } from './vehicle-designs.js';
import { solidMaterial, vehicleGeometry, wheelGeometry } from './mpls-vehicles.js';

// What is on the road in Minneapolis: mostly crossovers and pickups, then saloons and people carriers.
// share of the cars; mass kg; v: how much faster its driver goes on an open street, m/s; suv: sounds like one
const MIX = {
  crossover: { share: 0.33, mass: 1750, suv: true },
  pickup: { share: 0.19, mass: 2500, suv: true },
  sedan: { share: 0.17, mass: 1550 },
  minivan: { share: 0.08, mass: 2050, suv: true },
  oldsedan: { share: 0.08, mass: 1600, v: -0.8 },
  ev: { share: 0.055, mass: 1950, v: 0.8 },
  van: { share: 0.055, mass: 2900, suv: true, v: -0.6 },
  taxi: { share: 0.015, mass: 1600 },
  police: { share: 0.01, mass: 2100, suv: true },
  plow: { share: 0.01, mass: 14500, suv: true, v: -2.4 }
};
// Colours by how often you see them (US registrations: white, black, grey and silver are three in four)
const PAINTS = [
  [0.27, '#eceef0'], [0.2, '#15171a'], [0.17, '#5d6268'], [0.11, '#a9afb4'], [0.09, '#274a78'], [0.05, '#1c2f4d'],
  [0.05, '#8d1c22'], [0.02, '#5b1c22'], [0.025, '#35493c'], [0.015, '#9a8f7c'], [0.01, '#c8641e'], [0.01, '#3f7fa6']
];
const LIVERY = { taxi: '#2f8fd0', police: '#15171a', plow: '#f06a10', bus: '#ffffff' };

/** One colour by its share. r: 0..1 */
function pickPaint(kind, r) {
  if (LIVERY[kind]) return new THREE.Color(LIVERY[kind]);
  if (kind === 'van' && r < 0.7) return new THREE.Color('#eceef0'); // delivery vans are white
  for (const [share, hex] of PAINTS) if ((r -= share) <= 0) return new THREE.Color(hex);
  return new THREE.Color(PAINTS[0][1]);
}

/** n kinds in the mix's shares, shuffled the same way every time. */
function fleetKinds(n) {
  const list = [];
  for (const [kind, m] of Object.entries(MIX)) for (let i = Math.max(1, Math.round(n * m.share)); i > 0; i--) list.push(kind);
  while (list.length < n) list.push('crossover');
  list.length = n;
  let seed = 48271;
  for (let i = n - 1; i > 0; i--) { seed = (seed * 16807) % 2147483647; const j = seed % (i + 1); [list[i], list[j]] = [list[j], list[i]]; }
  return list;
}

const dummy = new THREE.Object3D(), zero = new THREE.Matrix4().makeScale(0, 0, 0);

class Fleet {
  /** counts: { kind: how many there are at most }. */
  constructor(group, counts) {
    this.material = solidMaterial({ instanced: true });
    this.kinds = {};
    this.meshes = [];
    for (const [kind, n] of Object.entries(counts)) {
      const mesh = (geo, size, name, shadow) => {
        const m = new THREE.InstancedMesh(geo, this.material, size);
        m.name = 'Traffic_' + kind + name;
        m.castShadow = shadow; m.receiveShadow = true;
        m.frustumCulled = false; // (each is drawn only for the vehicles in view)
        for (let i = 0; i < size; i++) m.setMatrixAt(i, zero);
        group.add(m);
        this.meshes.push(m);
        return m;
      };
      const body = (detail, name) => {
        const g = vehicleGeometry(kind, detail);
        g.setAttribute('paintColor', new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3));
        g.setAttribute('carState', new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4));
        return mesh(g, n, name, true);
      };
      const spec = DESIGNS[kind];
      this.kinds[kind] = { spec, near: body(1, ''), far: body(0, '_far'), wheels: mesh(wheelGeometry(kind), n * 4, '_wheels', true) };
    }
    this.frames = 0;
  }

  begin() { for (const m of this.meshes) m.count = 0; }

  /** One vehicle: its place, paint [r, g, b] and lamps; seed 0..1 picks its number plate. */
  draw(kind, near, matrix, paint, brake, left, right, seed) {
    const mesh = near ? this.kinds[kind].near : this.kinds[kind].far, i = mesh.count++;
    mesh.setMatrixAt(i, matrix);
    const { paintColor, carState } = mesh.geometry.attributes, P = paintColor.array, S = carState.array, a = i * 3, b = i * 4;
    if (P[a] !== paint[0] || P[a + 1] !== paint[1] || P[a + 2] !== paint[2]) { P[a] = paint[0]; P[a + 1] = paint[1]; P[a + 2] = paint[2]; mesh.userData.paint = true; }
    if (S[b] !== brake || S[b + 1] !== left || S[b + 2] !== right || S[b + 3] !== seed) { S[b] = brake; S[b + 1] = left; S[b + 2] = right; S[b + 3] = seed; mesh.userData.state = true; }
  }

  /** Its four wheels, each on the ground under it: at (x, z) heading h, turned by spin, the front ones by steer. */
  wheels(kind, x, z, h, roll, spin, steer, groundAt) {
    const { spec: { wheel: w }, wheels: mesh } = this.kinds[kind], sin = Math.sin(h), cos = Math.cos(h);
    for (let k = 0; k < 4; k++) {
      const front = k < 2, side = k % 2 ? 1 : -1, wz = front ? w.zf : w.zr, wx = side * w.x;
      const px = x + wx * cos + wz * sin, pz = z - wx * sin + wz * cos;
      dummy.position.set(px, groundAt(px, pz) + w.r, pz);
      // (one model, facing left: turned about for the right, where it rolls the other way)
      dummy.rotation.set(side * (spin + (front ? 0 : 0.55)), h + (front ? steer : 0) + (side < 0 ? Math.PI : 0), side * roll, 'YXZ');
      dummy.updateMatrix();
      mesh.setMatrixAt(mesh.count++, dummy.matrix);
    }
  }

  end() {
    const flag = (attr, n) => { attr.clearUpdateRanges(); attr.addUpdateRange(0, n * attr.itemSize); attr.needsUpdate = true; };
    const hide = ++this.frames > 2; // the first frames draw every mesh once, to have it ready
    for (const m of this.meshes) {
      const n = m.count;
      m.visible = n > 0 || !hide;
      if (!n) { if (!hide) { m.setMatrixAt(0, zero); m.count = 1; flag(m.instanceMatrix, 1); } continue; }
      flag(m.instanceMatrix, n);
      if (m.userData.paint) flag(m.geometry.attributes.paintColor, n);
      if (m.userData.state) flag(m.geometry.attributes.carState, n);
      m.userData.paint = m.userData.state = false;
    }
  }
}

export { Fleet, MIX, fleetKinds, pickPaint };
