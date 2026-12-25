// Builds Minneapolis's tiles off the main thread (mpls-geo.js), so driving never waits on the city: the page asks
// for a tile, this fetches its data and map image, builds its big buildings, collision and surface map, and sends
// them back as transferable typed arrays; then, piece by piece as the camera comes near, the houses, streets, lamps
// and trees. The page (mpls-city.js) only wraps the arrays in geometries.
import { roadOf, setStreets } from './mpls-streets.js';
import { groundH, setGround, setHeroes, setPalette, buildTile, buildDetail, groundGrid, waterArrays, cityXZ, ROAD_KINDS, fitTrees, fitLamps, fitStreetside, bridgeList, bridgeMeshes, setDecks, packMeshes } from './mpls-geo.js';
import { buildSidewalks } from './mpls-blocks.js';
import { setCityFronts, shopsFromHouses } from './mpls-buildings.js';
import { drawSigns, loadSignFonts } from './mpls-shops.js';

const tiles = new Map();       // key -> { raw: piece -> detail records, atlas }
let base = '';
let bridges = [];               // [Mpls] the decks and the streets' sidewalks, for putting the trees on the grass (fitTrees)
let sidewalks = null;
let stadiumXZ = [0, 0];
const isStadium = (b, x, z) => b[2] >= 700 && Math.hypot(x - stadiumXZ[0], z - stadiumXZ[1]) < 150;

const buffersOf = (obj, out = []) => {
  if (!obj) return out;
  if (ArrayBuffer.isView(obj)) { out.push(obj.buffer); return out; }
  if (obj instanceof ImageBitmap) { out.push(obj); return out; }
  if (typeof obj === 'object') for (const v of Object.values(obj)) buffersOf(v, out);
  return [...new Set(out)];
};

// Street signs: green blades with the two street names. One canvas of every name in a tile, a row each.
const SIGN_ABBR = [[/\bAvenue\b/g, 'Av'], [/\bStreet\b/g, 'St'], [/\bBoulevard\b/g, 'Blvd'], [/\bParkway\b/g, 'Pkwy'],
  [/\bDrive\b/g, 'Dr'], [/\bRoad\b/g, 'Rd'], [/\bLane\b/g, 'Ln'], [/\bPlace\b/g, 'Pl'], [/\bTerrace\b/g, 'Ter'],
  [/\bCircle\b/g, 'Cir'], [/\bSoutheast\b/g, 'SE'], [/\bNortheast\b/g, 'NE'], [/\bSouthwest\b/g, 'SW'],
  [/\bNorthwest\b/g, 'NW'], [/\bSouth\b/g, 'S'], [/\bNorth\b/g, 'N'], [/\bEast\b/g, 'E'], [/\bWest\b/g, 'W']];
const signText = (name) => SIGN_ABBR.reduce((s, [re, ab]) => s.replace(re, ab), name);
const SIGN_ROW = 64;
function signAtlas(names) {
  const c = new OffscreenCanvas(1024, Math.max(1, names.length) * SIGN_ROW), g = c.getContext('2d');
  g.font = '600 46px "Overpass", "Arial Narrow", Arial, sans-serif';
  g.textBaseline = 'middle';
  const lens = names.map((name, i) => {
    const text = signText(name);
    const w = Math.min(1000, g.measureText(text).width + 48);
    g.fillStyle = '#1d6b3c';
    g.fillRect(0, i * SIGN_ROW, 1024, SIGN_ROW);
    g.strokeStyle = '#f4f4ef';
    g.lineWidth = 4;
    g.strokeRect(4, i * SIGN_ROW + 4, w - 8, SIGN_ROW - 8);
    g.fillStyle = '#f4f4ef';
    g.fillText(text, 24, i * SIGN_ROW + SIGN_ROW / 2 + 2, 950);
    return w;
  });
  return { image: c.transferToImageBitmap(), lens, rows: names.length };
}

// Each tile's map is read back once into a grid, about 2 m a cell: 0 grass, 1 pavement, 2 deep water. [Mpls] And
// which cells are any water at all (wet: the shallows too, which read as pavement above), for the trees.
const SURF_N = 512;
function readSurface(bitmap, wet) {
  const c = new OffscreenCanvas(SURF_N, SURF_N), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(bitmap, 0, 0, SURF_N, SURF_N);
  const d = g.getImageData(0, 0, SURF_N, SURF_N).data;
  const surface = new Uint8Array(SURF_N * SURF_N);
  for (let i = 0; i < SURF_N * SURF_N; i++) {
    const r = d[i * 4], gg = d[i * 4 + 1], b = d[i * 4 + 2];
    wet[i] = b > r + 40 && b > gg + 10 ? 1 : 0;
    if (b - r > 112 && b > gg + 30) surface[i] = 2;
    else if (gg > r + 18 && gg > b + 24) surface[i] = 0;
    else surface[i] = 1;
  }
  return surface;
}

// What the maps lay over their own ground (mpls-map.js draws the land, the water and the streets): footprints and paths,
// MAP_PX pixels across the tile, clear between, drawn once here rather than on every redraw.
const MAP_PX = 768;
const MAPC = { buildings: '#20394a', path: '#2b5145' };
function mapImage(map, x0, z0, tile) {
  const c = new OffscreenCanvas(MAP_PX, MAP_PX), g = c.getContext('2d');
  const k = MAP_PX / tile;
  g.setTransform(k, 0, 0, k, -x0 * k, -z0 * k);
  const S = map.shapes;
  g.beginPath();
  for (let i = 0; i < S.length;) {
    const n = S[i++];
    for (let e = 0; e < n; e++, i += 2) (e ? g.lineTo : g.moveTo).call(g, S[i], S[i + 1]);
    g.closePath();
  }
  g.fillStyle = MAPC.buildings;
  g.fill();
  g.lineCap = g.lineJoin = 'round';
  const R = map.roads;
  g.strokeStyle = MAPC.path;
  for (let i = 0; i < R.length;) {
    const kind = ROAD_KINDS[R[i]], n = R[i + 2];
    i += 3;
    if (kind !== 'path') { i += n * 2; continue; }
    g.beginPath();
    for (let e = 0; e < n; e++, i += 2) (e ? g.lineTo : g.moveTo).call(g, R[i], R[i + 1]);
    g.lineWidth = Math.max(1.5, 2.4 / k);
    g.stroke();
  }
  return c.transferToImageBitmap();
}

/** Specks of land wholly in the water, under some 900 m2 (labels, bridges and their shadows on the map), are water; islands stay. */
function fillWater(surface) {
  const N = SURF_N, seen = new Uint8Array(N * N), MOST = 240;
  for (let s = 0; s < N * N; s++) {
    if (seen[s] || surface[s] === 2) continue;
    const list = [s];
    let shut = true;
    seen[s] = 1;
    for (let k = 0; k < list.length; k++) {
      const c = list[k], i = c % N, j = (c / N) | 0;
      if (!i || !j || i === N - 1 || j === N - 1) shut = false;
      for (const d of [i ? c - 1 : -1, i < N - 1 ? c + 1 : -1, j ? c - N : -1, j < N - 1 ? c + N : -1]) if (d >= 0 && !seen[d] && surface[d] !== 2) { seen[d] = 1; list.push(d); }
    }
    if (shut && list.length <= MOST && !list.some((c) => surface[c] === 0)) for (const c of list) surface[c] = 2;
  }
}

async function loadTile({ key, x0, z0, tile, small }) {
  const url = base + 't/' + key;
  const [data, blob] = await Promise.all([
    fetch(url + '.json').then((r) => { if (!r.ok) throw new Error('tile ' + key + ': ' + r.status); return r.json(); }),
    fetch(url + (small ? '-s.jpg' : '.jpg')).then((r) => { if (!r.ok) throw new Error('image ' + key + ': ' + r.status); return r.blob(); }),
  ]);
  const image = await createImageBitmap(blob);
  const wet = new Uint8Array(SURF_N * SURF_N);
  const surface = readSurface(image, wet);
  const cell = (v, o) => Math.min(SURF_N - 1, Math.max(0, Math.floor((v - o) / tile * SURF_N)));
  const at = (x, z) => cell(z, z0) * SURF_N + cell(x, x0);
  fitTrees(data, x0, z0, tile, { wetAt: (x, z) => wet[at(x, z)] === 1, grassAt: (x, z) => surface[at(x, z)] === 0, sidewalkAt: await sidewalks, bridges });
  fitStreetside(data);
  // The map has the bridges painted on the river: under a deck, with water at the same level either side, it's water
  const was = surface.slice(), px = tile / SURF_N;
  for (const br of bridges) {
    const x2 = br.ax + br.ux * br.L, z2 = br.az + br.uz * br.L, r = br.w / 2 + 3;
    if (Math.max(br.ax, x2) < x0 - r || Math.min(br.ax, x2) > x0 + tile + r || Math.max(br.az, z2) < z0 - r || Math.min(br.az, z2) > z0 + tile + r) continue;
    const inside = (x, z) => x >= x0 && x < x0 + tile && z >= z0 && z < z0 + tile;
    const shore = (x, z, sg, h) => {
      for (const o of [3, 8, 16, 28, 44]) {
        const qx = x - br.uz * (r + o) * sg, qz = z + br.ux * (r + o) * sg;
        if (inside(qx, qz) && was[at(qx, qz)] === 2) return Math.abs(groundH(qx, qz) - h) < 0.6;
      }
      return false;
    };
    for (let t = 0; t <= br.L; t += px * 0.7) {
      const cx = br.ax + br.ux * t, cz = br.az + br.uz * t;
      for (let o = -r; o <= r; o += px * 0.7) {
        const x = cx - br.uz * o, z = cz + br.ux * o;
        if (!inside(x, z) || surface[at(x, z)] === 2) continue;
        const h = groundH(x, z), a = shore(cx, cz, 1, h), b = shore(cx, cz, -1, h);
        if (a && b) surface[at(x, z)] = 2;
      }
    }
  }
  // A street on the ground is never under water, whatever the map's blue says (creeks in culverts, causeways)
  for (let j = 0, k = 0; j < SURF_N; j++) for (let i = 0; i < SURF_N; i++, k++) {
    if (surface[k] === 2 && roadOf(x0 + (i + 0.5) * tile / SURF_N, z0 + (j + 0.5) * tile / SURF_N, 2, -1, false)) surface[k] = 1;
  }
  fillWater(surface);
  // no street lamp stands in the river (they were on its bridges)
  if (data.lp) data.lp = data.lp.filter((_, i) => { const k = i - i % 4; return surface[at(data.lp[k] / 10, data.lp[k + 1] / 10)] !== 2; });
  shopsFromHouses(data);
  const built = buildTile(x0, z0, tile, data, isStadium, await sidewalks);
  const atlas = data.sn.length ? signAtlas(data.sn) : null;
  tiles.set(key, { raw: built.raw, atlas, small });
  return {
    type: 'tile', key, image, surface, ground: groundGrid(x0, z0, tile), water: waterArrays(surface, SURF_N, x0, z0, tile), pieces: built.pieces, solids: built.solids, stadium: built.stadium,
    corners: built.corners, streetNames: built.streetNames, mapImage: mapImage(built.map, x0, z0, tile),
    signs: atlas && { image: atlas.image, rows: atlas.rows },
    parked: Float32Array.from((data.hx || []).flatMap((h) => (h.pk || []).flat())),   // mpls-parked.js
  };
}

self.onmessage = async ({ data: msg }) => {
  try {
    if (msg.type === 'init') {
      base = msg.base;
      setGround(msg.ground);
      setPalette(msg.palette);
      setHeroes(msg.heroY);
      bridges = bridgeList(msg.bridges || []);
      setDecks(bridges);
      {
        // [Mpls] The decks as they're drawn, for the page to wrap (the tiles' first fetches are still on their way)
        const cells = packMeshes(bridgeMeshes(bridges));
        self.postMessage({ type: 'bridges', cells }, buffersOf(cells));
      }
      // [Mpls] the street graph: the sidewalks, and which way the buildings face, with the shops on them (mpls-shops.js)
      const roads = fetch(new URL('../data/roads.json', base)).then((r) => r.json()), shops = fetch(new URL('../data/shops.json', base)).then((r) => r.json()).catch(() => null);
      loadSignFonts(new URL('../tex/', base).href);
      sidewalks = roads.then(async (graph) => { setStreets(graph); setCityFronts(graph, await shops); return buildSidewalks(graph); })
        .catch(() => Object.assign(() => null, { walkOf: () => null }));
      stadiumXZ = cityXZ(44.97372, -93.25748);
      return;
    }
    if (msg.type === 'tile') {
      const out = await loadTile(msg);
      for (const p of out.pieces) { packMeshes(p.city); packMeshes(p.base); }
      packMeshes(out.water);
      self.postMessage(out, buffersOf(out));
      return;
    }
    if (msg.type === 'detail') {
      await sidewalks;                             // (the streets' corners)
      const t = tiles.get(msg.key), T = t?.raw.get(msg.piece);
      const out = { type: 'detail', key: msg.key, piece: msg.piece, detail: T ? buildDetail(T, t.atlas, t.small ? 44 : 84, await sidewalks, t.small) : null };
      if (out.detail) fitLamps(out.detail, T, await sidewalks);   // [Mpls] none standing in a street
      const sg = out.detail?.shopSigns;
      if (sg) { await loadSignFonts(); sg.image = drawSigns(sg.atlas); delete sg.atlas; }
      packMeshes(out.detail);
      self.postMessage(out, buffersOf(out));
      return;
    }
    if (msg.type === 'drop') tiles.delete(msg.key);
  } catch (err) {
    self.postMessage({ type: 'error', key: msg.key, piece: msg.piece, message: String(err && err.stack || err) });
  }
};
