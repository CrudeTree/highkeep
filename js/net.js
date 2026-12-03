'use strict';
/* ============================================================
   Highkeep — playing on a server.
   A server is one island shared by up to ten players. Each player's realm (their city, their army, the
   computer lords around them) lives in their own browser. What the server shares is: who has settled
   where, how strong they look, which wild lands fly whose flag, the world chat, and armies sent against
   another player. Every word that arrives from the server is cleaned here before the game uses it.
   ============================================================ */
const MODE_KEY = 'highkeep.mode', MP_LIST_KEY = 'highkeep.servers', MP_SAVE = 'highkeep.mp.';
const HUMAN_COLORS = ['#ff7b6b', '#59b8ff', '#7be08a', '#d48cff', '#ffb04d', '#3fe0c5', '#ff8fc0', '#c5e84d', '#9aa8ff', '#f4f4f4'];
const cleanName = s => String(s == null ? '' : s).replace(/[^\p{L}\p{N}' \-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 24);
const SOFT = { net: 1, off: 1, slow: 1, busy: 1, fault: 1, early: 1 };      // the server did not say no: ask again shortly

const Net = {
  base: (() => { const h = location.hostname; return (h === 'localhost' || h === '127.0.0.1' || h === 'highkeep.playchessx.com') ? '' : 'https://highkeep.playchessx.com'; })(),
  players: [], marches: [], lands: {}, shield: 0, grace: 900000, skew: 0, state: 'off', timer: 0, syncing: false, tried: 0, fails: 0,
  warned: {}, working: {}, claiming: {},
  list: null, listErr: '', listBusy: false, joinBusy: false,

  /* ---------- what this browser remembers ---------- */
  mode() { try { return localStorage.getItem(MODE_KEY) || ''; } catch (e) { return ''; } },
  setMode(v) { try { localStorage.setItem(MODE_KEY, v); } catch (e) { /* storage unavailable */ } },
  joined() {
    try {
      const a = JSON.parse(localStorage.getItem(MP_LIST_KEY) || '[]');
      return (Array.isArray(a) ? a : []).filter(s => s && /^[a-z0-9]{6}$/.test(s.id) && localStorage.getItem(MP_SAVE + s.id))
        .map(s => ({ id: s.id, name: cleanName(s.name), lord: cleanName(s.lord), city: cleanName(s.city) }));
    } catch (e) { return []; }
  },
  remember(mp, lord, city) {
    const a = this.joined().filter(s => s.id !== mp.id);
    a.unshift({ id: mp.id, name: mp.name, lord, city });
    try { localStorage.setItem(MP_LIST_KEY, JSON.stringify(a.slice(0, 12))); } catch (e) { /* storage unavailable */ }
  },
  forget(id) {
    try {
      localStorage.removeItem(MP_SAVE + id);
      localStorage.setItem(MP_LIST_KEY, JSON.stringify(this.joined().filter(s => s.id !== id)));
    } catch (e) { /* storage unavailable */ }
  },

  /* ---------- talking to the service ---------- */
  async call(path, body) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 12000);
    try {
      const r = await fetch(this.base + '/api/' + path, body
        ? { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(body), signal: ctl.signal, cache: 'no-store' }
        : { signal: ctl.signal, cache: 'no-store' });
      let j = null;
      try { j = await r.json(); } catch (e) { /* not ours */ }
      if (!j || typeof j !== 'object' || typeof j.ok !== 'boolean' || (r.ok && !j.ok)) return { ok: false, err: 'off', msg: 'The multiplayer service is not switched on.' };
      if (!j.ok) { j.err = String(j.err || 'fault'); j.msg = String(j.msg || 'The server said no.').slice(0, 200); }
      return j;
    } catch (e) {
      return { ok: false, err: 'net', msg: 'The multiplayer service cannot be reached.' };
    } finally { clearTimeout(t); }
  },
  post(path, body) {
    const mp = S.mp;
    return this.call(`servers/${mp.id}/${path}`, Object.assign({ pid: mp.pid, token: mp.token }, body || {}));
  },
  now() { return Date.now() + this.skew; },
  byPid(pid) { return this.players.find(p => p.pid === pid) || null; },
  counts(o, table) {
    const out = {};
    if (o && typeof o === 'object') for (const k of Object.keys(table)) { const n = Math.floor(+o[k] || 0); if (n > 0) out[k] = Math.min(n, 1e7); }
    return out;
  },
  stores(o) {
    const out = {};
    if (o && typeof o === 'object') for (const r of RES) { const n = Math.floor(+o[r] || 0); if (n > 0) out[r] = Math.min(n, 2e9); }
    return out;
  },

  /* ---------- the list of servers ---------- */
  async refresh() {
    if (this.listBusy) return;
    this.listBusy = true; Bus.emit('ui');
    const r = await this.call('servers');
    this.listBusy = false;
    if (r.ok) {
      this.listErr = '';
      this.list = (Array.isArray(r.servers) ? r.servers : []).slice(0, 60).filter(s => s && /^[a-z0-9]{6}$/.test(s.id))
        .map(s => ({ id: s.id, name: cleanName(s.name) || 'A server', players: s.players | 0, max: s.max | 0 || 10, locked: !!s.locked, online: s.online | 0 }));
    } else { this.list = null; this.listErr = r.msg; }
    Bus.emit('ui');
  },
  async create(name, code, lord, city) {
    if (this.joinBusy) return;
    this.joinBusy = true; Bus.emit('ui');
    const packed = packLayout(genLayout(newSeed()));
    const body = { name, lord, city, layout: packed };
    if (code) body.code = code;
    const r = await this.call('servers', body);
    this.joinBusy = false;
    if (!r.ok) { toast(r.msg, 'bad'); Bus.emit('ui'); return; }
    this.enter(r, packed, lord, city);
  },
  async join(id, code, lord, city) {
    if (this.joinBusy) return;
    this.joinBusy = true; Bus.emit('ui');
    const body = { lord, city };
    if (code) body.code = code;
    const r = await this.call(`servers/${id}/join`, body);
    this.joinBusy = false;
    if (!r.ok) { toast(r.msg, 'bad'); if (r.err === 'noserver' || r.err === 'full') this.refresh(); Bus.emit('ui'); return; }
    this.enter(r, r.layout, lord, city);
  },
  /* Settle on a server: a new realm on its island, kept under its own save. */
  enter(r, packed, lord, city) {
    let L;
    try {
      L = unpackLayout(packed);
      if (L.w !== L.h || L.w < 25 || L.w > 101 || L.seats.length !== SEATS || !/^[a-z0-9]{6}$/.test(r.id) || !/^p\d{1,6}$/.test(r.pid) || !L.seats[r.seat | 0]) throw new Error('odd island');
    } catch (e) { toast('That server sent an island this game cannot read.', 'bad'); Bus.emit('ui'); return; }
    if (S && !UI.unborn) save();                        // whatever was being played is kept
    this.stop();
    const mp = { id: r.id, name: cleanName(r.name) || 'A server', pid: r.pid, token: String(r.token), seat: r.seat | 0, chatN: 0, ack: 0 };
    SAVE_KEY = MP_SAVE + mp.id;
    newGame({ layout: L, seat: mp.seat, mp });
    S.player.name = cleanName(lord) || S.player.name;
    S.city.name = cleanName(city) || S.city.name;
    this.remember(mp, S.player.name, S.city.name);
    this.setMode('mp:' + mp.id);
    UI.unborn = false;
    freshViews();
    UI.modal = null;
    sysLog(`${S.player.name} raised a banner over ${S.city.name}, on ${mp.name}.`);
    toast(`You have settled on ${mp.name}.`, 'good');
    save();
    this.start();
    Bus.emit('ui');
  },
  /* Go to the solo game ('solo') or to a server joined before ('mp:<id>'). True if there was a game to carry on. */
  play(mode) {
    if (S && !UI.unborn) save();
    this.stop();
    let id = mode.startsWith('mp:') ? mode.slice(3) : '';
    SAVE_KEY = id ? MP_SAVE + id : SOLO_KEY;
    let had = load();
    if (id && !(had && S.mp)) { this.forget(id); id = ''; SAVE_KEY = SOLO_KEY; had = load(); }
    if (!had) newGame();
    this.setMode(id ? 'mp:' + id : 'solo');
    UI.unborn = !had;
    freshViews();
    UI.modal = had ? null : { type: 'welcome' };
    if (S.mp) this.start();
    return had;
  },
  async leave() {
    if (!S || !S.mp) return;
    const id = S.mp.id, r = await this.post('leave');
    if (!r.ok && SOFT[r.err]) { toast('The server cannot be reached, so your city there still stands. Try again in a moment.', 'bad'); Bus.emit('ui'); return; }
    this.stop();
    this.forget(id);
    S = null;                                           // nothing of that realm is to be saved again
    this.play('solo');
    if (UI.unborn) UI.modal = { type: 'mode' };         // no solo game to go back to: choose again
    toast('You have left the server.', '');
    Bus.emit('ui');
  },

  /* ---------- keeping in step ---------- */
  start() {
    this.stop();
    if (!S || !S.mp) return;
    this.state = 'joining';
    this.sync();
    this.timer = setInterval(() => this.sync(), 4000);
  },
  stop() {
    clearInterval(this.timer);
    this.timer = 0; this.state = 'off'; this.players = []; this.marches = []; this.lands = {}; this.shield = 0;
    this.warned = {}; this.working = {}; this.claiming = {}; this.fails = 0; this.syncing = false;
  },
  snapshot() {
    const res = {};
    for (const r of RES) res[r] = Math.floor(S.res[r] || 0);
    return { troops: homeDefTroops(), forts: S.wall.forts, wall: S.wall.level, atk: 1 + 0.05 * tech('weapons'), dfn: 1 + 0.05 * tech('armor'), res };
  },
  async sync() {
    if (!S || !S.mp || this.syncing || UI.unborn) return;
    if (document.hidden && Date.now() - this.tried < 15000) return;     // a tab in the background asks less often
    const st = S, mp = S.mp;
    this.syncing = true; this.tried = Date.now();
    const r = await this.post('sync', { pub: { keep: bLevel('keep'), power: power(), wall: S.wall.level }, def: this.snapshot(), chatAfter: mp.chatN, ack: mp.ack });
    if (S !== st || !this.timer) return;                // the player has gone elsewhere meanwhile
    this.syncing = false;
    if (!r.ok) {
      if (r.err === 'noserver' || r.err === 'nokey') return this.gone(r.err);
      if (++this.fails >= 3) this.state = 'lost';
      this.settleAll();                                 // armies waiting at another player's walls give up in the end
      Bus.emit('ui');
      return;
    }
    try { this.apply(r); } catch (e) { console.error(e); }
    Bus.emit('ui');
  },
  gone(why) {
    const mp = S.mp;
    this.stop();
    this.state = 'gone';
    UI.modal = { type: 'gone', id: mp.id, name: mp.name, text: why === 'noserver' ? 'This server has been closed, or stood empty too long and was cleared away.' : 'Your city on this server is no more: it stood empty too long, or this browser lost its key to it.' };
    Bus.emit('ui');
  },
  apply(r) {
    const mp = S.mp, me = mp.pid;
    this.skew = (+r.now || Date.now()) - Date.now();
    this.state = 'on'; this.fails = 0;
    this.shield = +r.shield || 0;
    this.grace = clamp(+r.grace || 900000, 0, 86400000);
    if (cleanName(r.name)) mp.name = cleanName(r.name);
    this.players = (Array.isArray(r.players) ? r.players : []).filter(p => p && /^p\d{1,6}$/.test(p.pid) && p.pid !== me && S.seats[p.seat]).map(p => ({
      pid: p.pid, name: cleanName(p.name) || 'A lord', city: cleanName(p.city) || 'A city', seat: p.seat | 0, x: S.seats[p.seat][0], y: S.seats[p.seat][1],
      keep: clamp(p.keep | 0, 1, 40), power: Math.max(0, Math.floor(+p.power || 0)), wall: clamp(p.wall | 0, 0, 40),
      online: +p.ago < 60000, ago: Math.max(0, +p.ago || 0), shield: +p.shield || 0, color: HUMAN_COLORS[(p.seat | 0) % HUMAN_COLORS.length],
    }));
    this.applyLands(r.lands && typeof r.lands === 'object' ? r.lands : {}, +r.now || 0);
    for (const c of Array.isArray(r.chat) ? r.chat : []) {
      if (!c || !(c.n > mp.chatN)) continue;
      mp.chatN = c.n;
      if (c.pid === me) continue;                       // my own words are already on my screen
      const text = String(c.text == null ? '' : c.text).slice(0, 220), who = this.byPid(c.pid);
      if (c.pid) pushChat('world', cleanName(c.name) || 'A lord', text, 'human', who ? who.color : '#cfd6e4');
      else pushChat('world', '📣', text, 'news');
    }
    for (const e of Array.isArray(r.events) ? r.events : []) {
      if (!e || !(e.id > mp.ack)) continue;
      mp.ack = e.id;
      try { this.news(e); } catch (err) { console.error(err); }
    }
    this.marches = (Array.isArray(r.marches) ? r.marches : []).filter(m => m && +m.eta > 0).map(m => ({ id: m.id | 0, from: String(m.from), to: String(m.to), n: Math.max(1, m.n | 0), start: +m.start || 0, eta: +m.eta }));
    for (const m of this.marches) {
      if (m.to !== me || this.warned[m.id] || !this.sighted(m)) continue;
      this.warned[m.id] = 1;
      const p = this.byPid(m.from), tower = bLevel('watchtower') >= 1;
      toast(tower && p ? `🚨 Watchtower: ${p.name} is marching on your city!` : '🚨 An enemy army is at your gates!', 'bad');
      sysLog(tower && p ? `Your watchtower sighted an army from ${p.city} marching on you.` : 'An enemy army appeared at your gates without warning.');
    }
    this.settleAll();
  },
  /* Whose flag flies where. The server's word is final for land held by other players; land of mine it has not heard of is claimed. */
  applyLands(L, now) {
    const me = S.mp.pid, seen = {};
    for (const k in L) {
      const i = +k, t = S.map[i], v = L[k];
      if (!t || !LANDS[t.t] || !Array.isArray(v) || !/^p\d{1,6}$/.test(v[0])) continue;
      if (v[0] === me) { if (t.owner !== 'player' && !this.claiming[i]) this.post('land', { i, on: false }); continue; }
      if (this.claiming[i] && t.owner === 'player') continue;
      seen[i] = 1;
      if (t.owner === 'player') S.landIdx = S.landIdx.filter(x => x !== i);
      if (t.owner !== 'H:' + v[0]) { t.owner = 'H:' + v[0]; t.troops = {}; t.scouted = null; t.respawnAt = 0; t.capAt = S.time - Math.max(0, now - (+v[1] || 0)); }
    }
    for (let i = 0; i < S.map.length; i++) {
      const t = S.map[i];
      if (t.owner && t.owner[0] === 'H' && !seen[i]) { t.owner = null; t.troops = campTroops(t.lvl, 0.6); t.scouted = null; }
    }
    this.lands = L;
    for (const i of S.landIdx) if (!L[i] || L[i][0] !== me) this.claim(i);
  },
  async claim(i) {
    if (this.claiming[i]) return;
    this.claiming[i] = 1;
    const st = S, r = await this.post('land', { i, on: true });
    if (S !== st) return;
    delete this.claiming[i];
    if (r.ok || SOFT[r.err]) return;
    const t = S.map[i];                                 // refused: somebody else's flag stays there
    if (t && t.owner === 'player') {
      t.owner = null; t.troops = campTroops(t.lvl, 0.6);
      S.landIdx = S.landIdx.filter(x => x !== i);
      toast(r.msg, 'bad');
      Bus.emit('ui');
    }
  },
  release(i) { if (S.mp) this.post('land', { i, on: false }); },
  /* How long, in whole minutes, before another player may take this land from whoever holds it (0 = now). */
  landWait(i) {
    const v = this.lands[i];
    return v && v[0] !== S.mp.pid ? Math.max(0, Math.ceil((+v[1] + this.grace - this.now()) / 60000)) : 0;
  },

  /* ---------- news the server kept for me ---------- */
  news(e) {
    const name = cleanName(e.name) || 'Another lord';
    if (e.t === 'gift') {
      const res = this.stores(e.res);
      gain(res);
      toast(`📦 A supply train from ${name} has arrived.`, 'good');
      sysLog(`${name} sent you ${RES.filter(k => res[k]).map(k => `${fmt(res[k])} ${RES_INFO[k].name.toLowerCase()}`).join(', ') || 'an empty wagon'}.`);
    } else if (e.t === 'spy') {
      toast(`Outriders from ${name} were caught spying at your walls.`, '');
      sysLog(`Your watch rode down outriders sent by ${name}.`);
    } else if (e.t === 'land') {
      const i = e.i | 0, t = S.map[i];
      if (!t || !LANDS[t.t]) return;
      S.landIdx = S.landIdx.filter(x => x !== i);
      if (t.owner === 'player') { t.owner = null; t.troops = {}; }
      addReport({ kind: 'info', icon: '🔥', title: `${name} has taken your ${LANDS[t.t].name}`, text: `Their army drove your people off the level ${t.lvl} ${LANDS[t.t].name.toLowerCase()} at (${i % MAP_W}, ${Math.floor(i / MAP_W)}). You may take it back once their flag has flown there a quarter of an hour.` });
      toast(`${name} has taken one of your lands.`, 'bad');
    } else if (e.t === 'battle') this.stormed(e, name);
  },
  /* Another player's army reached my walls. They fought the battle against the garrison I last reported; I take the same share of losses. */
  stormed(e, name) {
    const d0 = this.counts(e.d0, UNITS), dLost = this.counts(e.dLost, UNITS), a0 = this.counts(e.a0, UNITS), aLost = this.counts(e.aLost, UNITS);
    const f0 = this.counts(e.f0, FORTS), fLeft = this.counts(e.fLeft, FORTS), held = !e.win;
    for (const u in d0) {
      const keep = clamp((d0[u] - (dLost[u] || 0)) / d0[u], 0, 1);
      if (S.troops[u]) S.troops[u] = Math.round(S.troops[u] * keep);
      for (const g of S.garrison) if (g.troops[u]) g.troops[u] = Math.round(g.troops[u] * keep);
    }
    for (const k in f0) S.wall.forts[k] = Math.round((S.wall.forts[k] || 0) * clamp((fLeft[k] || 0) / f0[k], 0, 1));
    const taken = {};
    let note;
    if (held) {
      S.stats.defended++;
      const salvage = Math.round(armyPower(aLost) * 3);
      S.res.gold += salvage;
      note = `Your walls held. Arms stripped from the fallen were sold for ${fmt(salvage)} gold.`;
    } else {
      const want = this.stores(e.loot);
      for (const r of RES) { const n = Math.min(Math.floor(S.res[r] || 0), want[r] || 0, Math.ceil((S.res[r] || 0) * 0.35)); if (n > 0) { S.res[r] -= n; taken[r] = n; } }
      note = 'The city was plundered. No other player may march on you for the next half hour: use it to raise walls and fill them.';
    }
    addReport({
      kind: 'defense', icon: held ? '🛡️' : '🔥', win: held, title: held ? `Attack by ${name} repelled` : `${name} sacked your city`, text: note,
      data: {
        att: { name: `${name} — ${cleanName(e.city) || 'another player'}`, troops0: a0, lost: aLost },
        def: { name: `${S.player.name} — ${S.city.name}`, troops0: d0, lost: dLost, forts0: f0, fortsLost: fortDiff(f0, fLeft) },
        loot: taken, lootLost: !held, rounds: clamp(e.rounds | 0, 0, 99), wallMit: clamp(+e.wallMit || 0, 0, 1),
      },
    });
    toast(held ? `🛡️ You repelled ${name}'s attack!` : `🔥 ${name} has plundered your city!`, held ? 'good' : 'bad');
    sysLog(held ? `${name}'s attack broke against your walls.` : `${name} plundered your city.`);
  },

  /* ---------- armies between players ---------- */
  sighted(m) { return bLevel('watchtower') >= 1 || m.eta - this.now() < 20000; },
  /* Armies of other players on their way to me, in the shape the map and the panels draw. */
  ghosts() {
    if (!S || !S.mp || !this.marches.length) return [];
    const now = this.now(), out = [];
    for (const m of this.marches) {
      const p = this.byPid(m.from);
      if (m.to !== S.mp.pid || !p || m.eta < now - 4000 || !this.sighted(m)) continue;
      out.push({ id: 'h' + m.id, kind: 'raid', pvp: true, who: 'H:' + p.pid, name: p.name, city: p.city, n: m.n, fx: p.x, fy: p.y, tx: HOME_X, ty: HOME_Y,
        start: S.time - (now - m.start), end: S.time + Math.max(500, m.eta - now), troops: {} });
    }
    return out;
  },
  /* Why an army cannot be sent at this player just now ('' if it can). */
  barred(kind, p) {
    if (this.state !== 'on') return 'The server cannot be reached just now.';
    const left = p.shield - this.now();
    if (kind === 'attack' && left > 0) return `${p.name} is under a truce for another ${Math.ceil(left / 60000)} min.`;
    return '';
  },
  /* Tell the server an army has set out, so the other player's watch can see it coming. */
  async declare(m) {
    const st = S, r = await this.post('march', { to: m.foe, dur: Math.round(m.end - m.start), n: countTroops(m.troops) });
    if (S !== st) return;
    if (r.ok) { m.mid = r.mid; this.shield = Math.min(this.shield, this.now()); return; }
    if (SOFT[r.err]) return;                            // it will be declared again at their walls
    const i = S.marches.indexOf(m);                     // refused: the army turns round at once
    if (i >= 0) { S.marches.splice(i, 1); addTroops(S.troops, m.troops); toast(r.msg, 'bad'); Bus.emit('ui'); }
  },
  /* An army or a scouting party of mine has reached another player's city. It waits there until the server answers. */
  arrive(m) {
    S.pvp = S.pvp || [];
    S.pvp.push({ m, at: Date.now() });
    this.settleAll();
  },
  settleAll() { if (S && S.mp && S.pvp) for (const q of S.pvp.slice()) this.settle(q); },
  finish(q) { S.pvp = (S.pvp || []).filter(x => x !== q); Bus.emit('ui'); },
  turnBack(q, why) {
    addReport({ kind: 'info', icon: '↩', title: 'Your army turned back', text: why });
    toast('↩ Your army turned back without a fight.', '');
    sendReturn(q.m, q.m.troops, {});
    this.finish(q);
  },
  async settle(q) {
    const m = q.m, st = S;
    if (this.working[m.id]) return;
    this.working[m.id] = 1;
    try {
      const hard = r => { if (!SOFT[r.err]) this.turnBack(q, r.err === 'shield' ? `${r.msg} Your army turned for home.` : r.err === 'noplayer' ? 'The city was abandoned before your army arrived.' : 'The road was lost, and your captains led the army home.'); };
      if (!q.out && Date.now() - q.at > 6 * 60000) return this.turnBack(q, 'No word could be had of the city, and your captains led the army home.');
      if (m.kind === 'scout') {
        const t = await this.post('target', { to: m.foe });
        if (S !== st) return;
        if (!t.ok) return hard(t);
        return this.scouted(q, t);
      }
      if (!q.out) {
        if (!m.mid) {                                   // the server never heard of this march: say so now
          const d = await this.post('march', { to: m.foe, dur: 5000, n: countTroops(m.troops) });
          if (S !== st) return;
          if (!d.ok) return hard(d);
          m.mid = d.mid;
        }
        const t = await this.post('target', { to: m.foe });
        if (S !== st) return;
        if (!t.ok) return hard(t);
        if (+t.shield > +t.now) { this.post('recall', { mid: m.mid }); return this.turnBack(q, `${cleanName(t.name)} came under a truce before your army arrived.`); }
        q.out = this.fight(m, t);
      }
      q.tries = (q.tries || 0) + 1;
      const b = await this.post('battle', Object.assign({ to: m.foe, mid: m.mid }, q.out.wire));
      if (S !== st) return;
      if (!b.ok && b.err === 'nomarch' && q.tries > 1) return this.fought(q);    // it was fought: only the answer was lost
      if (!b.ok) return hard(b);
      this.fought(q);
    } finally { delete this.working[m.id]; }
  },
  fight(m, t) {
    const d = t.def && typeof t.def === 'object' ? t.def : {};
    const D = { troops: this.counts(d.troops, UNITS), atkMul: clamp(+d.atk || 1, 1, 4), defMul: clamp(+d.dfn || 1, 1, 4), wallLevel: clamp(d.wall | 0, 0, 40), forts: this.counts(d.forts, FORTS) };
    const A = { troops: copy(m.troops), atkMul: 1 + 0.05 * tech('weapons'), defMul: 1 + 0.05 * tech('armor') };
    const a0 = copy(A.troops), d0 = copy(D.troops), f0 = copy(D.forts);
    const r = resolveBattle(A, D), win = r.win === 'att';
    const loot = win ? takeLoot(this.stores(d.res), carryOf(r.aLeft), 0.3) : {};
    return {
      win, aLeft: r.aLeft, loot, name: cleanName(t.name) || 'Another lord', city: cleanName(t.city) || 'their city',
      report: { att: { name: S.player.name, troops0: a0, lost: r.aLost }, def: { name: `${cleanName(t.name)} — ${cleanName(t.city)}`, troops0: d0, lost: r.dLost, forts0: f0, fortsLost: fortDiff(f0, r.fortsLeft) }, loot, rounds: r.rounds, wallMit: r.wallMit },
      wire: { win, a0, aLost: r.aLost, d0, dLost: r.dLost, f0, fLeft: r.fortsLeft, loot, rounds: r.rounds, wallMit: r.wallMit },
    };
  },
  fought(q) {
    const o = q.out, tile = tileAt(q.m.tx, q.m.ty);
    if (tile) tile.scouted = null;
    addReport({ kind: 'attack', icon: o.win ? '🏆' : '💀', win: o.win, title: `${o.win ? 'Victory' : 'Defeat'} at ${o.city}`,
      text: o.win ? `You sacked ${o.name}'s city. They are under a truce for half an hour now, and will not forget this.` : `${o.name} held the walls.`, data: o.report });
    toast(o.win ? `🏆 Victory at ${o.city}!` : `💀 Your army was beaten at ${o.city}.`, o.win ? 'good' : 'bad');
    sendReturn(q.m, o.aLeft, o.loot);
    this.finish(q);
  },
  scouted(q, t) {
    const m = q.m, n = m.troops.scout || 0, lvl = clamp(t.keep | 0, 1, 40), name = cleanName(t.city) || 'their city', tile = tileAt(m.tx, m.ty);
    const d = t.def && typeof t.def === 'object' ? t.def : {};
    if (Math.random() < clamp(0.55 + (n - lvl * 2) / (lvl * 8), 0.1, 0.97)) {
      const intel = { time: S.time, troops: this.counts(d.troops, UNITS), res: this.stores(d.res), wall: clamp(d.wall | 0, 0, 40), towers: this.counts(d.forts, FORTS).tower || 0 };
      if (tile) tile.scouted = intel;
      S.stats.scouts++;
      addReport({ kind: 'scout', icon: '👁️', win: true, title: `Scouting report: ${name}`, text: `Your outriders slipped in and out of ${name} unseen.`, data: { intel } });
      toast(`👁️ Your scouts report back from ${name}.`, 'good');
      sendReturn(m, m.troops, {});
    } else {
      const lost = Math.ceil(n * 0.6);
      this.post('caught', { to: m.foe });
      addReport({ kind: 'scout', icon: '👁️', win: false, title: `Scouts caught at ${name}`, text: `${lost} of your ${n} outriders were ridden down before they saw anything, and ${cleanName(t.name)} knows who sent them. Bigger cities keep sharper watch — send more next time.` });
      toast(`Your scouts were caught at ${name}.`, 'bad');
      sendReturn(m, { scout: n - lost }, {});
    }
    this.finish(q);
  },

  /* ---------- words and wagons ---------- */
  say(text) { this.post('chat', { text }).then(r => { if (!r.ok && r.err !== 'slow') toast('The others could not hear that: ' + r.msg, 'bad'); }); },
  async give(pid, res, n) {
    const p = this.byPid(pid);
    n = Math.floor(Math.min(n, S.res[res] || 0));
    if (!p || !RES.includes(res) || n <= 0) return fail('You have none of that to send.');
    S.res[res] -= n;
    const st = S, r = await this.post('gift', { to: pid, res: { [res]: n } });
    if (S !== st) return;
    if (r.ok) { toast(`📦 ${fmt(n)} ${RES_INFO[res].name.toLowerCase()} sent to ${p.name}.`, 'good'); sysLog(`You sent ${fmt(n)} ${RES_INFO[res].name.toLowerCase()} to ${p.name}.`); }
    else { S.res[res] += n; toast(r.msg, 'bad'); }
    Bus.emit('ui');
  },
};
