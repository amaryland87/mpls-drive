// The page's side of the shops and big buildings (mpls-shops.js, mpls-buildings.js build them in the worker): their
// texture layers, the rooms behind the shop windows, the blinds behind the ones upstairs, and the signs.
import * as THREE from 'three/webgpu';
import {
  Fn, attribute, uv, texture, uniformArray, int, float, vec2, vec3, vec4, mix, step, smoothstep, min, max, floor, fract, dot, sin, abs, normalize,
  normalWorldGeometry, positionWorld, cameraPosition, clamp, fwidth, pow,
} from 'three/tsl';
import { cityUniforms } from './tsl-materials.js';

const hash = (p) => fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453));
const image = (url) => new Promise((res, rej) => {
  const img = new Image();
  img.crossOrigin = 'anonymous'; // (a host may redirect its big files to another)
  img.onload = () => res(img);
  img.onerror = () => rej(new Error('texture ' + url));
  img.src = url;
});
/** A sheet of w x h tiles, cols across, as a texture array's bytes: one tile after another (flip: foot row first, as a wall's v runs up). */
function untile(img, w, h, cols, flip = false) {
  const rows = Math.round(img.naturalHeight / img.naturalWidth * w * cols / h), out = new Uint8Array(w * h * 4 * cols * rows);
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h * rows;
  const g = cv.getContext('2d', { willReadFrequently: true });
  // a column of the sheet at a time, then its tiles into their places
  for (let c = 0; c < cols; c++) {
    g.clearRect(0, 0, w, h * rows);
    g.drawImage(img, c * img.naturalWidth / cols, 0, img.naturalWidth / cols, img.naturalHeight, 0, 0, w, h * rows);
    const d = g.getImageData(0, 0, w, h * rows).data, n = w * h * 4;
    for (let r = 0; r < rows; r++) {
      const to = (r * cols + c) * n, line = w * 4;
      if (!flip) out.set(d.subarray(r * n, (r + 1) * n), to);
      else for (let y = 0; y < h; y++) out.set(d.subarray(r * n + y * line, r * n + (y + 1) * line), to + (h - 1 - y) * line);
    }
  }
  return out;
}
/** The facade layers after the first 28 (tools/make_shop_textures.py), n px square: [colour, normal and mask] bytes. */
export async function shopLayers(tex, n, small) {
  const s = small ? '-s' : '', sheets = await Promise.all([image(`${tex}shop${s}.webp`), image(`${tex}shop-n${s}.webp`)]);
  return sheets.map((img) => untile(img, n, n, 4, true));
}

/* ------------------------------ Upstairs windows ------------------------------ */
// Where each layer's glass is, up its tile, and how many windows across it (mpls-buildings.js L, from 28 on; and the
// first two brick ones and the concrete ribbon); then how many of them have a blind down.
const WIN = { 0: [0.25, 0.75, 1, 0.6], 1: [0.25, 0.75, 1, 0.6], 2: [0.32, 0.8, 1, 0.5], 28: [0.25, 0.79, 1, 0.7], 29: [0.237, 0.738, 2, 0.7], 30: [0.212, 0.763, 1, 0.5], 31: [0.193, 0.852, 1, 0.3], 32: [0.214, 0.895, 1, 0.3],
  33: [0.283, 0.783, 2, 0.75], 34: [0.283, 0.8, 1, 0.75], 35: [0.161, 0.839, 1, 0.6], 36: [0.113, 0.871, 1, 0.6], 37: [0.145, 0.855, 2, 0.6], 38: [0.222, 0.819, 2, 0.45], 39: [0.257, 0.811, 1, 0.4],
  40: [0.256, 0.928, 1, 0.3], 41: [0.263, 0.921, 1, 0.3], 42: [0.105, 1, 3, 0.22], 43: [0.257, 0.905, 2, 0.6] };
const winRects = uniformArray(Array.from({ length: 64 }, (_, i) => new THREE.Vector4(...(WIN[i] || [0, 1, 1, 0]))), 'vec4');
/**
 * Blinds and curtains, a different drop at each window, over the room behind it: { cover: 0 to 1, tint, room, depth, sheen }. v: which way
 * up the layer is drawn is the facade array's (its uv). And the room, plainer in an office (the concrete, stone and
 * glass towers): no rugs and curtains there, and more of the glass's own colour than of what's behind it (depth).
 */
export function windowBlinds(fUV, layer, seed, room) {
  const office = step(37.5, layer).mul(step(layer, 43.5)), grey = dot(room, vec3(0.3, 0.55, 0.15));
  const behind = mix(room, mix(room, vec3(0.86, 0.95, 1.0).mul(grey), 0.85).mul(0.8), office);
  const w = winRects.element(int(layer.add(0.5))), cell = floor(vec2(fUV.x.mul(w.z), fUV.y));
  const a = hash(cell.add(vec2(seed, 7.3))), b = hash(cell.add(vec2(3.1, seed.mul(1.7)))), c = hash(cell.mul(1.31).add(vec2(seed, 41.7)));
  const y = fract(fUV.y).sub(w.x).div(w.y.sub(w.x)), aa = fwidth(fUV.y).mul(1.5).add(0.004);
  const drop = step(a, w.w).mul(mix(float(0.12), float(1.08), b.mul(b)));
  const fall = smoothstep(float(1).sub(drop).sub(aa), float(1).sub(drop).add(aa), y).mul(step(0.01, drop));
  const slat = mix(sin(y.mul(170)).mul(0.09).add(0.91), float(0.93), smoothstep(0.004, 0.02, fwidth(fUV.y)));
  const cloth = mix(vec3(0.78, 0.76, 0.7), mix(vec3(0.5, 0.52, 0.54), vec3(0.62, 0.53, 0.42), step(0.5, c)), step(0.62, c));
  return { cover: fall, tint: mix(cloth, vec3(0.6, 0.63, 0.64), office).mul(slat), room: behind, depth: mix(float(0.75), float(0.5), office), sheen: mix(float(0.35), float(0.6), office) };
}
/** Opaque dark glass and polished metal: the mask's step between trim and window glass, for gloss with no room behind. */
export const glossMask = (b, layer) => smoothstep(0.55, 0.6, b).mul(step(27.5, layer));

/* ------------------------------ Shop windows ------------------------------ */
/** The rooms behind the glass (tex/shop-in.webp), looked into: the back wall, what's on show, side walls, floor, lights. */
async function createShopGlass(tex, small, aniso) {
  const W = small ? 256 : 512, H = W / 2, img = await image(`${tex}shop-in${small ? '-s' : ''}.webp`);
  const t = new THREE.DataArrayTexture(untile(img, W, H, 4), W, H, 32);
  t.wrapS = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = Math.min(4, aniso);
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  const rooms = texture(t), mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.05, metalness: 0, side: THREE.DoubleSide });
  const look = Fn(() => {
    const room = attribute('room', 'vec4'), q = uv(), wide = room.x, high = room.y, kind = floor(room.z.add(0.5)), seed = floor(room.w.mul(64).add(0.5)).div(64);
    const N = normalWorldGeometry, V = normalize(positionWorld.sub(cameraPosition)), across = vec3(N.z, 0, N.x.negate());
    const dz = max(abs(dot(V, N)), 0.04), s = vec2(dot(V, across), V.y).div(dz).toVar();     // metres across and up for each one in
    const deep = mix(4.0, 7.0, fract(seed.mul(0.37)));
    const far = (o, d, size) => mix(o, size.sub(o), step(0, d)).div(max(abs(d), 0.001));
    const tx = far(q.x, s.x, wide), ty = far(q.y, s.y, high), z = min(min(tx, ty), deep).toVar(), hit = q.add(s.mul(z)).toVar();
    const reps = max(1, floor(wide.div(7.2).add(0.5))), at = (p) => vec2(p.x.div(wide).mul(reps), clamp(p.y.div(3.6), 0.004, 0.996).oneMinus());
    const side = step(tx, min(ty, deep)), flat = step(ty, min(tx, deep));
    const wall = rooms.sample(at(hit)).depth(int(kind.add(0.5))).rgb;
    const plain = rooms.sample(vec2(0.03, 0.12)).depth(int(kind.add(0.5))).rgb.mul(0.8);
    const tile = mix(vec3(0.36, 0.27, 0.19), vec3(0.46, 0.45, 0.43), step(0.5, fract(seed.mul(0.23))));
    const seam = step(0.94, fract(hit.x.mul(2.5))).add(step(0.96, fract(z.mul(0.8)))).mul(0.12).oneMinus();
    const strip = smoothstep(0.2, 0.12, abs(fract(hit.x.div(2.4)).sub(0.5))).mul(smoothstep(0.42, 0.36, abs(fract(z.div(1.9)).sub(0.5))));
    const lid = mix(tile.mul(seam), vec3(0.62, 0.61, 0.58).add(strip.mul(1.6)), step(0, s.y));
    const c = mix(mix(wall, plain, side), lid, flat).toVar();
    c.mulAssign(mix(1.0, 0.72, z.div(7)));                                                  // it darkens further in
    // on show, half a metre back from the glass
    const p = q.add(s.mul(0.5)), show = rooms.sample(at(p)).depth(int(kind.add(16.5)));
    const inside = step(0, p.x).mul(step(p.x, wide)).mul(step(0, p.y)).mul(step(p.y, 3.5));
    c.assign(mix(c, show.rgb.mul(1.08), show.a.mul(inside).mul(step(0.5, z))));
    return vec4(c, step(hash(vec2(seed, 5.7)), 0.82).mul(step(abs(kind.sub(14)), 0.5).oneMinus()));      // (and whether the lights are on; never in an empty one)
  })().toVar();
  const night = smoothstep(0.3, 1.2, cityUniforms.uInteriorGlow);
  // by day the street's in the glass too: more of it the flatter you look along the window
  const facing = abs(dot(normalize(positionWorld.sub(cameraPosition)), normalWorldGeometry)), mirror = pow(facing.oneMinus(), 3).mul(0.6).add(0.08);
  const street = mix(cityUniforms.uSkyHorizonColor, cityUniforms.uSkyTopColor, 0.4).mul(0.3);
  mat.colorNode = look.rgb.mul(0.24).mul(mirror.oneMinus());
  mat.emissiveNode = look.rgb.mul(mix(vec3(0.1), mix(vec3(0.03, 0.035, 0.05), vec3(1.0, 0.86, 0.66).mul(0.95), look.a), night)).mul(mirror.oneMinus())
    .add(street.mul(mirror).mul(mix(1.0, 0.12, night)));
  return mat;
}

/* --------------------------------- Signs --------------------------------- */
const blank = () => { const t = new THREE.DataTexture(new Uint8Array(4), 1, 1); t.needsUpdate = true; return t; };
function signMaterial() {
  const node = texture(blank()), mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.55, metalness: 0, transparent: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  mat.colorNode = node.rgb;
  mat.opacityNode = node.a;
  mat.emissiveNode = node.rgb.mul(attribute('lit', 'float')).mul(smoothstep(0.45, 1.25, cityUniforms.uInteriorGlow)).mul(1.15);
  mat.userData.map = node;
  return mat;
}

/**
 * The near pieces' shop meshes: add(detail, meshOf) gives those a piece's detail has, and drop(meshes) takes back what
 * they held (each piece has a sign atlas of its own, its material used again by the next).
 */
export async function createShopMaterials({ tex, small, aniso }) {
  const glass = await createShopGlass(tex, small, aniso);
  const clear = new THREE.MeshStandardNodeMaterial({ color: 0xbfd2d6, roughness: 0.06, metalness: 0.15, transparent: true, opacity: 0.24, depthWrite: false, side: THREE.DoubleSide });
  const pool = [];
  return {
    add(D, meshOf) {
      const out = [];
      for (const [A, mat] of [[D.shopGlass, glass], [D.clear, clear]]) { const m = meshOf(A, mat, false); if (m) out.push(m); }
      if (D.shopSigns?.image) {
        const mat = pool.pop() || signMaterial(), t = new THREE.Texture(D.shopSigns.image);
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = Math.min(8, aniso);
        t.flipY = false;
        t.needsUpdate = true;
        mat.userData.map.value = t;
        const m = meshOf(D.shopSigns, mat, false);
        m.userData.signs = t;
        out.push(m);
      }
      return out;
    },
    drop(meshes) {
      for (const m of meshes) if (m.userData.signs) { m.userData.signs.image?.close?.(); m.userData.signs.dispose(); pool.push(m.material); }
    },
  };
}
