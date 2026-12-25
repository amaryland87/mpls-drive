import * as THREE from 'three/webgpu';
import { pass, mrt, output, normalView, positionView, metalness, roughness, vec2, smoothstep } from 'three/tsl';
import { ssr } from 'three/addons/tsl/display/SSRNode.js';
import { createPostProcessing } from './post-processing.js';
import { ClusteredLighting } from 'three/addons/lighting/ClusteredLighting.js';
import { getLocationLabel, isTypingInField, TELEPORT_LOCATIONS, setCity } from './city-config.js';
import { ThirdPersonControllerManager } from './controllers.js';
import { TouchControls } from './touch-controls.js';
import { GamepadControls } from './gamepad-controls.js';
import { CameraSystem, CAMERA_PRESETS } from './cameras.js';
import { createWeather } from './mpls-weather.js';
import { LightingSystem } from './lighting.js';
import { MplsMapSystem } from './mpls-map.js';
import { CityAudioSystem } from './audio-system.js';
import { createCity } from './mpls-city.js';
import { createMplsTraffic } from './mpls-traffic.js';
import { createTransit } from './mpls-transit.js';
import { createPlaces, factOf } from './mpls-places.js';
import { createMarkers } from './mpls-markers.js';
import { loadGame, loadSettings, saveSettings } from './mpls-save.js';
import { AutoQuality, LEVELS, levelIndex, pixelRatio } from './mpls-quality.js';
import { showPlayCount } from './play-count.js';

// Application setup, shader warm-up and frame loop: Slop New York's main.js, with Minneapolis (mpls-city.js) in place
// of its Manhattan. The city streams in round the camera, built off the main thread, so it is loaded before the first
// frame only near where you start; the rest arrives as you go. The game itself (js/mpls-game.js) and its screens
// (js/mpls-ui.js) load after the first frame, so they never hold the city up.

// Phones and small machines get less city at once (and a smaller facade texture).
const LOW_POWER = Math.min(window.screen.width, window.screen.height) < 520 || (navigator.hardwareConcurrency || 8) <= 4;
// The city's baked data (tools/bake_tiles.py, make_textures.py).
const CITY_DATA = './city/';
const CITY_TEX = './tex/';
// #debug: a hook for scripted checks (window.__mpls), straight into the street with no title and the quality held still
const DEBUG = location.hash.startsWith('#debug'), NO_TITLE = DEBUG && !/[?&]title/.test(location.search);

async function initApp() {
  const container = document.getElementById('canvas-container');
  const loadingOverlay = document.getElementById('loading-overlay');
  const loadingStatus = document.getElementById('loading-status');
  const loadingTrack = loadingOverlay ? loadingOverlay.querySelector('.loader-track') : null;
  const loadingFill = document.getElementById('loading-progress');
  // The loading bar sweeps while the city is being built (the main thread is busy) and fills as the shaders compile
  const setLoadingProgress = (p) => {
    if (!loadingFill) return;
    if (loadingTrack) loadingTrack.classList.remove('is-indeterminate');
    loadingFill.style.transform = `scaleX(${Math.min(1, Math.max(0, p))})`;
  };

  const settings = loadSettings(), saved = loadGame();
  if (loadingStatus) loadingStatus.textContent = 'Starting up';

  // 1. Initialize Three.js WebGPURenderer with 32-bit float reversedDepthBuffer
  const renderer = new THREE.WebGPURenderer({
    antialias: true,
    powerPreference: 'high-performance',
    reversedDepthBuffer: true
  });
  renderer.setPixelRatio(1.0);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.lighting = new ClusteredLighting(256, 32, 28, 48);
  container.appendChild(renderer.domElement);

  // Start-up phase timings (logged once as "[init] ...") to keep load-time regressions traceable
  let initTimings = [];
  let initMark = performance.now();
  const markInit = (label) => {
    const now = performance.now();
    initTimings.push(`${label} ${Math.round(now - initMark)}ms`);
    initMark = now;
  };

  await renderer.init();
  markInit('renderer');

  // 2. Scene, atmosphere and lighting
  const scene = new THREE.Scene();
  const lightingSystem = new LightingSystem(scene, renderer);
  markInit('lighting');

  if (loadingStatus) {
    loadingStatus.textContent = 'Laying out the streets';
  }

  // 3. Minneapolis: the ground and its hills, bridges, and the tiles round where you start (mpls-city.js)
  const city = await createCity({ scene, renderer, base: CITY_DATA, tex: CITY_TEX, lowPower: LOW_POWER });
  setCity(city);
  markInit('city');
  showPlayCount(document.getElementById('play-count')); // [Mpls] the city's up: one more person has played

  // 4. Initialize Third-Person Controllers (Person, Car, Cyclist, Helicopter) & Multi-Camera System
  const controllerManager = new ThirdPersonControllerManager(scene, []);
  // The city answers the controllers' two questions about it: what stands near a point (as NYC's box colliders) and
  // how high the ground is. The ground is whatever is under the entity: a bridge deck it is on (or within a step of),
  // else the street over the hill below.
  controllerManager.nearColliders = (x, z, r) => city.nearColliders(x, z, r);
  controllerManager.getGroundHeight = (x, z, mode = 'person') => {
    const e = controllerManager.entities?.[mode];
    return (mode === 'helicopter' ? city.surfaceY : city.walkY)(x, z, e ? e.position.y + 0.5 : Infinity);
  };
  // Every mode starts on Nicollet Mall, downtown, the first time
  {
    const start = TELEPORT_LOCATIONS.downtown;
    for (const mode of ['person', 'cyclist', 'helicopter', 'car']) {
      controllerManager.setMode(mode);
      controllerManager.teleportActiveTo(start.x, start.z, start.heading);
    }
  }
  let restored = false;
  // Reuse teleport placement so saved players return at rest, close to their last positions.
  try {
    const saved = JSON.parse(localStorage.getItem('mpls-player-state'));
    if (saved?.version === 1) {
      for (const mode of Object.keys(controllerManager.entities)) {
        const p = saved.entities?.[mode];
        if (!p || ![p.x, p.y, p.z, p.heading].every(Number.isFinite)) continue;
        controllerManager.setMode(mode);
        controllerManager.teleportActiveTo(p.x, p.z, p.heading, p.y - city.groundH(p.x, p.z));
      }
      controllerManager.setMode(Object.hasOwn(controllerManager.entities, saved.activeMode) ? saved.activeMode : 'car');
      restored = true;
    }
  } catch { /* Missing or unavailable storage does not prevent playing. */ }

  function savePlayerState() {
    try {
      const entities = Object.fromEntries(Object.entries(controllerManager.entities).map(([mode, entity]) => [mode, {
        x: entity.position.x, y: entity.position.y, z: entity.position.z, heading: entity.heading
      }]));
      localStorage.setItem('mpls-player-state', JSON.stringify({ version: 1, activeMode: controllerManager.activeMode, entities }));
    } catch { /* Storage may be disabled or full. */ }
  }

  const cameraSystem = new CameraSystem(renderer.domElement, controllerManager);
  const touchControls = new TouchControls(controllerManager);
  // The traffic on Minneapolis's streets (mpls-traffic.js): Slop New York's traffic.js on a road network from them
  // [Mpls] The tiles where the player starts are asked for first: the worker fetches and builds them while this
  // thread works out the traffic's lanes
  {
    const p = controllerManager.getActiveEntity().position;
    city.prefetch(p.x, p.z);
  }
  const { trafficSystem, highwayTraffic, streetDetails } = await createMplsTraffic(scene, './data/roads.json');
  markInit('traffic');
  // [Mpls] The Blue and Green Line trains, to Metro Transit's timetable (mpls-transit.js)
  const transit = await createTransit(scene, { surfaceY: (x, z) => city.surfaceY(x, z) });
  const audioSystem = new CityAudioSystem({ controllerManager, trafficSystem, highwayTraffic, streetDetails });
  audioSystem.setVolume(settings.volume);
  // The places to find (mpls-places.js), and the game's marks in the street (mpls-markers.js)
  const places = createPlaces(scene, { surfaceY: city.walkY, found: saved.found });
  const markers = createMarkers(scene, { surfaceY: city.walkY });
  // What muffles a sound: whole buildings between it and you (audio-acoustics.js), not every wall and tree trunk
  audioSystem.acoustics.controllers = { nearColliders: (x, z, r) => city.nearBuildings(x, z, r) };
  // pagehide also covers navigation away on mobile; preserve the context across back-forward cache restores.
  window.addEventListener('pagehide', (event) => {
    savePlayerState();
    game?.store();
    if (!event.persisted) audioSystem.dispose();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { savePlayerState(); game?.store(); } });
  markInit('controllers');

  // Wait for the tiles round the start, and the streets, houses and trees nearest it, behind the loading screen
  {
    const p = controllerManager.getActiveEntity().position;
    await city.whenReady(p.x, p.z, 700, 450, (f) => {
      if (loadingStatus) loadingStatus.textContent = `Putting up the buildings, ${Math.round(f * 100)}%`;
      setLoadingProgress(f * 0.5);
    });
    // The buildings round the start are there now: place everyone again, clear of them (and on the first visit, in
    // the nearest lane of the street)
    const active = controllerManager.activeMode;
    for (const [mode, e] of Object.entries(controllerManager.entities)) {
      controllerManager.setMode(mode);
      const above = e.position.y - city.groundH(e.position.x, e.position.z);
      const street = !restored && mode !== 'helicopter' ? onStreet(e.position.x, e.position.z, mode) : null;
      if (street) controllerManager.teleportActiveTo(street.x, street.z, street.heading);
      else controllerManager.teleportActiveTo(e.position.x, e.position.z, e.heading, mode === 'helicopter' ? above : null);
    }
    controllerManager.setMode(active);
  }
  markInit('tiles');

  // On WebGPU, small InstancedMeshes (<= 1000 instances) keep their matrices in uniform buffers that three.js
  // re-uploads on every draw of every pass (~2.5 MB/frame with the shadow cascades, stalling the GPU queue).
  // Storage attributes only upload when needed; WebGL2 needs ordinary instanced attributes for correct transforms.
  if (renderer.backend.isWebGPUBackend) {
    scene.traverse((object) => {
      if (object.isInstancedMesh) {
        object.instanceMatrix = new THREE.StorageInstancedBufferAttribute(object.instanceMatrix.array, 16);
      }
    });
  }

  // 5. TSL RenderPipeline with Half-Res Screen Space Reflections (SSRNode), Bloom & Filmic Toning
  //    Fade out distant and matte surfaces so SSR spends its rays on visible glossy reflections.
  const scenePass = pass(scene, cameraSystem.camera);
  // The multisampled colour attachments (output, normal, metalRough) only need resolving, never storing: discarding
  // them spares the GPU writing 3 x 4 samples per pixel to memory every frame (transient, memoryless attachments where
  // the browser supports them). The multisampled depth stays stored: SSR reads it.
  scenePass.renderTarget.storeMultisampledColorBuffer = false;
  const ssrFade = smoothstep(360.0, 180.0, positionView.z.negate());
  const maxSSRRoughness = 0.75;
  const sceneMRT = mrt({
    output: output,
    normal: normalView,
    metalRough: vec2(roughness.lessThan(maxSSRRoughness).select(metalness.mul(ssrFade), 0), roughness)
  });
  sceneMRT.setBlendMode('normal', new THREE.BlendMode(THREE.MaterialBlending));
  sceneMRT.setBlendMode('metalRough', new THREE.BlendMode(THREE.MaterialBlending));
  scenePass.setMRT(sceneMRT);

  const scenePassColor = scenePass.getTextureNode('output');
  const scenePassDepth = scenePass.getTextureNode('depth');
  const scenePassNormal = scenePass.getTextureNode('normal');
  const scenePassMetalRough = scenePass.getTextureNode('metalRough');

  const ssrPass = ssr(scenePassColor, scenePassDepth, scenePassNormal, {
    metalnessNode: scenePassMetalRough.r,
    roughnessNode: scenePassMetalRough.g,
    camera: cameraSystem.camera
  });
  ssrPass.resolutionScale = 0.5;
  ssrPass.blurQuality = 1;
  ssrPass.maxDistance.value = 42;
  ssrPass.thickness.value = 0.85;
  // Fewer coarse steps, then refine detected hits to keep reflection edges precise.
  ssrPass.quality.value = 0.25;
  ssrPass.binaryRefine = true;
  ssrPass.intensity.value = 0.50;
  ssrPass.screenEdgeFadeBlack = true;

  // Roughness mip blur must not spread reflections back onto matte or nonreflective surfaces.
  const reflectionMask = scenePassMetalRough.r.greaterThan(0).select(smoothstep(maxSSRRoughness, 0.55, scenePassMetalRough.g), 0);
  const reflections = ssrPass.mul(reflectionMask);
  const colorGrade = createPostProcessing(renderer, scenePassColor, reflections);
  const renderPipeline = new THREE.RenderPipeline(renderer, colorGrade.outputNode);

  // [Mpls] Quality (mpls-quality.js): how many pixels, how fine the shadows, and whether to reflect and bloom
  let quality = null;
  const screenPixels = () => pixelRatio(LEVELS[quality], window.innerWidth, window.innerHeight, window.devicePixelRatio, LOW_POWER);
  function setQuality(level) {
    const i = typeof level === 'number' ? level : levelIndex(level);
    if (i === quality) return;
    quality = i;
    const q = LEVELS[i];
    renderer.setPixelRatio(screenPixels());
    lightingSystem.setShadowQuality(q.shadow);
    const out = colorGrade.outputFor(q);
    if (renderPipeline.outputNode !== out) {
      renderPipeline.outputNode = out;
      renderPipeline.needsUpdate = true;
    }
  }
  let autoQuality = null;
  /** The setting: a level to keep to, or 'auto' */
  function chooseQuality(choice) {
    autoQuality = null;
    if (choice === 'auto') {
      const from = LOW_POWER ? 1 : 2;
      setQuality(from);
      if (!DEBUG) autoQuality = new AutoQuality(from, { high: LOW_POWER ? 2 : 3 });
    } else setQuality(choice);
  }
  chooseQuality(settings.quality);

  // 6. What the player does: modes, cameras and time of day (the buttons and screens are js/mpls-ui.js's)
  let ui = null, game = null;
  const modeSwitch = document.getElementById('mode-switch');
  const modeButtons = document.querySelectorAll('[data-mode]');
  touchControls.onAvailabilityChange = placeModeIndicator;
  if (modeSwitch) new ResizeObserver(placeModeIndicator).observe(modeSwitch);
  const gamepadControls = new GamepadControls(controllerManager, cameraSystem, {
    onCycleMode: (step) => {
      const modes = ['person', 'car', 'cyclist', 'helicopter'];
      selectMode(modes[(modes.indexOf(controllerManager.activeMode) + step + modes.length) % modes.length]);
    },
    onCycleCamera: cycleCamera,
    onToggleMap: () => { if (!ui?.blocking) mapSystem.toggleFullMap(!mapSystem.isFullMapOpen); },
    onMenu: () => ui?.toggleMenu(),
    onMenuMove: (dir) => ui?.move(dir),
    onPhone: () => ui?.openPhone(),
    onAgain: () => ui?.again(),
    onUse: () => game?.interact()
  });

  // The pill under the selected mode glides from button to button
  function placeModeIndicator() {
    const active = modeSwitch ? modeSwitch.querySelector('.mode-btn.active') : null;
    if (!active || !active.offsetWidth) return; // put away during a job
    modeSwitch.style.setProperty('--ind-x', `${active.offsetLeft}px`);
    modeSwitch.style.setProperty('--ind-w', `${active.offsetWidth}px`);
  }

  function selectMode(mode) {
    controllerManager.setMode(mode);
    touchControls.setMode(controllerManager.activeMode);
    gamepadControls.reset();
    modeButtons.forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-mode') === mode);
      btn.setAttribute('aria-pressed', String(btn.getAttribute('data-mode') === mode));
    });
    document.body.dataset.mode = mode;
    placeModeIndicator();
    ui?.modeChanged(mode);
    // If currently on a static scenic camera, switch to 3rd-Person Chase so user sees their selected character/vehicle
    if (cameraSystem.getActivePreset().category !== 'follow') selectCamera('chase', false);
  }

  function selectCamera(camId, snap = false) {
    cameraSystem.setCameraPreset(camId, snap);
    ui?.cameraChanged(cameraSystem.getActivePreset());
  }

  // Steps through CAMERA_PRESETS (V / Shift+V)
  function cycleCamera(step) {
    const n = CAMERA_PRESETS.length;
    const idx = CAMERA_PRESETS.findIndex((p) => p.id === cameraSystem.activePresetId);
    selectCamera(CAMERA_PRESETS[(idx + step + n) % n].id, true);
  }

  controllerManager.onBreak = (c, e) => city.knockDown(c, Math.sin(e.heading) * e.speed + (e.vx || 0), Math.cos(e.heading) * e.speed + (e.vz || 0));
  // The city streams in about 2.5 km round you, so a little more haze than NYC's hides where it ends
  const HAZE = 0.00055;
  const weather = createWeather({ scene, lighting: lightingSystem, lowPower: LOW_POWER });
  function setWeather(next) {
    weather.set(next);
    controllerManager.gripScale = weather.grip; // (vehicle-drive.js, vehicle-effects.js)
    controllerManager.road = weather.season === 'winter' ? 'snow' : weather.sky === 'wet' ? 'wet' : 'dry';
  }
  /** The weather: { season, sky } (mpls-weather.js), either of them */
  function selectWeather(next) {
    setWeather(next);
    selectTime(lightingSystem.activePresetId, true);
    ui?.weatherChanged();
  }
  function selectTime(timeId, force = false) {
    lightingSystem.applyPreset(timeId, force);
    weather.relight(timeId);
    lightingSystem.uFogDensity.value = Math.max(lightingSystem.uFogDensity.value, HAZE);
    scene.fog.density = lightingSystem.uFogDensity.value;
    colorGrade.applyPreset(lightingSystem.activePresetId);
    markers.setTime(lightingSystem.activePresetId);
  }

  modeButtons.forEach((btn) => btn.addEventListener('click', () => {
    if (!game?.mission || btn.getAttribute('data-mode') === 'car') selectMode(btn.getAttribute('data-mode'));
  }));

  // A mouse click mustn't leave the focus on a HUD button, or Space (jump / ascend) and Enter would press it again
  document.addEventListener('click', (e) => {
    const btn = e.target instanceof Element ? e.target.closest('.hud button') : null;
    if (btn && e.detail > 0) btn.blur();
  });

  // [Mpls] Minneapolis's streets run every which way: a teleport lands in the nearest lane (the walker on the
  // sidewalk beside it), facing along it, rather than at the point with a fixed heading
  function onStreet(x, z, mode) {
    let best = null, bd = 150;
    for (const e of trafficSystem.network?.edges || []) {
      const t = Math.max(0, Math.min(e.len, (x - e.sx) * e.dx + (z - e.sz) * e.dz));
      const o = mode === 'person' ? e.half + 2.2 : e.lanes[e.lanes.length - 1];
      const px = e.sx + e.dx * t + e.rx * o, pz = e.sz + e.dz * t + e.rz * o;
      const d = Math.hypot(px - x, pz - z);
      if (d < bd) { bd = d; best = { x: px, z: pz, heading: Math.atan2(e.dx, e.dz) }; }
    }
    return best;
  }
  function teleportTo(x, z, heading = Math.PI) {
    const mode = controllerManager.activeMode;
    const street = mode === 'helicopter' ? null : onStreet(x, z, mode);
    return placeAt(street || { x, z, heading });
  }
  /** Set the player down at a spot, facing a way, with the camera behind */
  function placeAt({ x, z, heading }) {
    const destination = controllerManager.teleportActiveTo(x, z, heading);
    touchControls.reset();
    gamepadControls.reset();
    cameraSystem.resetForTeleport();
    selectCamera('chase', true);
    return destination;
  }

  const mapSystem = new MplsMapSystem({
    controllerManager,
    cameraSystem,
    city,
    onToggle: (open) => {
      controllerManager.resetInput();
      touchControls.setEnabled(!open);
      gamepadControls.setEnabled(!open);
      ui?.mapToggled(open);
    }
  });
  mapSystem.trafficSystem = trafficSystem;
  mapSystem.blocked = () => !!ui?.blocking;
  mapSystem.travel = (to) => { game?.setWaypoint(null); app.travel(to, false); };

  // Keys for the modes (1-4), cameras (V, 5-0), sound (N) and horn (B). The menus' own keys are in mpls-ui.js.
  const CAMERA_KEYS = { Digit5: 'chase', Digit6: 'action', Digit7: 'pov', Digit8: 'nicollet', Digit9: 'stadium', Digit0: 'stoneArch' };
  const MODE_KEYS = { Digit1: 'person', Digit2: 'car', Digit3: 'cyclist', Digit4: 'helicopter' };
  window.addEventListener('keydown', (e) => {
    if (isTypingInField(e) || e.repeat || e.metaKey || e.ctrlKey || e.altKey || ui?.blocking || mapSystem.isFullMapOpen) return;
    if (MODE_KEYS[e.code]) { if (!game?.mission) selectMode(MODE_KEYS[e.code]); }
    else if (CAMERA_KEYS[e.code]) selectCamera(CAMERA_KEYS[e.code], true);
    else if (e.code === 'KeyV') cycleCamera(e.shiftKey ? -1 : 1);
    else if (e.code === 'KeyH') document.body.classList.toggle('hud-minimized');
    else if (e.code === 'KeyN') { audioSystem.setEnabled(!audioSystem.enabled); ui?.toast(audioSystem.enabled ? 'Sound on' : 'Sound off'); }
    else if (e.code === 'KeyB') audioSystem.honk(controllerManager.getActiveEntity());
  });

  window.addEventListener('resize', () => {
    cameraSystem.onResize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(screenPixels());
    renderer.setSize(window.innerWidth, window.innerHeight);
    placeModeIndicator();
    if (mapSystem.isFullMapOpen) {
      mapSystem.resizeFullCanvas();
      mapSystem.renderFullMap();
    }
  });

  // Start behind the restored player, or the car downtown on a first visit.
  selectMode(controllerManager.activeMode);
  selectCamera('chase', true);
  setWeather(settings); // the season and sky from last time, lit once with the time of day
  selectTime('golden', weather.season !== 'summer' || weather.sky !== 'clear');
  markInit('ui');

  // What the game and its screens can do to the city
  const app = {
    DEBUG, LOW_POWER, settings, controllerManager, cameraSystem, trafficSystem, lightingSystem, audioSystem, mapSystem, city, touchControls, gamepadControls,
    CAMERA_PRESETS, TELEPORT_LOCATIONS, getLocationLabel, factOf, placesForget: () => places.known.clear(), selectMode, selectCamera, selectTime, selectWeather, teleportTo, placeAt, chooseQuality,
    weather: () => weather,
    canvas: renderer.domElement, markers,
    surfaceY: city.walkY,
    get quality() { return LEVELS[quality].id; },
    saveSettings: () => saveSettings(settings),
    /** The player, as the game sees them */
    player() {
      const e = controllerManager.getActiveEntity(), p = e.position, mode = controllerManager.activeMode, h = e.heading;
      return { x: p.x, y: p.y, z: p.z, heading: h, speed: e.speed || 0, mode, side: mode === 'car' ? (e.vx || 0) * Math.cos(h) - (e.vz || 0) * Math.sin(h) : 0,
        air: mode === 'car' ? (e.air ?? p.y - city.walkY(p.x, p.z, p.y + 0.5)) : 0 };
    },
    traffic: () => trafficSystem.cars || [],
    /** Jobs are done in the car: brought to where you are if you're on foot, on the bike or in the air */
    drive() {
      if (controllerManager.activeMode === 'car') return;
      const { x, z, heading } = app.player();
      selectMode('car');
      teleportTo(x, z, heading);
    },
    /** Go somewhere across town: once it's there to stand on, and behind a short fade */
    async travel(to, exact = true) {
      await ui?.fade(true);
      city.prefetch(to.x, to.z);
      await Promise.race([city.whenReady(to.x, to.z, 500, 250), new Promise((r) => setTimeout(r, 12000))]);
      if (exact) placeAt(to); else teleportTo(to.x, to.z, to.heading);
      ui?.fade(false);
    },
    snap: null // set to a function: called with the next frame's picture
  };
  // js/mpls-vehicles.js: the garage's cars, once there are any
  let garage = [];
  app.vehicles = () => garage;
  app.setVehicle = (id, color) => controllerManager.setVehicle?.(id, color);

  /** The game, after the first frame is on the screen */
  async function startGame() {
    const json = (url) => fetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    const [{ createNav }, { createGame }, { createUI }, { createSounds }, vehicles, search, streetNames, shops, graph] = await Promise.all([
      import('./mpls-nav.js'), import('./mpls-game.js'), import('./mpls-ui.js'), import('./mpls-sounds.js'), import('./mpls-vehicles.js').catch(() => null),
      json('./city/search.json'), json('./data/street-names.json'), json('./data/shops.json'), json('./data/roads.json')]);
    garage = Array.isArray(vehicles?.VEHICLES) ? vehicles.VEHICLES : [];
    const nav = createNav(graph, streetNames), sound = createSounds(audioSystem);
    places.settle(nav);
    markers.ready();
    game = createGame({ app, nav, search: search || { st: [], pl: [] }, shops, save: saved, markers, places, sound });
    if (saved.car && !game.useCar(saved.car, saved.color)) saved.car = null;
    app.game = game; app.nav = nav; app.sound = sound; app.search = search;
    // Knocks go to the sound and to the game: the one listener there's room for tells both
    const heard = audioSystem.onCollision;
    const onHit = (e) => {
      heard(e);
      const car = controllerManager.getActiveEntity();
      if (e.a === car || e.b === car) game.hit(e.kind, e.speed);
    };
    for (const system of [controllerManager, trafficSystem]) system.setCollisionListener?.(onHit);
    mapSystem.setGame(game, nav, search);
    ui = createUI(app, game);
    if (window.__mpls) Object.assign(window.__mpls, { game, ui, nav, app });
    ui.begin();
  }

  // The loading screen stays up while the shaders compile (precompileShaders() & the warm-up frame, see the loop) and
  // until the first frame is on screen
  if (loadingStatus) {
    loadingStatus.textContent = 'Turning on the lights';
  }

  // Compile shaders behind the loading screen. Overlapping compileAsync() jobs keep compilation moving
  // while individual jobs yield to the browser.
  const COMPILE_POOL = 16;
  const nextTask = () => (globalThis.scheduler?.yield ? globalThis.scheduler.yield() : new Promise((resolve) => setTimeout(resolve, 0)));
  async function precompileShaders() {
    // An empty frame first: it sets up the post-processing chain, which configures the scene pass's render target
    // (MSAA samples, depth format), so the pipelines compiled below are the very ones the scene pass asks for
    scene.visible = false;
    renderPipeline.render();
    scene.visible = true;
    markInit('postFX');

    // Every visible object with frustum culling off (like the warm-up frame, see the loop). Plain meshes that share
    // a material share its shader, so one job compiles them in turn (the first build serves the rest); every
    // instanced mesh gets a build of its own unless its chunks share a pipeline
    const culled = [];
    const jobs = [];
    const jobByMaterial = new Map();
    const pipelines = new Set();
    scene.traverseVisible((o) => {
      if (o.frustumCulled) {
        culled.push(o);
        o.frustumCulled = false;
      }
      if (!o.isMesh && !o.isLine && !o.isPoints && !o.isSprite) return;
      // Use the first visible chunk: the original representative may be in an inactive tree cell. Shadow stand-ins
      // only draw in the shadow maps (the warm-up frame compiles those).
      if (o.userData.shadowProxy) return;
      const pipeline = o.userData.sharesPipelineWith || o;
      if (pipelines.has(pipeline)) return;
      pipelines.add(pipeline);
      if (o.isInstancedMesh || Array.isArray(o.material)) {
        jobs.push([o]);
        return;
      }
      let job = jobByMaterial.get(o.material);
      if (!job) {
        job = [];
        jobByMaterial.set(o.material, job);
        jobs.push(job);
      }
      job.push(o);
    });

    renderer.setRenderTarget(scenePass.renderTarget);
    renderer.setMRT(sceneMRT);
    const compile = async (object) => {
      // Each compile starts in a task of its own: compileAsync() keeps one precompilation state on the renderer,
      // which must not be mid-step for two of them in the same microtask checkpoint
      await nextTask();
      try {
        await renderer.compileAsync(object, cameraSystem.camera, scene);
      } catch (e) {
        console.warn('[compile]', e); // the warm-up frame compiles it instead
      }
    };
    let next = 0;
    let done = 0;
    const worker = async () => {
      while (next < jobs.length) {
        const job = jobs[next++];
        for (const object of job) await compile(object);
        done++;
        if (loadingStatus) {
          loadingStatus.textContent = `Turning on the lights, ${Math.round((done / jobs.length) * 100)}%`;
        }
        setLoadingProgress(done / jobs.length);
      }
    };
    await Promise.all(Array.from({ length: COMPILE_POOL }, worker));
    renderer.setMRT(null);
    renderer.setRenderTarget(null);
    for (const o of culled) o.frustumCulled = true;
  }

  await precompileShaders();
  markInit('compile');

  // Test hook (#debug): the city, the controllers and the camera, for scripted checks
  if (DEBUG) {
    window.__mpls = { THREE, scene, renderer, city, controllerManager, cameraSystem, trafficSystem, transit, audioSystem, mapSystem, lightingSystem, weather, selectMode, selectTime, selectWeather, teleportTo };
  }

  // [Mpls] Walking, cycling and driving stop at the river's (or a lake's) edge, unless on a bridge: back to the last
  // dry spot, the speed knocked back the other way
  const dry = {};
  function keepDry() {
    const mode = controllerManager.activeMode;
    if (mode === 'helicopter') return;
    const e = controllerManager.getActiveEntity(), p = e.position;
    const wet = city.surfaceAt(p.x, p.z) === 2 && !city.deckAt(p.x, p.z, p.y + 1);
    const last = dry[mode] ??= { x: p.x, y: p.y, z: p.z };
    if (!wet) { last.x = p.x; last.y = p.y; last.z = p.z; return; }
    p.set(last.x, last.y, last.z);
    e.mesh.position.copy(p);
    e.speed = -(e.speed || 0) * 0.2;
    if (e.vx !== undefined) e.vx = e.vz = 0;
  }

  /** On a circuit's grid until the count is done */
  function holdStill() {
    const e = controllerManager.getActiveEntity();
    e.speed = 0;
    if (e.vx !== undefined) e.vx = e.vz = 0;
    if (e.angularVel !== undefined) e.angularVel = 0;
  }

  // 7. Animation Loop
  let lastTime = performance.now();
  let elapsed = 0;
  let nextPlayerSave = 0;
  let warmedUp = false; // see the first frame below

  renderer.setAnimationLoop((now) => {
    const rawDt = (now - lastTime) * 0.001;
    lastTime = now;
    const frameDt = Math.min(Math.max(rawDt, 0.001), 0.05);
    // [Mpls] Behind a menu the city slows to a stop (ui.pace 1 to 0), but the camera and the map go on
    const pace = ui ? ui.tick(frameDt, rawDt) : 1, dt = Math.max(1e-4, frameDt * pace);
    elapsed += dt;
    const level = document.hidden ? null : autoQuality?.frame(rawDt);
    if (level !== null && level !== undefined) setQuality(level);

    // Update 3rd-person controllers, camera, signals, traffic & vehicle collisions, building LODs, and dynamic shadow focus
    gamepadControls.update(frameDt);
    if (ui?.blocking || game?.held) {
      controllerManager.resetInput();
      if (game?.held) holdStill();
    }
    if (pace > 0.001) {
      controllerManager.update(dt, elapsed);
      keepDry();
      game?.update(dt);
    }
    cameraSystem.update(frameDt, elapsed);
    ui?.camera?.(cameraSystem, frameDt);
    trafficSystem.update(
      dt,
      elapsed,
      cameraSystem.currentPos,
      controllerManager.getActiveEntity(),
      controllerManager.activeMode,
      cameraSystem.camera
    );
    highwayTraffic.update(dt, cameraSystem.camera, controllerManager.getActiveEntity(), controllerManager.activeMode);
    if (!document.hidden && now >= nextPlayerSave) {
      savePlayerState();
      nextPlayerSave = now + 5000;
    }
    city.update(dt, cameraSystem.camera, controllerManager.getActiveEntity().position);
    streetDetails.update(elapsed);
    transit.update(elapsed, lightingSystem.activePresetId);
    lightingSystem.update(cameraSystem.currentPos);
    weather.update(cameraSystem.camera);
    mapSystem.update();
    audioSystem.update(dt, elapsed, cameraSystem.camera, lightingSystem.activePresetId === 'midnight');

    // Render frame via TSL RenderPipeline (SSR + Bloom)
    if (!warmedUp) {
      // First frame = pipeline warm-up behind the loading screen, for what precompileShaders() can't reach (the shadow
      // map passes): with frustum culling off, every visible material's pipelines compile now instead of stalling the
      // first time the camera turns towards it (one chunk / shadow stand-in per shared pipeline is enough)
      const culled = [];
      const pipelines = new Set();
      scene.traverseVisible((o) => {
        const pipeline = o.userData.sharesPipelineWith || o;
        if (pipelines.has(pipeline)) return;
        pipelines.add(pipeline);
        if (o.frustumCulled) {
          culled.push(o);
          o.frustumCulled = false;
        }
      });
      renderPipeline.render();
      for (const o of culled) o.frustumCulled = true;
      markInit('warmup');
    }
    renderPipeline.render();
    if (app.snap) { app.snap(renderer.domElement); app.snap = null; }
    ui?.draw(frameDt);
    if (!warmedUp) {
      warmedUp = true;
      markInit('firstFrame');
      // The loading screen stays up until the GPU has got through the first frame (and the pipelines its warm-up
      // compiled), i.e. until the city is actually on screen
      const device = renderer.backend.device;
      Promise.resolve(device && device.queue.onSubmittedWorkDone()).catch(() => {}).then(() => {
        markInit('gpu');
        console.log(`[init] ${initTimings.join(', ')}`);
        initTimings = null;
        if (loadingOverlay) loadingOverlay.classList.add('hidden');
        audioSystem.ready = true;
        setLoadingProgress(1);
        if (NO_TITLE) document.getElementById('title-screen')?.remove();
        startGame().catch((e) => { console.error('[game]', e); document.getElementById('title-screen')?.remove(); });
      });
    }
  });
}

initApp();
