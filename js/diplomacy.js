'use strict';
/* ============================================================
   Highkeep — diplomacy: the rival lords as people.
   Every lord has a temperament and a memory. They send envoys
   with pleas, offers and threats, and what you answer changes
   how they deal with you afterwards. Once you outgrow them,
   the lords you have not befriended band together in a League.
   No DOM in here; it works on the state object S like engine.js.
   ============================================================ */

const TRAITS = {
  honour:   { name: 'Honourable', desc: 'Keeps their word, repays every favour and warns before striking.' },
  greedy:   { name: 'Grasping',   desc: 'Counts every coin. Can be bought, and will try to buy or bully you.' },
  warlike:  { name: 'Warlike',    desc: 'Respects strength and little else. Scorns lords who will not fight.' },
  cautious: { name: 'Cautious',   desc: 'Wants safe roads and full granaries. Slow to anger, quick to ask for help.' },
  schemer:  { name: 'Scheming',   desc: 'Trades in secrets and other people\'s wars. Useful, never quite safe.' },
};
const TRAIT_KEYS = Object.keys(TRAITS);
/* Which temperaments each of the old alliances tends to attract. */
const TRAIT_BY_AL = {
  a1: ['warlike', 'warlike', 'greedy', 'schemer', 'honour'],
  a2: ['honour', 'honour', 'warlike', 'cautious', 'schemer'],
  a3: ['cautious', 'cautious', 'greedy', 'honour', 'schemer'],
};
const ENVOY_LIFE = 150000 * TEMPO;      // how long an unanswered envoy waits at the gate (game time)

/* ---------- small helpers ---------- */
const mins = m => m * 60000 * TEMPO;     // every wait in the dealings between lords is counted in these
const hashStr = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const round50 = n => Math.max(50, Math.round(n / 50) * 50);
const resName = r => RES_INFO[r].name.toLowerCase();
const firstName = l => l.name.split(' ')[0];
const houseName = l => l.name.split(' ').slice(-1)[0];
const homePower = () => armyPower(S.troops);
const atWar = l => stanceTo(l) === 'war';
const worth = r => r === 'gold' ? 10 : MARKET_VAL[r];          // rough value of one unit, counted in food
const scaleTroops = (t, f) => { const o = {}; for (const u in t) { const c = Math.round(t[u] * f); if (c > 0) o[u] = c; } return o; };
const avgAtt = a => { const m = alMembers(a.id); return m.reduce((s, l) => s + l.att, 0) / Math.max(1, m.length); };
const alNameOf = l => { const a = l.al && alById(l.al); return a ? a.name : 'my house'; };

/* Fill in whatever an older save, or a brand new world, does not have yet. */
function migrate(st) {
  st.envoys = st.envoys || [];
  st.deals = st.deals || [];
  st.replies = st.replies || [];
  st.dip = Object.assign({ next: st.time + 150000 * TEMPO, last: '', lastLord: '', greets: 0, never: {}, driftAt: st.time + mins(8), force: null }, st.dip || {});
  st.league = Object.assign({ state: 'quiet', lead: null, members: [], all: [], resolve: 0, wave: 0, nextAt: 0, cool: 0, yielded: 0, gen: 0, readyAt: 0 }, st.league || {});
  for (const l of st.lords) {
    if (!TRAITS[l.trait]) { const pool = TRAIT_BY_AL[l.al] || TRAIT_KEYS; l.trait = pool[hashStr(l.name + l.city) % pool.length]; }
    l.mem = l.mem || [];
  }
  return st;
}

/* Change how a lord regards you, and let them remember why. Part of every favour and every slight is lasting. */
function regard(l, d, why) {
  if (!d) return;
  l.att = clamp(l.att + d, -100, 100);
  l.base = clamp(l.base + d * 0.3, -70, 70);
  if (why) {
    l.mem.unshift({ t: S.time, d: Math.round(d), why });
    if (l.mem.length > 5) l.mem.length = 5;
  }
}

/* ============================================================
   What they say. Each temperament has its own voice.
   {p} you · {home} your city · {me} them · {city} their city · {house} their family name
   ============================================================ */
const SAY = {
  greet: {
    honour: 'I am {me}, and {city} is mine to keep. You have settled within a day\'s ride of my walls, so let us begin properly: bread and timber for your people, and my word that I will always deal with you openly.',
    greedy: '{me}, of {city}. A new holding means new custom, and I like custom. Take this — and remember who was first through your gate when you have something worth selling.',
    warlike: 'So you are the one who took the empty keep. I am {me}. I have sent grain, because a lord who starves is no sport. Grow some teeth, {p}. I will be watching.',
    cautious: 'Forgive the intrusion. I am {me}, your neighbour at {city}. The marches are hard on small houses, and I would rather have a friend on that hill than a stranger. Please, accept this.',
    schemer: '{me}, at your service — for now. A gift, to mark the day. You will find the marches full of lords who smile; I am merely the one who admits it.',
  },
  ask: {
    honour: '{why}. I do not ask lightly, and I do not forget who answers. {n} {res}, if you can spare it.',
    greedy: '{why}. Send me {n} {res}. Call it an investment; I always pay out to those who pay in.',
    warlike: '{why}. I need {n} {res}, and I would sooner ask a neighbour than take it from one. Do not make me regret asking.',
    cautious: '{why}, and winter does not wait. Could you send {n} {res}? I would be in your debt.',
    schemer: '{why} — or so I shall tell anyone who asks. {n} {res}, {p}, and I will owe you something far more useful than thanks.',
  },
  help: {
    honour: '{foe} is at my walls. I have never begged anyone for spears before today. Send what you can to {city} and my house is in your debt.',
    greedy: '{foe} means to strip {city} bare. Send your company and I will pay for every hour it stands on my wall.',
    warlike: '{foe} has come to {city} looking for a fight. There is enough of it to share. Bring your spears, {p}, and we shall see what you are made of.',
    cautious: '{foe} is on the road to {city}, and my walls will not hold alone. Please — send whoever you can spare.',
    schemer: '{foe} is about to make a mistake at {city}. Help me turn it into a costly one, and I will remember who stood where.',
  },
  joint: {
    warlike: '{t} has sat fat behind the walls of {tc} for too long. March on them within the hour and my host marches with yours. Two parts of the plunder to you, one to me.',
    schemer: 'A thought. {t} of {tc} has enemies on two sides and has only noticed one of them. Strike, and you will find my banners arriving at a most convenient moment. A third of the plunder is all I ask.',
    greedy: '{tc} is full to the rafters and {t} cannot guard it all. Go in first, I follow, and we split what comes out: two parts to you, one to me.',
    any: 'I mean to break {t} at {tc}, and I would rather not do it alone. Strike within the hour and my host will join yours. Two parts of the plunder to you, one to me.',
  },
  tribute: {
    greedy: 'Your storehouses are doing well, I hear. {n} {res} would keep them that way. It is cheaper than rebuilding, {p}.',
    warlike: '{n} {res}, delivered to {city}. Or keep it, and I will come and weigh it out myself.',
    schemer: 'The roads are so dangerous lately. For {n} {res} I can promise that at least one army will not be on yours.',
    any: 'You hold land within reach of my riders. {n} {res} buys you a quiet season. Refuse, and you buy something else.',
  },
  herald: { any: 'I do not come like a thief in the night. My host is on the road to {home} and will be before your walls in {eta}. Make ready — or make me an offer.' },
  invite: {
    warlike: '{al} takes what it wants, and lately it wants you. Swear to us, and nobody raids {home} without answering to every one of our banners.',
    any: '{al} has watched you build {home} up from a bare hill. We have room for a lord of your standing. Swear to our banner, and your wars are our wars.',
  },
  petition: {
    greedy: 'Your alliance is the coming thing, and I like to be early. Take my oath, {p}; you will find {city} a profitable friend.',
    any: 'I am tired of standing alone, {p}. Your banner flies higher every season. Let {city} fly it too.',
  },
  pact: { any: 'There is no quarrel between {al} and your banner, and I would keep it so. A pact of friendship: neither of us marches on the other.' },
  peace: { any: 'This war has cost us both enough. {al} will lay down its banners if you lay down yours.' },
  war: { any: 'Your banner crowds ours, {p}, and {al} does not share. Pay {gold} gold in tribute, or from this hour we are at war.' },
  trade: {
    greedy: 'A simple matter of business. I send you {gn} {get}; you send me {pn} {pay}. You will not find better between here and the coast.',
    honour: 'A fair exchange between neighbours: {gn} {get} from my stores for {pn} {pay} from yours.',
    any: 'I have {get} to spare and I need {pay}. {gn} {get} for {pn} {pay} — what do you say?',
  },
  repay: {
    warlike: 'You fed my people when it counted. I have sent you something better than grain: soldiers who know which end of a pike to hold.',
    any: 'You answered when I asked, {p}. {city} pays its debts — with interest.',
  },
  tipRaid: { any: 'A little bird — an expensive one — tells me a host is marching on {home} and that you have not yet seen it. For {gold} gold I will tell you whose, and when.' },
  tipSpy: { any: 'I have a guest who walked every yard of the walls of {tc} last week, and counted. {gold} gold, and what they know is yours.' },
  ultimatum: { any: '{n} houses have sworn a League against you, {p}. {home} has grown too tall and casts its shadow too far. Send the tribute I name to {city} and we all go home. Refuse, and the League comes to take it — every one of us, together.' },
  defect: { any: 'I never wanted this war, {p}. The League has my oath, not my heart. {n} gold to cover my… embarrassment, and my banners go quietly home.' },
  homage: { any: 'The League is broken, and I will not pretend otherwise. No house in the marches can stand against {home} now. Take this, Warden, and let there be an end to it.' },
  newsWar: { any: 'Hear it from me before the criers: {al} is now at war with {o}. Their lords are fair game — and so are you. Keep your walls manned.' },
  newsPact: { any: '{al} has sealed a pact with {o}. Their lords are not to be touched. I will not have my word broken by one of my own.' },
  newsCalm: { any: 'Things have changed between {al} and {o}: we are neither friends nor foes now. Watch your borders, and wait for my word.' },
};
const ASK_WHY = {
  food: ['The blight took half my wheat', 'Too many mouths came in off the road this month', 'Raiders burned my barns'],
  wood: ['Fire took my lumber yard', 'I am raising a palisade and the forest is a week away', 'My bridges went out with the flood'],
  stone: ['My east wall is down to rubble', 'The quarry has flooded', 'I have a tower half built and no stone to finish it'],
  iron: ['My smiths have nothing left to hammer', 'The mine has run thin', 'I have five hundred spear shafts and no heads for them'],
};
/* What they answer once you have chosen. */
const TONE = {
  warm: {
    honour: 'House {house} does not forget a kindness. You have a friend in {city}.', greedy: 'Generous. I shall enter it in the ledger under “owed” — a column I do not often use.',
    warlike: 'Good. A lord who shares bread will share a battle line. I will remember it.', cautious: 'Thank you. Truly. My people will sleep easier tonight because of you.',
    schemer: 'How very kind. I shall find a way to make it worth your while.',
  },
  polite: { warlike: 'Hm. Courteous. We shall see what else you are.', any: 'Then we understand each other. Good fortune to {home}.' },
  half: { greedy: 'Half. Well — half a debt, then.', any: 'Less than I asked, but more than nothing. I will remember that you tried.' },
  spurn: {
    honour: 'I asked plainly and you answered plainly. I will remember both.', greedy: 'Then do not come to my gate when your own stores run dry.',
    warlike: 'Keep it, then. Soft lords always do.', cautious: 'I see. I had hoped for better from a neighbour.', schemer: 'A pity. I keep such careful account of who says no.',
  },
  deal: { greedy: 'A pleasure doing business. Do come again.', honour: 'Agreed. My wagons leave within the hour.', any: 'Done, and well done.' },
  haggled: { honour: 'You drive it hard. So be it; a deal is a deal.', any: 'You bargain like a fishwife. Very well — take it, before I think better of it.' },
  nodeal: { greedy: 'Your loss. Somebody else will see the sense in it.', any: 'As you like. The offer will not come twice.' },
  paid: { greedy: 'A wise purchase. My riders will find other roads — for a while.', warlike: 'Gold. I had hoped for a fight. Very well; keep your walls a little longer.', any: 'Sensible. You will not see my banners this season.' },
  threat: { warlike: 'Then sharpen your stakes. I am coming.', greedy: 'You will pay, {p}. One way or the other.', any: 'So be it. Look to your walls.' },
  defied: { warlike: 'Ha! A lord with teeth at last. Let us see how long you keep them.', any: 'Bold words. My host is already on the road to test them.' },
  stand: { honour: 'Then we will settle it at your walls, as it should be settled.', any: 'Then I will see you at your walls.' },
  turned: { honour: 'My host turns for home. Do not mistake mercy for weakness.', any: 'The host turns back. This time.' },
  oath: { warlike: 'Point me at your enemies, {p}.', greedy: 'A sound decision — for both of us.', schemer: 'Yours, {p}. Entirely. Ask anyone.', any: 'My banners are yours, {p}.' },
  welcome: { any: 'Welcome to the banner, {p}. Your wars are our wars now.' },
  later: { any: 'Think on it. But do not think too long — banners fill.' },
  never: { any: 'Then we know where you stand. So will the others.' },
  insulted: { greedy: 'You would charge me at the door? No. I know a poor bargain when I see one.', any: 'Pay to kneel? I offered you my sword, not my purse. Good day.' },
  march: { any: 'Then we ride. Strike {tc} and you will find my banners beside yours.' },
  coward: { warlike: 'I mistook you for a soldier.', any: 'A pity. The chance will not keep.' },
  friends: { any: 'Then it is sealed. May neither of us regret it.' },
  cold: { any: 'As you wish. We will remember that the hand was offered.' },
  peace: { any: 'Then let the heralds cry it: the war is over.' },
  wargoes: { any: 'Then it goes on, and on your head be it.' },
  repar: { any: 'You bleed us in peace as you did in war. Take it, and be done.' },
  war: { warlike: 'Good. I was growing bored.', any: 'Then it is war. You were warned.' },
  bought: { any: 'Gold speaks. We will hold our hand — for now.' },
  thanks: { any: 'It was owed. Think nothing of it.' },
  told: { any: 'A pleasure, as always. Do keep it between us.' },
  shrug: { any: 'Suit yourself. Ignorance is cheaper — until it is not.' },
  leagueWar: { any: 'Then the League marches. Remember that you were offered a choice.' },
  leaguePaid: { any: 'Wise. The League stands down — for as long as the tribute lasts.' },
  left: { any: 'My banners are already turning for home. We never spoke.' },
  stay: { any: 'Then I am bound to them, and you will see me at your walls.' },
  aye: { any: 'Good. I knew I could count on {home}.' },
  doubt: { any: 'Your doubts are noted. The decision stands.' },
  homage: { any: 'Rule well, Warden. The marches will be watching.' },
};
/* What lords say about you in the open, where every other lord can hear it. */
const GOSSIP = {
  warm: ['{p} of {home} sent wagons when {city} was short. I will not forget it', 'say what you like about {home}, they answered when I asked'],
  spurn: ['asked {home} for help. got nothing. noted', '{p} sits on full storehouses and shares none of it. remember that'],
  sack: ['{home} just put {tc} to the torch. who is next?', 'that is {tc} sacked. {p} is not playing small any more'],
  bully: ['{home} is squeezing its neighbours for tribute now. charming'],
  oath: ['{p} swore to march on {tc} with me and never left the gate. remember that when {home} gives you its word'],
  stood: ['{home} sent spears to {city} when it counted. that is a neighbour'],
};
function fillSay(s, l, v) {
  s = s.replace(/\{p\}/g, S.player.name).replace(/\{home\}/g, S.city.name).replace(/\{me\}/g, l.name).replace(/\{city\}/g, l.city)
    .replace(/\{house\}/g, houseName(l)).replace(/\{al\}/g, alNameOf(l));
  for (const k in (v || {})) s = s.split('{' + k + '}').join(v[k]);
  return s;
}
const speak = (kind, l, v) => { const t = SAY[kind], s = t[l.trait] || t.any; return fillSay(Array.isArray(s) ? pick(s) : s, l, v); };
const tone = (l, key, v) => { const t = TONE[key]; return fillSay(t[l.trait] || t.any, l, v); };
function gossip(l, key, v) {
  if (Math.random() < 0.45) lordSay('world', l, fillSay(pick(GOSSIP[key]), l, v));
}

/* ============================================================
   Helping hands: troops you lend, and hosts that join yours
   ============================================================ */
/* The company a lord asks you for: a quarter of each kind of fighting troop standing at home. */
function companyFor() {
  const t = {};
  for (const u in S.troops) if (u !== 'scout' && UNITS[u].type !== 'siege') { const c = Math.round(S.troops[u] * 0.25); if (c > 0) t[u] = c; }
  return t;
}
function sendSupport(l, troops, foe) {
  for (const u in troops) S.troops[u] -= troops[u];
  const dur = travelTime(l.x, l.y, troops);
  S.marches.push({ id: S.seq++, kind: 'support', who: 'player', fx: HOME_X, fy: HOME_Y, tx: l.x, ty: l.y, start: S.time, end: S.time + dur, troops, lord: l.id, foe: foe || null });
}
/* Your company arrives and fights beside the lord's own garrison, behind the lord's walls. */
function resolveSupport(m) {
  const l = lordById(m.lord), foe = m.foe && lordById(m.foe);
  const own = {};
  for (const u in l.troops) if (u !== 'scout') { const c = Math.round(l.troops[u] * 0.5); if (c > 0) own[u] = c; }
  const def = addTroops(copy(m.troops), own), f0 = { tower: l.towers };
  const shape = foe ? lordTroops(foe.lvl) : campTroops(clamp(Math.round(l.lvl + 1), 1, 10), 1.5);
  delete shape.scout;
  const att = scaleTroops(shape, armyPower(def) * rand(0.6, 1.2) / Math.max(1, armyPower(shape)));
  const r = resolveBattle({ troops: att }, { troops: def, wallLevel: Math.round(l.lvl), forts: f0 });
  const left = {};
  for (const u in def) {
    const ratio = (r.dLeft[u] || 0) / def[u];
    if (m.troops[u]) { const c = Math.round(m.troops[u] * ratio); if (c > 0) left[u] = c; }
    if (own[u]) l.troops[u] = Math.max(0, l.troops[u] - Math.round(own[u] * (1 - ratio)));
  }
  l.towers = r.fortsLeft.tower || 0;
  const held = r.win === 'def', foeName = foe ? lordTag(foe) : 'A warband out of the hills';
  let loot = {}, note;
  if (held) {
    const pay = campLoot(l.lvl, 0.35);
    for (const k in pay) loot[k] = Math.round(pay[k] / 10) * 10;
    regard(l, 14, `Your troops helped hold ${l.city}`);
    if (foe && stanceTo(foe) !== 'ally') regard(foe, -8, `Your troops fought theirs at ${l.city}`);
    note = `${l.city} held. ${l.name} sends your company home with thanks, and with a share of what the attackers left behind.`;
    gossip(l, 'stood');
  } else {
    regard(l, 8, `Your troops bled beside theirs at ${l.city}`);
    note = `${l.city} was overrun, but ${l.name} saw whose spears stood on the wall. What is left of your company is marching home.`;
  }
  addReport({
    kind: 'defense', icon: held ? '🛡️' : '🔥', win: held, title: held ? `You helped hold ${l.city}` : `${l.city} fell despite your help`, text: note,
    data: {
      att: { name: foeName, troops0: att, lost: r.aLost },
      def: { name: `${l.city} — your company and ${l.name}'s garrison`, troops0: def, lost: r.dLost, forts0: f0, fortsLost: fortDiff(f0, r.fortsLeft) },
      loot, lootLabel: 'Their thanks', rounds: r.rounds, wallMit: r.wallMit,
    },
  });
  toast(held ? `🛡️ Your company helped hold ${l.city}.` : `🔥 ${l.city} fell despite your help.`, held ? 'good' : 'bad');
  sendReturn(m, left, loot);
}
/* Is some lord sworn to join your attack on this one? Returns the promise and the host they bring. */
function jointFor(target) {
  const deal = S.deals.find(d => d.kind === 'joint' && d.target === target.id);
  if (!deal) return null;
  const h = lordById(deal.lord), troops = {};
  for (const u in h.troops) if (u !== 'scout') { const c = Math.round(h.troops[u] * 0.4); if (c > 0) troops[u] = c; }
  return countTroops(troops) ? { deal, lord: h, troops } : null;
}
/* After a joint assault: share out the survivors, and close the promise. Returns your own troops still standing. */
function settleJoint(m, pact, r, target, win) {
  const mine = {};
  for (const u in r.aLeft) {
    const all = (m.troops[u] || 0) + (pact.troops[u] || 0), ratio = r.aLeft[u] / all;
    const c = Math.round((m.troops[u] || 0) * ratio);
    if (c > 0) mine[u] = c;
  }
  for (const u in pact.troops) {
    const all = (m.troops[u] || 0) + pact.troops[u], ratio = (r.aLeft[u] || 0) / all;
    pact.lord.troops[u] = Math.max(0, (pact.lord.troops[u] || 0) - Math.round(pact.troops[u] * (1 - ratio)));
  }
  S.deals = S.deals.filter(d => d !== pact.deal);
  regard(pact.lord, win ? 14 : 8, `You stormed ${target.city} together`);
  return mine;
}
/* Called whenever you sack a lord's city. */
function citySacked(lord) {
  lord.sacks = (lord.sacks || 0) + 1;
  const G = S.league;
  if (G.state === 'war' && G.members.includes(lord.id)) {
    G.resolve = Math.max(0, G.resolve - (lord.id === G.lead ? 25 : 14));
    if (lord.id !== G.lead && lord.sacks >= 2) leagueQuit(lord, `${lord.name} of ${lord.city} has sued for peace and quit the League.`);
  }
  const others = S.lords.filter(l => l !== lord && stanceTo(l) !== 'ally');
  if (others.length) gossip(pick(others), 'sack', { tc: lord.city });
}
/* Called after an army reaches your walls. */
function raidAftermath(m, lord, held) {
  if (m.defied) {
    if (held) {
      lord.peaceUntil = S.time + mins(12); lord.demandAt = S.time + mins(20); lord.greed = 0;
      regard(lord, lord.trait === 'warlike' ? 10 : 2, 'You broke the army they sent to take their tribute');
    } else lord.greed = (lord.greed || 0) + 1;
  }
  if (m.league && S.league.state === 'war') {
    S.league.resolve = clamp(S.league.resolve + (held ? -7 : 6), 0, 100);
    if (!held && S.marches.some(x => x.league)) {              // one sack is enough: the other hosts turn home with the plunder
      S.marches = S.marches.filter(x => !x.league);
      sysLog('With your city plundered, the other League hosts turned for home.');
    }
  }
}
/* An honourable lord announces the attack — and can be bought off while the host is still on the road. */
function sendHerald(lord, m) {
  if (S.envoys.some(e => e.lord === lord.id)) return;
  m.heralded = true;
  addEnvoy('herald', lord, { march: m.id, gold: round50(armyPower(m.troops) * 1.2 + 100), eta: m.end }, Math.max(20000, Math.min(ENVOY_LIFE, m.end - S.time - 15000)));
}

/* ============================================================
   Envoys. Each kind says when a lord would send it (w, a weight),
   what it carries (make), the answers you may give (opts) and
   what each answer does (pick). ignore runs if the envoy is
   left waiting until it rides home.
   ============================================================ */
function swearTo(l) {
  const a = playerAl(), old = l.al && alById(l.al);
  l.al = a.id; l.att = Math.max(l.att, 45);
  recallAlliedRaids();
  pushChat('world', '📣', `${l.name} of ${l.city} has ${old ? `left ${old.name} and ` : ''}sworn to ${a.name} [${a.tag}].`, 'news');
}
function setRel(aId, bId, to) {
  const key = relKey(aId, bId);
  if (to === 'neutral') delete S.rel[key]; else S.rel[key] = to;
  if (to !== 'war') recallAlliedRaids();
}

const ENVOYS = {
  greet: {
    title: () => 'A neighbour\'s greeting',
    w: l => S.dip.greets < 3 && !l.greeted && distHome(l.x, l.y) < 8 && l.att > -20 && !atWar(l) ? 6 : 0,
    make: () => ({ gift: { food: 150, wood: 150 } }),
    say: l => speak('greet', l),
    opts: (l, d) => [
      { id: 'gift', label: 'Send a cask of wine in return', cost: { gold: 60 }, gain: d.gift, hint: 'A good beginning' },
      { id: 'thank', label: 'Thank them and keep the gift', gain: d.gift },
      { id: 'cold', label: 'Send it back: you need no friends', hint: 'They will take it badly' }],
    pick(l, d, id) {
      l.greeted = true; S.dip.greets++;
      if (id === 'cold') { regard(l, l.trait === 'warlike' ? -3 : -9, 'You sent their welcome gift back'); return { said: tone(l, 'spurn') }; }
      gain(d.gift);
      regard(l, id === 'gift' ? 9 : 4, id === 'gift' ? 'You answered their greeting with a gift' : 'You received their envoy kindly');
      return { said: tone(l, id === 'gift' ? 'warm' : 'polite') };
    },
    ignore(l) { l.greeted = true; S.dip.greets++; regard(l, -3, 'You left their envoy waiting at the gate'); },
  },

  ask: {
    title: (l, d) => `A plea for ${resName(d.res)}`,
    w: l => !atWar(l) && l.att > -30 && S.time >= (l.askAt || 0) ? ({ cautious: 3, greedy: 2.2 }[l.trait] || 1.5) * (stanceTo(l) === 'ally' ? 1.6 : 1) : 0,
    make() {
      const rs = ['food', 'wood', 'stone', 'iron'].filter(r => S.res[r] >= 300);
      if (!rs.length) return null;
      const res = pick(rs);
      return { res, n: round50(clamp(S.res[res] * rand(0.15, 0.3), 150, 8000)), why: pick(ASK_WHY[res]) };
    },
    say: (l, d) => speak('ask', l, { why: d.why, n: fmt(d.n), res: resName(d.res) }),
    opts: (l, d) => [
      { id: 'all', label: 'Send all they ask', cost: { [d.res]: d.n }, hint: 'They will remember it' },
      { id: 'half', label: 'Send half', cost: { [d.res]: d.n / 2 } },
      { id: 'no', label: 'Send nothing' }],
    pick(l, d, id) {
      l.askAt = S.time + mins(7);
      if (id === 'no') {
        regard(l, { greedy: -9, warlike: -7, honour: -4 }[l.trait] || -6, `You refused them ${resName(d.res)} when they asked`);
        gossip(l, 'spurn');
        return { said: tone(l, 'spurn') };
      }
      const full = id === 'all';
      regard(l, full ? 12 : 5, `You sent ${resName(d.res)} when they asked`);
      l.owes = (l.owes || 0) + (full ? d.n : d.n / 2) * worth(d.res);
      l.owesAt = S.time + rand(mins(3), mins(7));
      if (full) gossip(l, 'warm');
      return { said: tone(l, full ? 'warm' : 'half') };
    },
    ignore(l, d) { l.askAt = S.time + mins(7); regard(l, -5, `Their plea for ${resName(d.res)} went unanswered`); },
  },

  help: {
    title: () => 'A call for help',
    w: l => !atWar(l) && (l.att > 0 || stanceTo(l) === 'ally') && bLevel('muster') >= 1 && homePower() >= 60 && S.time >= (l.helpAt || 0)
      && !S.marches.some(m => m.kind === 'support') ? (stanceTo(l) === 'ally' ? 3 : 1.2) * (l.trait === 'cautious' ? 1.5 : 1) : 0,
    make(l) {
      if (countTroops(companyFor()) < 8) return null;
      const foes = S.lords.filter(x => x !== l && !['ally', 'friendly'].includes(relation(l.al, x.al)) && stanceTo(x) !== 'ally');
      return { foe: foes.length && Math.random() < 0.55 ? pick(foes).id : null, gold: round50(100 + 45 * l.lvl) };
    },
    say: (l, d) => speak('help', l, { foe: d.foe ? lordById(d.foe).name : 'A warband out of the hills' }),
    opts(l, d) {
      const c = companyFor(), n = countTroops(c);
      return [
        { id: 'send', label: `Send a company of ${fmt(n)}`, troops: c, hint: 'A quarter of your army at home rides out, fights, and marches back',
          need: !bLevel('muster') ? 'You need a Muster Field.' : n < 8 ? 'You have too few troops at home.' : playerMarches().length >= marchLimit() ? 'All your marches are in use.' : '' },
        { id: 'gold', label: 'Send gold for sellswords instead', cost: { gold: d.gold } },
        { id: 'no', label: 'Send nothing' }];
    },
    pick(l, d, id) {
      l.helpAt = S.time + mins(9);
      if (id === 'send') {
        sendSupport(l, companyFor(), d.foe);
        regard(l, 4, 'You sent troops when they called');
        return { said: tone(l, 'warm'), notes: [`Your company is riding for ${l.city}. It will fight beside ${l.name}'s garrison and march home afterwards.`] };
      }
      if (id === 'gold') { regard(l, 6, 'You sent gold when they called for help'); return { said: tone(l, 'half') }; }
      const ally = stanceTo(l) === 'ally';
      regard(l, ally ? -12 : -7, 'You sent no help when they were attacked');
      if (ally) for (const x of alMembers(S.player.al)) if (x !== l) regard(x, -3, `You left ${l.name} to fight alone`);
      gossip(l, 'spurn');
      return { said: tone(l, 'spurn'), notes: ally ? ['The rest of your alliance heard about it.'] : [] };
    },
    ignore(l) { l.helpAt = S.time + mins(9); regard(l, stanceTo(l) === 'ally' ? -10 : -6, 'Their call for help went unanswered'); },
  },

  joint: {
    title: () => 'A proposal of war',
    w: l => !atWar(l) && l.att >= 0 && S.time >= S.truceUntil && bLevel('muster') >= 1 && homePower() >= 80 && S.time >= (l.jointAt || 0)
      && !S.deals.some(x => x.kind === 'joint') ? ({ warlike: 2.4, schemer: 2, greedy: 1.2 }[l.trait] || 0.6) : 0,
    make(l) {
      const reach = homePower() + armyPower(l.troops) * 0.4;
      const c = S.lords.filter(t => t !== l && hostileTo(t) && !['ally', 'friendly'].includes(relation(l.al, t.al)) && distHome(t.x, t.y) < 10 && armyPower(t.troops) < reach * 1.2);
      if (!c.length) return null;
      // they would sooner hit a house their own alliance is at war with, and a near one before a far one
      c.sort((a, b) => (relation(l.al, b.al) === 'war') - (relation(l.al, a.al) === 'war') || distHome(a.x, a.y) - distHome(b.x, b.y));
      return { target: c[0].id, span: mins(6) };
    },
    say: (l, d) => { const t = lordById(d.target); return speak('joint', l, { t: t.name, tc: t.city }); },
    opts: (l, d) => [
      { id: 'yes', label: 'Agree: we march together', hint: `You must attack ${lordById(d.target).city} within ${fmtTime(d.span)}` },
      { id: 'no', label: 'Decline' }],
    pick(l, d, id) {
      l.jointAt = S.time + mins(10);
      const t = lordById(d.target);
      if (id === 'no') { regard(l, l.trait === 'warlike' ? -7 : -3, `You would not march on ${t.city} with them`); return { said: tone(l, 'coward') }; }
      S.deals.push({ id: S.seq++, kind: 'joint', lord: l.id, target: t.id, until: S.time + d.span });
      regard(l, 3, `You agreed to march on ${t.city} together`);
      return { said: tone(l, 'march', { tc: t.city }), notes: [`Attack ${t.city} at (${t.x}, ${t.y}) within ${fmtTime(d.span)}. ${l.name}'s host will join the assault and take a third of the plunder. Break your word and they will remember it.`] };
    },
    ignore(l) { l.jointAt = S.time + mins(10); },
  },

  tribute: {
    title: () => 'A demand for tribute',
    w: l => S.time >= S.truceUntil && hostileTo(l) && !leagueHas(l) && S.time >= (l.peaceUntil || 0) && S.time >= (l.demandAt || 0) && l.att < 15
      && armyPower(l.troops) > 20 && distHome(l.x, l.y) < 12
      ? ({ greedy: 2.4, warlike: 2, schemer: 1 }[l.trait] || 0.35) * (1 + 0.5 * (l.greed || 0)) * (l.att < -20 ? 1.5 : 1) : 0,
    make(l) {
      const res = S.res.gold >= 200 ? 'gold' : ['food', 'wood', 'iron'].filter(r => S.res[r] >= 300)[0];
      if (!res) return null;
      return { res, n: round50(clamp(S.res[res] * rand(0.18, 0.3) * (1 + 0.35 * (l.greed || 0)), 100, 20000)) };
    },
    say: (l, d) => speak('tribute', l, { n: fmt(d.n), res: resName(d.res) }),
    opts: (l, d) => [
      { id: 'pay', label: 'Pay the tribute', cost: { [d.res]: d.n }, hint: 'Buys peace with them for a while. Lords who are paid tend to ask again' },
      { id: 'no', label: 'Refuse', hint: 'Expect their army' },
      { id: 'defy', label: 'Tell them to come and take it', hint: 'They march at once, in force. Beat them and they stop asking' }],
    pick(l, d, id) {
      l.demandAt = S.time + mins(9);
      if (id === 'pay') {
        l.peaceUntil = S.time + mins(8); l.greed = (l.greed || 0) + 1;
        regard(l, 2, 'You paid them tribute');
        return { said: tone(l, 'paid'), notes: [`${l.name} will not march on you for ${fmtTime(mins(8))}.`] };
      }
      if (id === 'defy') {
        launchRaid(l, { press: 1.15, defied: true });
        regard(l, l.trait === 'warlike' ? 4 : -6, 'You dared them to come and take their tribute');
        return { said: tone(l, 'defied'), notes: ['Their host is already on the road. Break it at your walls and they will think twice before asking again.'] };
      }
      l.revengeAt = S.time + rand(15000, 45000) * SLOW;
      regard(l, -4, 'You refused them tribute');
      return { said: tone(l, 'threat'), notes: ['Expect their army before long.'] };
    },
    ignore(l) { l.demandAt = S.time + mins(9); l.revengeAt = S.time + rand(15000, 45000) * SLOW; regard(l, -4, 'You ignored their demand for tribute'); },
  },

  herald: {
    title: () => 'A herald announces an attack',
    say: (l, d) => speak('herald', l, { eta: fmtTime(Math.max(0, d.eta - S.time)) }),
    opts(l, d) {
      const there = S.marches.some(m => m.id === d.march);
      return [
        { id: 'stand', label: 'Let them come' },
        { id: 'pay', label: 'Offer gold to turn the host back', cost: { gold: d.gold }, need: there ? '' : 'Their host is already at your walls.' }];
    },
    pick(l, d, id) {
      if (id !== 'pay') return { said: tone(l, 'stand') };
      S.marches = S.marches.filter(m => m.id !== d.march);
      l.peaceUntil = S.time + mins(6); l.greed = (l.greed || 0) + 1;
      regard(l, 1, 'You paid their host to turn back');
      return { said: tone(l, 'turned'), notes: [`${l.name}'s army has turned for home.`] };
    },
  },

  invite: {
    title: l => `An invitation from ${alNameOf(l)}`,
    w(l) {
      const a = l.al && alById(l.al);
      return !S.player.al && bLevel('embassy') >= 1 && a && !a.player && alLeader(a) === l && !S.dip.never[a.id] && S.time >= (a.askAt || 0)
        && power() >= a.minPower * 0.7 && l.att > -15 ? 2.5 : 0;
    },
    make: l => ({ al: l.al }),
    say: l => speak('invite', l),
    opts: (l, d) => [
      { id: 'join', label: `Swear to ${alById(d.al).name}`, need: S.player.al ? 'You already serve a banner.' : !bLevel('embassy') ? 'You need an Envoy Hall.' : '' },
      { id: 'later', label: 'Ask for time to think' },
      { id: 'never', label: 'Refuse outright', hint: 'They will not ask again' }],
    pick(l, d, id) {
      const a = alById(d.al);
      a.askAt = S.time + mins(8);
      if (id === 'join') { joinAlliance(a); return { said: tone(l, 'welcome'), notes: [`You are now a sworn member of ${a.name}.`] }; }
      if (id === 'never') { S.dip.never[a.id] = true; regard(l, -5, 'You refused their banner outright'); return { said: tone(l, 'never') }; }
      return { said: tone(l, 'later') };
    },
    ignore(l, d) { const a = alById(d.al); if (a) a.askAt = S.time + mins(8); },
  },

  petition: {
    title: () => 'A lord asks to join your banner',
    w: l => isLeader() && l.al !== S.player.al && !(l.al && alLeader(alById(l.al)) === l) && l.att >= 8 && S.time >= l.inviteAt && inviteChance(l) >= 0.3 ? (l.al ? 0.8 : 2.2) : 0,
    make: () => ({}),
    say: l => speak('petition', l),
    opts: () => [
      { id: 'yes', label: 'Welcome them', need: isLeader() ? '' : 'You no longer lead an alliance.' },
      { id: 'test', label: 'Ask for an oath-gift first', hint: 'They may pay — or take offence', need: isLeader() ? '' : 'You no longer lead an alliance.' },
      { id: 'no', label: 'Turn them away' }],
    pick(l, d, id) {
      l.inviteAt = S.time + mins(6);
      if (id === 'no') { regard(l, -6, 'You turned them away from your banner'); return { said: tone(l, 'cold') }; }
      if (id === 'test') {
        if (Math.random() > ({ honour: 0.8, cautious: 0.65, schemer: 0.5, warlike: 0.4, greedy: 0.25 }[l.trait])) {
          regard(l, -10, 'You asked them to pay for a place under your banner');
          return { said: tone(l, 'insulted') };
        }
        const pay = campLoot(l.lvl, 0.35);
        for (const k in pay) pay[k] = Math.round(pay[k] / 10) * 10;
        gain(pay);
      }
      swearTo(l);
      return { said: tone(l, 'oath'), notes: [`${l.name} is now a sworn member of your alliance.`] };
    },
    ignore(l) { l.inviteAt = S.time + mins(6); regard(l, -3, 'You left their petition unanswered'); },
  },

  pact: {
    title: l => `${alNameOf(l)} offers a pact`,
    w(l) {
      const a = l.al && alById(l.al);
      return isLeader() && a && alLeader(a) === l && relation(S.player.al, a.id) === 'neutral' && S.time >= (a.dipAt || 0) && avgAtt(a) > -5 && a.temper !== 'warlike' ? 1.5 : 0;
    },
    make: l => ({ al: l.al }),
    say: l => speak('pact', l),
    opts: () => [{ id: 'yes', label: 'Seal the pact', need: isLeader() ? '' : 'You no longer lead an alliance.' }, { id: 'no', label: 'Decline' }],
    pick(l, d, id) {
      const a = alById(d.al), mine = playerAl();
      a.dipAt = S.time + mins(8);
      if (id === 'no') { regard(l, -3, 'You declined a pact with their alliance'); return { said: tone(l, 'cold') }; }
      setRel(mine.id, a.id, 'friendly');
      for (const x of alMembers(a.id)) regard(x, 6, x === l ? 'You sealed a pact with their alliance' : '');
      pushChat('world', '📣', `${mine.name} and ${a.name} have sealed a pact of friendship.`, 'news');
      return { said: tone(l, 'friends'), notes: [`Your alliance and ${a.name} will not march on each other.`] };
    },
  },

  peace: {
    title: l => `${alNameOf(l)} sues for peace`,
    w(l) {
      const a = l.al && alById(l.al);
      return isLeader() && a && alLeader(a) === l && relation(S.player.al, a.id) === 'war' && S.time >= (a.dipAt || 0)
        && (alPower(S.player.al) > alPower(a.id) * 0.8 || a.temper === 'peaceful') ? 2 : 0;
    },
    make: l => ({ al: l.al, gold: round50(300 + 120 * l.lvl) }),
    say: l => speak('peace', l),
    opts: (l, d) => [
      { id: 'yes', label: 'Make peace', need: isLeader() ? '' : 'You no longer lead an alliance.' },
      { id: 'pay', label: 'Demand reparations first', gain: { gold: d.gold }, hint: 'They may pay — or fight on', need: isLeader() ? '' : 'You no longer lead an alliance.' },
      { id: 'no', label: 'The war goes on' }],
    pick(l, d, id) {
      const a = alById(d.al), mine = playerAl();
      a.dipAt = S.time + mins(7);
      if (id === 'no') return { said: tone(l, 'wargoes') };
      if (id === 'pay') {
        if (Math.random() > clamp(0.2 + alPower(mine.id) / Math.max(1, alPower(a.id)) * 0.3, 0.15, 0.8)) { regard(l, -4, 'You demanded they pay for peace'); return { said: tone(l, 'wargoes'), notes: ['They refused to pay. The war goes on.'] }; }
        gain({ gold: d.gold });
      }
      setRel(mine.id, a.id, 'neutral');
      pushChat('world', '📣', `${mine.name} and ${a.name} have made peace.`, 'news');
      return { said: tone(l, id === 'pay' ? 'repar' : 'peace'), notes: [`You are no longer at war with ${a.name}.`] };
    },
  },

  war: {
    title: l => `${alNameOf(l)} threatens war`,
    w(l) {
      const a = l.al && alById(l.al);
      return isLeader() && a && alLeader(a) === l && S.time >= S.truceUntil && relation(S.player.al, a.id) === 'neutral' && S.time >= (a.dipAt || 0)
        && (a.temper === 'warlike' || avgAtt(a) < -25) ? (avgAtt(a) < -25 ? 2 : 0.9) : 0;
    },
    make: l => ({ al: l.al, gold: round50(clamp(S.res.gold * 0.3, 200, 6000)) }),
    say: (l, d) => speak('war', l, { gold: fmt(d.gold) }),
    opts: (l, d) => [
      { id: 'fight', label: 'So be it: war' },
      { id: 'buy', label: 'Pay them off', cost: { gold: d.gold }, hint: 'They will hold their hand for a while' }],
    pick(l, d, id) {
      const a = alById(d.al), mine = playerAl();
      if (id === 'buy') { a.dipAt = S.time + mins(12); l.greed = (l.greed || 0) + 1; return { said: tone(l, 'bought'), notes: [`${a.name} will not declare war for ${fmtTime(mins(12))}.`] }; }
      a.dipAt = S.time + mins(8);
      if (mine) {
        setRel(mine.id, a.id, 'war');
        for (const x of alMembers(a.id)) x.att = Math.min(x.att, -30);
        pushChat('world', '📣', `${a.name} [${a.tag}] has declared war on ${mine.name} [${mine.tag}]!`, 'news');
      }
      return { said: tone(l, 'war'), notes: [`You are now at war with ${a.name}. Its lords will raid you far more often.`] };
    },
    ignore(l, d) { ENVOYS.war.pick(l, d, 'fight'); },
  },

  trade: {
    title: () => 'An offer of trade',
    w: l => !atWar(l) && l.att > -15 && S.time >= (l.tradeAt || 0) ? ({ greedy: 1.5, cautious: 1.1, schemer: 0.9 }[l.trait] || 0.6) : 0,
    make(l, o) {
      o = o || {};
      const rs = ['food', 'wood', 'stone', 'iron', 'gold'];
      const pays = rs.filter(r => r !== o.want && S.res[r] >= (r === 'gold' ? 100 : 300));
      const pay = o.give && S.res[o.give] >= 100 ? o.give : pays.length ? pick(pays) : null;
      if (!pay) return null;
      const get = o.want || pick(rs.filter(r => r !== pay && (r !== 'gold' || pay !== 'gold')));
      if (get === pay) return null;
      const pn = round50(clamp(S.res[pay] * rand(0.12, 0.25), pay === 'gold' ? 50 : 150, 6000));
      const rate = l.trait === 'greedy' ? rand(0.6, 1.05) : l.trait === 'honour' ? rand(0.95, 1.3) : rand(0.75, 1.35);
      return { get, gn: round50(pn * worth(pay) / worth(get) * rate), pay, pn, rate };
    },
    say: (l, d) => speak('trade', l, { gn: fmt(d.gn), get: resName(d.get), pn: fmt(d.pn), pay: resName(d.pay) }),
    opts: (l, d) => [
      { id: 'yes', label: 'Agree', cost: { [d.pay]: d.pn }, gain: { [d.get]: d.gn }, hint: d.rate >= 1.1 ? 'A good bargain by market prices' : d.rate >= 0.9 ? 'A fair price' : 'A poor price by market prices' },
      { id: 'haggle', label: 'Haggle for more', cost: { [d.pay]: d.pn }, gain: { [d.get]: round50(d.gn * 1.3) }, hint: 'They may give way — or walk off' },
      { id: 'no', label: 'Decline' }],
    pick(l, d, id) {
      l.tradeAt = S.time + mins(5);
      if (id === 'no') return { said: tone(l, 'nodeal') };
      if (id === 'haggle') {
        if (Math.random() > ({ greedy: 0.3, cautious: 0.6, honour: 0.5, schemer: 0.45, warlike: 0.4 }[l.trait])) {
          S.res[d.pay] += d.pn;
          regard(l, -2, 'You haggled until they walked away');
          return { said: tone(l, 'nodeal'), notes: ['They would not move on the price, and took their goods home.'] };
        }
        gain({ [d.get]: round50(d.gn * 1.3) });
        regard(l, 2, 'You struck a bargain with them');
        return { said: tone(l, 'haggled') };
      }
      gain({ [d.get]: d.gn });
      regard(l, 3, 'You traded with them');
      return { said: tone(l, 'deal') };
    },
  },

  repay: {
    title: () => 'A favour returned',
    w: l => (l.owes || 0) > 0 && S.time >= (l.owesAt || 0) && !atWar(l) ? ({ honour: 6, cautious: 4, warlike: 2.5, schemer: 2, greedy: 1 }[l.trait]) : 0,
    make(l) {
      const v = l.owes * rand(1.1, 1.5);
      l.owes = 0;
      if (l.trait === 'warlike' && Math.random() < 0.6) {
        const n = clamp(Math.round(v / 45), 6, 80);
        return { troops: { levy: Math.round(n * 0.6), pike: Math.round(n * 0.4) } };
      }
      const res = pick(['food', 'wood', 'stone', 'iron', 'gold']);
      return { gift: { [res]: round50(v / worth(res)) } };
    },
    say: l => speak('repay', l),
    opts: (l, d) => [{ id: 'ok', label: 'Accept with thanks', gain: d.gift, troops: d.troops }],
    pick(l, d) {
      if (d.gift) gain(d.gift);
      if (d.troops) addTroops(S.troops, d.troops);
      regard(l, 2, 'They repaid your kindness');
      return { said: tone(l, 'thanks'), notes: d.troops ? [`${fmt(countTroops(d.troops))} soldiers have joined your garrison.`] : [] };
    },
    ignore(l, d) { if (d.gift) gain(d.gift); if (d.troops) addTroops(S.troops, d.troops); },
  },

  tip: {
    title: () => 'A whisper for sale',
    w: l => !atWar(l) && l.att > -10 && S.time >= S.truceUntil && S.time >= (l.tipAt || 0) ? ({ schemer: 2.2, greedy: 1 }[l.trait] || 0.25) : 0,
    make(l) {
      // an army already marching on you that you cannot see yet, or failing that the state of a rival's walls
      const raid = S.marches.find(m => m.kind === 'raid' && !m.seen && m.end - S.time > 40000);
      if (raid) return { raid: raid.id, gold: round50(60 + 20 * l.lvl) };
      const c = S.lords.filter(t => t !== l && hostileTo(t) && !tileAt(t.x, t.y).scouted);
      return c.length ? { spy: pick(c).id, gold: round50(80 + 25 * l.lvl) } : null;
    },
    say: (l, d) => d.raid ? speak('tipRaid', l, { gold: fmt(d.gold) }) : speak('tipSpy', l, { gold: fmt(d.gold), tc: lordById(d.spy).city }),
    opts: (l, d) => [{ id: 'pay', label: 'Pay for the news', cost: { gold: d.gold } }, { id: 'no', label: 'Send them away' }],
    pick(l, d, id) {
      l.tipAt = S.time + mins(8);
      if (id !== 'pay') return { said: tone(l, 'shrug') };
      regard(l, 2, 'You bought their secrets');
      if (d.raid) {
        const m = S.marches.find(x => x.id === d.raid);
        if (!m) return { said: tone(l, 'told'), notes: ['The host they spoke of has already come and gone.'] };
        const r = lordById(m.who);
        m.heralded = m.seen = true;
        return { said: tone(l, 'told'), notes: [`${lordTag(r)} of ${r.city} is marching on you with about ${fmt(countTroops(m.troops))} troops. They arrive in ${fmtTime(m.end - S.time)}.`] };
      }
      const t = lordById(d.spy), tile = tileAt(t.x, t.y), fl = {};
      for (const r of RES) fl[r] = Math.floor(t.res[r] || 0);
      tile.scouted = { time: S.time, troops: copy(t.troops), res: fl, wall: Math.round(t.lvl), towers: t.towers };
      return { said: tone(l, 'told'), notes: [`The garrison and stores of ${t.city} are now marked on your World map, as if your own scouts had counted them.`] };
    },
  },

  ultimatum: {
    title: () => 'The League of the Marches',
    say: (l, d) => speak('ultimatum', l, { n: d.n }),
    opts: (l, d) => [
      { id: 'defy', label: 'We will not kneel', hint: 'The League goes to war with you' },
      { id: 'yield', label: 'Pay the tribute', cost: d.cost, hint: 'Buys a few quiet minutes. They will be back, and ask for more' }],
    pick(l, d, id) {
      const G = S.league;
      if (id === 'yield') {
        G.state = 'quiet'; G.cool = S.time + mins(12); G.yielded++; G.readyAt = 0; G.members = [];
        return { said: tone(l, 'leaguePaid'), notes: [`The League stands down for ${fmtTime(mins(12))}.`] };
      }
      leagueWar();
      return { said: tone(l, 'leagueWar'), notes: ['Their hosts will come in waves, several at a time. Break them at your walls, sack League cities, or win its lords over with gifts: each of these wears down the League\'s resolve. When that runs out, the League breaks.'] };
    },
    ignore() { leagueWar(); },
  },

  defect: {
    title: () => 'A League lord wavers',
    w: l => S.league.state === 'war' && S.league.members.includes(l.id) && l.id !== S.league.lead && ['greedy', 'cautious', 'schemer'].includes(l.trait)
      && l.att > -45 && S.time >= (l.defectAt || 0) ? 2.5 : 0,
    make: l => ({ gold: buyOutPrice(l) }),
    say: (l, d) => speak('defect', l, { n: fmt(d.gold) }),
    opts: (l, d) => [{ id: 'pay', label: 'Pay, and send them home', cost: { gold: d.gold }, hint: 'One host fewer, and the League loses heart' }, { id: 'no', label: 'Keep your gold' }],
    pick(l, d, id) {
      l.defectAt = S.time + mins(8);
      if (id !== 'pay') return { said: tone(l, 'stay') };
      regard(l, 6, 'You paid them to leave the League');
      leagueQuit(l, `${l.name} of ${l.city} has quit the League.`);
      return { said: tone(l, 'left'), notes: [`${l.name} has left the League and will not march on you for ${fmtTime(mins(15))}.`] };
    },
  },

  homage: {
    title: () => 'The League is broken',
    say: l => speak('homage', l),
    opts: (l, d) => [{ id: 'ok', label: 'Accept their homage', gain: d.gift }],
    pick(l, d) { gain(d.gift); return { said: tone(l, 'homage'), notes: ['You are named Warden of the Marches. The lords of the League will leave you in peace for a good while.'] }; },
    ignore(l, d) { gain(d.gift); },
  },

  news: {
    title: (l, d) => d.to === 'war' ? 'Your alliance goes to war' : d.to === 'friendly' ? 'Your alliance seals a pact' : 'Word from your alliance',
    say: (l, d) => speak(d.to === 'war' ? 'newsWar' : d.to === 'friendly' ? 'newsPact' : 'newsCalm', l, { o: alById(d.other) ? alById(d.other).name : 'them' }),
    opts: () => [{ id: 'aye', label: 'Stand with your alliance' }, { id: 'doubt', label: 'Voice your doubts' }],
    pick(l, d, id) {
      if (id === 'aye') { regard(l, 3, 'You stood by their decision'); return { said: tone(l, 'aye') }; }
      regard(l, -3, 'You questioned their decision');
      return { said: tone(l, 'doubt') };
    },
  },
};

function addEnvoy(kind, l, d, life) {
  const K = ENVOYS[kind];
  const e = { id: S.seq++, kind, lord: l.id, t: S.time, exp: S.time + (life || ENVOY_LIFE), d: d || {} };
  e.title = K.title(l, e.d);
  e.say = K.say(l, e.d);                                  // fixed when the envoy sets out, so the words never change while you read
  S.envoys.push(e);
  S.dip.last = kind; S.dip.lastLord = l.id;
  sysLog(`An envoy from ${l.name} of ${l.city} asks to be heard.`);
  return e;
}
/* The answers open to you right now, each marked with whether you can afford it. */
function envoyOpts(e) {
  return ENVOYS[e.kind].opts(lordById(e.lord), e.d).map(o => {
    const lack = o.cost ? Object.keys(o.cost).filter(r => S.res[r] < o.cost[r]) : [];
    return Object.assign({}, o, { ok: !o.need && !lack.length, lack });
  });
}
/* Give your answer. Returns what the lord said back and everything that changed, for the interface to show. */
function answerEnvoy(id, optId) {
  const i = S.envoys.findIndex(e => e.id === id);
  if (i < 0) return null;
  const e = S.envoys[i], l = lordById(e.lord), K = ENVOYS[e.kind], o = envoyOpts(e).find(x => x.id === optId);
  if (!o) return null;
  if (o.need) { toast(o.need, 'bad'); return null; }
  if (!o.ok) { toast('You cannot afford that.', 'bad'); return null; }
  const res0 = copy(S.res), att0 = l.att;
  if (o.cost) pay(o.cost);
  S.envoys.splice(i, 1);
  const out = K.pick(l, e.d, optId) || {};
  const diff = {};
  for (const r of RES) { const d = Math.round(S.res[r] - res0[r]); if (d) diff[r] = d; }
  const reply = { lord: l.id, title: e.title, chose: o.label, said: out.said || '', notes: out.notes || [], res: diff, troops: optId === 'ok' || optId === 'send' ? o.troops : null, sent: optId === 'send', delta: Math.round(l.att - att0) };
  addReport({ kind: 'envoy', icon: '📜', title: `${e.title}: ${l.name}`, text: `You answered: “${o.label}.” ${reply.notes.join(' ')}`.trim(), data: { envoy: { lord: l.id, asked: e.say, said: reply.said, delta: reply.delta, res: diff } } });
  S.reports[0].read = true;
  return reply;
}

/* ============================================================
   Your own envoys: gifts, demands and favours
   ============================================================ */
/* Three gifts you could send right now: the two goods you hold most of, and a purse of gold. */
function giftChoices() {
  const out = ['food', 'wood', 'stone', 'iron'].sort((a, b) => S.res[b] - S.res[a]).slice(0, 2).map(r => ({ res: r, n: round50(clamp(S.res[r] * 0.1, 200, 4000)) }));
  out.push({ res: 'gold', n: round50(clamp(S.res.gold * 0.15, 100, 3000)) });
  return out;
}
/* How much a gift would move them: weighed against the size of their own house, and less if you sent one a moment ago. */
function giftWorth(l, res, n) {
  let d = clamp(n * worth(res) / (110 + 55 * l.lvl), 1, 14);
  if (S.time < (l.giftAt || 0)) d *= 0.4;
  if (l.trait === 'greedy') d *= 1.25;
  if (l.trait === 'warlike') d *= 0.7;
  return Math.max(1, Math.round(d));
}
function sendGift(id, res, n) {
  const l = lordById(id);
  n = Math.floor(n);
  if (!l || !RES.includes(res) || !(n > 0)) return fail('No such gift.');
  if (S.res[res] < n) return fail(`You do not have ${fmt(n)} ${resName(res)} to give.`);
  const d = giftWorth(l, res, n);
  S.res[res] -= n;
  l.giftAt = S.time + mins(4);
  regard(l, d, `You sent them a gift of ${resName(res)}`);
  toast(`🎁 Your gift reached ${l.name}. Their regard for you rose by ${d}.`, 'good');
  if (Math.random() < 0.5) lordSay('world', l, fillSay(pick(l.att > 10 ? ['a gift from {home}. kindly done, {p}', '{home} knows how to treat a neighbour'] : ['{home} sends gifts now. I wonder what they want', 'I will take the wagons, {p}. the rest we shall see']), l));
  return OK;
}
function tributeChance(l) {
  const ratio = homePower() / Math.max(1, armyPower(l.troops) * (1 + 0.04 * l.lvl));
  return clamp(0.1 + (ratio - 1) * 0.3 + ({ cautious: 0.15, greedy: -0.05, warlike: -0.2 }[l.trait] || 0), 0.03, 0.85);
}
function demandTribute(id) {
  const l = lordById(id), st = stanceTo(l);
  if (st === 'ally' || st === 'friendly') return fail('You cannot squeeze a friend for tribute.');
  if (!bLevel('muster')) return fail('A lord with no Muster Field frightens nobody.');
  if (S.time < (l.pressAt || 0)) return fail(`${l.name} has only just heard your last demand.`);
  l.pressAt = S.time + mins(6);
  if (S.time < S.truceUntil) { S.truceUntil = S.time; sysLog('By threatening another lord you have broken the truce.'); }
  if (Math.random() < tributeChance(l)) {
    const loot = takeLoot(l.res, Infinity, 0.3);
    gain(loot);
    regard(l, -14, 'You squeezed tribute out of them');
    gossip(l, 'bully');
    toast(`🎁 ${l.name} paid your tribute rather than face your army.`, 'good');
    sysLog(`${l.name} of ${l.city} paid you tribute.`);
    return OK;
  }
  regard(l, -9, 'You demanded tribute from them');
  if (l.trait === 'warlike' || Math.random() < 0.4) l.revengeAt = S.time + rand(20000, 60000) * SLOW;
  toast(`${l.name} laughed at your demand.`, 'bad');
  lordSay('world', l, fillSay(pick(['{home} wants tribute from {city}. come and collect it, {p}', 'tribute. from me. {p} has lost their wits']), l));
  return { ok: false };
}
/* A lord who thinks well of you will send wagons if you ask — at some cost to their goodwill. */
function askFavour(id) {
  const l = lordById(id);
  if (l.att < 20) return fail(`${l.name} does not think well enough of you for that.`);
  if (S.time < (l.favourAt || 0)) return fail(`${l.name} has only just sent you wagons.`);
  l.favourAt = S.time + mins(8);
  const k = Math.max(1, Math.round(l.lvl)), loot = { food: 200 * k, wood: 200 * k, stone: 100 * k, iron: 80 * k };
  const dur = Math.max(15000, distHome(l.x, l.y) / 8 * 60000) * SLOW;
  S.marches.push({ id: S.seq++, kind: 'aid', who: l.id, fx: l.x, fy: l.y, tx: HOME_X, ty: HOME_Y, start: S.time, end: S.time + dur, troops: {}, loot });
  regard(l, -6, 'You asked them for supplies');
  toast(`📦 ${l.name} is sending wagons.`, 'good');
  return OK;
}
const buyOutPrice = l => round50(250 + 90 * l.lvl);
function buyOut(id) {
  const l = lordById(id), G = S.league;
  if (G.state !== 'war' || !G.members.includes(l.id)) return fail('They are not marching with the League.');
  if (l.id === G.lead) return fail(`${l.name} leads the League and cannot be bought.`);
  const n = Math.round(buyOutPrice(l) * (l.trait === 'warlike' || l.trait === 'honour' ? 2 : 1.3));
  if (S.res.gold < n) return fail(`It would take ${fmt(n)} gold.`);
  S.res.gold -= n;
  regard(l, 4, 'You paid them to leave the League');
  leagueQuit(l, `${l.name} of ${l.city} has quit the League.`);
  return OK;
}
function leagueTribute() {
  const cost = {};
  for (const r of RES) { const n = Math.floor(S.res[r] * Math.min(0.6, 0.3 + 0.1 * S.league.yielded) / 50) * 50; if (n > 0) cost[r] = n; }
  return cost;
}
/* Buy the whole League off, mid-war. It stands down for a while, then comes back asking for more. */
function leagueYield() {
  const G = S.league, cost = leagueTribute();
  if (G.state !== 'war') return fail('The League is not at war with you.');
  if (!canAfford(cost) || !Object.keys(cost).length) return fail('You have nothing left that the League would take.');
  pay(cost);
  G.state = 'quiet'; G.cool = S.time + mins(12); G.yielded++; G.readyAt = 0; G.members = [];
  S.marches = S.marches.filter(m => !m.league);
  S.envoys = S.envoys.filter(e => e.kind !== 'defect');
  pushChat('world', '📣', `${S.player.name} has paid tribute to the League of the Marches. Its hosts are going home.`, 'news');
  toast('🕊 The League has taken your tribute and stood down.', '');
  return OK;
}
const buyOutCost = l => Math.round(buyOutPrice(l) * (l.trait === 'warlike' || l.trait === 'honour' ? 2 : 1.3));

/* ============================================================
   The League of the Marches: the late game
   ============================================================ */
/* Each wave: how many hosts, and the strength of the whole wave as a share of your defence. The last entry repeats. */
const LEAGUE_WAVES = [[2, 0.7], [2, 0.8], [3, 1.0], [3, 1.1], [3, 1.2], [4, 1.32], [4, 1.4]];
const LEAGUE_HOST_CAP = { 1: 0.8, 2: 0.5, 3: 0.42, 4: 0.36 };      // the most one host may be, by how many march together
const leagueHas = l => S.league.state === 'war' && S.league.members.includes(l.id);
const leagueLords = () => S.league.members.map(lordById).filter(Boolean);
function leagueWar() {
  const G = S.league, lead = lordById(G.lead);
  if (G.state === 'war' || !lead) return;
  G.state = 'war'; G.resolve = 100; G.wave = 0; G.all = G.members.slice();
  G.nextAt = S.time + rand(80000, 130000) * SLOW;
  pushChat('world', '📣', `The League of the Marches — ${G.members.length} houses under ${lead.name} — has declared war on ${S.player.name}.`, 'news');
  toast('⚔ The League of the Marches has declared war on you.', 'bad');
  sysLog('The League of the Marches has declared war on you.');
  addReport({ kind: 'info', icon: '⚔', title: 'The League of the Marches goes to war', text: `${G.members.length} houses led by ${lead.name} of ${lead.city} have sworn to break you. Their hosts will come several at a time. Every host you break at your walls, every League city you sack and every League lord you win over wears down the League's resolve. When that runs out, the League breaks.` });
}
function leagueQuit(l, news) {
  const G = S.league;
  if (!G.members.includes(l.id)) return;
  G.members = G.members.filter(id => id !== l.id);
  G.resolve = Math.max(0, G.resolve - 10);
  l.peaceUntil = S.time + mins(15);
  S.marches = S.marches.filter(m => !(m.league && m.who === l.id));
  pushChat('world', '📣', news, 'news');
  toast(`🕊 ${l.name} has quit the League.`, 'good');
}
function leagueWave() {
  const G = S.league;
  G.wave++;
  const w = Math.min(G.wave, LEAGUE_WAVES.length) - 1;
  const ms = leagueLords(), hosts = shuffle(ms.slice()).slice(0, Math.min(LEAGUE_WAVES[w][0], ms.length));
  // The hosts arrive one after another, so what matters is the strength of the whole wave measured against
  // your defence: the first are a test, the later ones leave a well-kept city with a fifth of its army.
  // A League that has been broken before comes back a little harder. Sending your army away does not shrink the hosts.
  const n = hosts.length, cap = LEAGUE_HOST_CAP[n] || 0.5;
  const share = Math.min(cap, LEAGUE_WAVES[w][1] / n * (1 + 0.04 * Math.min(G.gen, 3)));
  const each = Math.max(60, Math.max(playerDefensePower(), armyPower(allPlayerTroops()) * 0.8) * share);
  const dur = Math.max(100000, Math.max(...hosts.map(l => distHome(l.x, l.y))) / 6 * 60000) * SLOW;
  hosts.forEach((l, i) => { const m = launchRaid(l, { power: each, dur: dur + i * 6000, league: true }); if (m) m.heralded = true; });
  G.nextAt = S.time + dur + rand(mins(4), mins(6.5));
  pushChat('world', '📣', `The League marches: ${hosts.map(l => l.name).join(', ')} have taken the road to ${S.city.name}.`, 'news');
  toast(`🚨 The League marches on you: ${hosts.length} hosts are on the road.`, 'bad');
  sysLog(`${hosts.length} League hosts are marching on ${S.city.name}.`);
  if (S.player.al) { const mates = alMembers(S.player.al); if (mates.length) lordSay('ally', pick(mates), fillLine(pick(ALLY_ALARM))); }
}
function leagueBroken() {
  const G = S.league, lead = lordById(G.lead) || S.lords[0];
  G.state = 'broken'; G.cool = S.time + mins(30); G.gen++; G.readyAt = 0;
  S.marches = S.marches.filter(m => !m.league);
  for (const l of S.lords) if (G.all.includes(l.id)) { l.att = Math.max(l.att, -5); l.base = Math.max(l.base, -10); l.peaceUntil = S.time + mins(20); }
  G.members = [];
  S.title = 'Warden of the Marches';
  pushChat('world', '📣', `The League of the Marches is broken. ${S.player.name} of ${S.city.name} is named Warden of the Marches.`, 'news');
  toast('🏆 The League is broken. You are Warden of the Marches!', 'good');
  sysLog('The League of the Marches is broken.');
  addReport({ kind: 'info', icon: '🏆', win: true, title: 'The League of the Marches is broken', text: 'Its hosts have gone home and its lords have sued for peace. You are named Warden of the Marches.' });
  S.envoys = S.envoys.filter(e => e.kind !== 'defect');
  addEnvoy('homage', lead, { gift: { gold: 4000 + 1500 * G.gen, food: 3000, wood: 3000, stone: 2000, iron: 2000 } }, mins(10));
}
function leagueTick() {
  const G = S.league;
  if (G.state === 'broken') { if (S.time >= G.cool) G.state = 'quiet'; return; }
  if (G.state === 'quiet') {
    if (S.time < S.truceUntil || S.time < G.cool) return;
    // The marches turn on you once you have outgrown them: the guided quests are behind you, or your Keep towers over theirs.
    if (!((S.quest.idx >= QUESTS.length || bLevel('keep') >= 7) && power() >= 2000)) return;
    if (!G.readyAt) { G.readyAt = S.time + mins(3); return; }
    if (S.time < G.readyAt) return;
    // The League is made of the houses that can reach you: the strongest of them lead it, and nobody joins from the far side of the island.
    const pull = l => lordPower(l) * nearness(l, 1.25);
    const foes = S.lords.filter(l => hostileTo(l) && l.att < 25 && pull(l) > 0).sort((a, b) => pull(b) - pull(a));
    if (foes.length < 3) { G.cool = S.time + mins(5); return; }
    G.lead = foes[0].id; G.members = foes.slice(0, 7).map(l => l.id);
    G.state = 'warned';
    addEnvoy('ultimatum', foes[0], { cost: leagueTribute(), n: G.members.length }, mins(4));
    return;
  }
  if (G.state === 'warned') { if (!S.envoys.some(e => e.kind === 'ultimatum')) leagueWar(); return; }
  // at war: lords you have won over, or who now stand with you, go home
  const lead = lordById(G.lead);
  for (const l of leagueLords()) if (l !== lead && (!hostileTo(l) || l.att >= 25)) leagueQuit(l, `${l.name} of ${l.city} has quit the League.`);
  if (G.resolve <= 0 || G.members.length < 2 || !lead || !hostileTo(lead)) return leagueBroken();
  if (S.time >= G.nextAt) leagueWave();
}

/* ============================================================
   The other alliances have their own quarrels
   ============================================================ */
function allianceDrift() {
  if (S.time < S.dip.driftAt) return;
  S.dip.driftAt = S.time + rand(mins(9), mins(16));
  const npc = S.alliances.filter(a => !a.player && alMembers(a.id).length);
  if (npc.length < 2) return;
  const a = pick(npc), b = pick(npc.filter(x => x !== a)), cur = relation(a.id, b.id);
  const hot = a.temper === 'warlike' || b.temper === 'warlike';
  const to = cur === 'war' ? 'neutral' : cur === 'friendly' ? (Math.random() < 0.5 ? 'neutral' : null) : (Math.random() < (hot ? 0.65 : 0.3) ? 'war' : 'friendly');
  if (!to) return;
  setRel(a.id, b.id, to);
  pushChat('world', '📣', to === 'war' ? `${a.name} [${a.tag}] has declared war on ${b.name} [${b.tag}]!`
    : to === 'friendly' ? `${a.name} and ${b.name} have sealed a pact of friendship.`
      : cur === 'war' ? `${a.name} and ${b.name} have made peace.` : `${a.name} has ended its pact with ${b.name}.`, 'news');
  // if one of them is the banner you serve, your leader sends word
  const mine = [a, b].find(x => x.id === S.player.al);
  if (mine && !isLeader()) { const lead = alLeader(mine); if (lead) addEnvoy('news', lead, { other: (mine === a ? b : a).id, to }); }
}

/* ============================================================
   Chat: lords answer what you actually say
   ============================================================ */
const CHAT_RES = { food: /\b(food|grain|bread|wheat)\b/, wood: /\b(wood|lumber|timber)\b/, stone: /\b(stone|rock)\b/, iron: /\b(iron|ore|steel)\b/, gold: /\b(gold|coin|silver)\b/ };
const CHAT_TIPS = [
  [/\b(walls?|towers?)\b/, 'walls take up to half the sting out of an attack and towers shoot every round. unless they bring rams'],
  [/\b(lancers?|cavalry|horse)\b/, 'pikes. always pikes. and abatis on the wall'],
  [/\b(bowm[ae]n|archers?)\b/, 'ride them down with lancers before they get a second volley off'],
  [/\b(food|upkeep|starving|hungry)\b/, 'more farms, fewer men-at-arms. or go and take a mere'],
  [/\b(camps?|raiders?)\b/, 'scout first. anything level 3 and up is hiding bowmen'],
  [/\b(scouts?|scouting|outriders?)\b/, 'send plenty of outriders: about twice the level of the place, or they get caught'],
  [/\bleague\b/, 'the League only holds while its lords think they are winning. break a host or two and watch them drift home'],
  [/\btribute\b/, 'pay once and they come back for more. beat the army they send and they stop asking'],
];
function chatReply(ch, raw) {
  const t = ' ' + String(raw).toLowerCase() + ' ';
  const pool = ch === 'ally' ? alMembers(S.player.al) : S.lords.slice();
  if (!pool.length) return;
  const has = re => re.test(t);
  const say = (l, text, delay) => { S.replies.push({ at: S.time + (delay || rand(2500, 6500)), ch, lord: l.id, text: fillSay(text, l) }); };
  const anyone = f => { const c = f ? pool.filter(f) : pool; return c.length ? pick(c) : null; };
  const named = pool.find(l => [firstName(l), houseName(l), l.city].some(w => t.includes(w.toLowerCase())));
  const res = Object.keys(CHAT_RES).find(r => CHAT_RES[r].test(t));

  // insults and threats land on whoever was named, or on the nearest hothead
  if (has(/\b(cowards?|fools?|scum|weaklings?|idiots?|pathetic|coming for you|burn you|crush you|destroy you|kill you|you are next|you're next)\b/)) {
    const l = named || anyone(x => x.trait === 'warlike' && hostileTo(x)) || anyone();
    if (named && stanceTo(named) !== 'ally') regard(named, -5, 'You insulted them in front of the whole march');
    return say(l, pick(l.trait === 'warlike' ? ['come and say that at my gate', 'big words. I know where {home} is', 'I have burned better keeps than yours for less']
      : l.trait === 'cautious' ? ['there is no call for that', 'I want no quarrel with {home}'] : ['noted, {p}. noted', 'talk is cheap. walls are not', 'careful. the marches have long memories']));
  }
  // buying and selling in the open brings a real offer to your gate
  if (res && has(/\b(sell|selling|buy|buying|trade|trading|swap|need|short|looking for|spare|anyone have|anyone got)\b/)) {
    const ok = x => !atWar(x) && x.att > -15;
    const l = (named && ok(named) ? named : null) || anyone(x => ok(x) && S.time >= (x.tradeAt || 0)) || anyone(ok);
    if (l) {
      const selling = has(/\b(sell|selling)\b/);
      say(l, pick(selling ? ['I will take {res} off your hands, {p}. my factor is on the road to you', '{res}? always. expect my envoy']
        : ['I have {res} to spare, {p}. my factor is on the road to you', '{res}? I can do {res}. expect my envoy', 'might be able to help with {res}. sending someone over']).replace(/\{res\}/g, resName(res)));
      S.dip.force = Object.assign({ at: S.time + rand(9000, 18000), kind: 'trade', lord: l.id }, selling ? { give: res } : { want: res });
      return;
    }
  }
  if (has(/\b(help|attacked|under attack|raided|being raided|siege|besieged|reinforce|reinforcements)\b/)) {
    if (ch === 'ally') return say(nearestAllies()[0], pick(['Call the banners from the Alliance hall and we ride, {p}.', 'Say the word in the hall — “Call reinforcements” — and my spears are yours.']));
    const l = named || anyone(x => x.att > 10) || anyone();
    return say(l, l.att > 10 ? pick(['hold on, {p}. if {city} can help, send word', 'walls and towers first. then tell me who it is']) : pick(['walls, towers, spike pits. nobody is coming to save {home}', 'you want help, find a banner to stand under']));
  }
  if (ch !== 'ally' && has(/\b(alliance|alliances|join|joining|recruit|recruiting|banner)\b/)) {
    if (!S.player.al) {
      if (!bLevel('embassy')) return say(anyone(x => x.al) || anyone(), 'build an Envoy Hall first, {p}. no banner hears a lord without one');
      const leads = S.alliances.filter(a => !a.player && !S.dip.never[a.id] && power() >= a.minPower * 0.7).map(alLeader).filter(l => l && l.att > -15).sort((a, b) => b.att - a.att);
      if (leads.length) {
        say(leads[0], '{al} has room for a lord like you, {p}. expect my envoy');
        S.dip.force = { at: S.time + rand(9000, 18000), kind: 'invite', lord: leads[0].id };
        return;
      }
      return say(anyone(x => x.al) || anyone(), 'grow a little first, {p}. banners look at power before anything else');
    }
    if (isLeader()) { const l = named || anyone(x => !x.al && x.att > 0); if (l) return say(l, 'I might swear to you, {p}. send an envoy and we will talk'); }
  }
  if (has(/\b(hi|hello|hey|hail|greetings|well met|good day|good morning|good evening)\b/)) {
    const l = named || anyone(x => x.att > -10) || anyone();
    say(l, pick(l.att > 10 ? ['well met, {p}', 'hail, {home}', 'good to see {home} still standing'] : l.att < -20 ? ['save your greetings', 'hm'] : ['hail', 'well met', 'welcome to the marches, {p}']));
    const l2 = !named && Math.random() < 0.5 ? anyone(x => x !== l && x.att > -10) : null;
    if (l2) say(l2, pick(['hail', 'well met']), rand(5000, 9000));
    return;
  }
  if (has(/\b(thanks|thank you|cheers|gg|well fought|good fight|appreciated)\b/)) return say(named || anyone(x => x.att > 0) || anyone(), pick(['any time', 'think nothing of it', 'gg', 'that is what neighbours are for']));
  const tip = CHAT_TIPS.find(x => x[0].test(t));
  if (tip && (has(/\?/) || has(/\b(how|what|why|which|should|tips|advice)\b/))) return say(named || anyone(x => x.att > -20) || anyone(), tip[1]);
  if (named) return say(named, pick(named.att > 15 ? ['I hear you, {p}', 'aye, {p}. what do you need?'] : named.att < -20 ? ['we have nothing to say to each other', 'talk to my walls'] : ['hm?', 'I am listening', 'go on']));
  if (Math.random() < 0.6) say(anyone(), pick(ch === 'ally' ? ALLY_REPLY : WORLD_REPLY));
}
function chatDue() {
  for (let i = S.replies.length - 1; i >= 0; i--) {
    const r = S.replies[i];
    if (S.time < r.at) continue;
    S.replies.splice(i, 1);
    const l = lordById(r.lord);
    if (l && (r.ch !== 'ally' || l.al === S.player.al)) lordSay(r.ch, l, r.text);
  }
}

/* ============================================================
   The diplomatic clock, run every few seconds of game time
   ============================================================ */
function diploTick() {
  // envoys left waiting ride home, and their lords take it as an answer
  for (let i = S.envoys.length - 1; i >= 0; i--) {
    const e = S.envoys[i];
    if (S.time < e.exp) continue;
    S.envoys.splice(i, 1);
    const l = lordById(e.lord), K = ENVOYS[e.kind];
    if (K.ignore) K.ignore(l, e.d);
    sysLog(`${l.name}'s envoy tired of waiting and rode home.`);
  }
  // promises you made
  for (let i = S.deals.length - 1; i >= 0; i--) {
    const d = S.deals[i];
    if (S.time < d.until) continue;
    const l = lordById(d.lord), t = lordById(d.target);
    if (d.kind === 'joint') {
      if (S.marches.some(m => m.who === 'player' && m.kind === 'attack' && m.tx === t.x && m.ty === t.y)) continue;   // already on the road: the promise stands
      regard(l, -12, `You promised to march on ${t.city} and never came`);
      lordSay('world', l, fillSay(pick(GOSSIP.oath), l, { tc: t.city }));
      toast(`You broke your word to ${l.name}.`, 'bad');
      sysLog(`You did not march on ${t.city} as you promised ${l.name}.`);
    }
    S.deals.splice(i, 1);
  }
  leagueTick();
  allianceDrift();

  // something you said in chat brought an envoy
  const f = S.dip.force;
  if (f && S.time >= f.at) {
    S.dip.force = null;
    const l = lordById(f.lord);
    if (l && S.envoys.length < 3 && !S.envoys.some(e => e.lord === l.id)) { const d = ENVOYS[f.kind].make(l, f); if (d) addEnvoy(f.kind, l, d); }
  }

  // otherwise: every few minutes, whichever lord has most reason to send one
  if (S.time < S.dip.next || S.time < mins(2.5) || S.envoys.length >= 2) return;
  S.dip.next = S.time + rand(mins(2.8), mins(5)) * Math.sqrt(Math.max(1, S.speed));   // at high game speed they come less often, so you are not swamped
  const c = [];
  for (const l of S.lords) {
    if (S.envoys.some(e => e.lord === l.id)) continue;
    // Lords deal with their neighbours. Beyond sixteen leagues only your own allies, and the heads of the alliances, send word.
    let near = clamp(1.6 - distHome(l.x, l.y) / 10, 0, 1.5);
    if (!near && (stanceTo(l) === 'ally' || (l.al && alLeader(alById(l.al)) === l))) near = 0.3;
    if (!near) continue;
    for (const k in ENVOYS) {
      const K = ENVOYS[k];
      if (!K.w) continue;
      let w = K.w(l);
      if (!(w > 0)) continue;
      if (k === S.dip.last) w *= 0.3;
      if (l.id === S.dip.lastLord) w *= 0.4;
      c.push([k, l, w * near]);
    }
  }
  for (let tries = 0; tries < 4 && c.length; tries++) {
    let roll = Math.random() * c.reduce((s, x) => s + x[2], 0), i = 0;
    for (; i < c.length - 1; i++) { roll -= c[i][2]; if (roll <= 0) break; }
    const [k, l] = c.splice(i, 1)[0], d = ENVOYS[k].make(l);
    if (d) { addEnvoy(k, l, d); return; }
  }
}
