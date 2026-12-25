// [Mpls] The houses' material and meshes (built in the worker: mpls-houses.js). One texture array of walls, shingles, and
// whole windows and doors (tex/house.jpg, tools/make_house_textures.py), one material, one draw call a 500 m piece. Past
// FINE_R only the core of a piece is drawn: walls, roofs, windows, porches, and not the steps, railings and shrubs.
import * as THREE from 'three/webgpu';
import {
  texture, uv, attribute, vertexColor, float, vec2, vec3, mix, smoothstep, step, max, min, floor, fract, sin,
  dot, round, normalMap, fwidth,
} from 'three/tsl';
import { cityUniforms, evaluateApartmentInterior } from './tsl-materials.js';
import { snowed } from './mpls-snow.js';

/** { mesh(arrays) -> THREE.Mesh, update(camera position), ready }. opts: { tex (the textures' folder), lowPower, anisotropy }. */
export function createHouses({ tex, lowPower = false, anisotropy = 4 }) {
  const FINE_R = lowPower ? 60 : 220;
  const blank = () => { const t = new THREE.DataArrayTexture(new Uint8Array([200, 200, 200, 255]), 1, 1, 1); t.needsUpdate = true; return t; };
  const colorTex = texture(blank()), normalTex = texture(blank());
  const n = lowPower ? 256 : 512;
  async function load(file, srgb, node) {
    const img = new Image();
    img.crossOrigin = 'anonymous'; // (a host may redirect its big files to another)
    await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('texture ' + file)); img.src = tex + file; });
    const layers = Math.round(img.naturalHeight / img.naturalWidth), cv = document.createElement('canvas');
    cv.width = n; cv.height = n * layers;
    const g = cv.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, n, n * layers);
    const t = new THREE.DataArrayTexture(new Uint8Array(g.getImageData(0, 0, n, n * layers).data.buffer), n, n, layers);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = anisotropy;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.needsUpdate = true;
    node.value = t;
  }
  const s = lowPower ? '-s.jpg' : '.jpg';
  const ready = Promise.all([load('house' + s, true, colorTex), load('house-n' + s, false, normalTex)]);

  const mat = new THREE.MeshStandardNodeMaterial({ metalness: 0, side: THREE.FrontSide });
  // (a front walk climbs over the verge, which is drawn nearer than it is: mpls-city.js lift; so this is too, and more)
  Object.assign(mat, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  mat.shadowSide = THREE.DoubleSide;                       // (a wall seen from behind, by the sun, still throws its shadow)
  const la = attribute('la', 'vec4');                       // layer, occlusion, a window's own number, light after dark (bytes, normalised)
  const layer = round(la.x.mul(255)), P = uv().mul(64);
  // The sheets of windows and doors are laid out in units, the uvs counting them: which one, and where in it
  const unit = step(16.5, layer), two = step(16.5, layer).mul(step(layer, 20.5)).add(step(23.5, layer)), rows = step(22.5, layer);
  const T = P.div(vec2(two.add(1), rows.add(1))), at = fract(P);
  const t = colorTex.sample(T).depth(layer), nrm = normalTex.sample(T).depth(layer);
  // (a window's mask has only its trim and its glass: halfway between them, at a pane's edge, isn't the untinted 0.5)
  const plain = smoothstep(0.2, 0.45, nrm.b).mul(step(layer, 18.5)), glass = smoothstep(0.7, 0.9, nrm.b), pane = glass.mul(unit);
  const own = round(la.z.mul(255)), hash = (k) => fract(sin(own.mul(12.9898).add(k)).mul(43758.5453));
  const lit = la.w, night = smoothstep(0.4, 1.1, cityUniforms.uInteriorGlow);
  // Behind the glass, a room (tsl-materials.js), dark or lit as the worker drew lots for it, and often a blind part way down
  const cell = vec2(own, floor(own.div(17)));
  const room = evaluateApartmentInterior(cell.x.add(at.x).mul(2.6), cell.y.add(at.y).mul(3.4), at, cell, 2.6, 3.4, own.mul(0.37), 0.8, step(0.4, lit), vec2(fwidth(P.x), fwidth(P.y)));
  const seen = min(room.xyz, vec3(1));                       // (its ceiling lamp is too bright to look at by day)
  const drop = hash(3.1).mul(0.95).sub(0.3).mul(step(18.5, layer));      // how far the blind is down: none in a third of them, none on a door
  const edge = fwidth(at.y).add(0.004), blind = smoothstep(float(1).sub(drop).sub(edge), float(1).sub(drop).add(edge), at.y).mul(step(0.12, drop));
  const cloth = mix(vec3(0.8, 0.76, 0.66), vec3(0.72, 0.74, 0.74), step(0.5, hash(7.7)));
  const wall = t.rgb.mul(mix(vertexColor().rgb, vec3(1), plain));
  const inside = mix(seen.mul(0.42), cloth.mul(0.5), blind);
  const lamp = float(1).sub(unit).mul(lit).mul(lit);
  mat.colorNode = mix(wall, mix(t.rgb.mul(0.5), inside, 0.75), pane).mul(la.y);
  mat.roughnessNode = mix(mix(float(0.9), float(0.55), unit.add(step(8.5, layer).mul(step(layer, 9.5))).min(1)), 0.07, glass);
  mat.metalnessNode = glass.mul(0.3);
  snowed(mat, 'solid');
  const nxy = nrm.rg.mul(2).sub(1);
  mat.normalNode = normalMap(vec3(nrm.rg, max(float(1).sub(dot(nxy, nxy)), 0).sqrt().mul(0.5).add(0.5)), vec2(1, 1));
  const warm = vec3(1.0, 0.72, 0.4);
  mat.emissiveNode = mix(min(room.xyz, vec3(1.6)).mul(room.w), cloth.mul(warm).mul(0.55), blind).mul(pane).mul(step(0.4, lit)).mul(cityUniforms.uInteriorGlow).mul(0.8)
    .add(wall.mul(warm).mul(lamp).mul(night).mul(3.2));

  const near = new Set(), eye = new THREE.Vector3(NaN, 0, 0);      // (nowhere yet: everything's drawn)
  function mesh(A) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(A.position, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(A.normal, 4, true));
    g.setAttribute('uv', new THREE.BufferAttribute(A.uv, 2, true));
    g.setAttribute('la', new THREE.BufferAttribute(A.la, 4, true));
    g.setAttribute('color', new THREE.BufferAttribute(A.color, 4, true));
    g.setIndex(new THREE.BufferAttribute(A.index, 1));
    const [x, y, z, r] = A.sphere;
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(x, y, z), r);
    const m = new THREE.Mesh(g, mat);
    m.name = 'MplsHouses';
    m.castShadow = !lowPower;
    m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    m.updateMatrix();
    m.userData.core = A.core;
    near.add(m);
    show(m);
    g.addEventListener('dispose', () => near.delete(m));
    return m;
  }
  /** Which pieces are near enough to the camera for their steps, railings and shrubs. (Half a piece is 250 m.) */
  function show(m) {
    const c = m.geometry.boundingSphere.center;
    const d = Math.hypot(Math.max(0, Math.abs(c.x - eye.x) - 250), Math.max(0, Math.abs(c.z - eye.z) - 250), Math.max(0, eye.y - c.y - 40));
    m.geometry.setDrawRange(0, d >= FINE_R ? m.userData.core : m.geometry.index.count);
  }
  function update(p) {
    eye.copy(p);
    near.forEach(show);
  }
  return { mesh, update, ready, mat };
}
