// What a car knocks down: signs, bins, hydrants and mailboxes are baked into the city's big meshes, so the one that's hit is
// cut out of them, and goes flying as a small mesh of its own, in the same materials.
import * as THREE from 'three/webgpu';

const LIFE = 14, MAX = 12, G = 9.8;

export function createDebris(scene) {
  const flying = [];
  const up = new THREE.Vector3(), axis = new THREE.Vector3(), q = new THREE.Quaternion();
  function drop(d) { scene.remove(d.mesh); d.mesh.geometry.dispose(); }

  /** Cuts the triangles standing wholly within r of (x, z), between y0 and y1, out of a mesh: a geometry round (x, y0, z), or null. */
  function cut(mesh, x, z, r, y0, y1) {
    const geo = mesh.geometry, pos = geo.attributes.position, P = pos.array, idx = geo.index?.array;
    if (!pos || mesh.isInstancedMesh || pos.itemSize !== 3) return null;
    const bs = geo.boundingSphere;
    if (bs && Math.hypot(bs.center.x - x, bs.center.z - z) > bs.radius + r) return null;
    const inside = (v) => {
      const k = v * 3, dx = P[k] - x, dz = P[k + 2] - z;
      return dx * dx + dz * dz < r * r && P[k + 1] > y0 - 0.4 && P[k + 1] < y1;
    };
    const n = idx ? idx.length : pos.count, take = [];
    for (let i = 0; i < n; i += 3) {
      const a = idx ? idx[i] : i;
      if (!inside(a)) continue;
      const b = idx ? idx[i + 1] : i + 1, c = idx ? idx[i + 2] : i + 2;
      if (inside(b) && inside(c)) take.push(a, b, c);
    }
    if (!take.length) return null;
    const g = new THREE.BufferGeometry();
    for (const [name, A] of Object.entries(geo.attributes)) {
      const s = A.itemSize, out = new A.array.constructor(take.length * s);
      take.forEach((v, i) => { for (let e = 0; e < s; e++) out[i * s + e] = A.array[v * s + e]; });
      g.setAttribute(name, new THREE.BufferAttribute(out, s, A.normalized));
    }
    g.translate(-x, -y0, -z);
    let lo = Infinity, hi = 0;
    for (const v of take) { P[v * 3] = x; P[v * 3 + 1] = y0 - 50; P[v * 3 + 2] = z; lo = Math.min(lo, v); hi = Math.max(hi, v); }
    pos.addUpdateRange(lo * 3, (hi - lo + 1) * 3);
    pos.needsUpdate = true;
    return g;
  }

  return {
    /** Knocks down what stands at (x, z), from the ground at y0 to y1, out of these meshes, by something going (vx, vz) m/s. */
    knock(meshes, x, z, y0, y1, vx, vz) {
      const v = Math.hypot(vx, vz) || 1;
      let any = false;
      const throwIt = {
        vx: vx * 0.75 + (Math.random() - 0.5) * 2, vy: Math.min(7, 1.5 + v * 0.22), vz: vz * 0.75 + (Math.random() - 0.5) * 2,
        ax: vz / v, az: -vx / v, spin: Math.min(9, 2 + v * 0.35),
      };
      for (const m of meshes) {
        const g = cut(m, x, z, 0.8, y0, y1 + 0.7);
        if (!g) continue;
        any = true;
        const mesh = new THREE.Mesh(g, m.material);
        mesh.position.set(x, y0, z);
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.name = 'MplsDebris';
        scene.add(mesh);
        flying.push({ mesh, ...throwIt, t: 0, flat: false });
        if (flying.length > MAX) drop(flying.shift());
      }
      return any;
    },
    /** floor(x, z): the height it lands on */
    update(dt, floor) {
      for (let i = flying.length - 1; i >= 0; i--) {
        const d = flying[i], m = d.mesh;
        d.t += dt;
        if (d.t > LIFE) { drop(d); flying.splice(i, 1); continue; }
        if (d.flat) continue;
        d.vy -= G * dt;
        m.position.x += d.vx * dt; m.position.y += d.vy * dt; m.position.z += d.vz * dt;
        m.quaternion.premultiply(q.setFromAxisAngle(axis.set(d.ax, 0, d.az), d.spin * dt));
        const h = floor(m.position.x, m.position.z) + 0.08;
        if (m.position.y < h) {
          m.position.y = h;
          if (d.vy > 0) continue; // (still on its way up: the walk is a little above the ground it stood in)
          const speed = Math.hypot(d.vx, d.vz);
          d.vy = Math.abs(d.vy) > 1.4 ? -d.vy * 0.35 : 0;
          d.vx *= 0.6; d.vz *= 0.6; d.spin *= 0.55;
          // settled once it's slow, lying down (its own up along the ground)
          if (speed < 0.8 && d.vy === 0) {
            up.set(0, 1, 0).applyQuaternion(m.quaternion);
            const tilt = Math.acos(Math.max(-1, Math.min(1, up.y)));
            m.quaternion.premultiply(q.setFromAxisAngle(axis, Math.PI / 2 - tilt));
            d.flat = true;
          }
        }
      }
    },
  };
}
