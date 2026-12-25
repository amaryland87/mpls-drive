// The seasons on the city's surfaces: how much snow lies (0 to 1), how bare the trees are, how far their leaves have
// turned. Shared uniforms, so changing the season rebuilds no material. Lawns and roofs go white, walks are shovelled in
// patches, and the streets are ploughed: salt-grey, with packed snow left between the wheel tracks and along the kerbs.
import { Fn, If, uniform, float, vec2, vec3, vec4, mix, smoothstep, fract, floor, sin, dot, max, positionWorld, normalWorldGeometry, materialRoughness } from 'three/tsl';

export const season = { uSnow: uniform(0), uBare: uniform(0), uFall: uniform(0) };

const hash = Fn(([p]) => fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453)));
const noise = Fn(([p]) => {
  const i = floor(p).toVar(), f = fract(p).toVar(), u = f.mul(f).mul(float(3).sub(f.mul(2)));
  return mix(mix(hash(i), hash(i.add(vec2(1, 0))), u.x), mix(hash(i.add(vec2(0, 1))), hash(i.add(vec2(1, 1))), u.x), u.y);
});
const SNOW = vec3(0.60, 0.64, 0.70), SALT = vec3(0.30, 0.30, 0.31), PACKED = vec3(0.43, 0.445, 0.47);

/** How much of the ground at xz (metres) the snow covers, thin places melting out first as it goes */
const lying = Fn(([xz]) => {
  const n = noise(xz.mul(0.31)).mul(0.65).add(noise(xz.mul(1.7)).mul(0.35));
  return smoothstep(float(1.02).sub(season.uSnow), float(1.25).sub(season.uSnow), n.mul(0.9).add(0.18));
});

/**
 * Puts the season's snow on a material (after its colorNode is set). kind: 'ground' (all of it), 'solid' (what faces
 * up: roofs, sills, steps), 'walk' (shovelled in patches), 'road' (ploughed and salted), 'ice' (a frozen lake).
 */
export function snowed(mat, kind) {
  const xz = positionWorld.xz, base = mat.colorNode, rough = mat.roughnessNode || materialRoughness;
  const amount = Fn(() => {
    const k = float(0).toVar();
    If(season.uSnow.greaterThan(0.001), () => {
      const s = season.uSnow;
      if (kind === 'ground') k.assign(lying(xz));
      else if (kind === 'solid') k.assign(lying(xz).mul(smoothstep(0.42, 0.7, normalWorldGeometry.y)));
      else if (kind === 'walk') k.assign(s.mul(smoothstep(0.52, 0.8, noise(xz.mul(0.55)).mul(0.7).add(noise(xz.mul(2.3)).mul(0.3))).mul(0.85)));
      else if (kind === 'ice') k.assign(s.mul(noise(xz.mul(0.045)).mul(0.35).add(0.62)));
      else k.assign(s.mul(smoothstep(0.55, 0.85, noise(xz.mul(0.22)).mul(0.6).add(noise(xz.mul(0.9)).mul(0.4)))).mul(0.75));
    });
    return k;
  })().toVar();
  mat.colorNode = Fn(() => {
    const b = vec4(base).toVar();
    const old = kind === 'road' || kind === 'walk' ? mix(b.rgb, SALT, season.uSnow.mul(kind === 'road' ? 0.55 : 0.25)) : b.rgb;
    return vec4(mix(old, kind === 'road' ? PACKED : SNOW, amount), b.a);
  })();
  mat.roughnessNode = mix(rough, float(kind === 'ice' ? 0.45 : 0.9), amount);
  if (mat.metalnessNode) mat.metalnessNode = mix(mat.metalnessNode, float(0), max(amount, kind === 'ice' ? season.uSnow : float(0)));
  if (kind === 'ice' && mat.emissiveNode) mat.emissiveNode = mat.emissiveNode.mul(float(1).sub(season.uSnow));
  return mat;
}
