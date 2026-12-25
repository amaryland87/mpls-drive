import { NYC_LANDMARKS, MAP as BOUNDS, ISLAND_BOUNDS, getLocationLabel, isTypingInField, shortName } from './city-config.js';
import { COLORS } from './mpls-missions.js';

// The radar and the full-screen map ([M]: drag to pan, wheel or buttons to zoom, search, and a click sets a pin to route
// or jump to). The map is drawn from the city's loaded tiles (mpls-city.js: their streets and footprints) over the whole
// map's overview image, dimmed, with street names, the route and the jobs from the game (js/mpls-game.js, setGame).
// World frame: 1 unit = 1 m, x east, z south. The full map faces north; the radar turns with the player, or doesn't.

const MIN_ZOOM = 0.04; // full map, pixels per metre: the whole of the map
const MAX_ZOOM = 3.0; // single lots
const RADAR_SCALE = 0.32; // radar pixels per metre on the ground (zooms out with altitude)

// In step with css/style.css; the buildings and paths on it are mpls-worker.js's (MAPC)
const MAP = {
  water: '#0f4a68',
  land: '#0f2230',
  park: '#143a35',
  local: '#33505f',
  main: '#4d6d7e',
  highway: '#93703d',
  route: '#4fd0f5',
  pin: '#7be0b0',
  search: '#ffbe55',
  halo: 'rgba(5, 16, 24, 0.9)'
};
const FONT = 'Overpass, "Highway Gothic", Inter, "Segoe UI", sans-serif';
const JOB = { ride: COLORS.ride, delivery: COLORS.delivery, race: COLORS.race };

class MapView {
  constructor(cx, cz, s, w, h, dpr = 1) {
    this.cx = cx;
    this.cz = cz;
    this.s = s;
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.minX = cx - w / (2 * s);
    this.maxX = cx + w / (2 * s);
    this.minZ = cz - h / (2 * s);
    this.maxZ = cz + h / (2 * s);
  }

  /** Canvas transform for world metres */
  world(ctx) {
    const { s, dpr } = this;
    ctx.setTransform(s * dpr, 0, 0, s * dpr, dpr * (this.w * 0.5 - this.cx * s), dpr * (this.h * 0.5 - this.cz * s));
  }

  /** Canvas transform for CSS pixels from the canvas centre (what toX / toY return) */
  screen(ctx) {
    ctx.setTransform(this.dpr, 0, 0, this.dpr, this.dpr * this.w * 0.5, this.dpr * this.h * 0.5);
  }

  toX(x) {
    return (x - this.cx) * this.s;
  }

  toY(z) {
    return (z - this.cz) * this.s;
  }
}

// Player heading arrow at the (already rotated) origin: white, on a dark halo
function drawPlayerArrow(ctx, tipY, halfWidth, tailY) {
  ctx.beginPath();
  ctx.moveTo(0, tipY);
  ctx.lineTo(halfWidth, tailY);
  ctx.lineTo(0, tailY * 0.45);
  ctx.lineTo(-halfWidth, tailY);
  ctx.closePath();
  ctx.lineJoin = 'round';
  ctx.strokeStyle = MAP.halo;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.fill();
}

/** The way along the streets, from `from` metres on (toX, toY: world to canvas). Without one yet, a dotted line as the crow flies. */
function drawRoute(ctx, route, from, px, pz, goal, toX, toY, width) {
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(toX(px, pz), toY(px, pz));
  if (route) {
    const { pts, cum } = route;
    let lx = Infinity, ly = Infinity;
    for (let i = 0; i < cum.length; i++) {
      if (cum[i] <= from) continue;
      const x = toX(pts[i * 2], pts[i * 2 + 1]), y = toY(pts[i * 2], pts[i * 2 + 1]);
      if (i < cum.length - 1 && Math.abs(x - lx) + Math.abs(y - ly) < 2) continue;
      ctx.lineTo(lx = x, ly = y);
    }
  } else if (goal) {
    ctx.lineTo(toX(goal.x, goal.z), toY(goal.x, goal.z));
    ctx.setLineDash([2, width * 2.4]);
  } else return;
  ctx.strokeStyle = MAP.halo;
  ctx.lineWidth = width + 3;
  ctx.stroke();
  ctx.strokeStyle = MAP.route;
  ctx.lineWidth = width;
  ctx.stroke();
  ctx.setLineDash([]);
}

// Where you're going: a ring round a dot
function drawGoal(ctx, x, y, r, color = MAP.pin) {
  for (const [rad, c] of [[r + 2.5, MAP.halo], [r, color], [r * 0.62, MAP.halo], [r * 0.36, color]]) {
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
  }
}
// Where a job starts: a small square plate, so it reads apart from the round places without its colour
function drawJob(ctx, x, y, r, color) {
  ctx.fillStyle = MAP.halo;
  ctx.fillRect(x - r - 1.5, y - r - 1.5, r * 2 + 3, r * 2 + 3);
  ctx.fillStyle = color;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}
function drawPlace(ctx, x, y, r, found) {
  ctx.fillStyle = MAP.halo;
  ctx.beginPath();
  ctx.arc(x, y, r + 1.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x, y, found ? r : r - 0.6, 0, Math.PI * 2);
  ctx.strokeStyle = ctx.fillStyle = '#ffffff';
  ctx.lineWidth = 1.4;
  if (found) ctx.fill(); else ctx.stroke();
}
/** Text along a street, right way up, on a dark edge */
function streetName(ctx, name, x, y, angle, size, alpha = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.font = `600 ${size}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = MAP.halo;
  ctx.lineWidth = 3.2;
  ctx.strokeText(name, 0, 1);
  ctx.fillStyle = '#dfeaf0';
  ctx.fillText(name, 0, 1);
  ctx.restore();
}
const upright = (a) => { a -= Math.round(a / Math.PI) * Math.PI; return a; };

class MplsMapSystem {
  constructor({ controllerManager, cameraSystem, city, onToggle }) {
    this.controllerManager = controllerManager;
    this.cameraSystem = cameraSystem;
    this.city = city;
    this.trafficSystem = null;
    this.onToggle = onToggle;
    this.game = null;      // js/mpls-game.js, once it's loaded: its route, goal and jobs
    this.nav = null;
    this.index = null;     // city/search.json
    this.turns = true;     // the radar turns with the player (settings)
    this.blocked = null;   // () => is a menu up?
    this.elNorth = document.getElementById('radar-north');
    this.elRoute = document.getElementById('map-route');
    this.elJump = document.getElementById('map-jump');
    this.elCounts = document.getElementById('fullmap-counts');

    this.miniCanvas = document.getElementById('minimap-canvas');
    this.miniCtx = this.miniCanvas ? this.miniCanvas.getContext('2d') : null;
    this.miniScale = RADAR_SCALE;
    this.miniCache = null; // { canvas, cx, cz, s, tiles }: the radar's ground layers, twice the radar's size

    this.modal = document.getElementById('fullmap-modal');
    this.fullCanvas = document.getElementById('fullmap-canvas');
    this.fullCanvasWrap = document.getElementById('fullmap-canvas-wrap');
    this.fullCtx = this.fullCanvas ? this.fullCanvas.getContext('2d') : null;
    this.fullDpr = 1;
    this.fullStatic = null;
    this.fullStaticKey = '';
    this.elHoverInfo = document.getElementById('fullmap-hover-info');
    this.elPlayerInfo = document.getElementById('fullmap-player-info');
    this.elSearchInput = document.getElementById('fullmap-search');

    this.isFullMapOpen = false;
    this.viewCenterX = 0;
    this.viewCenterZ = 0;
    this.viewZoom = 0.22;
    this.isPanning = false;
    this.panPointerId = null;
    this.panStart = { x: 0, y: 0, cx: 0, cz: 0 };
    this.dragMoved = false;
    this.pin = null; // picked on the map, not yet the way to go

    // The ground under it all is the map's overview (city/overview.jpg), its colours read once as water, park or land
    this.overview = null;
    this.streets = null; // [Path2D by class] by square kilometre, from the street graph
    const img = new Image();
    img.crossOrigin = 'anonymous'; // (a host may redirect its big files to another)
    img.onload = () => {
      const c = document.createElement('canvas'), w = c.width = img.naturalWidth, h = c.height = img.naturalHeight;
      const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(img, 0, 0);
      const data = g.getImageData(0, 0, w, h), px = new Uint32Array(data.data.buffer), rgb = data.data;
      const ink = (hex) => { const v = parseInt(hex.slice(1), 16); return 0xff000000 | (v & 255) << 16 | (v & 0xff00) | v >> 16; };
      const water = ink(MAP.water), park = ink(MAP.park), land = ink(MAP.land);
      for (let i = 0, k = 0; i < px.length; i++, k += 4) {
        const r = rgb[k], gr = rgb[k + 1], b = rgb[k + 2];
        px[i] = b > r + 45 && b > gr + 12 ? water : gr > r + 34 && gr > b + 60 ? park : land;
      }
      g.putImageData(data, 0, 0);
      this.overview = c;
      this.fullStaticKey = '';
      this.miniCache = null;
    };
    img.src = city.overviewURL;

    this.initEvents();
  }

  initEvents() {
    const closeBtn = document.getElementById('close-fullmap-btn');
    const miniCard = document.getElementById('minimap-card');
    const zoomInBtn = document.getElementById('map-zoom-in');
    const zoomOutBtn = document.getElementById('map-zoom-out');
    const centerPlayerBtn = document.getElementById('map-center-player');
    const fullMapBtn = document.getElementById('map-view-all');

    if (miniCard) miniCard.addEventListener('click', () => this.toggleFullMap(true));
    if (closeBtn) closeBtn.addEventListener('click', () => this.toggleFullMap(false));
    if (zoomInBtn) {
      zoomInBtn.addEventListener('click', () => {
        this.viewZoom = Math.min(MAX_ZOOM, this.viewZoom * 1.45);
        this.renderFullMap();
      });
    }
    if (zoomOutBtn) {
      zoomOutBtn.addEventListener('click', () => {
        this.viewZoom = Math.max(MIN_ZOOM, this.viewZoom / 1.45);
        this.renderFullMap();
      });
    }
    if (centerPlayerBtn) {
      centerPlayerBtn.addEventListener('click', () => {
        const ent = this.controllerManager.getActiveEntity();
        this.viewCenterX = ent.position.x;
        this.viewCenterZ = ent.position.z;
        this.viewZoom = 0.9; // street-by-street
        this.renderFullMap();
      });
    }
    if (fullMapBtn) fullMapBtn.addEventListener('click', () => { this.fitAll(); this.renderFullMap(); });
    if (this.elSearchInput) this.elSearchInput.addEventListener('input', () => this.search(this.elSearchInput.value));
    this.elSearchInput?.addEventListener('keydown', (e) => { if (e.code === 'Enter' && this.pin) this.elRoute?.focus(); });
    this.elRoute?.addEventListener('click', () => {
      if (!this.pin) return;
      this.setPin(this.pin);
      this.toggleFullMap(false);
    });
    this.elJump?.addEventListener('click', () => {
      const to = this.pin;
      if (!to || this.game?.mission) return;
      this.pin = null;
      this.toggleFullMap(false);
      this.travel?.(to);
    });

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && this.isFullMapOpen) {
        this.toggleFullMap(false);
        e.stopImmediatePropagation(); // or the menu would come up behind it
      } else if (e.code === 'KeyM' && !e.repeat && !isTypingInField(e) && !e.ctrlKey && !e.metaKey && !this.blocked?.()) {
        this.toggleFullMap(!this.isFullMapOpen);
      }
    });

    if (!this.fullCanvas) return;
    this.fullCanvas.style.touchAction = 'none';
    this.fullCanvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !this.isFullMapOpen || this.panPointerId !== null) return;
      e.preventDefault();
      this.panPointerId = e.pointerId;
      this.fullCanvas.setPointerCapture(e.pointerId);
      this.isPanning = true;
      this.dragMoved = false;
      this.panStart.x = e.clientX;
      this.panStart.y = e.clientY;
      this.panStart.cx = this.viewCenterX;
      this.panStart.cz = this.viewCenterZ;
      if (this.fullCanvasWrap) this.fullCanvasWrap.classList.add('is-panning');
    });
    this.fullCanvas.addEventListener('pointermove', (e) => {
      if (!this.isFullMapOpen) return;
      if (this.isPanning ? e.pointerId !== this.panPointerId : e.pointerType !== 'mouse') return;
      const rect = this.fullCanvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      if (this.isPanning) {
        e.preventDefault();
        const dx = e.clientX - this.panStart.x;
        const dy = e.clientY - this.panStart.y;
        if (Math.hypot(dx, dy) > 5) this.dragMoved = true;
        this.viewCenterX = this.panStart.cx - dx / this.viewZoom;
        this.viewCenterZ = this.panStart.cz - dy / this.viewZoom;
        this.renderFullMap();
        return;
      }
      if (mx >= 0 && mx <= rect.width && my >= 0 && my <= rect.height && this.elHoverInfo) {
        const p = this.screenToWorld(mx, my, rect.width, rect.height);
        if (!this.pin) this.elHoverInfo.textContent = this.nameAt(p.x, p.z);
      }
    });
    this.fullCanvas.addEventListener('pointerup', (e) => {
      if (e.pointerId !== this.panPointerId) return;
      const clicked = !this.dragMoved && Math.hypot(e.clientX - this.panStart.x, e.clientY - this.panStart.y) <= 5;
      this.cancelPan();
      if (!clicked || !this.isFullMapOpen) return;
      const rect = this.fullCanvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      if (mx < 0 || mx > rect.width || my < 0 || my > rect.height) return;
      const p = this.clampToMap(this.screenToWorld(mx, my, rect.width, rect.height));
      // On a pin or a place already there, that one; otherwise the street under the pointer
      const near = (list, r) => list.reduce((b, q) => { const d = Math.hypot(q.x - p.x, q.z - p.z) * this.viewZoom; return d < b[1] ? [q, d] : b; }, [null, r])[0];
      const lm = near(NYC_LANDMARKS, 14), job = !lm && this.viewZoom > 0.12 && near(this.game?.stands || [], 12);
      this.choose(lm ? { x: lm.x, z: lm.z, name: lm.name } : job ? { x: job.x, z: job.z, name: job.label } : { x: p.x, z: p.z, name: this.nameAt(p.x, p.z) });
    });
    for (const type of ['pointercancel', 'lostpointercapture']) {
      this.fullCanvas.addEventListener(type, (e) => {
        if (e.pointerId === this.panPointerId) this.cancelPan();
      });
    }
    window.addEventListener('blur', () => this.cancelPan());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.cancelPan();
    });
    // Wheel zoom about the cursor (the place under it stays put)
    this.fullCanvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const rect = this.fullCanvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const before = this.screenToWorld(mx, my, rect.width, rect.height);
      this.viewZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, this.viewZoom * (e.deltaY < 0 ? 1.18 : 1 / 1.18)));
      this.viewCenterX = before.x - (mx - rect.width * 0.5) / this.viewZoom;
      this.viewCenterZ = before.z - (my - rect.height * 0.5) / this.viewZoom;
      this.renderFullMap();
    }, { passive: false });
  }

  /** The game, its routes and the city's index, once they've loaded */
  setGame(game, nav, index) {
    this.game = game;
    this.nav = nav;
    this.index = index;
    this.layStreets(nav);
    this.fullStaticKey = '';
    this.miniCache = null;
  }

  /** What's at a point, for a line of text: the corner if its tile is loaded, or else the street */
  nameAt(x, z) {
    const label = getLocationLabel(x, z).replace(' · ', ', ');
    if (label !== 'Minneapolis') return label;
    const n = this.nav?.nearest(x, z, { r: 120 })?.name;
    return n ? shortName(n) : 'Minneapolis';
  }

  /** Pick a spot on the map: its name, and the buttons to route or jump there */
  choose(pin) {
    this.pin = pin;
    const busy = !!this.game?.mission;
    if (this.elHoverInfo) this.elHoverInfo.textContent = pin ? pin.name : busy ? 'Your route is set by the job' : `${matchMedia('(any-pointer: coarse)').matches ? 'Tap' : 'Click'} the map to set a pin`;
    if (this.elRoute) this.elRoute.hidden = !pin || busy;
    if (this.elJump) this.elJump.hidden = !pin || busy;
    this.renderFullMap();
  }

  /** Make somewhere the way to go */
  setPin(p) {
    this.pin = null;
    this.game?.setWaypoint(p);
  }

  /** Finds a place, an address or a street: frames the first that matches, ready to route to */
  search(value) {
    const q = String(value || '').trim(), words = shortName(q.replace(/\b\w/g, (c) => c.toUpperCase())).toLowerCase(), low = q.toLowerCase();
    let hit = null;
    if (low.length > 1) {
      const lm = NYC_LANDMARKS.find((l) => l.name.toLowerCase().includes(low) || l.short.toLowerCase().includes(low));
      if (lm) hit = { x: lm.x, z: lm.z, name: lm.name };
      const { st = [], pl = [] } = this.index || {}, no = words.match(/^(\d+)\s+(.{2,})$/);
      if (!hit && no) { // 3500 Nicollet Ave: the nearest number on record
        const want = Number(no[1]);
        let bd = 60;
        for (const [name, nums] of st) {
          if (!shortName(name).toLowerCase().startsWith(no[2])) continue;
          for (let k = 0; k < nums.length; k += 4) { const d = Math.abs(nums[k] - want); if (d < bd) { bd = d; hit = { x: nums[k + 1], z: nums[k + 2], name: `${nums[k]} ${shortName(name)}` }; } }
        }
      }
      if (!hit) { const p = pl.find((r) => r[0].toLowerCase().startsWith(low)) || (low.length > 2 && pl.find((r) => r[0].toLowerCase().includes(low))); if (p) hit = { x: p[1], z: p[2], name: p[0] }; }
      if (!hit) { const s = st.find((r) => shortName(r[0]).toLowerCase().startsWith(words)); if (s?.[2]) hit = { x: s[2][0], z: s[2][1], name: shortName(s[0]) }; }
    }
    if (hit) {
      this.viewCenterX = hit.x;
      this.viewCenterZ = hit.z;
      this.viewZoom = Math.max(this.viewZoom, 0.6);
    }
    this.choose(hit);
    if (!hit && low.length > 1 && this.elHoverInfo) this.elHoverInfo.textContent = 'Nothing by that name';
  }

  cancelPan() {
    const id = this.panPointerId;
    this.panPointerId = null;
    this.isPanning = false;
    if (this.fullCanvasWrap) this.fullCanvasWrap.classList.remove('is-panning');
    if (id !== null && this.fullCanvas && this.fullCanvas.hasPointerCapture(id)) this.fullCanvas.releasePointerCapture(id);
  }

  toggleFullMap(open) {
    this.isFullMapOpen = Boolean(open);
    if (!this.isFullMapOpen) this.cancelPan();
    if (this.onToggle) this.onToggle(this.isFullMapOpen);
    if (!this.modal) return;
    this.modal.classList.toggle('hidden', !this.isFullMapOpen);
    if (this.isFullMapOpen) {
      if (this.elSearchInput) this.elSearchInput.value = '';
      this.choose(null);
      if (this.elCounts && this.game) this.elCounts.textContent = `${this.game.save.found.length} of ${NYC_LANDMARKS.length} places found`;
      const ent = this.controllerManager.getActiveEntity();
      this.viewCenterX = ent.position.x;
      this.viewCenterZ = ent.position.z;
      this.resizeFullCanvas();
      this.renderFullMap();
    }
  }

  fitAll() {
    const { w, h } = this.fullSize();
    this.viewCenterX = (BOUNDS.x0 + BOUNDS.x1) * 0.5;
    this.viewCenterZ = (BOUNDS.z0 + BOUNDS.z1) * 0.5;
    this.viewZoom = Math.max(MIN_ZOOM, Math.min(w / ((BOUNDS.x1 - BOUNDS.x0) * 1.08), h / ((BOUNDS.z1 - BOUNDS.z0) * 1.08)));
  }

  resizeFullCanvas() {
    if (!this.fullCanvas) return;
    const w = this.fullCanvas.clientWidth || window.innerWidth;
    const h = this.fullCanvas.clientHeight || window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(6e6 / Math.max(1, w * h)));
    this.fullDpr = dpr;
    this.fullCanvas.width = Math.max(1, Math.floor(w * dpr));
    this.fullCanvas.height = Math.max(1, Math.floor(h * dpr));
  }

  // Full map size in CSS pixels
  fullSize() {
    const dpr = this.fullDpr || 1;
    if (!this.fullCanvas) return { w: 1200, h: 800 };
    return { w: this.fullCanvas.width / dpr, h: this.fullCanvas.height / dpr };
  }

  screenToWorld(sx, sy, width, height) {
    return {
      x: this.viewCenterX + (sx - width * 0.5) / this.viewZoom,
      z: this.viewCenterZ + (sy - height * 0.5) / this.viewZoom
    };
  }

  // Teleports land inside the map
  clampToMap(p) {
    const B = ISLAND_BOUNDS;
    return { x: Math.max(B.minX + 25, Math.min(B.maxX - 25, p.x)), z: Math.max(B.minZ + 25, Math.min(B.maxZ - 25, p.z)) };
  }

  /** The ground of view v: land, parks and water, every loaded tile's footprints and paths, and the streets over them */
  drawWorld(ctx, v) {
    v.world(ctx);
    ctx.fillStyle = MAP.land;
    ctx.fillRect(v.minX, v.minZ, v.maxX - v.minX, v.maxZ - v.minZ);
    ctx.imageSmoothingQuality = 'high';
    if (this.overview) ctx.drawImage(this.overview, BOUNDS.x0, BOUNDS.z0, BOUNDS.x1 - BOUNDS.x0, BOUNDS.z1 - BOUNDS.z0);
    const T = this.city.MAP.tile;
    if (v.s > 0.09) for (const t of this.city.ready) {
      if (!t.mapImage || t.x0 > v.maxX || t.x0 + T < v.minX || t.z0 > v.maxZ || t.z0 + T < v.minZ) continue;
      ctx.drawImage(t.mapImage, t.x0, t.z0, T, T);
    }
    ctx.lineCap = ctx.lineJoin = 'round';
    // As wide as they are, but never too thin to see; the back streets only once they'd be more than a haze
    for (const [cls, wide, thin] of [['local', 9, 0.8], ['main', 15, 1.5], ['highway', 17, 2]]) {
      if (cls === 'local' && v.s < 0.075) continue;
      ctx.strokeStyle = MAP[cls];
      ctx.lineWidth = Math.max(wide, thin / v.s);
      for (const q of this.streets || []) if (q[cls] && q.x0 < v.maxX && q.x1 > v.minX && q.z0 < v.maxZ && q.z1 > v.minZ) ctx.stroke(q[cls]);
    }
  }

  /** The street graph as paths to stroke, a square kilometre at a time */
  layStreets(nav) {
    const cells = new Map(), kinds = { primary: 'main', secondary: 'main', tertiary: 'main', primary_link: 'main', secondary_link: 'main', motorway: 'highway', trunk: 'highway', motorway_link: 'highway', trunk_link: 'highway' };
    for (let li = 0; li < nav.count; li++) {
      const P = nav.line(li), cls = kinds[nav.kind(li)] || 'local', key = `${Math.floor(P[0] / 1000)},${Math.floor(P[1] / 1000)}`;
      let q = cells.get(key);
      if (!q) cells.set(key, q = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity });
      const path = q[cls] ??= new Path2D();
      for (let i = 0; i < P.length; i += 2) {
        if (i) path.lineTo(P[i], P[i + 1]); else path.moveTo(P[i], P[i + 1]);
        q.x0 = Math.min(q.x0, P[i]); q.x1 = Math.max(q.x1, P[i]); q.z0 = Math.min(q.z0, P[i + 1]); q.z1 = Math.max(q.z1, P[i + 1]);
      }
    }
    this.streets = [...cells.values()];
  }

  update() {
    // The full map covers the whole screen, radar included
    if (this.isFullMapOpen) this.renderFullMap();
    else this.renderMinimap();
  }

  /* ----------------------------- Radar (bottom left) ----------------------------- */
  renderMinimap() {
    if (!this.miniCtx || !this.miniCanvas) return;
    // Nothing to draw while the radar is hidden (narrow screens, clean view)
    if (!this.miniCanvas.offsetParent || document.body.classList.contains('hud-minimized')) return;
    const ctx = this.miniCtx;
    const w = this.miniCanvas.clientWidth;
    const h = this.miniCanvas.clientHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const bw = Math.round(w * dpr);
    const bh = Math.round(h * dpr);
    if (this.miniCanvas.width !== bw || this.miniCanvas.height !== bh) {
      this.miniCanvas.width = bw;
      this.miniCanvas.height = bh;
      this.miniCache = null;
    }

    const ent = this.controllerManager.getActiveEntity();
    const px = ent.position.x;
    const pz = ent.position.z;
    // On the ground the radar shows the few blocks round you, and further ahead the faster you go; higher up, more
    const above = ent.position.y - this.city.groundH(px, pz);
    const target = Math.max(0.05, RADAR_SCALE / (1 + Math.min(1, Math.abs(ent.speed || 0) / 34) * 0.5) / (1 + Math.max(0, above - 25) / 180));
    this.miniScale += (target - this.miniScale) * 0.05;
    const scale = this.miniScale;
    // Turned so that ahead is up, with the player low in the frame; or north up, with them in the middle
    const turn = this.turns ? ent.heading - Math.PI : 0, low = this.turns ? h * 0.16 : 0;
    const reach = Math.hypot(w / 2, h / 2 + low);

    // The ground comes from a cached render over twice the radar's size, redrawn when the player nears its edge, the
    // zoom drifts or more tiles arrive
    let c = this.miniCache;
    const n = this.city.ready.length, S = Math.ceil(reach * 3);
    if (!c || c.tiles !== n || c.S !== S || Math.abs(scale / c.s - 1) > 0.16 || Math.hypot(px - c.cx, pz - c.cz) > S / 2 / c.s - reach / scale - 4) {
      if (!c || c.S !== S) {
        c = this.miniCache = { canvas: document.createElement('canvas'), S };
        c.canvas.width = c.canvas.height = Math.round(S * dpr);
        c.ctx = c.canvas.getContext('2d');
      }
      c.cx = px;
      c.cz = pz;
      c.s = scale;
      c.tiles = n;
      this.drawWorld(c.ctx, new MapView(px, pz, scale, S, S, dpr));
      const r = S / 2 / scale;
      c.names = this.nav?.labels(px - r, pz - r, px + r, pz + r, { rank: 2, gap: 260, most: 16 }) || [];
    }

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = MAP.water;
    ctx.fillRect(0, 0, bw, bh);
    ctx.setTransform(dpr, 0, 0, dpr, bw / 2, bh / 2 + low * dpr);
    ctx.save();
    ctx.rotate(turn);
    const k = scale / c.s;
    ctx.drawImage(c.canvas, (c.cx - px) * scale - S / 2 * k, (c.cz - pz) * scale - S / 2 * k, S * k, S * k);
    ctx.restore();

    const co = Math.cos(turn), si = Math.sin(turn);
    const toX = (x, z) => ((x - px) * co - (z - pz) * si) * scale;
    const toY = (x, z) => ((x - px) * si + (z - pz) * co) * scale;
    const inside = (x, y, m = 0) => Math.abs(x) < w / 2 - m && y > -h / 2 - low + m && y < h / 2 - low - m;

    const game = this.game, goal = game?.view.goal;
    if (goal) drawRoute(ctx, game.route, game.along, px, pz, goal, toX, toY, 3.6);

    // Cars nearby
    const cars = this.trafficSystem?.cars;
    if (cars) {
      ctx.fillStyle = 'rgba(226, 238, 245, 0.42)';
      for (let i = 0; i < cars.length; i += 2) {
        const x = toX(cars[i].x, cars[i].z), y = toY(cars[i].x, cars[i].z);
        if (inside(x, y)) ctx.fillRect(x - 1, y - 1, 2, 2);
      }
    }
    // The big streets' names, where there's room
    const taken = [[0, 0, 44]], said = new Set();
    for (const q of c.names || []) {
      const x = toX(q.x, q.z), y = toY(q.x, q.z);
      if (said.size > 3 || said.has(q.name) || !inside(x, y, 26) || taken.some(([a, b, r]) => Math.hypot(a - x, b - y) < r)) continue;
      taken.push([x, y, 46]);
      said.add(q.name);
      streetName(ctx, shortName(q.name), x, y, upright(turn + Math.PI / 2 - q.h), 10.5, 0.92);
    }

    if (!game?.mission) for (const s of game?.stands || []) {
      const x = toX(s.x, s.z), y = toY(s.x, s.z);
      if (inside(x, y, 5)) drawJob(ctx, x, y, 3.2, JOB[s.kind]);
    }
    const known = game?.save.found;
    for (const lm of NYC_LANDMARKS) {
      const x = toX(lm.x, lm.z), y = toY(lm.x, lm.z);
      if (inside(x, y, 5)) drawPlace(ctx, x, y, 3, !known || known.includes(lm.name));
    }
    if (goal) { // held at the edge when it's further off
      let x = toX(goal.x, goal.z), y = toY(goal.x, goal.z);
      const f = Math.min(1, (w / 2 - 11) / Math.max(1, Math.abs(x)), y < 0 ? (h / 2 + low - 11) / Math.max(1, -y) : (h / 2 - low - 11) / Math.max(1, y));
      x *= f; y *= f;
      drawGoal(ctx, x, y, f < 1 ? 5 : 6.5, goal.color);
    }

    // The camera's view, and the player
    const look = this.cameraSystem.currentLookAt, eye = this.cameraSystem.currentPos;
    ctx.save();
    ctx.rotate(turn + Math.PI - Math.atan2(look.x - eye.x, look.z - eye.z));
    const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, 58);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.26)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 58, -Math.PI * 0.68, -Math.PI * 0.32);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.rotate(turn + Math.PI - ent.heading);
    drawPlayerArrow(ctx, -9, 6.5, 7);
    ctx.restore();
    ctx.restore();

    // North, on the rim
    if (this.elNorth) {
      const nx = si, ny = -co, f = Math.min((w / 2 - 14) / Math.max(1e-3, Math.abs(nx)), (h / 2 - 14) / Math.max(1e-3, Math.abs(ny)));
      this.elNorth.style.transform = `translate(${(w / 2 + nx * f).toFixed(1)}px, ${(h / 2 + ny * f).toFixed(1)}px)`;
    }
  }

  /* ----------------------------- Full map ([M]) ----------------------------- */
  renderFullMap() {
    if (!this.fullCtx || !this.fullCanvas || !this.isFullMapOpen) return;
    const ctx = this.fullCtx;
    const dpr = this.fullDpr || 1;
    const { w, h } = this.fullSize();
    const v = new MapView(this.viewCenterX, this.viewCenterZ, this.viewZoom, w, h, dpr);

    const ent = this.controllerManager.getActiveEntity();
    if (this.elPlayerInfo) {
      const text = `You are at ${this.nameAt(ent.position.x, ent.position.z)}`;
      if (text !== this.playerInfoText) {
        this.playerInfoText = text;
        this.elPlayerInfo.textContent = text;
      }
    }

    // The ground, the names and the places: drawn again only when the view, the tiles or the finds change
    const key = `${v.cx}|${v.cz}|${v.s}|${this.fullCanvas.width}|${this.fullCanvas.height}|${this.city.ready.length}|${this.game?.save.found.length}|${!!this.game?.mission}`;
    if (!this.fullStatic) this.fullStatic = document.createElement('canvas');
    if (key !== this.fullStaticKey) {
      this.fullStaticKey = key;
      const sc = this.fullStatic;
      if (sc.width !== this.fullCanvas.width || sc.height !== this.fullCanvas.height) {
        sc.width = this.fullCanvas.width;
        sc.height = this.fullCanvas.height;
      }
      const sctx = sc.getContext('2d');
      this.drawWorld(sctx, v);
      v.screen(sctx);
      this.drawNames(sctx, v);
      this.drawPlaces(sctx, v);
    }

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.fullStatic, 0, 0);
    v.screen(ctx);
    const toX = (wx) => v.toX(wx);
    const toY = (wx, wz = wx) => v.toY(wz);
    const goal = this.game?.view.goal;
    if (goal) {
      drawRoute(ctx, this.game.route, this.game.along, ent.position.x, ent.position.z, goal, toX, toY, 5);
      for (const s of this.game.mission?.offer.stops?.slice(this.game.mission.n) || []) drawGoal(ctx, toX(s.x), v.toY(s.z), 6);
      drawGoal(ctx, toX(goal.x), v.toY(goal.z), 9, goal.color);
    }
    if (this.pin) {
      const x = toX(this.pin.x), y = v.toY(this.pin.z);
      ctx.beginPath(); // a pin, its point on the spot
      ctx.moveTo(x, y);
      ctx.bezierCurveTo(x - 4, y - 9, x - 11, y - 14, x - 11, y - 22);
      ctx.arc(x, y - 22, 11, Math.PI, 0);
      ctx.bezierCurveTo(x + 11, y - 14, x + 4, y - 9, x, y);
      ctx.fillStyle = MAP.search;
      ctx.strokeStyle = MAP.halo;
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y - 22, 4, 0, Math.PI * 2);
      ctx.fillStyle = MAP.halo;
      ctx.fill();
    }
    // The player, with a slow pulse to find it at a glance
    ctx.save();
    ctx.translate(toX(ent.position.x), toY(ent.position.z));
    const pulse = (performance.now() % 1800) / 1800;
    ctx.fillStyle = `rgba(255, 255, 255, ${0.24 * (1 - pulse)})`;
    ctx.beginPath();
    ctx.arc(0, 0, 10 + pulse * 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.beginPath();
    ctx.arc(0, 0, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.rotate(-ent.heading + Math.PI);
    drawPlayerArrow(ctx, -11, 7.5, 8);
    ctx.restore();
    ctx.restore();
  }

  /** Street names, more of them the closer you look, never over each other */
  drawNames(ctx, v) {
    if (!this.nav || v.s < 0.075) return;
    const rank = v.s > 0.85 ? 1 : v.s > 0.3 ? 2 : v.s > 0.14 ? 3 : 4, size = v.s > 0.85 ? 12 : 11, boxes = [];
    ctx.font = `600 ${size}px ${FONT}`;
    for (const q of this.nav.labels(v.minX, v.minZ, v.maxX, v.maxZ, { rank, gap: 520 / v.s, most: 160 })) {
      const x = v.toX(q.x), y = v.toY(q.z), name = shortName(q.name), a = upright(Math.PI / 2 - q.h), half = ctx.measureText(name).width / 2 + 5;
      const bw = Math.abs(Math.cos(a)) * half + Math.abs(Math.sin(a)) * 9, bh = Math.abs(Math.sin(a)) * half + Math.abs(Math.cos(a)) * 9;
      if (boxes.some((b) => Math.abs(b[0] - x) < b[2] + bw && Math.abs(b[1] - y) < b[3] + bh)) continue;
      boxes.push([x, y, bw, bh]);
      streetName(ctx, name, x, y, a, size, 0.85);
    }
  }

  // Jobs, and the places and their names (CSS pixels from the centre)
  drawPlaces(ctx, v) {
    if (!this.game?.mission && v.s > 0.1) for (const s of this.game?.stands || []) {
      const x = v.toX(s.x), y = v.toY(s.z);
      if (Math.abs(x) < v.w * 0.5 + 10 && Math.abs(y) < v.h * 0.5 + 10) drawJob(ctx, x, y, v.s > 0.4 ? 5 : 3.4, JOB[s.kind]);
    }
    const known = this.game?.save.found, names = [];
    ctx.font = `700 13px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.lineJoin = 'round';
    for (const lm of NYC_LANDMARKS) {
      const x = v.toX(lm.x), y = v.toY(lm.z);
      if (Math.abs(x) > v.w * 0.5 + 40 || Math.abs(y) > v.h * 0.5 + 40) continue;
      drawPlace(ctx, x, y, 4.4, !known || known.includes(lm.name));
      const half = ctx.measureText(lm.short).width / 2 + 3;
      if (v.s < 0.08 || names.some(([a, b, c]) => Math.abs(a - x) < c + half && Math.abs(b - y) < 17)) continue;
      names.push([x, y, half]);
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = MAP.halo;
      ctx.strokeText(lm.short, x, y + 9);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(lm.short, x, y + 9);
    }
  }
}

export { MplsMapSystem };
