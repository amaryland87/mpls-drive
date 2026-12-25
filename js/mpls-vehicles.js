// [Mpls] The vehicles: the garage the player picks from (VEHICLES), and their three.js side: materials, meshes and
// lamps. The shapes are built in plain arrays by vehicle-designs.js, on vehicle-body.js and vehicle-mesh.js.
import * as THREE from 'three/webgpu';
import {
  attribute, uniform, float, vec2, vec3, color, texture, mix, step, max, abs, fract, floor, sin, dot, smoothstep, time,
  positionLocal, positionView, positionWorld, normalView, positionViewDirection, cameraWorldMatrix, atan
} from 'three/tsl';
import { cityUniforms } from './tsl-materials.js';
import { LAMP } from './vehicle-body.js';
import { DESIGNS, design } from './vehicle-designs.js';
import { wheel, caliper } from './vehicle-build.js';
import { VEHICLES } from './vehicle-list.js';

// ---------------------------------------------------------------- the atlas: number plates, signs, liveries

const ATLAS = { w: 1024, h: 512, plates: 8 };
let _atlas = null;
const PLATES = ['KTM 417', 'BRV 602', 'HJL 853', 'NFD 291', 'LKE 740', 'GWS 368', 'ZPA 125', 'MRT 954'];

function atlas() {
  if (_atlas) return _atlas;
  const c = document.createElement('canvas');
  c.width = ATLAS.w; c.height = ATLAS.h;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, ATLAS.w, ATLAS.h);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  // plates, 2 x 4 of 256 x 128: white over a blue band of water and trees, blue letters
  PLATES.forEach((text, i) => {
    const x = (i % 2) * 256, y = (i >> 1) * 128;
    const sky = g.createLinearGradient(0, y, 0, y + 128);
    sky.addColorStop(0, '#5b9bd5'); sky.addColorStop(0.3, '#e9f2f9'); sky.addColorStop(0.72, '#f7fafb'); sky.addColorStop(1, '#7db4dc');
    g.fillStyle = sky; g.fillRect(x, y, 256, 128);
    g.fillStyle = '#3f7f56';
    for (let k = 0; k < 40; k++) { const a = x + k * 6.5, h = 6 + ((k * 7919) % 11); g.beginPath(); g.moveTo(a, y + 112); g.lineTo(a + 3.5, y + 112 - h); g.lineTo(a + 7, y + 112); g.fill(); }
    g.fillStyle = '#4f93c7'; g.fillRect(x, y + 111, 256, 17);
    g.fillStyle = '#12336b'; g.font = '700 21px Arial, sans-serif'; g.fillText('Minnesota', x + 128, y + 17);
    g.font = '700 58px "Arial Narrow", Arial, sans-serif'; g.fillText(text, x + 128, y + 68, 232);
    g.font = '600 12px Arial, sans-serif'; g.fillStyle = '#ffffff'; g.fillText('10,000 lakes', x + 128, y + 120);
    g.strokeStyle = '#c3ced6'; g.lineWidth = 3; g.strokeRect(x + 2, y + 2, 252, 124);
  });
  // the pictures on the right half (vehicle-designs.js PICTURES)
  const label = (x, y, w, h, bg, fg, font, text, tx = x + w / 2) => { g.fillStyle = bg; g.fillRect(x, y, w, h); g.fillStyle = fg; g.font = font; g.fillText(text, tx, y + h * 0.53, w * 0.94); };
  label(512, 0, 512, 128, '#f1f3f4', '#0e4f86', 'italic 900 62px Arial, sans-serif', 'LOON CAB', 768);
  g.font = '700 24px Arial, sans-serif'; g.fillText('MINNEAPOLIS  ·  612-555-0142', 768, 108);
  for (let k = 0; k < 64; k++) for (let j = 0; j < 2; j++) { g.fillStyle = (k + j) % 2 ? '#101418' : '#f1f3f4'; g.fillRect(512 + k * 8, j * 8, 8, 8); }
  label(512, 128, 256, 64, '#fff3cf', '#0e4f86', '900 50px Arial, sans-serif', 'TAXI');
  label(768, 128, 256, 64, '#f1f3f4', '#11151a', '900 52px Arial, sans-serif', 'POLICE');
  label(512, 192, 512, 64, '#f1f3f4', '#b0121a', '900 52px Arial, sans-serif', 'AMBULANCE');
  g.fillStyle = '#f1f3f4'; g.fillRect(512, 256, 128, 128); // six-armed star
  g.fillStyle = '#1450a0';
  for (let k = 0; k < 3; k++) { g.save(); g.translate(576, 320); g.rotate((k * Math.PI) / 3); g.fillRect(-15, -56, 30, 112); g.restore(); }
  for (let k = 0; k < 48; k++) for (let j = 0; j < 4; j++) { g.fillStyle = (k + j) % 2 ? '#101418' : '#f1f3f4'; g.fillRect(640 + k * 8, 256 + j * 8, 8, 8); }
  g.save(); g.beginPath(); g.rect(640, 288, 384, 96); g.clip();
  g.fillStyle = '#c8141b'; g.fillRect(640, 288, 384, 96); // chevrons pointing up to the middle
  g.fillStyle = '#ffd21c';
  for (let k = 0; k < 8; k++) for (const s of [-1, 1]) { g.beginPath(); const x = 832 + s * k * 48; g.moveTo(x, 288); g.lineTo(x + s * 24, 288); g.lineTo(x + s * 120, 384); g.lineTo(x + s * 96, 384); g.fill(); }
  g.restore();
  label(512, 384, 512, 64, '#0b0d10', '#ffab2e', '800 44px "Courier New", monospace', '6  UPTOWN');
  label(512, 448, 512, 64, '#0b2d6b', '#ffffff', '800 40px Arial, sans-serif', 'CITY OF LAKES TRANSIT');
  _atlas = new THREE.CanvasTexture(c);
  _atlas.colorSpace = THREE.SRGBColorSpace;
  _atlas.anisotropy = 4;
  return _atlas;
}

// ---------------------------------------------------------------- materials

/**
 * The baked sky is all that shiny parts can reflect; a street has buildings round it. This dims what they mirror below
 * a made-up skyline (the buildings' darker walls, broken up by lit ones), so that paint and glass show a moving
 * outline of a street instead of an empty sky.
 */
function streetMirror() {
  const r = positionViewDirection.negate().reflect(normalView).transformDirection(cameraWorldMatrix);
  const a = atan(r.x, r.z).mul(4.2).add(positionWorld.x.add(positionWorld.z).mul(0.045)), cell = floor(a);
  const h = (c) => fract(sin(c.mul(127.1)).mul(43758.5));
  const height = mix(h(cell), h(cell.add(1)), smoothstep(0.8, 1, fract(a))).mul(0.24).add(0.08);
  const wall = smoothstep(height.add(0.05), height, r.y);
  const lit = h(cell.add(17)).mul(0.25).add(0.3);
  return mix(float(1), lit, wall.mul(smoothstep(-0.5, -0.02, r.y).mul(0.6).add(0.4)));
}

const night = () => smoothstep(0.6, 1.15, cityUniforms.uInteriorGlow);

/**
 * The one material of a vehicle's solid parts; what each vertex is made of comes with it (vehicle-body.js Model).
 * Lamps are lit from the state: brake, left (+x) and right (-x) indicator, reverse (the player) or a seed (traffic).
 * hero: the player's, with a clear coat over a metallic flake. instanced: traffic, paint and state per instance.
 * parked: lamps dark.
 */
function solidMaterial({ hero = false, instanced = false, parked = false, paint = null, state = null, flake = 0.22 } = {}) {
  const mat = hero ? new THREE.MeshPhysicalNodeMaterial() : new THREE.MeshStandardNodeMaterial();
  const col = attribute('vColor', 'vec4'), surf = attribute('vSurf', 'vec4'), uvs = attribute('vUv', 'vec2');
  const p = attribute('position', 'vec3');
  const body = instanced ? attribute('paintColor', 'vec3') : paint;
  const st = instanced ? attribute('carState', 'vec4') : state;
  const isPaint = col.a;
  const is = (k) => step(abs(surf.z.sub(k)), 0.25);

  // number plates pick a row of the atlas by the car's seed; other pictures carry their own uv
  const seed = instanced ? floor(fract(st.w.mul(7.31).add(0.13)).mul(ATLAS.plates)) : float(0);
  const isPlate = step(5, uvs.x), pic = step(-0.5, uvs.x);
  const pu = uvs.x.sub(10).add(seed.mod(2)).mul(256 / ATLAS.w);
  const pv = float(1).sub(floor(seed.div(2)).add(float(1).sub(uvs.y)).mul(128 / ATLAS.h));
  const img = texture(atlas(), mix(uvs, vec2(pu, pv), isPlate)).rgb;

  let base = col.rgb.mul(mix(vec3(1), body, isPaint));
  if (hero) {
    // metal flake: tiny facets that catch the light, gone a few metres off
    const cell = floor(positionLocal.mul(420)), h = fract(sin(dot(cell, vec3(12.99, 78.23, 37.72))).mul(43758.5));
    const near = smoothstep(9, 2, positionView.z.negate());
    base = base.mul(float(1).add(h.sub(0.5).mul(flake).mul(isPaint).mul(near)));
  }
  mat.colorNode = mix(base, img.mul(col.rgb), pic);
  mat.aoNode = mix(streetMirror(), float(1), smoothstep(0.3, 0.6, surf.x));
  mat.roughnessNode = surf.x;
  mat.metalnessNode = surf.y;
  if (hero) {
    mat.clearcoatNode = max(isPaint, step(surf.x, 0.3).mul(step(surf.y, 0.5)).mul(0.6));
    mat.clearcoatRoughnessNode = float(0.03);
  }
  if (!parked) {
    const dark = night(), blink = max(st.y.mul(step(0, p.x)), st.z.mul(step(p.x, 0)));
    let glow = color(0xfff4e2).mul(is(LAMP.HEAD)).mul(dark.mul(5.5).add(0.05));
    glow = glow.add(color(0xf4f8ff).mul(is(LAMP.DRL)).mul(dark.mul(1.8).add(1.1)));
    glow = glow.add(color(0xff0c10).mul(is(LAMP.TAIL)).mul(surf.w).mul(dark.mul(0.75).add(0.1).add(st.x.mul(2.4))));
    glow = glow.add(color(0xff0c10).mul(is(LAMP.BRAKE)).mul(st.x).mul(2.8));
    glow = glow.add(color(0xff8a10).mul(is(LAMP.TURN)).mul(blink).mul(3.4));
    if (!instanced) glow = glow.add(color(0xf2f7ff).mul(is(LAMP.REVERSE)).mul(st.w).mul(2.2));
    glow = glow.add(mix(color(0xffe6ae), img, pic).mul(is(LAMP.SIGN)).mul(dark.mul(1.0).add(0.35)));
    glow = glow.add(color(0xffe9c4).mul(is(LAMP.CABIN)).mul(dark).mul(0.5));
    if (hero) glow = glow.add(color(0x4aa3d8).mul(is(LAMP.SCREEN)).mul(dark.mul(0.25).add(0.12)));
    const phase = instanced ? fract(st.w.mul(17.3)) : float(0), t = fract(time.mul(1.6).add(phase));
    const strobe = step(0.5, fract(t.mul(6)));
    glow = glow.add(color(0xff1a22).mul(is(LAMP.RED)).mul(step(t, 0.5)).mul(strobe).mul(6));
    glow = glow.add(color(0x2a6cff).mul(is(LAMP.BLUE)).mul(step(0.5, t)).mul(strobe).mul(7));
    glow = glow.add(color(0xffa012).mul(is(LAMP.AMBER)).mul(step(0.5, fract(time.mul(1.4).add(phase)))).mul(5));
    mat.emissiveNode = glow;
  }
  return mat;
}

/** Windows and lamp covers: clear looking through them, mirrors at a glancing angle. */
function glassMaterial() {
  const mat = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false });
  const col = attribute('vColor', 'vec4'), surf = attribute('vSurf', 'vec4');
  const fresnel = float(1).sub(abs(dot(normalView, positionViewDirection))).pow(4);
  mat.colorNode = col.rgb;
  mat.roughnessNode = surf.x;
  mat.metalnessNode = float(0);
  mat.envMapIntensity = 1.6;
  mat.aoNode = streetMirror();
  mat.opacityNode = mix(col.a, float(1), fresnel.mul(0.75));
  return mat;
}

function geometry(buf) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(buf.position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(buf.normal, 3));
  g.setAttribute('vColor', new THREE.Float32BufferAttribute(buf.color, 4));
  g.setAttribute('vSurf', new THREE.Float32BufferAttribute(buf.surf, 4));
  g.setAttribute('vUv', new THREE.Float32BufferAttribute(buf.uv, 2));
  g.setIndex(buf.index);
  return g;
}

// Appends a model's triangles to a buffer, moved to (x, y, z) and turned about if on the right
function append(buf, part, x, y, z) {
  const o = buf.position.length / 3, s = x < 0 ? -1 : 1;
  for (let i = 0; i < part.position.length; i += 3) {
    buf.position.push(s * part.position[i] + x, part.position[i + 1] + y, s * part.position[i + 2] + z);
    buf.normal.push(s * part.normal[i], part.normal[i + 1], s * part.normal[i + 2]);
  }
  for (const k of ['color', 'surf', 'uv']) for (const v of part[k]) buf[k].push(v);
  for (const i of part.index) buf.index.push(i + o);
}

/** A vehicle of the traffic (detail 1 near, 0 far, which has its wheels on) or, with `wheels`, a parked one. */
function vehicleGeometry(id, detail, wheels = !detail) {
  const { solid } = design(id, detail).m, w = DESIGNS[id].wheel;
  if (wheels) { const part = wheel(w, detail).solid; for (const z of [w.zf, w.zr]) for (const s of [1, -1]) append(solid, part, s * w.x, w.r, z); }
  return geometry(solid);
}

/** One wheel for the traffic, facing +x. It shares the bodies' material, so it has their paint and lamps, all zero. */
function wheelGeometry(id) {
  const g = geometry(wheel(DESIGNS[id].wheel, 1).solid), n = g.attributes.position.count;
  g.setAttribute('paintColor', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  g.setAttribute('carState', new THREE.BufferAttribute(new Float32Array(n * 4), 4));
  return g;
}

// The player's vehicle: one pair of materials for whichever it is, so that a swap compiles nothing
let _hero = null;
function heroMaterials() {
  if (_hero) return _hero;
  const paint = uniform(new THREE.Color(0xffffff)), state = uniform(new THREE.Vector4(0, 0, 0, 0));
  return (_hero = { paint, state, solid: solidMaterial({ hero: true, paint, state }), glass: glassMaterial() });
}

/** The player's vehicle in its parts: { body, windows, wheels, paint, state, eye, spec, triangles, dispose }. */
function buildHero(id, hex) {
  const spec = DESIGNS[id], b = design(id, 2);
  const { paint, state, solid, glass } = heroMaterials();
  paint.value.set(hex); state.value.set(0, 0, 0, 0);
  const body = new THREE.Mesh(geometry(b.m.solid), solid);
  const windows = new THREE.Mesh(geometry(b.m.glass), glass);
  windows.renderOrder = 999;
  body.castShadow = body.receiveShadow = true;
  const w = spec.wheel, geos = [body.geometry, windows.geometry], wheels = [];
  const model = wheel(w, 2), cal = caliper(w, w.caliper);
  const side = {};
  for (const s of [1, -1]) {
    const flip = (m) => { const g = geometry(m.solid); if (s < 0) { g.scale(-1, 1, 1); const i = g.index.array; for (let k = 0; k < i.length; k += 3) [i[k], i[k + 1]] = [i[k + 1], i[k]]; } geos.push(g); return g; };
    side[s] = [flip(model), flip(cal)];
  }
  for (const [z, front] of [[w.zf, true], [w.zr, false], ...(w.extra || []).map((e) => [e, false])]) {
    for (const s of [1, -1]) {
      const pivot = new THREE.Group();
      pivot.position.set(s * w.x, w.r, z);
      const tyre = new THREE.Mesh(side[s][0], solid), brake = new THREE.Mesh(side[s][1], solid);
      tyre.castShadow = tyre.receiveShadow = true;
      tyre.userData.sharesPipelineWith = brake.userData.sharesPipelineWith = body;
      if (!front) brake.rotation.x = Math.PI;
      pivot.add(tyre, brake);
      wheels.push({ steerPivot: pivot, tire: tyre, isFront: front, side: s, x: s * w.x, z, r: w.r });
    }
  }
  return {
    id, spec, body, windows, wheels, paint, state, eye: b.eye || null, triangles: b.m.solid.triangles + b.m.glass.triangles + 4 * (model.solid.triangles + cal.solid.triangles),
    dispose() { for (const g of geos) g.dispose(); }
  };
}

export { VEHICLES, buildHero, vehicleGeometry, wheelGeometry, solidMaterial, glassMaterial, geometry, atlas };
