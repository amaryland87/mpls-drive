# Mpls Drive

Minneapolis on [Slop New York](https://github.com/mrdoob/slop-newyork)'s engine (Mr.doob, MIT: see LICENSE). It
began as a copy of commit `be65d0a`, and the main loop, the renderer, the traffic's rules and the sound are still Slop New
York's; the city, the vehicles, the game and the menus are not. Changes to those files are marked `[Mpls]`. three.js is pinned to
one commit of its dev branch (index.html, js/mpls-shapeutils.js).

Play it at [sometimesfunctional.com/mpls-drive](https://sometimesfunctional.com/mpls-drive/): the portfolio's build
takes this repo's `main` (everything but `tools/`). To run it here, serve the repo's root, e.g. `python3 -m http.server`,
and open http://localhost:8000/.

Minneapolis comes from the baked city in `city/` and `tex/` (tools/bake_tiles.py, make_textures.py; the
OpenStreetMap extract comes from Geofabrik, or OpenStreetMap France's US Midwest one where Geofabrik can't be reached):

- `js/mpls-geo.js`: Mpls Drive's city builder (buildings, houses, streets, lamps, bridges, collision), with no three.js
  objects, so it runs in `js/mpls-worker.js`. Tiles are built off the main thread; the page only wraps the arrays.
- The ground (`city/ground.bin`) is the USGS 3DEP elevation model at 1 m, taken down to a 5 m grid with every street graded
  into it, level from curb to curb: run `tools/grade_ground.py` after `tools/bake_tiles.py`. Far off it's drawn at half that.
- `js/mpls-streets.js`: the streets as they're drawn: roadways with crowns, curbs, rounded corners, boulevards, sidewalks
  and markings, from the tiles' own street lines. `city.walkY` is the height of what you'd stand on.
- `js/mpls-weather.js` is summer, fall and winter, and clear, cloudy and wet; `js/mpls-snow.js` lays the snow on every
  material (`snowed`) and turns or bares the trees, by shared uniforms, so nothing is built twice.
- `js/mpls-houses.js`: the houses and garages, each a bungalow, foursquare, Tudor, Cape, rambler, Queen Anne, duplex or
  modern infill by what its record (footprint, eaves, ridge, roof, walls) most looks like; `js/mpls-house-mat.js`: their
  one material, and their fine parts left out far off. Textures: `tex/house*.jpg` (tools/make_house_textures.py).
- `js/mpls-city.js`: streams the 1 km tiles round the camera, and answers the engine's questions: ground and bridge
  height (`js/ground.js`), box colliders near a point, whole buildings for the sound.
- `js/city-config.js`, `js/landmarks.js`, `js/nyc-geodata.js`: the names the engine imports from Manhattan's geography,
  with Minneapolis behind them.
- `js/mpls-traffic.js`: Slop New York's traffic on `data/roads.json`, the street graph baked by
  `tools/bake_roads.mjs`.
- `js/mpls-map.js`: the radar and the full map: water, parks and land read from the overview, the street graph and its
  names over them, the route and the jobs.

The vehicles:

- `js/vehicle-list.js` is the garage: nine vehicles and the numbers they drive by. `js/vehicle-drive.js` is the physics, with
  no three.js in it: `node tools/test_vehicle.mjs` times each one to 60, brakes, corners, slides and climbs a curb.
- `js/vehicle-designs.js` and `vehicle-heavies.js` draw their shapes in code on `vehicle-body.js`, `vehicle-build.js` and
  `vehicle-mesh.js`; `js/mpls-vehicles.js` gives them paint, glass, plates and lamps, and `vehicle-fleet.js` is the traffic
  made from the same designs.
- `js/mpls-debris.js`: signs, bins, hydrants and mailboxes that a car hits are cut out of the city's meshes and fly off.
  Street lamps, signals and grown trees stop it.

The game:

- `js/mpls-game.js` is the rules and the state: rides, delivery runs, street circuits, driving skills, money, levels and
  cars. It draws nothing, so `node tools/test_game.mjs` plays one of every kind of job on the real streets, and every
  circuit. Who wants to go where, the circuits, their medal times and the levels are in `js/mpls-missions.js`.
- `js/mpls-nav.js` finds the way on `data/roads.json` (A*, one-way aware) with turn-by-turn steps. The street names come
  from `data/street-names.json`, which goes by the links' order: run `node tools/bake_names.mjs` after every
  `tools/bake_roads.mjs`, or the routes go nameless.
- `js/mpls-ui.js` is the title, the menus, the phone, the garage, photo mode and the HUD (`css/style.css` for what
  index.html holds, `css/menus.css` for the rest). It and the game load after the first frame.
- `js/mpls-markers.js` puts the rings, gates and the route's line on the street; `js/mpls-places.js` has the landmarks
  and a sentence on each.
- The season and the sky (`js/mpls-weather.js`) are chosen in Settings, the menu and photo mode, and saved. Rain, ice and
  snow leave less grip, pay more and allow longer (`conditions` in `js/mpls-game.js`).
- `js/mpls-quality.js`: the quality levels, and the automatic one that follows the frame rate. `js/mpls-save.js`: the
  settings and the saved game, in this browser's localStorage.

Also Minneapolis's own: `js/mpls-blocks.js` (city blocks from the street graph, for the pedestrians),
`js/mpls-signals.js` (signal heads at the signalled corners), `js/mpls-places.js` (the places to find), and water on
the river and lakes. Traffic is 60% of NYC's downtown and a quarter of it elsewhere, and the pedestrians all of NYC's
downtown and half elsewhere (`js/mpls-traffic.js`). They walk the sidewalks drawn along the streets
(`buildSidewalks` in `js/mpls-blocks.js`), stopping short of the cross streets. The car is sharper into the turns than
NYC's cab, and Space (A on a pad, Drift on a touch screen) is a handbrake that throws it into a drift.

Traffic keeps to the streets: a centreline street's lanes run in straight pieces no more than 0.6 m off its curve
(`js/road-network.js`, CURVE_TOL), and divided roads mapped as two roadways keep each way's lanes on its own. The trees
stand on the grass: `fitTrees` (`js/mpls-geo.js`) takes them off water and out from under bridge decks, and off the
sidewalks onto the boulevard or the lawn behind (or a tree pit at the curb on a main street with no grass).

Hero buildings (`tools/heroes/`) are real buildings modelled in detail: 3800 Beard Ave S, 2905 and 2915
Dean Parkway, and next door the Calhoun Beach Club and its apartment towers (`tools/hero_massing.py`, for
big stepped buildings, from the LiDAR and the aerial photo) with the Club's grounds (with 2905's garage and lot, front walks out to the parkway's sidewalk, house numbers, dressed windows,
fire escapes and the rest round the back). Downtown's towers are modelled whole from the survey by `tools/hero_tower.py`:
the Foshay Tower's tapering obelisk and pyramid cap with its name under it, Wells Fargo Center's setbacks and crown, and
the IDS Center (the tower's notched corners, the Crystal Court's stepped roof, the Marquette Hotel and the low wings),
Capella Tower with its open steel ring on the drum, City Hall's clock tower with its four clocks, the Basilica's dome and
lantern, Rand Tower, and the Gold Medal Flour elevator under its sign. The Stone Arch Bridge's arches, piers and the steel
truss span over the lock are traced from the survey under the deck (`tools/heroes/model_stone_arch.py`). Cars a hero lists (`pk`) stand parked there, drawn by `js/mpls-parked.js`
with the traffic's own car models, lamps dark, and solid. `tools/place_heroes.py` puts one into the baked tiles without a full re-bake.

Dressed from the city's own records (`tools/fetch_city.py`, `bake_transit.py`):

- Houses have the walls the City of Minneapolis assessor lists for their parcel (clapboard, stucco, brick or cedar
  shakes, new texture layers in `tex/`), its roof type (gable or hip), its storeys, and front porches and chimneys as
  often as houses of its year have them. Every roof, houses' and garages' shingles and the big buildings' flat roofs
  alike, takes its colour from Hennepin County's 2022 aerial photo.
- Street lights stand where the city's 18,000-odd lights are, each as its fixture: cobra heads, the residential lanterns,
  acorns, downtown's teardrops, shoeboxes, the Loring Greenway's globes, thinned to one in 22 m. Streets with none of the
  city's lights near (Xcel Energy owns those, and they aren't in its data) keep cobra heads every 70 m (100 m off the main
  streets). None stands in a street: `fitLamps` (`js/mpls-geo.js`) moves one that would past the curb.
- Traffic signals are at the corners OpenStreetMap has them (`data/roads.json` signals).
- Shops (`js/mpls-shops.js`, `data/shops.json`): OpenStreetMap's named shops, cafes and offices, each on the wall it
  faces the street from (`tools/bake_shops.mjs`) under a sign with its name, with its kind of window, awning and room
  behind the glass; the street floors between them have shopfronts without names. The lettering's typefaces are in
  `tex/fonts/` (Google Fonts, SIL Open Font License).
- The bigger buildings (`js/mpls-buildings.js`): brick commercial blocks, walk-ups with sunrooms, North Loop warehouses,
  five-over-ones, precast slabs and glass towers, told apart by height, footprint, age of the district and the survey's
  wall, in the texture layers `tools/make_shop_textures.py` draws (`tex/shop*`, from ambientCG's CC0 brick, stone and
  concrete). Downtown's skyways are OpenStreetMap's, glazed and trussed over the streets. A building that stands over a
  roadway has a portal there, where its collision is open too (`outOfStreets`).
- Street furniture (`js/mpls-furniture.js`): the city's hydrants and Nice Ride docks, a sign at every Metro Transit
  bus stop and a shelter where OpenStreetMap has one, the light rail's platform canopies, and OpenStreetMap's benches,
  litter bins, mailboxes, wooden utility poles and bike racks.
- Streets are asphalt, concrete or brick as the city's pavement map has them (`createPavedStreetMaterial`), with bike
  lanes painted where its bikeway map has them: a lane line, a buffered lane's two, posts along a protected lane, red
  bus lanes.
- The Blue and Green Line trains run to Metro Transit's timetable (`js/mpls-transit.js`, `data/transit.json`) under
  their overhead wire, at the hour the sky shows; the buses keep to Metro Transit's routes and show them on their signs.

Not yet: pedestrians crossing at the crosswalks (NYC's crossings follow Manhattan's grid). The trains don't stop the car.

Bridge decks are put back together from index.json's pieces (`bridgeList`, `js/mpls-geo.js`): each deck's line and
heights smoothed, decks that run on from one another joined into one, a ramp that ends on another deck brought to its
height there, and decks that overlap at one height (a divided road's two roadways, a ramp leaving a viaduct, the
footway beside a road) brought level. They're drawn (`bridgeMeshes`, built in the worker) as the street that leads onto
them: asphalt, sidewalks behind curbs and the street's lines in the streets' own materials, a parapet only along an
outside edge, piers under a cap beam. Where decks overlap the widest is drawn whole and the others only where they
stick out from under it; a deck lying on a hillside follows the ground. A deck end that was eased down into a dip in
the surveyed ground comes back up to the path just past it, and one that still stops short of the path that leads
onto it (the ground a metre or two down at the very end, at the top of a bank) gets an approach slab on to where the
ground comes up to it. A bridge modelled whole (the Stone Arch Bridge) has its deck level on the model's and only its
surface drawn: the model has the walls, railings and piers. Fences and walls
mapped along what a bridge crosses (the Midtown Greenway's trench) aren't drawn across its roadway, nor solid there.
Nothing is solid where it isn't drawn: a street light is solid where `fitLamps` put it, and not at all if it was
thinned out.

Trees dissolve from one level of detail into the next over 25 m and 60 m, and away at the far end, instead of
switching (`js/mpls-trees.js`, `createTreeMaterial`'s fade), and the near levels are in full leaf (three times the
sprays to a twig, and more along the branches: `js/trees.js` placeCards), so a tree keeps its look as it comes
closer. The car all but stops against a tree or a post
rather than bouncing back off it as off a wall (`js/controllers.js`).

Loading: three.js and the city's index, ground and street graph are preloaded from index.html, and the tiles round
where you start are fetched and built in the worker while the page works out the traffic's lanes.

Data: OpenStreetMap contributors (ODbL), USGS 3DEP, the City of Minneapolis, Hennepin County, Metro Transit.

The count of people who've played (on the title screen, `js/play-count.js`) is kept by [Abacus](https://abacus.jasoncameron.dev),
once per browser.

Add `#debug` to the URL for a test hook (`window.__mpls`, with the game as `.game`) and to skip the title;
`?title#debug` keeps the title.
