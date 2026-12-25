// [Mpls] The garage: every vehicle the player can drive, and the numbers it drives by (vehicle-drive.js). Plain data.
//
// top: mph; accel: seconds to 60 mph (heavy ones never see 60 and are timed to what they reach); grip: sideways, in g
// (more than the real ones have: these are streets to have fun in); mass: kg; drive: fwd, rwd or awd; colors: CSS
// colours, with their names in colorNames; unlock: what it takes to earn it (points), if it is not there from the start.
// The rest tunes the feel: brake (g), gears, cg (height of its weight, m), tail (how readily the back steps out),
// ride (spring rate, bounces a second), lock (steering, rad), sound (audio-sources.js), chase: camera distance and height.
const VEHICLES = [
  {
    id: 'crossover', name: 'Nokomis', class: 'Compact crossover', blurb: 'All-wheel drive, heated seats, room for the dog. Half of Minneapolis drives one.',
    top: 122, accel: 6.6, grip: 1.35, mass: 1680, drive: 'awd', gears: 8, cg: 0.62, ride: 1.7, sound: 'suv', chase: [6.7, 2.15],
    colors: ['#8d1c24', '#e9ecee', '#22262b', '#7e868d', '#1f4468', '#3d5146'], colorNames: ['Lakeshore red', 'Snow', 'Asphalt', 'Silver', 'Superior blue', 'Spruce']
  },
  {
    id: 'pickup', name: 'Iron Ranger', class: 'Full-size pickup', blurb: 'Tall, heavy and unbothered by kerbs. Bring it to the cabin.',
    top: 108, accel: 6.9, grip: 1.15, mass: 2450, drive: 'awd', gears: 8, cg: 0.78, ride: 1.55, tail: 1.1, lock: 0.6, sound: 'suv', chase: [7.7, 2.6],
    colors: ['#24405f', '#e8eaec', '#17191c', '#7a1a1e', '#6f7479', '#5d5442'], colorNames: ['Mesabi blue', 'Snow', 'Black ice', 'Taconite red', 'Granite', 'Prairie']
  },
  {
    id: 'ev', name: 'Current', class: 'Electric saloon', blurb: 'One gear, no noise, all of it at once.',
    top: 142, accel: 3.6, grip: 1.45, mass: 1990, drive: 'awd', gears: 1, cg: 0.45, ride: 1.9, boost: 0.35, sound: 'sedan', chase: [6.7, 1.95],
    colors: ['#e9ecee', '#1b1f24', '#5a6169', '#1d4f8f', '#a3161c'], colorNames: ['Snow', 'Black ice', 'Granite', 'Harriet blue', 'Maple red']
  },
  {
    id: 'coupe', name: 'Northern Light', class: 'Sports coupe', blurb: 'Wide hips, a short wheelbase and a wing. Rear-wheel drive and happy to prove it.',
    top: 168, accel: 3.9, grip: 1.75, mass: 1460, drive: 'rwd', gears: 7, cg: 0.45, ride: 2.15, tail: 1.05, lock: 0.64, sound: 'sedan', chase: [6.3, 1.8], unlock: 1500,
    colors: ['#f0b400', '#c2151b', '#e9ecee', '#16181b', '#1266b8', '#2f8f4e'], colorNames: ['Goldenrod', 'Cardinal', 'Snow', 'Black ice', 'Aurora blue', 'Aurora green']
  },
  {
    id: 'muscle', name: 'Hiawatha', class: 'Classic muscle', blurb: 'A long bonnet, a big V8 and drum-brake manners. The back goes where it likes.',
    top: 141, accel: 4.9, grip: 1.25, mass: 1720, drive: 'rwd', gears: 4, cg: 0.55, ride: 1.5, tail: 1.15, brake: 0.95, lock: 0.64, sound: 'suv', chase: [6.9, 1.95], unlock: 1000,
    colors: ['#1d4f9c', '#a3131a', '#15171a', '#d06a12', '#2b5a3a', '#54306e'], colorNames: ['Mississippi blue', 'Cherry', 'Black', 'Burnt orange', 'Loring green', 'Paisley purple']
  },
  {
    id: 'taxi', name: 'Loon Cab', class: 'Taxi', blurb: 'Hybrid saloon in the city\'s own sky blue and white. Light on the roof, meter running.',
    top: 116, accel: 7.8, grip: 1.3, mass: 1610, drive: 'fwd', gears: 6, cg: 0.52, sound: 'sedan', chase: [6.8, 2.05],
    colors: ['#2f8fd0'], colorNames: ['Sky-water blue']
  },
  {
    id: 'bus', name: 'Route 6', class: 'City bus', blurb: 'Twelve metres, forty seats, and everybody has somewhere to be.',
    top: 68, accel: 19, grip: 0.9, mass: 12800, drive: 'rwd', gears: 6, cg: 1.0, ride: 1.35, brake: 0.75, lock: 0.86, tail: 0.6, boost: 0.6, rollStiff: 4, sound: 'bus', chase: [14.5, 4.6], unlock: 800,
    colors: ['#ffffff'], colorNames: ['City livery']
  },
  {
    id: 'plow', name: 'Old Salty', class: 'Snowplough', blurb: 'Fifteen tonnes, a load of salt and a three-metre blade. The street is yours.',
    top: 72, accel: 15, grip: 1.0, mass: 14500, drive: 'awd', gears: 6, cg: 1.05, ride: 1.4, brake: 0.8, lock: 0.74, tail: 0.6, boost: 0.6, rollStiff: 4, sound: 'bus', chase: [11.5, 4.0], unlock: 2000,
    colors: ['#f06a10', '#e8b010'], colorNames: ['Public Works orange', 'Highway yellow']
  },
  {
    id: 'ambulance', name: 'Hennepin Medic', class: 'Ambulance', blurb: 'Tall, quick for its size, and everyone can see you coming.',
    top: 102, accel: 9.2, grip: 1.1, mass: 4600, drive: 'rwd', gears: 6, cg: 0.95, ride: 1.6, brake: 0.95, lock: 0.7, tail: 0.75, rollStiff: 3.4, sound: 'suv', chase: [8.8, 3.1], unlock: 1200,
    colors: ['#f4f6f8'], colorNames: ['White']
  }
];

export { VEHICLES };
