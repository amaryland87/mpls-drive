// Minneapolis's weather: a season (summer, fall or winter) and a sky (clear, cloudy or wet: rain, or snow in winter).
// The season's ground and trees are uniforms (mpls-snow.js); the sky changes the light (lighting.js setWeather); what falls
// is one instanced draw of flakes or streaks in a box that goes along with the camera.
import * as THREE from 'three/webgpu';
import { Fn, uniform, attribute, vec2, vec3, float, mod, sin, smoothstep, length, positionGeometry, time, uv, varying } from 'three/tsl';
import { season } from './mpls-snow.js';

export const SEASONS = [['summer', 'Summer'], ['fall', 'Fall'], ['winter', 'Winter']];
export const SKIES = [['clear', 'Clear'], ['cloudy', 'Cloudy'], ['wet', 'Rain']];     // (snow, in winter)
const BOX = [34, 22, 34];                        // metres round the camera that it falls in

/** What falls: { mesh, update(camera), set(kind: 'rain' | 'snow' | null, light) } */
function createFalling(count) {
  const quad = new THREE.PlaneGeometry(1, 1), geo = new THREE.InstancedBufferGeometry();
  geo.setIndex(quad.index);
  geo.setAttribute('position', quad.attributes.position);
  geo.setAttribute('uv', quad.attributes.uv);
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) seeds.set([Math.random() * BOX[0], Math.random() * BOX[1], Math.random() * BOX[2], Math.random()], i * 4);
  geo.setAttribute('aDrop', new THREE.InstancedBufferAttribute(seeds, 4));
  geo.instanceCount = count;

  const uCam = uniform(new THREE.Vector3()), uRight = uniform(new THREE.Vector3(1, 0, 0)), uUp = uniform(new THREE.Vector3(0, 1, 0));
  const uSpeed = uniform(1.6), uSize = uniform(new THREE.Vector2(0.03, 0.03)), uDrift = uniform(1), uLight = uniform(new THREE.Color(1, 1, 1)), uAlpha = uniform(0.8);
  const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false });
  const drop = attribute('aDrop', 'vec4'), box = vec3(...BOX);
  const at = Fn(() => {
    const phase = drop.w.mul(6.283);
    const flutter = vec3(sin(time.mul(1.3).add(phase)), 0, sin(time.mul(1.1).add(phase.mul(1.7)))).mul(0.35).mul(uDrift);
    const fallen = vec3(time.mul(0.9).mul(uDrift), time.mul(uSpeed).mul(drop.w.mul(0.4).add(0.8)).negate(), time.mul(0.4).mul(uDrift));
    return mod(drop.xyz.add(fallen).add(flutter).sub(uCam), box).sub(box.mul(0.5)).add(uCam);
  })();
  const size = uSize.mul(drop.w.mul(0.8).add(0.6));
  mat.positionNode = at.add(uRight.mul(positionGeometry.x.mul(size.x))).add(uUp.mul(positionGeometry.y.mul(size.y)));
  // none right in the lens, and none popping at the box's walls
  const d = varying(length(at.sub(uCam)));
  const p = uv().sub(0.5).mul(2);
  mat.colorNode = uLight;
  mat.opacityNode = smoothstep(1, 0.25, length(vec2(p.x, p.y))).mul(uAlpha).mul(smoothstep(0.8, 2.5, d)).mul(smoothstep(float(BOX[0] / 2), float(BOX[0] / 2 - 5), d));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'MplsFalling';
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.renderOrder = 5;
  const dir = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  let rain = false;
  return {
    mesh,
    update(camera) {
      if (!mesh.visible) return;
      uCam.value.copy(camera.position);
      camera.getWorldDirection(dir);
      uRight.value.crossVectors(dir, up).normalize();
      if (rain) uUp.value.copy(up); else uUp.value.crossVectors(uRight.value, dir).normalize();
    },
    set(kind, light) {
      mesh.visible = !!kind;
      if (!kind) return;
      rain = kind === 'rain';
      uSpeed.value = rain ? 15 : 1.7;
      uDrift.value = rain ? 0.15 : 1;
      uSize.value.set(rain ? 0.012 : 0.05, rain ? 0.75 : 0.05);
      uAlpha.value = rain ? 0.3 : 0.9;
      uLight.value.setScalar(light);
    },
  };
}

/** opts: { scene, lighting, lowPower }. The caller redoes the time of day (lighting.applyPreset) after a change. */
export function createWeather({ scene, lighting, lowPower = false }) {
  const falling = createFalling(lowPower ? 1600 : 4500);
  scene.add(falling.mesh);
  const w = {
    season: 'summer', sky: 'clear',
    /** How much of a dry street's grip there is */
    grip: 1,
    set({ season: s = w.season, sky = w.sky } = {}) {
      w.season = SEASONS.some(([id]) => id === s) ? s : 'summer';
      w.sky = SKIES.some(([id]) => id === sky) ? sky : 'clear';
      const winter = w.season === 'winter', wet = w.sky === 'wet';
      season.uSnow.value = winter ? 1 : 0;
      season.uBare.value = winter ? 1 : 0;
      season.uFall.value = w.season === 'fall' ? 1 : 0;
      w.grip = winter ? (wet ? 0.6 : 0.74) : wet ? 0.82 : 1;
      lighting.setWeather({ winter, cloud: w.sky === 'clear' ? 0 : wet ? 1 : 0.8, wet: wet && !winter ? 1 : 0, haze: wet ? (winter ? 1 : 0.7) : 0 });
    },
    /** After the time of day is set: what falls takes its light */
    relight(presetId) {
      const light = { midday: 0.95, golden: 0.7, twilight: 0.3, midnight: 0.16 }[presetId] ?? 0.8;
      falling.set(w.sky === 'wet' ? (w.season === 'winter' ? 'snow' : 'rain') : null, light);
    },
    update(camera) { falling.update(camera); },
  };
  return w;
}
