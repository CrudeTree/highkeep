'use strict';
/* ============================================================
   Highkeep — simulation: economy, queues, marches, battles,
   rival lords and alliances. No DOM in here; the interface
   listens on Bus and reads the state object S.
   ============================================================ */

let S = null;
const SOLO_KEY = 'highkeep.save.v1';
let SAVE_KEY = SOLO_KEY;              // a game on a server keeps its own save, apart from the solo one
const BUILD_SLOTS = 2, TRAIN_SLOTS = 4;
const TRUCE_MS = 8 * 60000 * SLOW, CAMP_RESPAWN = 4 * 60000 * SLOW, GARRISON_MS = 6 * 60000 * SLOW;
const FOUND_COST = 1500;
const MARKET_VAL = { food: 1, wood: 1, stone: 1.4, iron: 2 };

const Bus = {
  fns: {},
  on(e, f) { (this.fns[e] = this.fns[e] || []).push(f); },
  emit(e, d) { (this.fns[e] || []).forEach(f => f(d)); },
};
const toast = (msg, cls) => Bus.emit('toast', { msg, cls: cls || '' });
const fail = msg => { toast(msg, 'bad'); return { ok: false, msg }; };
const OK = { ok: true };
const copy = o => Object.assign({}, o);

/* ============================================================
   New game and world generation
   ============================================================ */
function newState(o) {
  o = o || {};
  const st = {
    v: 1, time: 0, speed: 1, seq: 1,
    player: { name: 'Rowan Ashby', al: null, role: null },
    city: { name: pick(PLAYER_CITY_NAMES), x: HOME_X, y: HOME_Y },
    res: { food: 1500, wood: 1500, stone: 1000, iron: 500, gold: 600 },
    pop: 60,
    town: new Array(21).fill(null),   // [0] is the Keep
    fields: new Array(12).fill(null),
    wall: { level: 0, forts: { spike: 0, abatis: 0, tower: 0 } },
    builds: [], training: [], fortQueue: [],
    tech: {}, researching: null,
    troops: {}, marches: [], garrison: [], landIdx: [],
    reports: [], chat: { world: [], ally: [], sys: [] },
    quest: { idx: 0, ready: false },
    stats: { camps: 0, lands: 0, lordWins: 0, scouts: 0, research: 0, defended: 0 },
    truceUntil: TRUCE_MS, truceOver: false, nextRaidAt: 0, nextAi: 0,
    nextFlavorAt: 12000, nextAllyChatAt: 0, reply: null,
    cd: { reinforce: 0, aid: 0 },
    alliances: JSON.parse(JSON.stringify(ALLIANCE_SEED)),
    rel: { 'a1|a2': 'war', 'a2|a3': 'friendly' },
  };
  st.town[0] = { type: 'keep', level: 1 };
  // The island: a fresh one of your own, or the one a server keeps for everybody on it. You take one of its ten sites.
  const L = o.layout || genLayout(newSeed());
  populate(st, L, o.seat != null ? o.seat : Math.floor(Math.random() * L.seats.length));
  if (o.mp) st.mp = o.mp;
  return migrate(st);
}

/* ============================================================
   Lookups
   ============================================================ */
const tIdx = (x, y) => y * MAP_W + x;
const tileAt = (x, y) => (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H) ? null : S.map[tIdx(x, y)];
const lordById = id => S.lords.find(l => l.id === id);
const alById = id => S.alliances.find(a => a.id === id);
const alMembers = id => S.lords.filter(l => l.al === id);
const tech = k => S.tech[k] || 0;
const distHome = (x, y) => Math.hypot(x - HOME_X, y - HOME_Y);
/* Other people's cities, when the game is played on a server (net.js keeps the list). A site nobody has taken is open ground. */
const humans = () => (S && S.mp && typeof Net !== 'undefined') ? Net.players : [];
const humanAt = tile => (tile && tile.t === 'seat' && humans().find(p => p.seat === tile.seat)) || null;

function plotOf(zone, idx) {
  if (zone === 'wall') return { type: 'wall', level: S.wall.level };
  return (zone === 'town' ? S.town : S.fields)[idx];
}
function bLevel(type) {
  if (type === 'wall') return S.wall.level;
  let m = 0;
  for (const b of (BUILDINGS[type].zone === 'field' ? S.fields : S.town)) if (b && b.type === type && b.level > m) m = b.level;
  return m;
}
function countB(type) {
  let n = 0;
  for (const b of (BUILDINGS[type].zone === 'field' ? S.fields : S.town)) if (b && b.type === type) n++;
  return n;
}
function storageCap() {
  let c = 4000 + 1000 * bLevel('keep');
  for (const b of S.town) if (b && b.type === 'storehouse') c += storePer(b.level);
  return c;
}
function popCap() {
  let c = 80 + 20 * bLevel('keep');
  for (const b of S.town) if (b && b.type === 'dwelling') c += dwellPop(b.level);
  return c;
}
const countTroops = t => { let n = 0; for (const u in t) n += t[u] || 0; return n; };
const armyPower = t => { let p = 0; for (const u in t) if (UNITS[u]) p += (t[u] || 0) * UNITS[u].power; return p; };
const carryOf = t => { let c = 0; for (const u in t) if (UNITS[u]) c += (t[u] || 0) * UNITS[u].carry; return c; };
function addTroops(dst, src) { for (const u in src) if (src[u] > 0) dst[u] = (dst[u] || 0) + src[u]; return dst; }
function allPlayerTroops() {
  const t = copy(S.troops);
  for (const m of S.marches) if (m.who === 'player') addTroops(t, m.troops);
  return t;
}
function upkeep() {
  const t = allPlayerTroops();
  let f = 0;
  for (const u in t) f += t[u] * UNITS[u].upkeep;
  return f;
}
function rates() {
  const r = { food: 30, wood: 30, stone: 15, iron: 10, gold: 5 };
  for (const b of S.fields) if (b && b.level) r[BUILDINGS[b.type].produces] += fieldProd(b.level);
  const mult = {
    food: 1 + 0.08 * tech('agri'), wood: 1 + 0.08 * tech('forestry'),
    stone: 1 + 0.08 * tech('masonry'), iron: 1 + 0.08 * tech('smelting'),
  };
  for (const i of S.landIdx) { const t = S.map[i]; mult[LANDS[t.t].res] += LAND_BONUS * t.lvl; }
  for (const k in mult) r[k] *= mult[k];
  r.gold += S.pop * 0.25;
  r.upkeep = upkeep();
  r.food -= r.upkeep;
  return r;
}
const canAfford = cost => { for (const k in cost) if ((S.res[k] || 0) < cost[k]) return false; return true; };
const pay = cost => { for (const k in cost) S.res[k] -= cost[k]; };
const gain = res => { for (const k in res) if (RES.includes(k)) S.res[k] += res[k]; };
const lordPower = l => Math.round(80 * l.lvl * l.lvl + 100 * l.lvl);
function power() {
  let p = 0;
  for (const b of S.town) if (b) p += b.level * 10;
  for (const b of S.fields) if (b) p += b.level * 6;
  const f = S.wall.forts;
  p += S.wall.level * 12 + f.tower * 3 + f.spike * 0.3 + f.abatis * 0.5;
  for (const k in S.tech) p += S.tech[k] * 15;
  p += armyPower(allPlayerTroops());
  return Math.round(p);
}
function homeDefTroops() {
  const t = copy(S.troops);
  for (const g of S.garrison) addTroops(t, g.troops);
  return t;
}
function playerDefensePower() {
  const f = S.wall.forts;
  return armyPower(homeDefTroops()) * (1 + 0.05 * S.wall.level) + f.tower * 6 + f.spike * 0.6 + f.abatis * 0.8;
}

/* ============================================================
   Chat, reports, quests
   ============================================================ */
function lordTag(l) {
  const a = l.al && alById(l.al);
  return (a ? `[${a.tag}] ` : '') + l.name;
}
function playerTag() {
  const a = S.player.al && alById(S.player.al);
  return (a ? `[${a.tag}] ` : '') + S.player.name;
}
function fillLine(s) {
  return s.replace('{p}', S.player.name).replace('{home}', `${HOME_X},${HOME_Y}`).replace('{n}', randInt(2, 9))
    .replace('{xy}', `${randInt(1, MAP_W - 2)},${randInt(1, MAP_H - 2)}`);
}
function pushChat(ch, who, text, cls, color) {
  const log = S.chat[ch];
  log.push({ t: S.time, who, text, cls: cls || '', color: color || '' });
  if (log.length > 70) log.splice(0, log.length - 70);
}
const sysLog = text => pushChat('sys', '', text, 'sys');
const lordColor = l => { const a = l.al && alById(l.al); return a ? a.color : '#b9b3a3'; };
const lordSay = (ch, l, text) => pushChat(ch, lordTag(l), text, '', lordColor(l));

function addReport(r) {
  r.id = S.seq++; r.time = S.time; r.read = false;
  S.reports.unshift(r);
  if (S.reports.length > 60) S.reports.length = 60;
}
function grant(reward) {
  gain(reward);
  if (reward.troops) addTroops(S.troops, reward.troops);
}
function checkQuest() {
  const q = QUESTS[S.quest.idx];
  if (q && !S.quest.ready && q.check()) {
    S.quest.ready = true;
    toast(`📌 Quest complete: ${q.title}. Claim your reward.`, 'good');
  }
}
function claimQuest() {
  const q = QUESTS[S.quest.idx];
  if (!q || !S.quest.ready) return fail('That quest is not finished yet.');
  grant(q.reward);
  sysLog(`Quest complete: ${q.title}.`);
  S.quest.idx++; S.quest.ready = false;
  checkQuest();
  return OK;
}
function testSupplies() {
  if (!TESTING || S.mp) return fail('Not in this copy of the game.');
  gain({ food: 5000, wood: 5000, stone: 5000, iron: 5000, gold: 3000 });
  S.pop += 300;
  toast('🎁 Testing supplies delivered.', 'good');
  sysLog('A supply train for testing arrived.');
}

/* ============================================================
   Construction
   ============================================================ */
function buildTime(type, toLevel) {
  return BUILDINGS[type].time * 1000 * PACE * Math.pow(TIME_GROWTH, toLevel - 1) * Math.max(0.5, 1 - 0.05 * tech('engineering'));
}
/* Returns the reason a build/upgrade is not allowed (ignoring cost and builders), or null. */
function buildBlock(zone, idx, type) {
  const d = BUILDINGS[type], b = plotOf(zone, idx);
  const to = (b ? b.level : 0) + 1;
  if (b && b.type !== type) return 'That plot is already taken.';
  if (S.builds.some(q => q.zone === zone && q.idx === idx)) return 'Work is already under way here.';
  if (to > MAX_LEVEL) return 'Already at the highest level.';
  if (type !== 'keep' && to > bLevel('keep')) return `Raise your Keep to level ${to} first.`;
  for (const r in (d.req || {})) if (bLevel(r) < d.req[r]) return `Requires ${BUILDINGS[r].name} level ${d.req[r]}.`;
  if (!b && d.unique && countB(type) > 0) return `You may only have one ${d.name}.`;
  return null;
}
function startBuild(zone, idx, type) {
  const block = buildBlock(zone, idx, type);
  if (block) return fail(block);
  if (S.builds.length >= BUILD_SLOTS) return fail('Both of your builders are busy.');
  const b = plotOf(zone, idx), to = (b ? b.level : 0) + 1;
  const cost = buildCost(type, to);
  if (!canAfford(cost)) return fail('Not enough resources.');
  pay(cost);
  if (!b) (zone === 'town' ? S.town : S.fields)[idx] = { type, level: 0 };
  S.builds.push({ zone, idx, type, to, start: S.time, end: S.time + buildTime(type, to) });
  return OK;
}
function completeBuild(b) {
  const d = BUILDINGS[b.type];
  if (b.zone === 'wall') S.wall.level = b.to;
  else (b.zone === 'town' ? S.town : S.fields)[b.idx].level = b.to;
  toast(`${d.icon} ${d.name} is now level ${b.to}.`, 'good');
  sysLog(`${d.name} reached level ${b.to}.`);
}

/* ============================================================
   Training, fortifications, studies, market
   ============================================================ */
const fortTime = f => FORTS[f].time * 1000 * PACE;
const trainTime = u => UNITS[u].time * 1000 * PACE * Math.max(0.4, 1 - 0.06 * (Math.max(1, bLevel(UNITS[u].from)) - 1));
function maxTrain(u) {
  const d = UNITS[u];
  let n = Math.floor(S.pop / (d.pop || 1));
  for (const k in d.cost) n = Math.min(n, Math.floor(S.res[k] / d.cost[k]));
  return Math.max(0, n);
}
function trainUnits(u, count) {
  const d = UNITS[u];
  count = Math.floor(count);
  if (!(count > 0)) return fail('Enter how many to train.');
  if (bLevel(d.from) < d.lvl) return fail(`Requires ${BUILDINGS[d.from].name} level ${d.lvl}.`);
  if (S.training.length >= TRAIN_SLOTS) return fail('The training queue is full.');
  const cost = {};
  for (const k in d.cost) cost[k] = d.cost[k] * count;
  if (!canAfford(cost)) return fail('Not enough resources.');
  const pop = (d.pop || 1) * count;
  if (S.pop < pop) return fail('Not enough idle people. Build or upgrade Dwellings.');
  pay(cost); S.pop -= pop;
  S.training.push({ key: u, count, total: count, per: trainTime(u), next: 0 });
  return OK;
}
function fortSpaceUsed() {
  let s = 0;
  for (const f in FORTS) s += (S.wall.forts[f] || 0) * FORTS[f].space;
  for (const q of S.fortQueue) s += q.count * FORTS[q.key].space;
  return s;
}
function maxFort(f) {
  const d = FORTS[f];
  let n = Math.floor((wallSpace(S.wall.level) - fortSpaceUsed()) / d.space);
  for (const k in d.cost) n = Math.min(n, Math.floor(S.res[k] / d.cost[k]));
  return Math.max(0, n);
}
function buildFort(f, count) {
  const d = FORTS[f];
  count = Math.floor(count);
  if (!(count > 0)) return fail('Enter how many to build.');
  if (S.wall.level < d.lvl) return fail(`Requires Walls level ${d.lvl}.`);
  if (S.fortQueue.length >= TRAIN_SLOTS) return fail('The wall crews have a full list already.');
  if (fortSpaceUsed() + count * d.space > wallSpace(S.wall.level)) return fail('Not enough room on the walls. Upgrade them for more space.');
  const cost = {};
  for (const k in d.cost) cost[k] = d.cost[k] * count;
  if (!canAfford(cost)) return fail('Not enough resources.');
  pay(cost);
  S.fortQueue.push({ key: f, count, total: count, per: fortTime(f), next: 0 });
  return OK;
}
function processQueue(q, onUnit, onDone) {
  while (q.length) {
    const it = q[0];
    if (!it.next) it.next = S.time + it.per;
    if (S.time < it.next) break;
    onUnit(it);
    it.count--;
    if (it.count <= 0) {
      q.shift();
      onDone(it);
      if (q.length) q[0].next = it.next + q[0].per;
    } else it.next += it.per;
  }
}
function startResearch(k) {
  const to = tech(k) + 1, ac = bLevel('academy');
  if (!ac) return fail('Build a Scriptorium first.');
  if (S.researching) return fail('Your scholars are already at work.');
  if (to > MAX_LEVEL) return fail('There is nothing more to learn here.');
  if (to > ac) return fail(`Upgrade the Scriptorium to level ${to} first.`);
  const cost = researchCost(k, to);
  if (!canAfford(cost)) return fail('Not enough resources.');
  pay(cost);
  S.researching = { k, to, start: S.time, end: S.time + researchTime(k, to) };
  return OK;
}
function marketQuote(mode, r, amt) {
  const L = bLevel('market'), v = amt * MARKET_VAL[r] * 0.1;
  return mode === 'sell' ? Math.floor(v * (0.5 + 0.04 * L)) : Math.ceil(v * (1.6 - 0.05 * L));
}
function marketTrade(mode, r, amt) {
  if (!bLevel('market')) return fail('Build a Market first.');
  const q = marketQuote(mode, r, amt);
  if (mode === 'sell') {
    if (S.res[r] < amt) return fail(`You do not have ${fmt(amt)} ${RES_INFO[r].name.toLowerCase()} to sell.`);
    S.res[r] -= amt; S.res.gold += q;
  } else {
    if (S.res.gold < q) return fail('Not enough gold.');
    S.res.gold -= q; S.res[r] += amt;
  }
  return OK;
}

/* ============================================================
   Marches
   ============================================================ */
const marchLimit = () => bLevel('muster') ? bLevel('muster') + 1 : 0;
const playerMarches = () => S.marches.filter(m => m.who === 'player');
function travelTime(x, y, troops) {
  let sp = Infinity;
  for (const u in troops) if (troops[u] > 0) sp = Math.min(sp, UNITS[u].speed);
  if (!isFinite(sp)) return 0;
  return Math.max(5000, distHome(x, y) / (sp * (1 + 0.08 * tech('logistics'))) * 60000) * SLOW;
}
function sendMarch(kind, x, y, sel) {
  const tile = tileAt(x, y);
  if (!tile) return fail('No such place.');
  if (!bLevel('muster')) return fail('Build a Muster Field before sending armies out.');
  if (playerMarches().length >= marchLimit()) return fail('All your marches are in use. Upgrade the Muster Field for more.');
  const troops = {};
  let n = 0;
  for (const u in sel) {
    const c = Math.floor(sel[u]) || 0;
    if (c <= 0) continue;
    if (c > (S.troops[u] || 0)) return fail('You do not have that many troops at home.');
    troops[u] = c; n += c;
  }
  if (!n) return fail('Choose which troops to send.');
  if (kind === 'scout' && Object.keys(troops).some(u => u !== 'scout')) return fail('Only Outriders can scout.');
  if (n > marchCap(bLevel('muster'))) return fail(`Your Muster Field can only marshal ${fmt(marchCap(bLevel('muster')))} troops per march.`);
  if (tile.t === 'home' || tile.t === 'plain' || (tile.t === 'seat' && !humanAt(tile))) return fail('There is nothing there to march on.');
  const foe = humanAt(tile);                            // another player's city
  if (foe) { const why = Net.barred(kind, foe); if (why) return fail(why); }
  if (kind === 'attack') {
    if (tile.owner === 'player') return fail('That land is already yours.');
    if (S.mp && tile.owner && tile.owner[0] === 'H') {
      const wait = Net.landWait(tIdx(x, y));
      if (wait) return fail(`That land changed hands a little while ago. Its holder cannot be driven off it for another ${wait} min.`);
    }
    if (tile.t === 'camp' && tile.respawnAt) return fail('That camp is already ashes. Raiders will return in time.');
    if (tile.t === 'city') {
      const st = stanceTo(lordById(tile.lord));
      if (st === 'ally') return fail('You cannot attack a member of your own alliance.');
      if (st === 'friendly') return fail('Your alliance has a pact with theirs. End it before attacking.');
    }
  }
  for (const u in troops) S.troops[u] -= troops[u];
  const dur = travelTime(x, y, troops);
  const m = { id: S.seq++, kind, who: 'player', fx: HOME_X, fy: HOME_Y, tx: x, ty: y, start: S.time, end: S.time + dur, troops };
  S.marches.push(m);
  if (foe) { m.foe = foe.pid; if (kind === 'attack') Net.declare(m); }
  if (kind === 'attack' && (tile.t === 'city' || foe) && S.time < S.truceUntil) {
    S.truceUntil = S.time;
    sysLog('By marching on another lord you have broken the truce.');
  }
  return OK;
}
function sendReturn(m, troops, loot) {
  if (!countTroops(troops)) return;
  S.marches.push({
    id: S.seq++, kind: 'return', who: 'player', fx: m.tx, fy: m.ty, tx: HOME_X, ty: HOME_Y,
    start: S.time, end: S.time + (m.end - m.start), troops, loot: loot || {},
  });
}
const raidVisible = m => m.heralded || bLevel('watchtower') >= 1 || (m.end - S.time) < 20000;

function arrive(m) {
  switch (m.kind) {
    case 'attack': return resolveAttack(m);
    case 'scout': return resolveScout(m);
    case 'return': return resolveReturn(m);
    case 'raid': return resolveRaid(m);
    case 'reinforce': return resolveReinforce(m);
    case 'aid': return resolveAid(m);
    case 'support': return resolveSupport(m);
  }
}
function resolveReturn(m) {
  addTroops(S.troops, m.troops);
  gain(m.loot || {});
  const any = RES.some(r => (m.loot || {})[r] > 0);
  toast(any ? '↩ Your army is home with plunder.' : '↩ Your troops have returned home.', 'good');
}
function resolveReinforce(m) {
  const l = lordById(m.who);
  S.garrison.push({ lord: l.id, troops: m.troops, start: S.time, until: S.time + GARRISON_MS });
  toast(`🛡 ${l.name}'s troops have arrived to garrison your city.`, 'good');
  sysLog(`Reinforcements from ${l.name} (${fmt(countTroops(m.troops))} troops) took up posts on your walls.`);
}
function resolveAid(m) {
  const l = lordById(m.who);
  gain(m.loot);
  toast(`📦 A supply train from ${l.name} has arrived.`, 'good');
  sysLog(`Supplies arrived from ${l.name}.`);
}

/* ============================================================
   Battle
   ============================================================ */
function settle(s) {
  const k = Math.floor(s.pool / s.d.hp);
  if (k > 0) { s.n = Math.max(0, s.n - k); s.pool -= k * s.d.hp; }
}
function volley(from, to, atkMul, defMul, wallMit, firstOnly) {
  const dmg = to.map(() => 0);
  for (const s of from) {
    if (s.n <= 0 || (firstOnly && !s.d.first)) continue;
    let wsum = 0;
    const w = to.map(t => {
      if (t.n <= 0) return 0;
      let x = t.n * t.d.hp;
      if (t.d.type === 'fort') x *= s.d.type === 'siege' ? 3 : 0.25;
      wsum += x;
      return x;
    });
    if (!wsum) continue;
    const base = s.n * s.d.atk * atkMul * rand(0.9, 1.1);
    for (let i = 0; i < to.length; i++) {
      if (!w[i]) continue;
      const t = to[i];
      const c = (COUNTER[s.d.type] && COUNTER[s.d.type][t.d.type]) || 1;
      let d = base * (w[i] / wsum) * c * (40 / (40 + t.d.def * defMul));
      if (t.d.type !== 'fort') d *= 1 - wallMit;
      dmg[i] += d;
    }
  }
  return dmg;
}
function trapDamage(stacks, total, wf) {
  let ws = 0;
  const w = stacks.map(s => { const x = s.n * wf(s); ws += x; return x; });
  if (!ws) return;
  stacks.forEach((s, i) => { s.pool += total * w[i] / ws; settle(s); });
}
/* A = { troops, atkMul, defMul }  D = { troops, atkMul, defMul, wallLevel, forts } */
function resolveBattle(A, D) {
  const mk = troops => Object.keys(troops).filter(u => troops[u] > 0 && UNITS[u])
    .map(u => ({ u, d: UNITS[u], n: troops[u], n0: troops[u], pool: 0 }));
  const as = mk(A.troops), ds = mk(D.troops);
  const f0 = Object.assign({ spike: 0, abatis: 0, tower: 0 }, D.forts || {});
  const fortsLeft = copy(f0);
  let towers = null;
  if (f0.tower > 0) { towers = { u: 'tower', d: TOWER_STACK, n: f0.tower, n0: f0.tower, pool: 0 }; ds.push(towers); }
  const wl = D.wallLevel || 0, rams = A.troops.ram || 0;
  const wallMit = wl > 0 ? Math.min(0.5, 0.05 * wl) * (1 - Math.min(1, rams / (wl * 4))) : 0;
  const alive = st => st.some(s => s.n > 0);
  const apply = (st, dmg) => st.forEach((s, i) => { s.pool += dmg[i]; settle(s); });
  const aMul = A.atkMul || 1, aDef = A.defMul || 1, dMul = D.atkMul || 1, dDef = D.defMul || 1;
  let rounds = 0;
  if (alive(as) && alive(ds)) {
    const aCount = as.reduce((s, x) => s + x.n, 0);
    if (f0.spike > 0) {
      const used = Math.min(f0.spike, Math.ceil(aCount / 3));
      trapDamage(as, used * FORTS.spike.dmg, s => s.d.type === 'cav' ? 0.5 : s.d.type === 'siege' ? 0.2 : 1);
      fortsLeft.spike -= used;
    }
    if (f0.abatis > 0) {
      const horse = as.filter(s => s.d.type === 'cav' || s.d.type === 'scout');
      const cav = horse.reduce((s, x) => s + x.n, 0);
      if (cav > 0) {
        const used = Math.min(f0.abatis, Math.ceil(cav / 2));
        trapDamage(horse, used * FORTS.abatis.dmg, () => 1);
        fortsLeft.abatis -= used;
      }
    }
    // opening volley: bowmen, engines and towers only
    let da = volley(as, ds, aMul, dDef, wallMit, true), dd = volley(ds, as, dMul, aDef, 0, true);
    apply(ds, da); apply(as, dd);
    while (rounds < 20 && alive(as) && alive(ds)) {
      rounds++;
      da = volley(as, ds, aMul, dDef, wallMit, false);
      dd = volley(ds, as, dMul, aDef, 0, false);
      apply(ds, da); apply(as, dd);
    }
  }
  const out = { win: alive(as) && !alive(ds) ? 'att' : 'def', rounds, wallMit, aLeft: {}, aLost: {}, dLeft: {}, dLost: {}, fortsLeft };
  for (const s of as) { if (s.n > 0) out.aLeft[s.u] = s.n; if (s.n0 > s.n) out.aLost[s.u] = s.n0 - s.n; }
  for (const s of ds) {
    if (s === towers) continue;
    if (s.n > 0) out.dLeft[s.u] = s.n;
    if (s.n0 > s.n) out.dLost[s.u] = s.n0 - s.n;
  }
  if (towers) fortsLeft.tower = towers.n;
  return out;
}
function takeLoot(pool, carry, frac) {
  const avail = {};
  let total = 0;
  for (const r of RES) { avail[r] = Math.floor((pool[r] || 0) * (frac || 1)); total += avail[r]; }
  const f = total > carry ? carry / Math.max(1, total) : 1;
  const loot = {};
  for (const r of RES) { const x = Math.floor(avail[r] * f); if (x > 0) { loot[r] = x; pool[r] -= x; } }
  return loot;
}
const fortDiff = (a, b) => { const o = {}; for (const k in a) if (a[k] - (b[k] || 0) > 0) o[k] = a[k] - (b[k] || 0); return o; };

function resolveAttack(m) {
  const tile = tileAt(m.tx, m.ty);
  if (tile.t === 'seat') return S.mp && m.foe ? Net.arrive(m) : sendReturn(m, m.troops, {});     // another player's walls: the server has their garrison
  const pA = { troops: m.troops, atkMul: 1 + 0.05 * tech('weapons'), defMul: 1 + 0.05 * tech('armor') };
  let D, name, lord = null, rival = null, kind;
  if (tile.t === 'camp') {
    kind = 'camp'; name = `Raider Camp (Lv ${tile.lvl})`;
    if (tile.respawnAt) {
      addReport({ kind: 'info', icon: '🔥', title: `Only ashes at ${name}`, text: 'Someone burned this camp before your army arrived. Your troops are marching home empty-handed.' });
      return sendReturn(m, m.troops, {});
    }
    D = { troops: tile.troops, wallLevel: 0 };
  } else if (tile.t === 'city') {
    kind = 'city'; lord = lordById(tile.lord); name = `${lord.city}`;
    const k = 1 + 0.02 * lord.lvl;
    D = { troops: lord.troops, atkMul: k, defMul: k, wallLevel: Math.round(lord.lvl), forts: { tower: lord.towers } };
  } else if (LANDS[tile.t]) {
    kind = 'land'; name = `${LANDS[tile.t].name} (Lv ${tile.lvl})`;
    if (tile.owner === 'player') return sendReturn(m, m.troops, {});
    if (tile.owner && tile.owner[0] === 'H') rival = humans().find(p => 'H:' + p.pid === tile.owner) || { name: 'another player' };
    else if (tile.owner) lord = lordById(tile.owner);
    D = { troops: tile.troops || {}, wallLevel: 0 };
  } else return sendReturn(m, m.troops, {});

  const pact = kind === 'city' ? jointFor(lord) : null;       // a lord who promised to march with you
  if (pact) pA.troops = addTroops(copy(m.troops), pact.troops);
  const a0 = copy(pA.troops), d0 = copy(D.troops), f0 = copy(D.forts || {});
  const r = resolveBattle(pA, D);
  const win = r.win === 'att';
  const mine = pact ? settleJoint(m, pact, r, lord, win) : r.aLeft;
  let loot = {}, note = '';
  if (kind === 'camp') {
    tile.troops = r.dLeft;
    if (win) {
      loot = takeLoot(tile.res, carryOf(r.aLeft));
      tile.troops = {}; tile.respawnAt = S.time + CAMP_RESPAWN; tile.scouted = null;
      S.stats.camps++;
      note = 'The camp is burned out. Raiders will drift back in time.';
    }
  } else if (kind === 'city') {
    lord.troops = r.dLeft; lord.towers = r.fortsLeft.tower || 0;
    tile.scouted = null;
    if (win) {
      loot = takeLoot(lord.res, carryOf(r.aLeft), 0.6);
      if (pact) for (const k in loot) loot[k] = Math.floor(loot[k] * 2 / 3);
      S.stats.lordWins++;
      regard(lord, -40, 'You sacked their city');
      note = `${lord.name} will not forget this.`;
      pushChat('world', '⚔', `${playerTag()} sacked ${lord.city}, seat of ${lordTag(lord)}.`, 'news');
      citySacked(lord);
    } else {
      regard(lord, -25, 'You attacked their city');
      note = `${lord.name} held the walls — and now knows your banner.`;
    }
    if (pact) note += ` ${pact.lord.name}'s host fought beside yours${win ? ' and took a third of the plunder' : ''}.`;
    lord.revengeAt = S.time + rand(60000, 150000) * SLOW;
  } else {
    tile.troops = r.dLeft;
    if (win) {
      if (!rival) loot = takeLoot(campLoot(tile.lvl, 0.3), carryOf(r.aLeft));
      tile.scouted = null;
      if (S.landIdx.length < bLevel('keep')) {
        tile.owner = 'player'; tile.troops = {}; tile.respawnAt = 0; tile.capAt = S.time;
        S.landIdx.push(tIdx(m.tx, m.ty));
        S.stats.lands++;
        note = `The land is yours: +${Math.round(LAND_BONUS * tile.lvl * 100)}% ${RES_INFO[LANDS[tile.t].res].name.toLowerCase()} production.`;
        if (rival) note += ` You drove ${rival.name}'s people off it.`;
        if (S.mp) Net.claim(tIdx(m.tx, m.ty));
      } else if (rival) {
        note = `Your Keep is too small to hold another land, so ${rival.name}'s flag still flies there. Raise the Keep to claim more.`;
      } else {
        tile.troops = {}; tile.respawnAt = S.time + CAMP_RESPAWN;
        note = 'The defenders are scattered, but your Keep is too small to hold another land. Raise the Keep to claim more.';
      }
      if (lord) { regard(lord, -20, 'You took land they held'); if (tile.owner === 'player') note += ` ${lord.name} is furious at the loss.`; }
    }
  }
  addReport({
    kind: 'attack', icon: win ? '🏆' : '💀', win, title: `${win ? 'Victory' : 'Defeat'} at ${name}`, text: note,
    data: {
      att: { name: pact ? `${S.player.name} and ${pact.lord.name}` : S.player.name, troops0: a0, lost: r.aLost },
      def: { name: lord && kind === 'city' ? `${lord.name} — ${lord.city}` : name, troops0: d0, lost: r.dLost, forts0: f0, fortsLost: fortDiff(f0, r.fortsLeft) },
      loot, rounds: r.rounds, wallMit: r.wallMit,
    },
  });
  toast(win ? `🏆 Victory at ${name}!` : `💀 Your army was beaten at ${name}.`, win ? 'good' : 'bad');
  sendReturn(m, mine, loot);
}

function resolveScout(m) {
  const tile = tileAt(m.tx, m.ty), n = m.troops.scout || 0;
  if (tile.t === 'seat') return S.mp && m.foe ? Net.arrive(m) : sendReturn(m, m.troops, {});
  let name, lvl, troops, res = null, wall = 0, towers = 0, lord = null;
  if (tile.t === 'city') {
    lord = lordById(tile.lord); name = lord.city; lvl = lord.lvl; troops = lord.troops; res = lord.res;
    wall = Math.round(lord.lvl); towers = lord.towers;
  } else if (tile.t === 'camp') {
    name = `Raider Camp (Lv ${tile.lvl})`; lvl = tile.lvl; troops = tile.troops; res = tile.res;
  } else if (LANDS[tile.t]) {
    name = `${LANDS[tile.t].name} (Lv ${tile.lvl})`; lvl = tile.lvl; troops = tile.troops || {};
  } else return sendReturn(m, m.troops, {});
  const chance = clamp(0.55 + (n - lvl * 2) / (lvl * 8), 0.1, 0.97);
  if (Math.random() < chance) {
    const fl = {};
    if (res) for (const r of RES) fl[r] = Math.floor(res[r] || 0);
    const intel = { time: S.time, troops: copy(troops), res: res ? fl : null, wall, towers };
    tile.scouted = intel;
    S.stats.scouts++;
    addReport({ kind: 'scout', icon: '👁️', win: true, title: `Scouting report: ${name}`, text: `Your outriders slipped in and out of ${name} unseen.`, data: { intel } });
    toast(`👁️ Your scouts report back from ${name}.`, 'good');
    sendReturn(m, m.troops, {});
  } else {
    const lost = Math.ceil(n * 0.6);
    if (lord) regard(lord, -5, 'Your scouts were caught at their walls');
    addReport({ kind: 'scout', icon: '👁️', win: false, title: `Scouts caught at ${name}`, text: `${lost} of your ${n} outriders were ridden down before they saw anything. Stronger places keep sharper watch — send more next time.` });
    toast(`Your scouts were caught at ${name}.`, 'bad');
    sendReturn(m, { scout: n - lost }, {});
  }
}

function resolveRaid(m) {
  const lord = lordById(m.who);
  const def = homeDefTroops(), f0 = copy(S.wall.forts);
  const k = 1 + 0.02 * lord.lvl;
  const r = resolveBattle(
    { troops: m.troops, atkMul: k, defMul: k },
    { troops: def, atkMul: 1 + 0.05 * tech('weapons'), defMul: 1 + 0.05 * tech('armor'), wallLevel: S.wall.level, forts: S.wall.forts });
  for (const u in def) {
    const ratio = def[u] > 0 ? (r.dLeft[u] || 0) / def[u] : 1;
    if (S.troops[u]) S.troops[u] = Math.round(S.troops[u] * ratio);
    for (const g of S.garrison) if (g.troops[u]) g.troops[u] = Math.round(g.troops[u] * ratio);
  }
  S.wall.forts = r.fortsLeft;
  const held = r.win === 'def';
  let loot = {}, note;
  if (held) {
    S.stats.defended++;
    const salvage = Math.round(armyPower(r.aLost) * 3) * (m.defied ? 2 : 1);
    S.res.gold += salvage;
    note = `Your walls held. Arms stripped from the fallen were sold for ${fmt(salvage)} gold.`;
    if (m.defied) note += ` ${lord.name} came for tribute and left with nothing. They will not ask again soon.`;
    if (m.league) note += ' The League has lost heart.';
  } else {
    loot = takeLoot(S.res, carryOf(r.aLeft), 0.3);
    note = 'The city was plundered. Keep troops at home, raise your walls and fill them with traps and towers — or find allies.';
  }
  addReport({
    kind: 'defense', icon: held ? '🛡️' : '🔥', win: held, title: held ? `Attack by ${lord.name} repelled` : `${lord.name} sacked your city`, text: note,
    data: {
      att: { name: `${lordTag(lord)} — ${lord.city}`, troops0: copy(m.troops), lost: r.aLost },
      def: { name: `${S.player.name} — ${S.city.name}`, troops0: def, lost: r.dLost, forts0: f0, fortsLost: fortDiff(f0, r.fortsLeft) },
      loot, lootLost: !held, rounds: r.rounds, wallMit: r.wallMit,
    },
  });
  toast(held ? `🛡️ You repelled ${lord.name}'s attack!` : `🔥 ${lord.name} has plundered your city!`, held ? 'good' : 'bad');
  sysLog(held ? `${lord.name}'s attack broke against your walls.` : `${lord.name} plundered your city.`);
  raidAftermath(m, lord, held);
  if (S.player.al) {
    const mates = alMembers(S.player.al);
    if (mates.length) lordSay('ally', pick(mates), held ? `Well held, ${S.player.name}.` : `We heard, ${S.player.name}. Next time call for reinforcements early.`);
  }
}

/* ============================================================
   Rival lords
   ============================================================ */
const relKey = (a, b) => a < b ? a + '|' + b : b + '|' + a;
function relation(a, b) {
  if (!a || !b) return 'neutral';
  if (a === b) return 'ally';
  return S.rel[relKey(a, b)] || 'neutral';
}
const stanceTo = l => relation(S.player.al, l.al);
const hostileTo = l => { const s = stanceTo(l); return s !== 'ally' && s !== 'friendly'; };

/* o.press scales an ordinary raid; o.power sets the size outright (a League host); o.dur, o.league, o.defied mark the march. */
function launchRaid(lord, o) {
  o = o || {};
  const pool = {};
  for (const u in lord.troops) if (u !== 'scout' && lord.troops[u] > 0) pool[u] = lord.troops[u];
  const lp = armyPower(pool);
  let troops;
  if (o.power) {
    // a League host: every member sends levies and the war chest hires the rest
    const shape = lordTroops(Math.max(lord.lvl, 5));
    delete shape.scout;
    troops = scaleTroops(shape, o.power / armyPower(shape));
  } else {
    if (lp < 8) return false;
    // Raids are sized against what the city can field: usually a fair test, now and then a hard one.
    // The longer the marches have known you the harder they press, and a lord too small to trouble
    // you alone brings banners from the rest of their alliance.
    const grudge = Math.min(0.3, Math.max(0, S.time - S.truceUntil) / 6000000);
    const press = (Math.random() < 0.15 ? rand(1.0, 1.25) : rand(0.5, 1.0)) * (o.press || 1) + grudge;
    let cap = lp * 0.7;
    if (lord.al) for (const x of alMembers(lord.al)) if (x !== lord) cap += armyPower(x.troops) * 0.2;
    const target = Math.min(Math.max(12 + 2 * lord.lvl, playerDefensePower() * press), cap);
    troops = scaleTroops(pool, target / lp);
  }
  if (!countTroops(troops)) return false;
  // high walls bring out the rams, and a wall full of towers brings trebuchets
  if (S.wall.level >= 4 && (o.power || lord.lvl >= 4)) troops.ram = Math.max(1, Math.round(S.wall.level * rand(0.6, o.power ? 2.4 : 1.6)));
  if (o.power && S.wall.forts.tower >= 8) troops.treb = Math.round(S.wall.forts.tower / 6);
  const dur = o.dur || Math.max(75000, distHome(lord.x, lord.y) / 6 * 60000) * SLOW;      // the further off they live, the longer the road
  const m = { id: S.seq++, kind: 'raid', who: lord.id, fx: lord.x, fy: lord.y, tx: HOME_X, ty: HOME_Y, start: S.time, end: S.time + dur, troops, seen: false };
  if (o.league) m.league = true;
  if (o.defied) m.defied = true;
  S.marches.push(m);
  if (!o.league && !o.defied && lord.trait === 'honour' && Math.random() < 0.6) sendHerald(lord, m);
  return m;
}
/* How far a house's arm reaches, in leagues: a hedge lord troubles only its neighbours, a great house can strike
   across a third of the island. */
const lordReach = l => 7 + 1.5 * l.lvl;
/* How much a lord minds you, for the distance between you: 1 on your doorstep, fading toward the end of their
   reach and nothing beyond it. War, or a wrong to avenge, lengthens the arm (stretch). */
function nearness(l, stretch) {
  const d = distHome(l.x, l.y), r = lordReach(l) * (stretch || 1);
  return d >= r ? 0 : Math.pow(1 - d / r, 1.5);
}
function pickRaider() {
  const c = S.lords.filter(l => hostileTo(l) && S.time >= (l.peaceUntil || 0) && !leagueHas(l));   // paid-off lords keep their word; League lords march with the League
  if (!c.length) return null;
  // Nobody marches the length of the island to raid a stranger: each lord weighs the road to you against their own reach.
  const w = c.map(l => {
    let x = nearness(l, stanceTo(l) === 'war' ? 1.5 : 1);
    if (stanceTo(l) === 'war') x *= 5;
    if (l.att < -20) x *= 3;
    const a = l.al && alById(l.al);
    if (a && a.temper === 'warlike') x *= 1.6;
    if (a && a.temper === 'peaceful') x *= 0.35;
    return x;
  });
  const sum = w.reduce((s, x) => s + x, 0);
  if (!(sum > 0)) return null;                        // nobody hostile lives near enough to bother
  let roll = Math.random() * sum;
  for (let i = 0; i < c.length; i++) { roll -= w[i]; if (w[i] > 0 && roll <= 0) return c[i]; }
  return c[w.lastIndexOf(Math.max(...w))];
}
function scheduleNextRaid() {
  let base = rand(300000, 540000) * SLOW * 0.85;
  base *= S.player.al ? 1.3 : 0.8;
  if (S.player.al && S.alliances.some(a => relation(S.player.al, a.id) === 'war')) base *= 0.75;
  S.nextRaidAt = S.time + base;
}
function worldFlavor() {
  S.nextFlavorAt = S.time + rand(16000, 38000);
  if (Math.random() < 0.3) {
    const a = pick(S.lords);
    const foes = S.lords.filter(l => l !== a && !['ally', 'friendly'].includes(relation(a.al, l.al)));
    if (!foes.length) return;
    const b = pick(foes);
    const aWins = Math.random() < 0.5 + (a.lvl - b.lvl) * 0.06;
    const w = aWins ? a : b, l = aWins ? b : a;
    w.lvl = Math.min(10, w.lvl + 0.03); l.lvl = Math.max(1, l.lvl - 0.02);
    pushChat('world', '⚔', `${lordTag(w)} ${pick(SKIRMISH)} ${lordTag(l)}.`, 'news');
  } else lordSay('world', pick(S.lords), fillLine(pick(WORLD_CHAT)));
}
function allyFlavor() {
  S.nextAllyChatAt = S.time + rand(35000, 80000);
  const mates = alMembers(S.player.al);
  if (mates.length) lordSay('ally', pick(mates), fillLine(pick(ALLY_CHAT)));
}
function aiTick() {
  const me = power();
  S.aiN = (S.aiN || 0) + 1;
  const mend = S.aiN % SLOW === 0;                    // the houses grow, re-arm and cool their tempers at the world's slower pace
  for (const l of S.lords) {
    if (mend) {
      l.lvl = Math.min(10, l.lvl + 0.0006 + (lordPower(l) < me * 0.6 && nearness(l, 2) > 0 ? 0.0012 : 0));   // houses in your shadow arm faster
      const full = lordTroops(l.lvl);
      for (const u in full) l.troops[u] = Math.min(full[u], (l.troops[u] || 0) + Math.max(1, Math.ceil(full[u] * 0.012)));
      const fr = campLoot(l.lvl, 3);
      for (const r in fr) l.res[r] = Math.min(fr[r], (l.res[r] || 0) + fr[r] * 0.01);
      if (l.towers < Math.round(l.lvl * 2) && Math.random() < 0.1) l.towers++;
      if (l.att < l.base) l.att = Math.min(l.base, l.att + 0.15);
      else if (l.att > l.base + 1 && stanceTo(l) !== 'ally') l.att -= 0.03;           // goodwill fades unless you keep it up
    }
    if (l.revengeAt && S.time >= l.revengeAt) {
      l.revengeAt = 0;
      // a wronged lord will ride a long way to answer it, but not the length of the island
      if (hostileTo(l) && S.time >= (l.peaceUntil || 0) && nearness(l, 2.5) > 0) launchRaid(l);
    }
  }
  for (const t of S.map) {
    if (!t.respawnAt || S.time < t.respawnAt) continue;
    t.respawnAt = 0; t.scouted = null;
    if (t.t === 'camp') { t.troops = campTroops(t.lvl); t.res = campLoot(t.lvl); }
    else if (LANDS[t.t] && !t.owner) t.troops = campTroops(t.lvl, 0.6);
  }
  if (S.time >= S.truceUntil) {
    if (!S.truceOver) {
      S.truceOver = true;
      S.nextRaidAt = S.time + rand(50000, 110000) * SLOW;
      toast('🕊 The newcomer\'s truce has ended. Other lords may now march on you.', 'bad');
      sysLog('The truce has ended. Your city can now be attacked.');
    } else if (S.time >= S.nextRaidAt) {
      scheduleNextRaid();
      const l = pickRaider();
      if (l) launchRaid(l);
    }
  }
  if (S.time >= S.nextFlavorAt) worldFlavor();
  if (S.player.al && S.time >= S.nextAllyChatAt) allyFlavor();
  diploTick();
}

/* ============================================================
   Alliances
   ============================================================ */
const playerAl = () => S.player.al ? alById(S.player.al) : null;
const isLeader = () => S.player.role === 'leader';
function alLeader(a) {
  if (a.leader === 'player') return null;
  return alMembers(a.id).sort((x, y) => y.lvl - x.lvl)[0] || null;
}
function alPower(id) {
  let p = alMembers(id).reduce((s, l) => s + lordPower(l), 0);
  if (S.player.al === id) p += power();
  return p;
}
const alCount = id => alMembers(id).length + (S.player.al === id ? 1 : 0);
function recallAlliedRaids() {
  const before = S.marches.length;
  S.marches = S.marches.filter(m => !(m.kind === 'raid' && !hostileTo(lordById(m.who))));
  if (S.marches.length < before) sysLog('An army marching on you has turned back — its lord now stands with you.');
}
function applyAlliance(id) {
  const a = alById(id);
  if (!bLevel('embassy')) return fail('Build an Envoy Hall first.');
  if (S.player.al) return fail('Leave your current alliance first.');
  if (power() < a.minPower) return fail(`${a.name} only takes lords with at least ${fmt(a.minPower)} power.`);
  const mem = alMembers(id);
  const avg = mem.reduce((s, l) => s + l.att, 0) / Math.max(1, mem.length);
  if (avg < -35) return fail(`${a.name} has not forgotten your raids on its members.`);
  joinAlliance(a);
  return OK;
}
function joinAlliance(a) {
  S.player.al = a.id; S.player.role = 'member';
  for (const l of alMembers(a.id)) l.att = Math.max(l.att, 45);
  recallAlliedRaids();
  pushChat('world', '📣', `${S.player.name} has sworn to ${a.name} [${a.tag}].`, 'news');
  const lead = alLeader(a);
  if (lead) lordSay('ally', lead, fillLine(pick(ALLY_WELCOME)));
  S.nextAllyChatAt = S.time + 15000;
  toast(`🛡️ You have joined ${a.name}.`, 'good');
}
function foundAlliance(name, tag) {
  name = String(name || '').trim(); tag = String(tag || '').trim().toUpperCase();
  if (!bLevel('embassy')) return fail('Build an Envoy Hall first.');
  if (S.player.al) return fail('Leave your current alliance first.');
  if (name.length < 3 || name.length > 30) return fail('Give your alliance a name of 3 to 30 letters.');
  if (!/^[A-Z0-9]{2,4}$/.test(tag)) return fail('The tag must be 2 to 4 letters or digits.');
  if (S.alliances.some(a => a.tag === tag)) return fail('Another alliance already flies that tag.');
  if (S.res.gold < FOUND_COST) return fail(`Founding an alliance costs ${fmt(FOUND_COST)} gold.`);
  S.res.gold -= FOUND_COST;
  S.alliances.push({ id: 'p', name, tag, color: '#e3b341', minPower: 0, temper: 'yours', leader: 'player', player: true, desc: 'Your own banner.' });
  S.player.al = 'p'; S.player.role = 'leader';
  pushChat('world', '📣', `${S.player.name} has raised a new banner: ${name} [${tag}].`, 'news');
  toast(`🛡️ ${name} is founded. Invite lords to your banner.`, 'good');
  return OK;
}
function leaveAlliance() {
  const a = playerAl();
  if (!a) return fail('You are not in an alliance.');
  if (a.player) {
    for (const l of alMembers(a.id)) { l.al = null; l.att = Math.min(l.att, 10); }
    S.alliances = S.alliances.filter(x => x.id !== a.id);
    for (const k of Object.keys(S.rel)) if (k.split('|').includes(a.id)) delete S.rel[k];
    pushChat('world', '📣', `${a.name} [${a.tag}] has been disbanded.`, 'news');
  } else {
    for (const l of alMembers(a.id)) l.att = Math.min(l.att, l.base);
    pushChat('world', '📣', `${S.player.name} has left ${a.name}.`, 'news');
  }
  // allied garrisons go home
  S.garrison = [];
  S.marches = S.marches.filter(m => m.kind !== 'reinforce' && m.kind !== 'aid');
  S.player.al = null; S.player.role = null;
  S.chat.ally = [];
  toast('You stand alone again.', '');
  return OK;
}
function inviteChance(l) {
  if (l.al && alLeader(alById(l.al)) === l) return 0;
  const lp = lordPower(l), me = power();
  let c = 0.4 + l.att / 120 + (me - lp) / (me + lp) * 0.35;
  if (l.al) c *= 0.4; else c += 0.1;
  return clamp(c, 0.03, 0.95);
}
function inviteLord(id) {
  const l = lordById(id), a = playerAl();
  if (!a || !isLeader()) return fail('Only an alliance leader can send invitations.');
  if (l.al === a.id) return fail('Already one of yours.');
  if (S.time < l.inviteAt) return fail(`${l.name} will not hear another envoy so soon.`);
  l.inviteAt = S.time + 120000;
  if (Math.random() < inviteChance(l)) {
    swearTo(l);
    lordSay('ally', l, tone(l, 'oath'));
    toast(`🛡️ ${l.name} has joined your alliance!`, 'good');
    return OK;
  }
  toast(`${l.name} declined your invitation.`, 'bad');
  return { ok: false };
}
function setRelation(otherId, rel) {
  const a = playerAl(), o = alById(otherId);
  if (!a || !isLeader()) return fail('Only an alliance leader can change diplomacy.');
  if (!o || o.id === a.id) return fail('No such alliance.');
  const cur = relation(a.id, o.id), key = relKey(a.id, o.id);
  if (cur === rel) return fail('That is already how things stand.');
  if (S.time < (o.dipAt || 0)) return fail(`${o.name} will not receive another envoy so soon.`);
  o.dipAt = S.time + 60000;
  const mine = alPower(a.id), theirs = Math.max(1, alPower(o.id));
  if (rel === 'war') {
    S.rel[key] = 'war';
    for (const l of alMembers(o.id)) { l.att = Math.min(l.att, -30); regard(l, -6, 'You declared war on their alliance'); }
    pushChat('world', '📣', `${a.name} [${a.tag}] has declared war on ${o.name} [${o.tag}]!`, 'news');
    toast(`⚔ You are now at war with ${o.name}.`, 'bad');
    return OK;
  }
  if (rel === 'neutral') {
    if (cur === 'war' && Math.random() > clamp(0.25 + mine / theirs * 0.4, 0.1, 0.9)) {
      toast(`${o.name} refused your offer of peace.`, 'bad');
      return { ok: false };
    }
    delete S.rel[key];
    pushChat('world', '📣', cur === 'war' ? `${a.name} and ${o.name} have made peace.` : `${a.name} has ended its pact with ${o.name}.`, 'news');
    toast(`You are now neutral toward ${o.name}.`, '');
    return OK;
  }
  if (rel === 'friendly') {
    if (cur === 'war') return fail('Make peace before proposing a pact.');
    let c = 0.2 + mine / theirs * 0.5;
    if (o.temper === 'warlike') c -= 0.25;
    if (o.temper === 'peaceful') c += 0.25;
    if (Math.random() > clamp(c, 0.05, 0.92)) {
      toast(`${o.name} declined a pact. Grow stronger and ask again.`, 'bad');
      return { ok: false };
    }
    S.rel[key] = 'friendly';
    recallAlliedRaids();
    pushChat('world', '📣', `${a.name} and ${o.name} have sealed a pact of friendship.`, 'news');
    toast(`🕊 Pact sealed with ${o.name}.`, 'good');
    return OK;
  }
  return fail('Unknown stance.');
}
const nearestAllies = () => alMembers(S.player.al).sort((a, b) => distHome(a.x, a.y) - distHome(b.x, b.y));
function requestReinforcements() {
  if (!S.player.al) return fail('You have no allies to call on.');
  if (S.time < S.cd.reinforce) return fail('Your allies have only just answered. Give them time.');
  const room = Math.max(0, Math.min(5, bLevel('embassy')) - S.garrison.length - S.marches.filter(m => m.kind === 'reinforce').length);
  if (!room) return fail('Your Envoy Hall cannot quarter any more allied troops. Upgrade it for more.');
  const helpers = nearestAllies().slice(0, room);
  if (!helpers.length) return fail('There is no one in your alliance to answer.');
  for (const l of helpers) {
    const troops = {};
    for (const u in l.troops) if (u !== 'scout') { const c = Math.round(l.troops[u] * 0.2); if (c > 0) troops[u] = c; }
    if (!countTroops(troops)) continue;
    const dur = Math.max(15000, distHome(l.x, l.y) / 11 * 60000) * SLOW;
    S.marches.push({ id: S.seq++, kind: 'reinforce', who: l.id, fx: l.x, fy: l.y, tx: HOME_X, ty: HOME_Y, start: S.time, end: S.time + dur, troops });
    lordSay('ally', l, `Riding for ${S.city.name} now. Hold the gate.`);
  }
  S.cd.reinforce = S.time + 4 * 60000 * SLOW;
  toast('🛡 Your allies are sending troops.', 'good');
  return OK;
}
function requestAid() {
  if (!S.player.al) return fail('You have no allies to ask.');
  if (S.time < S.cd.aid) return fail('Your allies have only just sent supplies.');
  const helpers = nearestAllies().slice(0, 3);
  if (!helpers.length) return fail('There is no one in your alliance to answer.');
  for (const l of helpers) {
    const k = Math.round(l.lvl);
    const loot = { food: 300 * k, wood: 300 * k, stone: 150 * k, iron: 120 * k };
    const dur = Math.max(15000, distHome(l.x, l.y) / 8 * 60000) * SLOW;
    S.marches.push({ id: S.seq++, kind: 'aid', who: l.id, fx: l.x, fy: l.y, tx: HOME_X, ty: HOME_Y, start: S.time, end: S.time + dur, troops: {}, loot });
  }
  lordSay('ally', helpers[0], 'Wagons are on the road to you.');
  S.cd.aid = S.time + 5 * 60000 * SLOW;
  toast('📦 Supply trains are on their way.', 'good');
  return OK;
}
function sendChat(ch, text) {
  text = String(text || '').trim().slice(0, 160);
  if (!text) return;
  if (ch === 'ally' && !S.player.al) return fail('Join an alliance to use alliance chat.');
  if (ch !== 'ally') ch = 'world';
  pushChat(ch, playerTag(), text, 'me', '#f3d488');
  if (S.mp && ch === 'world') Net.say(text);            // the other players hear it too
  chatReply(ch, text);
}
function abandonLand(x, y) {
  const t = tileAt(x, y), i = tIdx(x, y);
  if (!t || t.owner !== 'player') return fail('That land is not yours.');
  t.owner = null; t.troops = campTroops(t.lvl, 0.6); t.scouted = null;
  S.landIdx = S.landIdx.filter(k => k !== i);
  if (S.mp) Net.release(i);
  toast('You have given up the land.', '');
  return OK;
}

/* ============================================================
   Main loop
   ============================================================ */
function processStep(step) {
  const r = rates(), cap = storageCap();
  for (const k of ['food', 'wood', 'stone', 'iron']) {
    const d = r[k] * step / 60000;
    if (d >= 0) { if (S.res[k] < cap) S.res[k] = Math.min(cap, S.res[k] + d); }
    else S.res[k] = Math.max(0, S.res[k] + d);
  }
  S.res.gold += r.gold * step / 60000;
  const pc = popCap();
  if (S.pop < pc) S.pop = Math.min(pc, S.pop + (pc * 0.10 + 10) * step / 60000);

  for (let i = S.builds.length - 1; i >= 0; i--) if (S.builds[i].end <= S.time) completeBuild(S.builds.splice(i, 1)[0]);

  processQueue(S.training,
    it => { S.troops[it.key] = (S.troops[it.key] || 0) + 1; },
    it => { toast(`${UNITS[it.key].icon} ${fmt(it.total)} ${UNITS[it.key].name}${it.total > 1 ? 's' : ''} ready for duty.`, 'good'); });
  processQueue(S.fortQueue,
    it => { S.wall.forts[it.key] = (S.wall.forts[it.key] || 0) + 1; },
    it => { toast(`${FORTS[it.key].icon} ${fmt(it.total)} × ${FORTS[it.key].name} added to the walls.`, 'good'); });

  if (S.researching && S.researching.end <= S.time) {
    const rs = S.researching;
    S.researching = null;
    S.tech[rs.k] = rs.to;
    S.stats.research++;
    toast(`${TECHS[rs.k].icon} ${TECHS[rs.k].name} reached level ${rs.to}.`, 'good');
    sysLog(`Your scholars completed ${TECHS[rs.k].name} ${rs.to}.`);
  }

  if (S.marches.some(m => m.end <= S.time)) {
    const due = S.marches.filter(m => m.end <= S.time).sort((a, b) => a.end - b.end);
    S.marches = S.marches.filter(m => m.end > S.time);
    due.forEach(arrive);
  }
  for (const m of S.marches) {
    if (m.kind !== 'raid' || m.seen || !raidVisible(m)) continue;
    m.seen = true;
    const l = lordById(m.who);
    toast(bLevel('watchtower') ? `🚨 Watchtower: ${l.name} is marching on your city!` : '🚨 An enemy army is at your gates!', 'bad');
    sysLog(bLevel('watchtower') ? `Your watchtower sighted an army from ${l.city} marching on you.` : 'An enemy army appeared at your gates without warning.');
    if (S.player.al) { const mates = alMembers(S.player.al); if (mates.length) lordSay('ally', pick(mates), fillLine(pick(ALLY_ALARM))); }
  }
  for (let i = S.garrison.length - 1; i >= 0; i--) {
    if (S.garrison[i].until > S.time) continue;
    const g = S.garrison.splice(i, 1)[0], l = lordById(g.lord);
    sysLog(`${l.name}'s garrison has marched home.`);
  }
  if (S.replies.length) chatDue();
  if (S.time >= S.nextAi) { S.nextAi = S.time + 5000; aiTick(); }
  checkQuest();
}
function tick(realMs) {
  if (S && S.mp && S.speed !== 1) S.speed = 1;          // on a server nobody can stop the clock
  if (!S || !S.speed) return;
  // A tab left in the background is only woken now and then, so a long gap is played through rather than lost.
  let remain = Math.min(Math.min(realMs, 900000) * (TESTING && !S.mp ? S.speed : Math.min(S.speed, 1)), 900000);
  while (remain > 0) {
    const step = Math.min(remain, 500);
    remain -= step;
    S.time += step;
    processStep(step);
  }
}

/* ============================================================
   Persistence
   ============================================================ */
function save() {
  if (!S) return;
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(S)); } catch (e) { /* storage unavailable */ }
}
/* Make a state the game being played, and tell the rest of the game how big its world is and where home lies. */
function adopt(st) {
  S = st;
  setWorld(S.mw, S.mh, S.city.x, S.city.y);
  return S;
}
function load() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return false;
    const st = JSON.parse(raw);
    if (!st || st.v !== 1 || !st.map || !st.lords) return false;
    if (!st.mw) {                                     // begun on the first, smaller island: keep that save aside, then let the island grow around it
      try { localStorage.setItem(SAVE_KEY + '.first-island', raw); } catch (e) { /* no room for the spare copy */ }
      try { growWorld(st); } catch (e) { st.mw = 25; st.mh = 25; st.seat = -1; }
    }
    adopt(migrate(st));
    if ((!TESTING || S.mp) && S.speed > 1) S.speed = 1;
    return true;
  } catch (e) { return false; }
}
function newGame(o) { adopt(newState(o)); }
function wipeSave() { try { localStorage.removeItem(SAVE_KEY); } catch (e) { /* ignore */ } }
