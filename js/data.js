'use strict';
/* ============================================================
   Highkeep — data tables and small helpers.
   Everything tunable about the game lives in this file.
   ============================================================ */

const TITLE = 'Highkeep';

/* ---------- helpers ---------- */
const $ = (sel, root) => (root || document).querySelector(sel);
const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rand = (a, b) => a + Math.random() * (b - a);
const randInt = (a, b) => Math.floor(rand(a, b + 1));
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function fmt(n) {
  n = Math.floor(n);
  const a = Math.abs(n);
  if (a >= 1e6) return (n / 1e6).toFixed(a >= 1e7 ? 1 : 2) + 'M';
  if (a >= 1e5) return Math.round(n / 1e3) + 'k';
  return n.toLocaleString('en-US');
}
function fmtTime(ms) {
  let s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600); s -= h * 3600;
  const m = Math.floor(s / 60); s -= m * 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0');
}
/* ---------- artwork (sizes and anchor points live in sprites.js, written by tools/art/render.py) ---------- */
const artSrc = name => { const a = ART.sprites[name]; return `assets/art/${a.g}/${name}.${a.ext || 'png'}`; };
const cityTier = lvl => lvl < 4 ? 1 : lvl < 7 ? 2 : 3;    // which of the three city pictures a level earns
const wallTier = lvl => lvl < 1 ? 0 : lvl < 4 ? 1 : lvl < 8 ? 2 : 3;
const KEEP_STAGES = [['keep1', 'Stronghold', 1], ['keep', 'Castle', 4], ['keep3', 'Citadel', 7]];   // picture, name, the level it arrives at
const keepArt = lvl => KEEP_STAGES[cityTier(Math.max(1, lvl)) - 1][0];

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- world ----------
   The island is sized for ten cities, each with country of its own, set in a ring around the heartland.
   A game remembers the size of its own world and where its city stands, so these four are set as a game is opened. */
const WORLD_SIZE = 71, SEATS = 10;
let MAP_W = WORLD_SIZE, MAP_H = WORLD_SIZE, HOME_X = 35, HOME_Y = 35;
function setWorld(w, h, hx, hy) { MAP_W = w; MAP_H = h; HOME_X = hx; HOME_Y = hy; }

const RES = ['food', 'wood', 'stone', 'iron', 'gold'];
const RES_INFO = {
  food:  { name: 'Food',   icon: '🌾' },
  wood:  { name: 'Lumber', icon: '🪵' },
  stone: { name: 'Stone',  icon: '🪨' },
  iron:  { name: 'Iron',   icon: '⛓️' },
  gold:  { name: 'Gold',   icon: '🪙' },
};

/* Wild lands that can be conquered for a production bonus. */
const LANDS = {
  forest: { name: 'Deepwood',    icon: '🌲', res: 'wood' },
  hill:   { name: 'Stony Downs', icon: '⛰️', res: 'stone' },
  mount:  { name: 'Iron Crags',  icon: '🏔️', res: 'iron' },
  lake:   { name: 'Mere',        icon: '🐟', res: 'food' },
};
const LAND_BONUS = 0.04; // production bonus per land level

/* ---------- growth curves ---------- */
const COST_GROWTH = 1.6, TIME_GROWTH = 1.5, MAX_LEVEL = 10;
/* The copy opened straight from this computer keeps its testing tools: faster time and free supplies.
   A copy played from a web link runs at one speed for everybody. */
const TESTING = typeof location !== 'undefined' && location.protocol === 'file:';
/* How long things take. PACE stretches the work inside the walls: building, studies, training and wall works.
   SLOW stretches the road and the world: every march, the truce, how often raiders come, how fast rival houses
   recover. TEMPO stretches the comings and goings of envoys. */
const PACE = 4.5, SLOW = 3, TEMPO = 2;
const dwellPop  = l => Math.round(60 * l * Math.pow(1.1, l - 1));
const storePer  = l => Math.round(3000 * l * (1 + l * 0.12));
const fieldProd = l => Math.round(50 * l * Math.pow(1.1, l - 1));
const marchCap  = l => 100 * l + 20 * l * l;
const wallSpace = l => 20 * l + 5 * l * l;

function scaleCost(base, mult) {
  const o = {};
  for (const k in base) o[k] = Math.max(5, Math.round(base[k] * mult / 5) * 5);
  return o;
}

/* ---------- buildings ---------- */
const BUILDINGS = {
  keep: {
    name: 'Keep', icon: '🏰', zone: 'town', unique: true, time: 12,
    cost: { food: 200, wood: 350, stone: 350, iron: 100 },
    desc: 'The seat of your rule. Nothing in the city may be raised higher than the Keep, and every level lets you hold one more wild land.',
    effect: l => `Buildings up to level ${l} · hold ${l} wild land${l > 1 ? 's' : ''} · +${fmt(1000 * l)} storage`,
  },
  dwelling: {
    name: 'Dwelling', icon: '🏠', zone: 'town', time: 6,
    cost: { food: 50, wood: 90, stone: 40 },
    desc: 'Homes for your people. People pay taxes in gold and fill the ranks when you train troops.',
    effect: l => `Houses ${fmt(dwellPop(l))} people`,
  },
  storehouse: {
    name: 'Storehouse', icon: '🛖', zone: 'town', time: 7,
    cost: { wood: 130, stone: 90 },
    desc: 'Dry cellars and barred doors. Raises how much of every resource the city can hold.',
    effect: l => `+${fmt(storePer(l))} storage for each resource`,
  },
  barracks: {
    name: 'Barracks', icon: '⚔️', zone: 'town', unique: true, time: 9,
    cost: { food: 80, wood: 160, stone: 70, iron: 40 },
    desc: 'Where farmhands become soldiers. Higher levels unlock better foot troops and train them faster.',
    effect: l => `Foot troops train ${Math.min(60, (l - 1) * 6)}% faster`,
  },
  stable: {
    name: 'Stable', icon: '🐎', zone: 'town', unique: true, time: 12, req: { barracks: 3 },
    cost: { food: 200, wood: 260, stone: 100, iron: 120 },
    desc: 'Breeds war horses and trains Lancers, the fastest arm of your host.',
    effect: l => `Cavalry trains ${Math.min(60, (l - 1) * 6)}% faster`,
  },
  workshop: {
    name: 'Siege Yard', icon: '🛠️', zone: 'town', unique: true, time: 16, req: { barracks: 4, academy: 2 },
    cost: { wood: 400, stone: 200, iron: 260 },
    desc: 'Carpenters and smiths build the engines that bring walls down.',
    effect: l => `Siege engines build ${Math.min(60, (l - 1) * 6)}% faster`,
  },
  academy: {
    name: 'Scriptorium', icon: '📜', zone: 'town', unique: true, time: 11, req: { keep: 2 },
    cost: { food: 100, wood: 220, stone: 180, iron: 60, gold: 100 },
    desc: 'Scholars study better ways to farm, forge, build and fight.',
    effect: l => `Studies up to level ${l}`,
  },
  market: {
    name: 'Market', icon: '⚖️', zone: 'town', unique: true, time: 9, req: { keep: 2 },
    cost: { wood: 200, stone: 120, gold: 80 },
    desc: 'Trade surplus goods for gold, or gold for whatever you are short of. Prices improve with each level.',
    effect: l => `Sell at ${Math.round((0.5 + 0.04 * l) * 100)}% of value · buy at ${Math.round((1.6 - 0.05 * l) * 100)}%`,
  },
  muster: {
    name: 'Muster Field', icon: '🚩', zone: 'town', unique: true, time: 8,
    cost: { food: 80, wood: 140, stone: 60 },
    desc: 'Armies gather here before they march. Higher levels allow more marches at once and larger armies.',
    effect: l => `${l + 1} marches at once · ${fmt(marchCap(l))} troops per march`,
  },
  embassy: {
    name: 'Envoy Hall', icon: '🕊️', zone: 'town', unique: true, time: 10, req: { keep: 2 },
    cost: { wood: 220, stone: 160, gold: 120 },
    desc: 'Lets you join or found an alliance, and quarters allied troops sent to defend you.',
    effect: l => `Alliances open to you · host ${l} allied garrison${l > 1 ? 's' : ''}`,
  },
  watchtower: {
    name: 'Watchtower', icon: '🔭', zone: 'town', unique: true, time: 8,
    cost: { wood: 120, stone: 160 },
    desc: 'Without one, you learn of an attack only when it is at the gates.',
    effect: l => l >= 5 ? 'Reveals the full make-up of approaching armies' : l >= 3 ? 'Names the attacker and counts their troops' : 'Warns of approaching armies and names their lord',
  },
  farm: {
    name: 'Farm', icon: '🌾', zone: 'field', produces: 'food', time: 5,
    cost: { wood: 70, stone: 30 },
    desc: 'Feeds your people and your armies. Troops eat every minute, at home or on the march.',
    effect: l => `+${fmt(fieldProd(l))} food per minute`,
  },
  lumber: {
    name: 'Lumber Camp', icon: '🪵', zone: 'field', produces: 'wood', time: 5,
    cost: { food: 50, wood: 20, stone: 40 },
    desc: 'Timber for halls, palisades, bows and siege engines.',
    effect: l => `+${fmt(fieldProd(l))} lumber per minute`,
  },
  quarry: {
    name: 'Quarry', icon: '🪨', zone: 'field', produces: 'stone', time: 6,
    cost: { food: 50, wood: 70 },
    desc: 'Cut stone for walls, towers and anything meant to last.',
    effect: l => `+${fmt(fieldProd(l))} stone per minute`,
  },
  mine: {
    name: 'Iron Mine', icon: '⛏️', zone: 'field', produces: 'iron', time: 6,
    cost: { food: 70, wood: 80, stone: 30 },
    desc: 'Ore for blades, mail and the iron fittings of war engines.',
    effect: l => `+${fmt(fieldProd(l))} iron per minute`,
  },
  wall: {
    name: 'Walls', icon: '🧱', zone: 'wall', time: 12,
    cost: { wood: 200, stone: 400, iron: 60 },
    desc: 'Stone between your people and everyone else. Walls soften every blow against the defenders and carry your fortifications.',
    effect: l => `Defenders take ${Math.min(50, 5 * l)}% less damage · ${wallSpace(l)} fortification space`,
  },
};
const buildCost = (type, toLevel) => scaleCost(BUILDINGS[type].cost, Math.pow(COST_GROWTH, toLevel - 1));

/* ---------- troops ----------
   type drives the counter table below. first = strikes in the opening volley. */
const UNITS = {
  levy: {
    name: 'Levy', icon: '🪓', type: 'inf', from: 'barracks', lvl: 1,
    atk: 6, def: 3, hp: 30, speed: 6, carry: 30, pop: 1, upkeep: 0.1, power: 1, time: 2,
    cost: { food: 40, wood: 30 },
    desc: 'Farmhands with axes. Cheap, quick to raise, and they carry plenty of plunder.',
  },
  pike: {
    name: 'Pikeman', icon: '🔱', type: 'pike', from: 'barracks', lvl: 2,
    atk: 9, def: 8, hp: 45, speed: 5.5, carry: 20, pop: 1, upkeep: 0.15, power: 1.8, time: 3,
    cost: { food: 60, wood: 50, iron: 20 },
    desc: 'A hedge of spear points. Ruinous to cavalry.',
  },
  archer: {
    name: 'Bowman', icon: '🏹', type: 'ranged', first: true, from: 'barracks', lvl: 3,
    atk: 12, def: 3, hp: 28, speed: 6, carry: 15, pop: 1, upkeep: 0.15, power: 1.8, time: 3.5,
    cost: { food: 60, wood: 80, iron: 15 },
    desc: 'Looses a volley before the lines meet. Strong against foot, helpless when ridden down.',
  },
  sword: {
    name: 'Man-at-Arms', icon: '🗡️', type: 'inf', from: 'barracks', lvl: 5,
    atk: 15, def: 12, hp: 60, speed: 5, carry: 25, pop: 1, upkeep: 0.25, power: 3, time: 5,
    cost: { food: 80, wood: 30, iron: 70 },
    desc: 'Mailed veterans who hold the centre of any line.',
  },
  scout: {
    name: 'Outrider', icon: '👁️', type: 'scout', from: 'barracks', lvl: 2,
    atk: 2, def: 2, hp: 12, speed: 14, carry: 0, pop: 1, upkeep: 0.1, power: 0.5, time: 2,
    cost: { food: 40, gold: 15 },
    desc: 'Light riders who count an enemy\'s spears and granaries before you commit an army.',
  },
  lancer: {
    name: 'Lancer', icon: '🏇', type: 'cav', from: 'stable', lvl: 1,
    atk: 24, def: 10, hp: 85, speed: 11, carry: 60, pop: 1, upkeep: 0.5, power: 5, time: 7,
    cost: { food: 160, wood: 60, iron: 100, gold: 30 },
    desc: 'Heavy horse. Fast on the road, deadly to bowmen, and wary of pikes.',
  },
  ram: {
    name: 'Ram', icon: '🐏', type: 'siege', from: 'workshop', lvl: 1,
    atk: 8, def: 20, hp: 160, speed: 3.5, carry: 0, pop: 3, upkeep: 0.6, power: 4, time: 12,
    cost: { wood: 400, iron: 150, gold: 40 },
    desc: 'Each ram strips away part of the protection a wall gives its defenders.',
  },
  treb: {
    name: 'Trebuchet', icon: '☄️', type: 'siege', first: true, from: 'workshop', lvl: 3,
    atk: 55, def: 5, hp: 90, speed: 3, carry: 0, pop: 4, upkeep: 1, power: 7, time: 18,
    cost: { wood: 600, stone: 300, iron: 200, gold: 100 },
    desc: 'Hurls stone from beyond bowshot. Smashes towers; clumsy against men in the open.',
  },
};

/* attacker type -> defender type -> damage multiplier */
const COUNTER = {
  pike:   { cav: 1.8, scout: 1.5 },
  cav:    { ranged: 1.6, siege: 1.5 },
  ranged: { inf: 1.25, pike: 1.25 },
  inf:    { pike: 1.2 },
  siege:  { fort: 2.2, inf: 0.6, pike: 0.6, cav: 0.5, ranged: 0.7, scout: 0.5 },
};

/* ---------- wall fortifications ---------- */
const FORTS = {
  spike: {
    name: 'Spike Pit', icon: '🕳️', space: 1, lvl: 1, time: 1.5, dmg: 30,
    cost: { wood: 40, stone: 10 },
    desc: 'Maims the first men over the ditch. Each pit is spent once it is sprung.',
  },
  abatis: {
    name: 'Abatis', icon: '🚧', space: 2, lvl: 2, time: 2.5, dmg: 90,
    cost: { wood: 110, iron: 10 },
    desc: 'Sharpened stakes that break a cavalry charge. Spent once used, and only horsemen trigger them.',
  },
  tower: {
    name: 'Arrow Tower', icon: '🗼', space: 3, lvl: 2, time: 4,
    cost: { wood: 120, stone: 200, iron: 30 },
    desc: 'Shoots in every round of a siege and stands until it is battered down.',
  },
};
const TOWER_STACK = { name: 'Arrow Tower', type: 'fort', first: true, atk: 32, def: 25, hp: 260 };

/* ---------- studies ---------- */
const TECHS = {
  agri:        { name: 'Crop Rotation',   icon: '🌾', per: 8, what: 'food production' },
  forestry:    { name: 'Timbercraft',     icon: '🪵', per: 8, what: 'lumber production' },
  masonry:     { name: 'Stonecutting',    icon: '🪨', per: 8, what: 'stone production' },
  smelting:    { name: 'Bloomery',        icon: '⛓️', per: 8, what: 'iron production' },
  weapons:     { name: 'Tempered Blades', icon: '⚔️', per: 5, what: 'troop attack' },
  armor:       { name: 'Riveted Mail',    icon: '🛡️', per: 5, what: 'troop defence' },
  logistics:   { name: 'Road Wardens',    icon: '🧭', per: 8, what: 'march speed' },
  engineering: { name: 'Master Builders', icon: '📐', per: 5, what: 'construction speed' },
};
const TECH_COST = { gold: 120, food: 100, wood: 100 };
const researchCost = (k, to) => scaleCost(TECH_COST, Math.pow(1.55, to - 1));
const researchTime = (k, to) => 10000 * PACE * Math.pow(1.45, to - 1);

/* ---------- garrisons and plunder ---------- */
function campTroops(L, mult) {
  mult = mult || 1;
  const p = (b, off) => L > off ? Math.round(b * Math.pow(L - off, 1.7) * mult) : 0;
  const t = { levy: p(12, 0), pike: p(6, 1), archer: p(5, 2), sword: p(5, 4), lancer: p(4, 6) };
  for (const k in t) if (!t[k]) delete t[k];
  return t;
}
function campLoot(L, mult) {
  const b = 350 * Math.pow(L, 1.5) * (mult || 1), r = Math.round;
  return { food: r(b * 1.2), wood: r(b), stone: r(b * 0.6), iron: r(b * 0.5), gold: r(b * 0.25) };
}
function lordTroops(lvl) {
  const t = campTroops(lvl, 1.5);
  t.scout = Math.round(lvl * 4);
  return t;
}

/* ---------- names ---------- */
const LORD_NAMES = [
  'Aldric Vane', 'Maelis Thorn', 'Corwin Ashdown', 'Ysolde Marr', 'Bram Hollow', 'Tavish Greaves',
  'Sera Blackwater', 'Odran Fell', 'Lysa Wren', 'Garrick Stone', 'Hesper Dunmore', 'Roderic Hale',
  'Ilva Starling', 'Dunstan Crowe', 'Merrow Kest', 'Elowen Brack',
  'Cedric Marlowe', 'Anwen Roke', 'Hale Thackeray', 'Isolde Venn', 'Osric Tallow', 'Brenna Sedge',
  'Wystan Crane', 'Nerys Holt', 'Godric Pell', 'Tamsin Rook', 'Ewan Darrow', 'Rhosyn Vale',
  'Lucan Brandt', 'Maren Lisle', 'Torin Shaw', 'Edda Quill', 'Halvard Reeve', 'Sunniva Glass',
  'Piers Langley', 'Oriel Fenn', 'Baldric Stroud', 'Linnet Harrow', 'Cuthbert Mose', 'Avice Pryde',
  'Emeric Sable', 'Rowena Tarn', 'Kenric Moss', 'Githa Lorne', 'Alaric Dray', 'Sabine Whitlock',
  'Leofric Bane', 'Mirabel Cort', 'Ansel Wick', 'Thora Kemble', 'Jorund Slate', 'Petra Voss',
  'Hamon Reddick', 'Elspeth Gorse', 'Radulf Marsh', 'Celyn Ayre', 'Osmund Trask', 'Wenna Cardew',
  'Ivo Sarn', 'Mathilde Brome', 'Hobb Carrow', 'Sigrun Dale', 'Tobias Welk', 'Annora Flint',
];
const CITY_NAMES = [
  'Thornwick', 'Greyfen', 'Aldermoor', 'Stagholm', 'Emberfall', 'Wolfmere', 'Cinderby', 'Oakenshaw',
  'Saltmarch', 'Kestrel Rock', 'Dunmere', 'Harrowfield', 'Mistral Ford', 'Briarhold', 'Ravenmoot', 'Coldwater',
  'Marrowgate', 'Elmstead', 'Hawksworth', 'Fenwick Cross', 'Ironvale', 'Larchmont', 'Stonebeck', 'Wyrmscar',
  'Hollowell', 'Reedham', 'Garnet Hill', 'Lowmoor', 'Tallowfield', 'Brackenridge', 'Sorrel Bay', 'Whitcombe',
  'Nettlebank', 'Varn Hollow', 'Crowsnest', 'Hartwell', 'Glassmere', 'Pellbridge', 'Ashcombe', 'Durnholt',
  'Sedgewick', 'Quarrow', 'Millbrook', 'Tarnside', 'Vellhaven', 'Orchard Keep', 'Rookfell', 'Tapergate',
  'Dapplewood', 'Skerry Point', 'Windlemere', 'Barrowmere', 'Foxholt', 'Lindenwatch', 'Greywater', 'Hobsgate',
  'Morrow Fen', 'Cairnfold', 'Sablecliff', 'Underhay', 'Yewbarrow', 'Kingsmead', 'Petrel Sound', 'Embercroft',
];
const PLAYER_CITY_NAMES = ['Highkeep', 'Larkspur Hold', 'Ambervale', 'Wintermere', 'Fallowgate'];

const ALLIANCE_SEED = [
  { id: 'a1', name: 'The Ashen Pact', tag: 'ASH', color: '#d0603f', minPower: 700, temper: 'warlike',
    desc: 'Takes what it wants and calls it tribute.' },
  { id: 'a2', name: 'Order of the Silver Stag', tag: 'STAG', color: '#73a4dc', minPower: 350, temper: 'honourable',
    desc: 'Old houses sworn to answer any member\'s horn.' },
  { id: 'a3', name: 'Wardens of the Mere', tag: 'MERE', color: '#62b683', minPower: 120, temper: 'peaceful',
    desc: 'Farmers and traders who would rather not fight — but will.' },
];

/* ---------- chatter ---------- */
const WORLD_CHAT = [
  'anyone selling iron? paying gold',
  'who keeps burning the camp at {xy}? I was farming that',
  'lv{n} camp near me is stacked with bowmen, careful',
  'never march without outriders first. learned that the hard way',
  'trading stone for food, even swap',
  'walls 5 and they still got in. need more arrow towers',
  'clean raid, whoever hit me at dawn. I will remember it',
  'is the mere at {xy} taken?',
  'lancers eat bowmen alive. bring pikes',
  'my keep finishes soon and then I am coming for that crag',
  'looking for an alliance, plenty of lumber to offer',
  'rams. bring rams. walls laugh at levies',
  'spike pits are cheap, fill your wall before you sleep',
  'who is the new lord at {home}? welcome, mind the Ashen',
  'how are people holding four lands already',
  'food upkeep is killing me, too many men-at-arms',
  'truce banners mean nothing to the Pact, just saying',
  'scouted {xy}, empty storehouse, do not bother',
];
const WORLD_REPLY = ['ha, fair', 'depends on your keep level', 'try the market', 'join an alliance first, seriously', 'not near me, sorry', 'good luck with that', 'welcome to the marches'];
const ALLY_CHAT = [
  'Granaries are full here. Shout if anyone is short.',
  'Outriders spotted Ashen banners moving near {xy}.',
  'Reminder: scout before you march, report after.',
  'I can spare lancers if someone is hit tonight.',
  'Who holds the downs at {xy}? Let us not trip over each other.',
  'Walls first, then towers, then sleep.',
  '{p}, how is the keep coming along?',
  'Good hunting today. Three camps burned.',
];
const ALLY_WELCOME = [
  'Welcome to the banner, {p}. Ask if you need grain or spears.',
  'A new sword for the cause. Well met, {p}.',
  'Glad to have you, {p}. Keep your walls manned.',
];
const ALLY_ALARM = [
  'Hold fast, {p}! Call for reinforcements and we ride.',
  'Enemy on the road to {p}. Who is close?',
  'To arms — {p} is under threat.',
];
const ALLY_REPLY = ['Aye.', 'Agreed.', 'I can help once my troops return.', 'Careful out there.', 'Well said.', 'Send the spot and I will take a look.'];
const SKIRMISH = ['sacked the outlying farms of', 'routed a raiding party from', 'burned a camp claimed by', 'drove off the outriders of', 'seized a wild land from'];

/* ---------- guided quests ---------- */
const QUESTS = [
  { title: 'Sow the First Fields', text: 'Your people need bread. Click one of the empty field plots outside your walls and build a Farm.',
    check: () => bLevel('farm') >= 1, reward: { food: 300, wood: 300 } },
  { title: 'Timber and Stone', text: 'Build a Lumber Camp and a Quarry on the field plots outside the town.',
    check: () => bLevel('lumber') >= 1 && bLevel('quarry') >= 1, reward: { wood: 400, stone: 300 } },
  { title: 'Strike the Ore', text: 'Build an Iron Mine. Blades and mail both begin here.',
    check: () => bLevel('mine') >= 1, reward: { iron: 300, food: 200 } },
  { title: 'A Roof for Your People', text: 'Build a Dwelling inside the town. People pay taxes in gold and fill your ranks.',
    check: () => bLevel('dwelling') >= 1, reward: { gold: 200, wood: 300 } },
  { title: 'Raise the Keep', text: 'Click the Keep and upgrade it to level 2. Nothing in the city can outgrow it.',
    check: () => bLevel('keep') >= 2, reward: { food: 500, wood: 500, stone: 400, iron: 200 } },
  { title: 'Call to Arms', text: 'Build a Barracks.',
    check: () => bLevel('barracks') >= 1, reward: { food: 400, wood: 300 } },
  { title: 'First Muster', text: 'Train Levies in the Barracks until 20 stand ready in the city.',
    check: () => (S.troops.levy || 0) >= 20, reward: { food: 300, troops: { levy: 15 } } },
  { title: 'The Muster Field', text: 'Build a Muster Field. Armies gather there before they march.',
    check: () => bLevel('muster') >= 1, reward: { wood: 300, stone: 200 } },
  { title: 'Burn Them Out', text: 'Open the World map, click a level 1 Raider Camp (⛺) near your city and attack it with your levies.',
    check: () => S.stats.camps >= 1, reward: { gold: 300, iron: 300, troops: { pike: 10 } } },
  { title: 'Stone Upon Stone', text: 'Click “Raise walls” at the front of your town and build Walls to level 1.',
    check: () => S.wall.level >= 1, reward: { stone: 500, wood: 300 } },
  { title: 'Teeth in the Wall', text: 'Open the Walls again and build 10 Spike Pits.',
    check: () => S.wall.forts.spike >= 10, reward: { stone: 300, iron: 200 } },
  { title: 'Eyes on the Road', text: 'Build a Watchtower so no army reaches you unannounced.',
    check: () => bLevel('watchtower') >= 1, reward: { gold: 200, food: 400 } },
  { title: 'Ink and Vellum', text: 'Build a Scriptorium and complete any one study.',
    check: () => S.stats.research >= 1, reward: { gold: 400 } },
  { title: 'Envoys', text: 'Build an Envoy Hall. Without one, no alliance will hear you.',
    check: () => bLevel('embassy') >= 1, reward: { gold: 500 } },
  { title: 'Banners United', text: 'Open the Alliance screen and join an alliance — or found your own.',
    check: () => !!S.player.al, reward: { food: 1000, wood: 1000, stone: 600, iron: 600 } },
  { title: 'Know Thy Enemy', text: 'Train Outriders in the Barracks (level 2) and scout any camp or city on the World map.',
    check: () => S.stats.scouts >= 1, reward: { gold: 300, troops: { archer: 15 } } },
  { title: 'Claim the Wilds', text: 'Conquer a wild land — forest, downs, crags or mere. Each one you hold boosts production.',
    check: () => S.stats.lands >= 1, reward: { food: 800, wood: 800, troops: { lancer: 5 } } },
  { title: 'A Lord of Renown', text: 'Raise your Keep to level 5.',
    check: () => bLevel('keep') >= 5, reward: { food: 3000, wood: 3000, stone: 2000, iron: 2000, gold: 1000 } },
  { title: 'Break a Rival', text: 'Win an attack against another lord\'s city. Scout first — and expect them to answer.',
    check: () => S.stats.lordWins >= 1, reward: { gold: 3000 } },
];
