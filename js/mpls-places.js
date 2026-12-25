// The places to find in Minneapolis (city-config.js NYC_LANDMARKS). Each has an amber marker floating over the street
// by it until you've been; getting there tells you one true thing about the place, pays a little, and is remembered on
// this device. Only the ones near you are drawn, and the ones you've found not at all (the map still has them).
import * as THREE from 'three/webgpu';
import { NYC_LANDMARKS } from './city-config.js';

// One sentence or two for each: only what's well established
const FACTS = {
  'IDS Center': "The tallest building in Minnesota, by Philip Johnson and John Burgee. Mary Tyler Moore's hat went up just outside.",
  'Foshay Tower': 'Opened in 1929 and shaped after the Washington Monument. It was the tallest building in town for more than 40 years.',
  'US Bank Stadium': 'Home of the Vikings since 2016. The Super Bowl was played here in February 2018.',
  'Target Center': 'The Timberwolves have played here since 1990, and the Lynx since 1999.',
  'Target Field': 'The Twins moved here in 2010, back outdoors after 28 seasons under the Metrodome.',
  'Guthrie Theater': "Jean Nouvel's blue theater opened in 2006. Its Endless Bridge juts out toward the river and stops in mid-air.",
  'Mill City Museum': 'Built into the ruins of the Washburn A Mill, once the largest flour mill in the world.',
  'Stone Arch Bridge': 'James J. Hill had it built for his railroad in 1883. Since 1994 it has carried people on foot and on bikes.',
  'Gold Medal Park': 'A path spirals up the grassy mound to a view over the river.',
  'Saint Anthony Main': 'This bank of the river was its own town, St. Anthony, until it joined Minneapolis in 1872.',
  'Nicollet Island': 'The first permanent bridge over the Mississippi River landed here in 1855.',
  'Convention Center': 'The skyways reach this far, so you can walk here from downtown in January without a coat.',
  'Loring Park': "Named for Charles Loring, the first president of the city's park board.",
  'Basilica of Saint Mary': 'The first basilica in the United States. It was given the title in 1926.',
  'Sculpture Garden': '"Spoonbridge and Cherry", by Claes Oldenburg and Coosje van Bruggen, has been here since 1988.',
  'Cedar-Riverside': "Ralph Rapson designed Riverside Plaza, the towers with the colored panels. They've stood here since 1973.",
  'University of Minnesota': 'Founded in 1851, seven years before Minnesota was a state.',
  'Huntington Bank Stadium': 'It opened in 2009 and brought Gopher football back to campus.',
  'Minneapolis Institute of Art': 'General admission is free, and has been for decades.',
  'Midtown Global Market': "The market fills the ground floor of the old Sears building, which opened on Lake Street in 1928.",
  'Powderhorn Park': 'The lake was thought to look like a powder horn, which is where the name came from.',
  'Lake of the Isles': 'It was a marsh until the park board dredged it into a lake. Two islands are left.',
  'Uptown': 'Prince wrote a song about this neighborhood. "Uptown" came out in 1980.',
  'Bde Maka Ska': 'The largest lake in Minneapolis. The state restored its Dakota name in 2018.',
  'Lakewood Cemetery': 'The chapel, finished in 1910, is lined inside with mosaic tile.',
  'Lake Harriet Bandshell': 'There have been concerts by this lake since the 1880s. This bandshell went up in 1986.',
  'Lyndale Park Rose Garden': 'Planted in 1908. It is the second-oldest public rose garden in the country.',
  'Minnehaha Falls': 'The creek drops 53 feet here. Longfellow made it famous in "The Song of Hiawatha" without ever having seen it.',
  'First Avenue': 'It was a Greyhound bus depot before it was a music club. Prince filmed much of "Purple Rain" here.',
  'City Hall': 'The Father of Waters, a marble giant, sits in the rotunda. People rub his toe for luck.',
  'Weisman Art Museum': 'Frank Gehry designed it, and it opened in 1993, four years before his Guggenheim in Bilbao.',
  'American Swedish Institute': 'Swan Turnblad, who published a Swedish newspaper, gave his family mansion to start the institute in 1929.',
  "Witch's Hat Tower": 'A water tower from 1913. For a long time it was opened to visitors just one day a year.',
  "Matt's Bar": "One of two bars that say they invented the burger with the cheese inside. Matt's spells it Jucy, with no i.",
  'Milwaukee Avenue': 'Small brick houses from the 1880s, built for workers. Neighbors saved them from demolition in the 1970s.',
  'Boom Island Park': 'Named for the log booms that sorted timber here for the sawmills downstream.',
  'Theodore Wirth Park': 'The largest park in the city, named for the superintendent who shaped the whole park system.'
};
export const factOf = (name) => FACTS[name] || '';

function labelTexture(text) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 96;
  const g = c.getContext('2d');
  g.font = '700 40px Overpass, Inter, "Segoe UI", sans-serif';
  const w = Math.min(508, g.measureText(text).width + 52);
  g.fillStyle = 'rgba(6, 20, 30, 0.86)';
  g.beginPath();
  g.roundRect(256 - w / 2, 12, w, 72, 14);
  g.fill();
  g.strokeStyle = 'rgba(255, 190, 85, 0.9)';
  g.lineWidth = 3;
  g.beginPath();
  g.roundRect(256 - w / 2 + 6, 18, w - 12, 60, 9);
  g.stroke();
  g.fillStyle = '#fff7e6';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 256, 51, 450);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** surfaceY(x, z, y): the street's height. Returns { update(position, dt), found, total, list, settle(nav), onFound }. */
export function createPlaces(scene, { surfaceY, found }) {
  const group = new THREE.Group();
  group.name = 'MplsPlaces';
  scene.add(group);
  const pinGeo = new THREE.OctahedronGeometry(0.85, 0).scale(1, 1.45, 1);
  const pinMat = new THREE.MeshStandardNodeMaterial({ color: '#ffb23e', emissive: '#d8740e', emissiveIntensity: 0.9, roughness: 0.3, metalness: 0.1 });
  const known = new Set(found);
  const list = NYC_LANDMARKS.map((lm, i) => {
    const pin = new THREE.Mesh(pinGeo, pinMat);
    pin.visible = i === 0; // one, so its shader is ready with the first frame's
    if (i === 0) pin.position.set(0, -500, 0);
    group.add(pin);
    return { lm, id: lm.id, name: lm.name, x: lm.x, z: lm.z, y: 0, pin, label: null, fact: factOf(lm.name), d: Infinity };
  });
  const api = {
    total: list.length, list, known, onFound: null, settled: false,
    get found() { return known.size; },
    /** Stand each marker over the street nearest its place, once the street graph is there to ask */
    settle(nav) {
      for (const P of list) {
        const at = nav.stopNear(P.lm.x, P.lm.z, P.lm.r + 260);
        if (at) { P.x = at.x; P.z = at.z; }
      }
      api.settled = true;
    },
    update(p, dt) {
      if (!api.settled) return;
      const t = performance.now() * 0.001;
      for (const P of list) {
        const d = P.d = Math.hypot(P.x - p.x, P.z - p.z);
        const here = !known.has(P.name) && d < 420;
        P.pin.visible = here;
        if (P.label) P.label.visible = here && d < 160;
        if (!here) continue;
        const y = surfaceY(P.x, P.z, Infinity) + 3.1 + Math.sin(t * 1.6 + P.x) * 0.18;
        P.pin.position.set(P.x, y, P.z);
        P.pin.rotation.y += dt * 1.4;
        if (d < 160) {
          if (!P.label) {
            P.label = new THREE.Sprite(new THREE.SpriteNodeMaterial({ map: labelTexture(P.name), transparent: true, depthTest: false }));
            P.label.renderOrder = 6;
            group.add(P.label);
          }
          const s = Math.max(5, d * 0.09);
          P.label.scale.set(s, s * 96 / 512, 1);
          P.label.position.set(P.x, y + 2 + s * 0.06, P.z);
        }
        // At the marker, or anywhere on the place itself
        if (d < 14 || Math.hypot(P.lm.x - p.x, P.lm.z - p.z) < Math.min(P.lm.r, 90)) {
          known.add(P.name);
          P.pin.visible = false;
          if (P.label) P.label.visible = false;
          api.onFound?.(P, known.size, list.length);
        }
      }
    }
  };
  return api;
}
