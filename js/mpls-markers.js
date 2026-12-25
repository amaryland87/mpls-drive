// What the game draws in the street: a glowing ring and a soft column of light where a job starts or a stop is, gates on
// a street circuit, and the route as a line of chevrons on the asphalt ahead of you. A handful of small meshes, made
// once and moved about; all of them unlit, see-through and off the shadow maps, so they cost next to nothing.
import * as THREE from 'three/webgpu';
import { attribute, uniform, uv, vec3, float, fract, smoothstep, abs, max, positionView } from 'three/tsl';
import { pointAt } from './mpls-nav.js';

const RING = 48;               // points round a ring, each set down on the street
const RIBBON = 72, STEP = 2.2; // points along the route's line, metres apart
const LIFT = 0.09;             // over the asphalt

export function createMarkers(scene, { surfaceY }) {
  const group = new THREE.Group();
  group.name = 'MplsMarkers';
  scene.add(group);
  const time = uniform(0), glow = uniform(1); // glow: less of it after dark, when the picture is exposed for the night
  const flat = { transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false };

  // Two materials do for every ring and column: the colour is each mesh's own vertex attribute
  const tint = attribute('tint', 'vec3');
  const ringMat = new THREE.MeshBasicNodeMaterial(flat);
  {
    const v = uv().y; // 0 at the inner edge, 1 at the outer
    const edge = smoothstep(0.62, 0.86, v).mul(float(1).sub(smoothstep(0.93, 1.0, v)));
    const pulse = fract(time.mul(0.55).negate().add(v)).pow(3).mul(0.22).mul(v);
    ringMat.colorNode = tint.mul(1.35).mul(glow);
    ringMat.opacityNode = edge.mul(0.9).add(pulse).add(0.04);
  }
  const columnMat = new THREE.MeshBasicNodeMaterial(flat);
  {
    const up = uv().y;
    columnMat.colorNode = tint.mul(1.2).mul(glow);
    // It thins to nothing as you come up to it: a beacon from down the street, never a curtain across the windscreen
    columnMat.opacityNode = float(1).sub(up).pow(2.2).mul(0.4).mul(smoothstep(9, 45, positionView.z.negate()));
  }
  const postMat = new THREE.MeshBasicNodeMaterial(flat); // a circuit's gate posts: solid enough to read in full sun
  postMat.colorNode = tint.mul(1.5).mul(glow);
  postMat.opacityNode = float(0.92).sub(uv().y.mul(0.55));
  const ribbonMat = new THREE.MeshBasicNodeMaterial(flat);
  {
    // Chevrons pointing the way, moving gently along it
    const u = abs(uv().x.sub(0.5)).mul(2), along = attribute('along', 'float');
    const c = fract(along.div(4.4).add(u.mul(0.32)).sub(time.mul(0.5)));
    const mark = smoothstep(0.0, 0.05, c).mul(float(1).sub(smoothstep(0.26, 0.34, c)));
    const side = float(1).sub(smoothstep(0.82, 1.0, u));
    ribbonMat.colorNode = vec3(0.2, 0.68, 0.98).mul(1.25).mul(glow);
    ribbonMat.opacityNode = max(mark.mul(0.8), 0.14).mul(side).mul(attribute('fade', 'float'));
    ribbonMat.polygonOffset = true;
    ribbonMat.polygonOffsetFactor = -2;
    ribbonMat.polygonOffsetUnits = -2;
  }
  const add = (geo, mat, order) => {
    const m = new THREE.Mesh(geo, mat);
    m.frustumCulled = false; // they are few and close by, and their vertices are moved about
    m.castShadow = m.receiveShadow = false;
    m.renderOrder = order;
    group.add(m);
    return m;
  };
  const paint = (geo, hex) => {
    const c = new THREE.Color(hex), t = geo.getAttribute('tint');
    for (let i = 0; i < t.count; i++) t.setXYZ(i, c.r, c.g, c.b);
    t.needsUpdate = true;
  };

  function ringGeo() {
    const g = new THREE.BufferGeometry(), n = (RING + 1) * 2, uvs = new Float32Array(n * 2), idx = [];
    for (let i = 0; i <= RING; i++) {
      uvs.set([i / RING, 0, i / RING, 1], i * 4);
      if (i < RING) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    g.setAttribute('tint', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
    g.setIndex(idx);
    return g;
  }
  function columnGeo(r) {
    const g = new THREE.CylinderGeometry(r, r, 1, 28, 1, true).translate(0, 0.5, 0);
    g.setAttribute('tint', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 3).fill(1), 3));
    return g;
  }

  /** A ring and its column, laid on the street at a spot */
  function marker(height) {
    const ring = add(ringGeo(), ringMat, 3), column = add(columnGeo(1), columnMat, 4);
    let key = '';
    return {
      ring, column,
      hide() { ring.visible = column.visible = false; key = ''; },
      show(x, z, r, hex) {
        ring.visible = column.visible = true;
        const y = surfaceY(x, z, Infinity), k = `${x.toFixed(1)},${z.toFixed(1)},${y.toFixed(1)},${r},${hex}`;
        if (k === key) return;
        key = k;
        const p = ring.geometry.getAttribute('position');
        for (let i = 0; i <= RING; i++) {
          const a = i / RING * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
          for (const [j, q] of [[0, r * 0.45], [1, r]]) {
            const px = x + c * q, pz = z + s * q;
            // Laid over the street and its curb, but never up the side of a building or down off a bridge
            p.setXYZ(i * 2 + j, px, Math.max(y - 0.8, Math.min(y + 0.8, surfaceY(px, pz, y + 1))) + LIFT, pz);
          }
        }
        p.needsUpdate = true;
        paint(ring.geometry, hex);
        paint(column.geometry, hex);
        column.position.set(x, y, z);
        column.scale.set(r * 0.97, height, r * 0.97);
      }
    };
  }
  const goal = marker(16), starts = [marker(5), marker(5), marker(5)];

  // A circuit's gates: a pair of posts either side of the street, and a line of light between them on the asphalt
  function gate() {
    const g = new THREE.Group(), posts = [];
    const geo = columnGeo(0.24);
    for (let i = 0; i < 2; i++) { const p = new THREE.Mesh(geo, postMat); p.frustumCulled = false; p.renderOrder = 4; p.scale.set(1, 7, 1); g.add(p); posts.push(p); }
    group.add(g);
    const ring = add(ringGeo(), ringMat, 3);
    let key = '';
    return {
      hide() { g.visible = ring.visible = false; key = ''; },
      show(x, z, h, half, hex) {
        g.visible = ring.visible = true;
        const y = surfaceY(x, z, Infinity), k = `${x | 0},${z | 0},${y.toFixed(1)},${hex}`;
        if (k === key) return;
        key = k;
        paint(geo, hex); paint(ring.geometry, hex);
        posts.forEach((p, i) => {
          const s = i ? half : -half, px = x + Math.cos(h) * s, pz = z - Math.sin(h) * s;
          p.position.set(px, Math.max(y - 1, Math.min(y + 1, surfaceY(px, pz, y + 1))), pz);
        });
        // The line across: the ring's strip straightened out
        const p = ring.geometry.getAttribute('position');
        for (let i = 0; i <= RING; i++) {
          const s = (i / RING * 2 - 1) * half;
          for (const [j, f] of [[0, -1.2], [1, 1.2]]) {
            const px = x + Math.cos(h) * s + Math.sin(h) * f, pz = z - Math.sin(h) * s + Math.cos(h) * f;
            p.setXYZ(i * 2 + j, px, Math.max(y - 1, Math.min(y + 1, surfaceY(px, pz, y + 1))) + LIFT, pz);
          }
        }
        p.needsUpdate = true;
      }
    };
  }
  const gates = [gate(), gate()];

  // The route on the street: a strip laid along it from just ahead of you
  const ribbon = (() => {
    const g = new THREE.BufferGeometry(), n = RIBBON * 2, uvs = new Float32Array(n * 2), idx = [];
    for (let i = 0; i < RIBBON; i++) {
      uvs.set([0, i / (RIBBON - 1), 1, i / (RIBBON - 1)], i * 4);
      if (i < RIBBON - 1) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    g.setAttribute('along', new THREE.BufferAttribute(new Float32Array(n), 1));
    g.setAttribute('fade', new THREE.BufferAttribute(new Float32Array(n), 1));
    g.setIndex(idx);
    return add(g, ribbonMat, 2);
  })();
  let laid = null, laidAt = -1e9;
  const P = [0, 0, 0];
  /** Lay the line along a route from s metres on (y: the height you're at, so a bridge's route lies on the bridge) */
  function lay(route, s, y) {
    if (!route || s > route.len - 8) { ribbon.visible = false; laid = null; return; }
    ribbon.visible = true;
    const from = Math.floor(s / STEP) * STEP;
    if (route === laid && Math.abs(from - laidAt) < STEP * 1.5) return;
    laid = route; laidAt = from;
    const g = ribbon.geometry, p = g.getAttribute('position'), al = g.getAttribute('along'), fa = g.getAttribute('fade');
    let last = y;
    for (let i = 0; i < RIBBON; i++) {
      const at = Math.min(route.len, from + 7 + i * STEP), [x, z, h] = pointAt(route, at, P, 1);
      const w = 0.62, cx = Math.cos(h) * w, sz = Math.sin(h) * w;
      last = surfaceY(x, z, last + 1.5);
      p.setXYZ(i * 2, x + cx, Math.max(last - 0.3, surfaceY(x + cx, z - sz, last + 0.8)) + LIFT, z - sz);
      p.setXYZ(i * 2 + 1, x - cx, Math.max(last - 0.3, surfaceY(x - cx, z + sz, last + 0.8)) + LIFT, z + sz);
      const f = Math.min(1, i / 5) * Math.min(1, (RIBBON - 1 - i) / 22) * (at >= route.len - 6 ? 0 : 1);
      al.setX(i * 2, at); al.setX(i * 2 + 1, at);
      fa.setX(i * 2, f); fa.setX(i * 2 + 1, f);
    }
    p.needsUpdate = al.needsUpdate = fa.needsUpdate = true;
  }

  function clear() {
    goal.hide(); starts.forEach((m) => m.hide()); gates.forEach((m) => m.hide());
    lay(null);
  }
  // Shown once, far under the ground, for the first frame: their shaders are compiled with everything else's
  for (const m of [goal, ...starts]) { m.ring.position.y = m.column.position.y = -500; }
  return {
    group, goal, starts, gates, lay, clear,
    setTime(id) { glow.value = { midnight: 0.3, twilight: 0.55 }[id] ?? 1; },
    ready() { for (const m of [goal, ...starts]) m.ring.position.y = 0; clear(); },
    tick(dt) { time.value = (time.value + dt) % 1000; }
  };
}
