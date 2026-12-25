// [Mpls] Parked cars: the traffic's own models (vehicle-fleet.js), standing still where a tile says (its hero
// buildings' pk lists: x, z, heading, body 0 low 1 tall, paint), on the ground there, lamps dark, snow on their roofs in
// winter. One instanced mesh per kind for all the tiles loaded; their collision boxes are the tile's own (mpls-geo.js).
import * as THREE from 'three/webgpu';
import { DESIGNS } from './vehicle-designs.js';
import { solidMaterial, vehicleGeometry } from './mpls-vehicles.js';
import { pickPaint } from './vehicle-fleet.js';
import { createContactShadowMaterial } from './tsl-materials.js';
import { snowed } from './mpls-snow.js';
import { ground } from './ground.js';

// Which car stands in a place is settled by where it is, so it is there again when you come back
const LOW = ['sedan', 'sedan', 'sedan', 'oldsedan', 'oldsedan', 'ev', 'ev', 'coupe', 'muscle'];
const TALL = ['crossover', 'crossover', 'crossover', 'crossover', 'minivan', 'pickup', 'pickup'];
const place = (x, z, k) => { const s = Math.sin(x * 12.9898 + z * 78.233 + k * 37.7) * 43758.5453; return s - Math.floor(s); };

export function createParkedCars(root) {
  const byTile = new Map();
  const meshes = {};
  const shadowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const shadowMat = createContactShadowMaterial();
  let material = null, shadows = null;
  const dummy = new THREE.Object3D();

  function mesh(kind, n) {
    const old = meshes[kind];
    if (old && old.instanceMatrix.count >= n) return old;
    if (old) { root.remove(old); old.dispose(); }
    const cap = Math.max(8, n * 2);
    const geo = old ? old.geometry.clone() : vehicleGeometry(kind, 1, true);
    if (old) old.geometry.dispose();
    geo.setAttribute('paintColor', new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3));
    geo.setAttribute('carState', new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4));
    material ??= snowed(solidMaterial({ instanced: true, parked: true }), 'solid');
    const m = new THREE.InstancedMesh(geo, material, cap);
    m.castShadow = m.receiveShadow = true;
    m.name = 'MplsParked_' + kind;
    root.add(m);
    return (meshes[kind] = m);
  }

  // Every car of every loaded tile, laid out again whenever a tile comes or goes (a few dozen at most)
  function layout() {
    const all = [...byTile.values()].flat();
    const total = all.length;
    if (!shadows || shadows.instanceMatrix.count < total) {
      if (shadows) { root.remove(shadows); shadows.dispose(); }
      shadows = new THREE.InstancedMesh(shadowGeo, shadowMat, Math.max(8, total * 2));
      shadows.renderOrder = 998;
      root.add(shadows);
    }
    shadows.count = 0;
    const kinds = new Set([...Object.keys(meshes), ...all.map((c) => c.kind)]);
    for (const kind of kinds) {
      const cars = all.filter((c) => c.kind === kind);
      const m = mesh(kind, cars.length), [halfW, halfL] = DESIGNS[kind].collide;
      const { paintColor, carState } = m.geometry.attributes;
      m.count = 0;
      m.visible = cars.length > 0;
      for (const c of cars) {
        const fx = Math.sin(c.yaw) * 1.4, fz = Math.cos(c.yaw) * 1.4, sx = Math.cos(c.yaw) * 0.9, sz = -Math.sin(c.yaw) * 0.9;
        const y = ground.at(c.x, c.z, Infinity);
        const pitch = Math.atan2(ground.at(c.x + fx, c.z + fz, y + 1) - ground.at(c.x - fx, c.z - fz, y + 1), 2.8);
        const roll = Math.atan2(ground.at(c.x + sx, c.z + sz, y + 1) - ground.at(c.x - sx, c.z - sz, y + 1), 1.8);
        dummy.position.set(c.x, y, c.z);
        dummy.rotation.set(-pitch, c.yaw, roll, 'YXZ');
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        const k = m.count++;
        m.setMatrixAt(k, dummy.matrix);
        paintColor.setXYZ(k, c.col.r, c.col.g, c.col.b);
        carState.setXYZW(k, 0, 0, 0, c.seed);
        dummy.position.y = y + 0.018;
        dummy.scale.set(halfW * 2.42, 1, halfL * 2.2);
        dummy.updateMatrix();
        shadows.setMatrixAt(shadows.count++, dummy.matrix);
      }
      m.instanceMatrix.needsUpdate = paintColor.needsUpdate = carState.needsUpdate = true;
      m.computeBoundingSphere();
    }
    shadows.instanceMatrix.needsUpdate = true;
    shadows.computeBoundingSphere();
  }

  return {
    /** A tile's parked cars: a flat list of x, z, heading, body, paint. */
    add(key, list) {
      const cars = [];
      for (let k = 0; k + 4 < list.length; k += 5) {
        const x = list[k], z = list[k + 1], from = list[k + 3] ? TALL : LOW, kind = from[Math.floor(place(x, z, 0) * from.length)];
        cars.push({ x, z, yaw: list[k + 2], kind, col: pickPaint(kind, place(x, z, 1)), seed: place(x, z, 2) });
      }
      if (!cars.length) return;
      byTile.set(key, cars);
      layout();
    },
    remove(key) {
      if (byTile.delete(key)) layout();
    },
  };
}
