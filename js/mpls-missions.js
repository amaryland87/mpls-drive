// What there is to do in Mpls Drive: who wants a ride and where to, the kitchens with orders waiting, the street circuits
// and the levels. Words and places only; js/mpls-game.js makes the game of them.
//
// Places go by their name in city/search.json (OpenStreetMap, ODbL), which has each one's spot on its street. One that
// isn't in the data any more is simply not offered.

/** Where rides start and end: [name in search.json, name to show (or null for the same), what it is] */
export const RIDE_PLACES = [
  ['Orpheum Theatre', null, 'stage'], ['State Theatre', null, 'stage'], ['Pantages Theatre', null, 'stage'],
  ['First Avenue', null, 'stage'], ['Guthrie Theater', null, 'stage'], ['Cedar Cultural Center', null, 'stage'],
  ['Varsity Theater', null, 'stage'], ["Children's Theatre Company", null, 'stage'], ['Riverview Theater', null, 'stage'],
  ['Parkway Theater', null, 'stage'], ['Trylon Cinema', null, 'stage'],
  ['Target Field', null, 'game'], ['Target Center', null, 'game'],
  ['Minneapolis Central Library', 'Central Library', 'work'], ['Minneapolis City Hall', 'City Hall', 'work'],
  ['IDS Center', null, 'work'], ['Foshay Tower', null, 'work'], ['Capella Tower', null, 'work'],
  ['Abbott Northwestern Hospital', null, 'hospital'], ['Mill City Museum', null, 'art'], ['Walker Art Center', null, 'art'],
  ['Minneapolis Institute of Art', null, 'art'], ['American Swedish Institute', null, 'art'], ['Weisman Art Museum', null, 'art'],
  ['The Bakken Museum', null, 'art'], ['Hennepin History Museum', null, 'art'],
  ['Coffman Memorial Union', null, 'school'], ['Northrop', 'Northrop Auditorium', 'school'], ['South High School', null, 'school'],
  ['Roosevelt High School', null, 'school'],
  ['Hewing Hotel', null, 'hotel'], ['Hotel Ivy, a Luxury Collection Hotel, Minneapolis', 'Hotel Ivy', 'hotel'],
  ['Hyatt Regency Minneapolis', null, 'hotel'], ['Hilton Minneapolis', null, 'hotel'], ['Elliot Park Hotel', null, 'hotel'],
  ['Four Seasons Hotel', null, 'hotel'],
  ['Midtown Global Market', null, 'food'], ["Matt's Bar", null, 'food'], ["Al's Breakfast", null, 'food'], ["Kramarczuk's Deli", "Kramarczuk's", 'food'],
  ['Town Hall Brewery', null, 'food'], ['Modist Brewing', null, 'food'], ['Fulton Brewing Taproom', 'Fulton Taproom', 'food'],
  ['Spoon and Stable', null, 'food'], ['Icehouse', null, 'food'], ["Sebastian Joe's Ice Cream", "Sebastian Joe's", 'food'],
  ['The Electric Fetus', 'Electric Fetus', 'shop'], ['Magers & Quinn Booksellers', 'Magers & Quinn', 'shop'], ['Birchbark Books & Native Arts', 'Birchbark Books', 'shop'],
  ['Moon Palace Books', null, 'shop'], ['Wild Rumpus Books', 'Wild Rumpus', 'shop'], ["Ingebretsen's Scandinavian Gifts & Foods", "Ingebretsen's", 'shop'],
  ['Mercado Central', null, 'shop'], ['Seward Community Co-op', 'Seward Co-op', 'shop'], ['Wedge Co-Op', 'Wedge Co-op', 'shop'],
  ['Lake Harriet Bandshell', null, 'park'], ['Minnehaha Falls', null, 'park'], ['Powderhorn Park', null, 'park'], ['Loring Community Arts Center', 'Loring Park', 'park'],
  ['Midtown YWCA', null, 'gym']
];

/** Kitchens with orders to run: [name in search.json, name to show, what's in the bag] */
export const KITCHENS = [
  ['Quang Restaurant', null, 'pho and egg rolls'], ["Matt's Bar", null, 'a bag of Jucy Lucys'], ['Black Sheep Coal Fired Pizza', null, 'two coal-fired pizzas'],
  ['Punch Pizza', null, 'Neapolitan pizzas'], ['Pizza Lucé', null, 'three large pizzas'], ['Glam Doll Donuts', null, 'a dozen donuts'],
  ["Kramarczuk's Deli", "Kramarczuk's", 'pierogi and sausage'], ['Midtown Global Market', null, 'a bit of everything'], ['Pimento Jamaican Kitchen', null, 'jerk chicken'],
  ['Hola Arepa', null, 'arepas and yuca fries'], ['Brasa', null, 'rotisserie chicken and rice'], ["Bogart's Doughnut Co.", "Bogart's Doughnuts", 'a box of doughnuts'],
  ['Isles Bun & Coffee', null, 'cinnamon buns'], ['Mel-O-Glaze Bakery', 'Mel-O-Glaze', 'a tray of rolls'], ['Pho 79', null, 'four bowls of pho'],
  ['Pineda Tacos', null, 'tacos al pastor'], ['Rainbow Chinese Restaurant and Bar', 'Rainbow Chinese', 'wontons and noodles'], ['Town Hall Tap', null, 'burgers and fries'],
  ['The Nicollet Diner', null, 'pancakes and hash browns'], ['Franklin Street Bakery', null, 'bread, still warm'], ['Turtle Bread', null, 'sandwiches and soup'],
  ['The Herbivorous Butcher', null, 'meatless deli sandwiches'], ["Al's Breakfast", null, 'blueberry pancakes'], ['Mercado Central', null, 'tamales by the dozen'],
  ["Sebastian Joe's Ice Cream", "Sebastian Joe's", 'ice cream, so move it'], ['Hard Times Cafe', null, 'coffee and vegan hash']
];

/** Each kind of job's colour, on the street, the maps and the cards */
export const COLORS = { ride: '#ffbe55', delivery: '#ff6a4d', race: '#4fd0f5', goal: '#7be0b0', place: '#ffbe55' };

export const RIDERS = ['Anders', 'Brynn', 'Carol', 'Dewayne', 'Farhiya', 'Greta', 'Hassan', 'Ingrid', 'Jerome', 'Karin', 'Lue', 'Marcy', 'Mai', 'Nels', 'Omar', 'Patrice',
  'Ramona', 'Sven', 'Tou', 'Tanya', 'Wendell', 'Xiong', 'Yusuf', 'Linnea', 'Duane', 'Bev', 'Miguel', 'Rosa', 'Curt', 'Dolores'];

// What people say, by moment. {to} is where they're going. Short: it has to be read while driving.
export const LINES = {
  board: ['Hi there. {to}, please.', "Oh good, you're here. {to}, if you don't mind.", 'Hey. Headed to {to} today.', "{to}, please. No rush. Well, a little rush.",
    'Ope, let me just scoot in here. {to}, please.', "Thanks for stopping. I'm going to {to}."],
  stage: ["Doors are at seven. I'd like to see the opener.", "I've had these tickets since January.", "They won't let you in after it starts. Ask me how I know."],
  game: ["First pitch, tip-off, whatever it is. I just want a brat.", "My brother-in-law has the tickets. He's never late.", 'We might win one tonight. You never know.'],
  work: ["Take whatever way's quickest. I've got a meeting.", 'I usually walk the skyway, but not today.', 'Could be worse. Could be January.'],
  hospital: ["My sister just had her baby. Nine pounds.", "Visiting hours end soon, so whatever you can do.", 'I work nights. This is my morning.'],
  art: ['General admission is a nice price to pay for an afternoon.', "I'm meeting somebody. I said I'd be by the front doors.", 'I go every month. I always end up in the same room.'],
  school: ["I've got a final in twenty minutes.", 'I forgot my trumpet at home once. Once.', 'Parking over there is no kind of fun.'],
  hotel: ["Is it always this green? They told me it'd be snow.", 'First time here. What do I do about the lakes?', "The desk told me it's 'not far'. Is that a thing people say here?"],
  food: ['If there are any left, I am buying the whole tray.', "I skipped lunch for this, so I'm motivated.", "You ever eat there? You should. I'll save you a bite."],
  shop: ["I'm just picking up one thing. That's what I always say.", "They're holding something for me at the counter.", 'I told my wife an hour. That was an hour ago.'],
  park: ["It's too nice to be inside today.", "I'm bringing bars. Don't worry, I made extra.", 'If the geese leave us alone, it will be a good day.'],
  gym: ['I signed up in January. This is my second visit.', 'Drop me at the door so I can’t change my mind.'],
  home: ["Home, finally. It's been a day.", "I've got a hotdish in the oven, so let's not dawdle.", "I left the garage door open. I'm almost sure of it."],
  smooth: ['You drive like my dad. That is a compliment.', "Oh, this is nice. I could nap.", 'Real smooth. Thanks for that.'],
  rough: ['Whoa, okay.', 'Uff da.', "I'm fine. Is the car fine?", 'We do have a brake, yeah?', "That's one way to do it."],
  slow: ["Not to be a bother, but we're cutting it close.", 'So, are we thinking left up here, or...', "I don't want to say hurry. But."],
  late: ["Well, that's later than I'd hoped. It happens.", "I'll be a bit late. They'll live."],
  thanks: ['Thanks so much. Watch for deer.', 'You take care now.', 'That was great. Thanks a lot.', "Appreciate it. Keep the change.", 'Tell your folks I say hi.'],
  thanksRough: ["Well. That was something. Thanks.", "I think I'll walk home.", "Interesting route. Have a good one."],
  fail: ["You know what, I'll just get out here.", "I'm going to try the bus. No hard feelings."],
  order: ['Order up. Keep it level.', "It's hot, so go easy on the corners.", 'Two stops on this one. Thanks for running it.'],
  drop: ["Oh, that smells good. Thank you.", 'You found it! Nobody ever finds it.', 'Set it on the step there. Thanks.', "Perfect. The kids were about to eat the couch.", 'Thank you! Stay warm.'],
  spill: ['Something in the bag just shifted.', 'That was the soup.', 'The lid might have come off.']
};

const xz = (list) => list.map(([x, z]) => ({ x, z }));
/**
 * Street circuits. Each is a list of points on real streets in driving order (metres); the route between them comes
 * from js/mpls-nav.js, keeping to the streets `prefer` names, so one-way parkways are run the right way round.
 * times are [gold, silver, bronze] in seconds.
 */
export const CIRCUITS = [
  { id: 'isles', name: 'Lake of the Isles Loop', level: 1, blurb: 'One lap of the lake on the one-way parkway. Long bends and no stop signs that count.',
    prefer: /isles/i, times: [205, 245, 310], pay: 180,
    via: xz([[-3352, 1200], [-3530, 900], [-3340, 550], [-3640, 330], [-3590, 700], [-3760, 1010], [-3830, 850], [-4050, 700], [-4230, 950], [-4190, 1400], [-3900, 1590], [-3560, 1650], [-3352, 1200]]) },
  { id: 'downtown', name: 'Washington to Hennepin', level: 1, blurb: 'Down Washington, past the stadium, back up 7th. Square corners, tall buildings.',
    prefer: /washington|chicago|7th|hennepin/i, times: [190, 230, 290], pay: 200,
    via: xz([[-600, -1700], [-100, -1400], [20, -1100], [-260, -740], [-700, -1000], [-1270, -1340], [-830, -1770], [-600, -1700]]) },
  { id: 'northeast', name: 'Northeast Tap Run', level: 2, blurb: 'Main Street, Broadway and Central, round the old brewery district.',
    prefer: /main|broadway|central|marshall|hennepin|university|jackson|12th/i, times: [270, 325, 410], pay: 240,
    via: xz([[-60, -2380], [-430, -3000], [-820, -3630], [-200, -3630], [600, -3630], [900, -3400], [640, -2860], [330, -2300], [100, -2560], [-60, -2380]]) },
  { id: 'chain', name: 'Chain of Lakes', level: 3, blurb: 'Isles, Bde Maka Ska and Harriet in one go, finishing at the bandshell.',
    prefer: /isles|maka|harriet|berry|36th/i, times: [390, 465, 580], pay: 340,
    via: xz([[-4190, 1400], [-3900, 1590], [-3650, 1720], [-3690, 1960], [-3560, 2600], [-3570, 3120], [-3780, 3430], [-4060, 3530], [-3990, 3780], [-3880, 3900], [-3950, 4200], [-4100, 4700], [-4360, 5250], [-3700, 5600], [-3260, 5400], [-3000, 4700], [-3060, 4350], [-3500, 4110], [-3830, 4080]]) },
  { id: 'river', name: 'River Road Loop', level: 4, blurb: 'Down one bank of the Mississippi, over the Franklin Avenue Bridge, up the other and back on the 10th Avenue Bridge.',
    prefer: /river|franklin|10th|19th|washington|university/i, times: [440, 525, 650], pay: 380,
    via: xz([[620, -1310], [1200, -1270], [1345, -1050], [1480, -450], [2038, -205], [2480, 90], [2800, 240], [2700, -100], [1900, -610], [1650, -900], [1520, -1450], [1200, -1600], [1030, -1080], [700, -940], [560, -1180], [620, -1310]]) },
  { id: 'rounds', name: 'The Grand Rounds', level: 6, blurb: 'Thirteen miles of parkway, from Theodore Wirth Park past the lakes and along Minnehaha Creek to the falls.',
    prefer: /parkway|minnehaha|maka|harriet|dean|glenwood|theodore|50th|godfrey|berry/i, times: [1020, 1200, 1500], pay: 900,
    via: xz([[-5250, -2900], [-5000, -300], [-5380, 900], [-4700, 1390], [-4560, 1900], [-4800, 2700], [-4060, 3530], [-3990, 3780], [-3880, 3900], [-4100, 4700], [-4360, 5250], [-3700, 5600], [-3300, 5450], [-3150, 5700], [-800, 5800], [0, 5780], [1000, 5460], [2500, 5470], [3500, 5450]]) }
];

/** Levels: the experience each needs in all, and what you're called */
export const LEVELS = [
  [0, 'New in town'], [400, 'Knows the avenues'], [1000, 'Alternate-side parker'], [1900, 'Zipper merger'], [3100, 'Snow emergency veteran'],
  [4700, 'Parkway regular'], [6700, 'Friend of the lakes'], [9200, 'Bridge to bridge'], [12200, 'Knows a shortcut'], [16000, 'Mayor of Lake Street'],
  [21000, 'Grand Rounds legend']
];
export function levelOf(xp) {
  let l = 1;
  while (l < LEVELS.length && xp >= LEVELS[l][0]) l++;
  const from = LEVELS[l - 1][0], to = LEVELS[l]?.[0] ?? null;
  return { level: l, title: LEVELS[l - 1][1], from, to, share: to === null ? 1 : (xp - from) / (to - from) };
}
