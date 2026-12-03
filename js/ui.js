'use strict';
/* ============================================================
   Highkeep — interface.
   Every panel is rendered to an HTML string; when that string
   changes, only the parts of the page that differ are updated.
   Countdowns and progress bars are patched in place each frame.
   ============================================================ */

const UI = { view: 'city', modal: null, chatTab: 'world', alTab: 'members', sel: {}, heard: {}, told: {}, marketAmt: 500, handled: false, chatJump: true,
  phone: false, land: false, sheet: null, tapDone: false };

/* On a phone the same game is laid out for a thumb: tabs along the bottom, and the task list and the chat as
   panels that slide over the scene (UI.sheet) instead of standing beside it. Held sideways (UI.land) the tabs move to the left edge. */
const PHONE_MQ = window.matchMedia('(max-width: 700px), (max-height: 520px)');
const LAND_MQ = window.matchMedia('(max-height: 520px) and (orientation: landscape)');
function setMode() {
  const was = UI.phone + '|' + UI.land;
  UI.phone = PHONE_MQ.matches;
  UI.land = UI.phone && LAND_MQ.matches;
  document.body.classList.toggle('phone', UI.phone);
  document.body.classList.toggle('land', UI.land);
  if (!UI.phone) UI.sheet = null;
  if (was !== UI.phone + '|' + UI.land) CityView.homed = false;   // the city picks its starting zoom again for the new shape
}
/* Short numbers for the narrow top bar: 9876, 12.3k, 123k, 1.23M. */
/* The same instructions, worded for a finger. */
const inTouch = s => !UI.phone ? s : s.replace(/\bClick\b/g, 'Tap').replace(/\bclick\b/g, 'tap').replace('Scroll to look closer', 'Pinch to look closer');
const fmtK = n => { n = Math.floor(n); const a = Math.abs(n); return a < 1e4 ? String(n) : a < 99950 ? (n / 1e3).toFixed(1) + 'k' : fmt(n); };

const num = v => { const n = parseInt(String(v == null ? '' : v).replace(/[^\d]/g, ''), 10); return isNaN(n) ? 0 : n; };
const fmtDur = ms => { const s = Math.max(1, Math.round(ms / 1000)); return s < 60 ? s + 's' : fmtTime(ms); };
const fmtAgo = ms => { const s = Math.floor(ms / 1000); return s < 60 ? 'just now' : s < 3600 ? Math.floor(s / 60) + ' min ago' : Math.floor(s / 3600) + ' h ago'; };
const nameOf = u => (UNITS[u] || FORTS[u] || {}).name || u;

/* Put a panel's new markup on screen. Only the parts that differ are changed: the pictures stay put, a button stays the
   same button under the finger pressing it, and the number box being typed in keeps its keyboard. Throwing the whole
   panel away and drawing it again made a phone flicker, and it dropped an open keyboard and brought it back. */
const PARSE = document.createElement('template');
function setHTML(el, html) {
  if (el.__html === html) return false;
  const act = document.activeElement;
  let fid = null, ss = 0, se = 0;
  if (act && act.id && el.contains(act)) {
    fid = act.id;
    try { ss = act.selectionStart; se = act.selectionEnd; } catch (e) { /* not a text field */ }
  }
  const scrolls = {};
  el.querySelectorAll('[data-scroll]').forEach(n => { scrolls[n.dataset.scroll] = n.scrollTop; });
  PARSE.innerHTML = html;
  morph(el, PARSE.content);
  el.__html = html;
  el.querySelectorAll('[data-scroll]').forEach(n => { const s = scrolls[n.dataset.scroll]; if (s != null && n.scrollTop !== s) n.scrollTop = s; });
  if (fid && document.activeElement !== act) {        // the box had to be replaced after all: the new one takes the cursor
    const n = document.getElementById(fid);
    if (n) { n.focus(); try { n.setSelectionRange(ss, se); } catch (e) { /* ignore */ } }
  }
  return true;
}
/* Make the children of `live` match those of `want`, keeping every node that is still the same kind of thing. */
function morph(live, want) {
  let a = live.firstChild, b = want.firstChild;
  while (b) {
    const next = b.nextSibling;
    if (!a) live.appendChild(b);
    else if (sameKind(a, b)) { patchNode(a, b); a = a.nextSibling; }
    else { const after = a.nextSibling; live.replaceChild(b, a); a = after; }
    b = next;
  }
  while (a) { const after = a.nextSibling; live.removeChild(a); a = after; }
}
/* An element with another tag, id or input type is a different thing, and is replaced rather than changed into it. */
const sameKind = (a, b) => a.nodeType === b.nodeType && a.nodeName === b.nodeName &&
  (a.nodeType !== 1 || (a.namespaceURI === b.namespaceURI && a.id === b.id && a.getAttribute('type') === b.getAttribute('type')));
function patchNode(a, b) {
  if (a.nodeType !== 1) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
  for (let i = a.attributes.length - 1; i >= 0; i--) {
    const t = a.attributes[i];
    if (!b.hasAttributeNS(t.namespaceURI, t.localName)) a.removeAttributeNS(t.namespaceURI, t.localName);
  }
  for (const t of b.attributes) if (a.getAttributeNS(t.namespaceURI, t.localName) !== t.value) a.setAttributeNS(t.namespaceURI, t.name, t.value);
  if (a.nodeName === 'INPUT') { const v = b.getAttribute('value') || ''; if (a.value !== v) a.value = v; }   // what is typed lives in the box, not in its markup
  morph(a, b);
}

/* ============================================================
   Pictures. Everything shown is one of the rendered pieces
   listed in sprites.js; these helpers pick and size them.
   ============================================================ */
const RES_ART = { food: 'i_food', wood: 'i_wood', stone: 'i_stone', iron: 'i_iron', gold: 'i_gold', pop: 'i_pop' };
const TECH_ART = { agri: 'i_food', forestry: 'i_wood', masonry: 'i_stone', smelting: 'i_iron', weapons: 'i_weapons', armor: 'i_armor', logistics: 'i_cart', engineering: 'i_hammer' };
const pic = (name, cls) => `<img class="${cls || 'pic'}" src="${artSrc(name)}" alt="" draggable="false">`;
const ico = name => pic(name, 'ico');                 // a picture the height of the text around it
const resIco = r => ico(RES_ART[r]);
const sym = name => `<svg class="sym" aria-hidden="true"><use href="#s-${name}"/></svg>`;
function artOf(key) {
  if (UNITS[key]) return 'u_' + key;
  if (FORTS[key]) return 'f_' + key;
  if (key === 'wall') return 'gate';
  if (key === 'keep') return keepArt(bLevel('keep'));
  if (BUILDINGS[key]) return key;
  if (LANDS[key]) return 't_' + key;
  return TECH_ART[key] || 'i_scroll';
}
const iconOf = key => ico(artOf(key));

/* A building or a piece of land standing on its own tile of turf, fitted into a box W wide and H high. */
function stand(name, W, H) {
  const s = ART.sprites[name], R = (name.startsWith('keep') ? 1.04 : 0.52) * ART.tw, r = R * ART.th / ART.tw, lip = R * 0.11;
  const l = Math.min(-s.ax, -R), t = -s.ay, w = Math.max(s.w - s.ax, R) - l, h = Math.max(s.h - s.ay, r + lip) - t;
  const k = Math.min(W / w, H / h), ox = (W - w * k) / 2 - l * k, oy = H - h * k - t * k, f = n => n.toFixed(1);
  return `<span class="stand" style="width:${W}px;height:${H}px"><i class="turf" style="left:${f(ox - R * k)}px;top:${f(oy - r * k)}px;width:${f(2 * R * k)}px;height:${f((2 * r + lip) * k)}px;--lip:${f(lip * k)}px"></i><img src="${artSrc(name)}" style="left:${f(ox - s.ax * k)}px;top:${f(oy - s.ay * k)}px;width:${f(s.w * k)}px;height:${f(s.h * k)}px" alt="" draggable="false"></span>`;
}
/* The picture at the start of a list row. */
function rowArt(key) {
  const a = artOf(key), g = ART.sprites[a].g;
  return g === 'b' || g === 'm' ? stand(a, 78, 62) : pic(a);
}

/* The simulation marks its messages and reports with a small symbol; each one has a picture. */
const SYMBOL_ART = {};
[['🏆', 'i_power'], ['💀', 't_ruin'], ['🔥', 't_ruin'], ['👁', 'u_scout'], ['🛡', 'i_armor'], ['📌', 'i_scroll'], ['🎁', 'i_gold'], ['↩', 'army_white'],
  ['📦', 'i_cart'], ['🕊', 'i_truce'], ['⚔', 'i_weapons'], ['🚨', 'army_red'], ['📣', 'i_scroll'], ['🕳', 'f_spike'], ['🚧', 'f_abatis'], ['🗼', 'f_tower'], ['📜', 'i_scroll']]
  .forEach(([s, a]) => { SYMBOL_ART[s.replace(/️/g, '')] = a; });
const symbolArt = s => SYMBOL_ART[String(s || '').replace(/️/g, '')] || null;
const reportArt = r => symbolArt(r.icon) || (r.kind === 'scout' ? 'u_scout' : r.kind === 'defense' ? 'i_armor' : r.kind === 'attack' ? 'i_weapons' : 'i_scroll');

/* ---------- small pieces ---------- */
const chips = obj => RES.filter(r => obj[r] > 0).map(r => `<span class="chip">${resIco(r)}${fmt(obj[r])}</span>`).join('');
const costChips = cost => Object.keys(cost).map(r => `<span class="chip ${S.res[r] < cost[r] ? 'lack' : ''}">${resIco(r)}${fmt(cost[r])}</span>`).join('');
const timeChip = ms => `<span class="chip">${sym('clock')}${fmtDur(ms)}</span>`;
function troopChips(t) {
  const ks = Object.keys(t || {}).filter(u => t[u] > 0);
  if (!ks.length) return '<span class="muted">none</span>';
  return ks.map(u => `<span class="chip" title="${nameOf(u)}">${iconOf(u)}${fmt(t[u])}</span>`).join('');
}
const rewardChips = r => chips(r) + (r.troops ? troopChips(r.troops) : '');
const statLine = d => `<span title="Attack">${sym('sword')}${d.atk}</span><span title="Defence">${sym('shield')}${d.def}</span><span title="Health">${sym('heart')}${d.hp}</span><span title="Speed, in leagues per minute">${sym('speed')}${+(d.speed / SLOW).toFixed(1)}</span><span title="Carrying capacity">${sym('carry')}${d.carry}</span>`;
const lockNote = text => `<span class="warn">${sym('lock')}${text}</span>`;
function qItem(icon, label, start, end, cls, sub) {
  return `<div class="q ${cls || ''}"><div class="q-top"><span class="q-l">${icon}<span>${label}</span></span><b data-end="${end}"></b></div>${sub ? `<div class="q-sub">${sub}</div>` : ''}<div class="bar"><i data-p0="${start}" data-p1="${end}"></i></div></div>`;
}
const cardHead = (art, title, extra) => `<div class="card-h"><span>${ico(art)}${title}</span>${extra || ''}</div>`;
function stanceLabel(l) {
  const st = stanceTo(l);
  if (st === 'ally') return ['Ally', 'good'];
  if (st === 'friendly') return ['Pact', 'good'];
  if (st === 'war') return ['At war', 'bad'];
  return l.att < -20 ? ['Hostile', 'bad'] : ['Neutral', ''];
}
const mood = att => att >= 40 ? 'Loyal' : att >= 12 ? 'Friendly' : att >= -15 ? 'Wary' : att >= -40 ? 'Cold' : 'Hostile';

/* ============================================================
   Top bar and navigation
   ============================================================ */
function initChrome() {
  $('#crest').innerHTML = pic('keep');
  $('#resbar').innerHTML = RES.map(r =>
    `<div class="res" id="res-${r}"><span class="r-ico">${pic(RES_ART[r])}</span><span class="r-txt"><b id="rv-${r}">0</b><small id="rr-${r}"></small></span></div>`).join('')
    + `<div class="res" id="res-pop" title="Idle people — taxed for gold, recruited when you train troops"><span class="r-ico">${pic('i_pop')}</span><span class="r-txt"><b id="rv-pop">0</b><small id="rr-pop"></small></span></div>`;
  $('#speed').innerHTML = (TESTING ? [[0, '<i class="pause"></i>'], [1, '1×'], [3, '3×'], [10, '10×']] : [[0, '<i class="pause"></i>'], [1, '<i class="play"></i>']]).map(([v, l]) =>
    `<button data-act="speed" data-v="${v}" title="${!v ? 'Pause' : TESTING ? 'Game speed ' + v + '×' : 'Play'}">${l}</button>`).join('');
  $('#mapLegend').innerHTML = [['t_home1', 'Your city'], ['t_city1', 'Rival lord'], ['t_camp', 'Raider camp']]
    .concat(Object.keys(LANDS).map(k => ['t_' + k, `${LANDS[k].name} <small>${RES_INFO[LANDS[k].res].name.toLowerCase()}</small>`]))
    .map(([a, l]) => `<span>${ico(a)}${l}</span>`).join('');
  document.title = TITLE;
}
function updateTop() {
  const r = rates(), cap = storageCap(), f = UI.phone ? fmtK : fmt;
  for (const k of RES) {
    const rate = Math.round(r[k]), box = $('#res-' + k);
    $('#rv-' + k).textContent = f(S.res[k]);
    $('#rr-' + k).textContent = `${rate >= 0 ? '+' : ''}${f(rate)}${UI.phone ? '' : '/min'}`;
    box.classList.toggle('full', k !== 'gold' && S.res[k] >= cap);
    box.classList.toggle('neg', rate < 0);
    box.title = k === 'gold' ? 'Gold — taxes from your people' : `${RES_INFO[k].name} — storage ${fmt(cap)}${k === 'food' ? ` · troops eat ${fmt(r.upkeep)}/min` : ''}`;
  }
  $('#rv-pop').textContent = f(S.pop);
  $('#rr-pop').textContent = `of ${f(popCap())}`;
  $('#cityLabel').textContent = `${S.city.name} · ${S.player.name}${S.title ? ', ' + S.title : ''}`;
  setHTML($('#powerPill'), `${ico('i_power')}<span>${fmt(power())}</span>`);
  const tr = $('#truce'), on = S.time < S.truceUntil, guard = S.mp ? Net.shield - Net.now() : 0;   // the lords' truce first, then the one between players
  tr.classList.toggle('hidden', !on && guard <= 0);
  if (on) setHTML(tr, `${ico('i_truce')}<span><span class="t-w">Truce </span><b data-end="${S.truceUntil}"></b></span>`);
  else if (guard > 0) setHTML(tr, `${ico('i_truce')}<span><span class="t-w">Shield </span><b>${fmtTime(guard)}</b></span>`);
  tr.title = on ? 'While the truce lasts, no lord may attack you. Attacking another lord\'s city ends it early.' : 'No other player may march on you while this lasts. Marching on another player ends it early.';
  document.body.classList.toggle('mp', !!S.mp);
  const np = $('#netPill');
  np.classList.toggle('hidden', !S.mp);
  if (S.mp) {
    np.classList.toggle('lost', Net.state === 'lost');
    setHTML(np, `<i class="dot"></i><span>${esc(S.mp.name)}</span><small>${Net.state === 'lost' ? 'reconnecting…' : Net.state === 'on' ? `${Net.players.filter(p => p.online).length + 1} here` : 'joining…'}</small>`);
  }
  for (const b of $$('#speed button')) b.classList.toggle('on', +b.dataset.v === S.speed);
}
const incoming = () => S.marches.filter(m => m.kind === 'raid' && raidVisible(m)).concat(Net.ghosts());
function renderNav() {
  const unread = S.reports.filter(r => !r.read).length;
  const raid = incoming().length > 0;
  const items = [['city', 'keep', 'City'], ['world', 'i_map', 'World'], ['army', 'i_weapons', 'Army'], ['alliance', 'i_armor', 'Alliance'], ['reports', 'i_scroll', 'Reports'], ['ranks', 'i_power', 'Ranks']];
  const sheet = UI.phone ? UI.sheet : null;
  let h = items.map(([v, art, label]) =>
    `<button class="nav-btn ${!sheet && UI.view === v ? 'on' : ''} ${v === 'world' && raid ? 'alarm' : ''}" data-act="nav" data-view="${v}"><span class="n-ico">${pic(art)}</span><span class="n-lbl">${label}</span>${v === 'reports' && unread ? `<span class="badge">${unread}</span>` : ''}</button>`).join('');
  if (UI.phone) {                                     // the two panels that stand beside the scene on a wide screen
    const due = incoming().length + S.envoys.length + (S.quest.ready ? 1 : 0);
    h += `<button class="nav-btn ${sheet === 'side' ? 'on' : ''}" data-act="sheet" data-s="side"><span class="n-ico">${pic('i_hammer')}</span><span class="n-lbl">Tasks</span>${due ? `<span class="badge">${due}</span>` : ''}</button>`
      + `<button class="nav-btn ${sheet === 'chat' ? 'on' : ''}" data-act="sheet" data-s="chat"><span class="n-ico">${pic('i_pop')}</span><span class="n-lbl">Chat</span></button>`;
  }
  return h;
}
/* Phones: the one thing that most needs the player, in a line under the top bar. Touching it opens the task list. */
function renderMini() {
  const raids = incoming().sort((a, b) => a.end - b.end);
  const G = S.league, q = QUESTS[S.quest.idx];
  let cls = '', act = 'data-act="sheet" data-s="side" data-open="1"', main;
  if (raids.length) { cls = 'alert'; main = `${ico('army_red')}<span>Incoming attack</span><b data-end="${raids[0].end}"></b>`; }
  else if (S.envoys.length) {
    const e = S.envoys[0];
    cls = 'ready'; act = `data-act="envoy" data-id="${e.id}"`;
    main = `${ico('i_scroll')}<span>An envoy from ${esc(lordById(e.lord).name)} is waiting</span>`;
  } else if (q && S.quest.ready) { cls = 'ready'; main = `${ico('i_scroll')}<span>Quest done — claim your reward</span>`; }
  else if (G.state === 'war') {
    const road = S.marches.some(m => m.league);
    cls = 'war'; main = `${ico('i_weapons')}<span>${road ? 'League hosts are on the road to you' : 'The League gathers its next hosts'}</span>${road ? '' : `<b data-end="${G.nextAt}"></b>`}`;
  } else if (q) main = `${ico('i_scroll')}<span>${q.title}</span>`;
  else main = `${ico('i_power')}<span>${S.title ? esc(S.title) : 'The marches are yours to shape'}</span>`;
  const b = S.builds.slice().sort((x, y) => x.end - y.end)[0];
  return `<button class="mini-b ${cls}" ${act}><span class="mini-m">${main}</span><span class="mini-w ${S.builds.length ? '' : 'free'}">${ico('i_hammer')}${S.builds.length}/${BUILD_SLOTS}${b ? ` <b data-end="${b.end}"></b>` : ''}</span><i class="chev"></i></button>`;
}

/* ============================================================
   Side panel: quest, alerts, queues
   ============================================================ */
function renderSide() {
  let h = '';
  const wt = bLevel('watchtower');
  for (const m of incoming()) {
    const l = m.pvp ? null : lordById(m.who), count = m.pvp ? m.n : countTroops(m.troops);
    let detail = 'An unknown host is at your gates!';
    if (wt >= 1) detail = m.pvp ? `${esc(m.name)}, another player, marches from ${esc(m.city)}.` : `${esc(lordTag(l))} marches from ${esc(l.city)}.`;
    if (wt >= 5 && !m.pvp) detail += `<div class="chips">${troopChips(m.troops)}</div>`;
    else if (wt >= 3) detail += ` About ${fmt(Math.max(10, Math.round(count / 10) * 10))} troops.`;
    h += `<div class="card alert"><div class="q-top"><span class="q-l">${ico('army_red')}<span>Incoming attack</span></span><b data-end="${m.end}"></b></div><div class="q-sub">${detail}</div><div class="bar red"><i data-p0="${m.start}" data-p1="${m.end}"></i></div></div>`;
  }
  const G = S.league;
  for (const e of S.envoys) {
    const l = lordById(e.lord);
    h += `<div class="card envoy"><div class="env-c">${armsOf(l)}<div><small>Envoy from ${esc(l.name)}</small><b>${esc(e.title)}</b></div></div><div class="q-top"><span class="muted">Rides home in <b data-end="${e.exp}"></b></span><button class="btn sm" data-act="envoy" data-id="${e.id}">Hear them</button></div></div>`;
  }
  if (G.state === 'war') {
    const road = S.marches.filter(m => m.league).length;
    h += `<div class="card league">${cardHead('i_weapons', 'The League', `<span class="muted">${G.members.length} houses at war with you</span>`)}
      <div class="q-top"><span>Their resolve</span><b>${Math.round(G.resolve)}%</b></div><div class="bar red"><i style="width:${Math.round(G.resolve)}%"></i></div>
      <div class="lg-arms">${leagueLords().map(l => `<button data-act="court" data-id="${l.id}" class="${l.id === G.lead ? 'lead' : ''}" title="${esc(l.name)} of ${esc(l.city)}${l.id === G.lead ? ' — leads the League' : ''}">${armsOf(l)}</button>`).join('')}</div>
      <div class="q-sub">${road ? `${road} League ${road === 1 ? 'host is' : 'hosts are'} on the road to you.` : `<span>Their next hosts gather in <b data-end="${G.nextAt}"></b></span>`}</div>
      <div class="q-sub">Break their hosts at your walls, sack their cities, or buy their lords off one by one.</div></div>`;
  }
  const q = QUESTS[S.quest.idx];
  if (q) {
    h += `<div class="card quest ${S.quest.ready ? 'ready' : ''}">${cardHead('i_scroll', `Quest ${S.quest.idx + 1} of ${QUESTS.length}`)}<b>${q.title}</b><p>${inTouch(q.text)}</p><div class="reward"><span class="muted">Reward</span> ${rewardChips(q.reward)}</div>${S.quest.ready ? '<button class="btn wide" data-act="claim">Claim reward</button>' : ''}</div>`;
  } else {
    h += S.title
      ? `<div class="card quest">${cardHead('i_power', 'Your title')}<b>${esc(S.title)}</b><p>You broke the League of the Marches. The lords who marched in it have sworn peace — for now.</p></div>`
      : G.state === 'war' ? ''
        : `<div class="card quest">${cardHead('i_scroll', 'Quests')}<b>Your lessons are over</b><p>The marches are yours to shape. Every lord is watching how you grow — and how you treat them.</p></div>`;
  }

  h += `<div class="card">${cardHead('i_hammer', 'Construction', `<span class="muted">${S.builds.length}/${BUILD_SLOTS}</span>`)}`;
  if (!S.builds.length) h += '<div class="idle">Builders are idle.</div>';
  for (const b of S.builds) h += qItem(iconOf(b.type), `${BUILDINGS[b.type].name} → ${b.to}`, b.start, b.end);
  h += '</div>';

  const queue = (art, title, list, defs) => {
    if (!list.length) return '';
    let s = `<div class="card">${cardHead(art, title)}`;
    list.forEach((it, i) => {
      const d = defs[it.key];
      if (i === 0 && it.next) {
        const end = it.next + (it.count - 1) * it.per;
        s += qItem(iconOf(it.key), `${d.name} × ${fmt(it.count)}`, end - it.total * it.per, end);
      } else s += `<div class="q"><div class="q-top"><span class="q-l">${iconOf(it.key)}<span>${d.name} × ${fmt(it.count)}</span></span><b class="muted">queued</b></div></div>`;
    });
    return s + '</div>';
  };
  h += queue('i_weapons', 'Training', S.training, UNITS);
  h += queue('gate', 'Wall crews', S.fortQueue, FORTS);
  if (S.researching) {
    const r = S.researching, t = TECHS[r.k];
    h += `<div class="card">${cardHead('academy', 'Study')}${qItem(iconOf(r.k), `${t.name} → ${r.to}`, r.start, r.end)}</div>`;
  }

  const mine = S.marches.filter(m => m.kind !== 'raid');
  if (mine.length) {
    h += `<div class="card">${cardHead('army_gold', 'On the road')}`;
    for (const m of mine) {
      if (m.kind === 'attack') h += qItem(ico('i_weapons'), `Attack → (${m.tx}, ${m.ty})`, m.start, m.end, '', troopChips(m.troops));
      else if (m.kind === 'scout') h += qItem(ico('u_scout'), `Scouting (${m.tx}, ${m.ty})`, m.start, m.end);
      else if (m.kind === 'return') h += qItem(ico('army_white'), 'Returning home', m.start, m.end, '', troopChips(m.troops) + chips(m.loot || {}));
      else if (m.kind === 'reinforce') h += qItem(ico('i_armor'), `Allies from ${esc(lordById(m.who).city)}`, m.start, m.end, 'ally', troopChips(m.troops));
      else if (m.kind === 'aid') h += qItem(ico('i_cart'), `Supplies from ${esc(lordById(m.who).city)}`, m.start, m.end, 'ally', chips(m.loot));
      else if (m.kind === 'support') h += qItem(ico('i_armor'), `Company to ${esc(lordById(m.lord).city)}`, m.start, m.end, '', troopChips(m.troops));
    }
    h += '</div>';
  }
  const vows = [];
  for (const d of S.deals) if (d.kind === 'joint') vows.push(qItem(ico('i_weapons'), `March on ${esc(lordById(d.target).city)} with ${esc(firstName(lordById(d.lord)))}`, d.until - 1, d.until, '', 'Attack that city in time and their host joins yours.'));
  const sworn = S.lords.filter(l => S.time < (l.peaceUntil || 0) && stanceTo(l) !== 'ally');
  for (const l of sworn.slice(0, 3)) vows.push(`<div class="q"><div class="q-top"><span class="q-l">${ico('i_truce')}<span>${lordLink(l)} keeps the peace</span></span><b data-end="${l.peaceUntil}"></b></div></div>`);
  if (sworn.length > 3) vows.push(`<div class="q-sub">…and ${sworn.length - 3} more lords have sworn peace.</div>`);
  if (vows.length) h += `<div class="card">${cardHead('i_scroll', 'Promises')}${vows.join('')}</div>`;
  if (S.garrison.length) {
    h += `<div class="card">${cardHead('i_armor', 'Allied garrison')}`;
    for (const g of S.garrison) h += qItem(ico('army_green'), esc(lordById(g.lord).name), g.start, g.until, 'ally', troopChips(g.troops));
    h += '</div>';
  }
  return h;
}

/* ============================================================
   Army, reports, rankings
   ============================================================ */
/* Who beats whom, read straight from the battle rules so the chart can never drift from them. */
const TYPE_WORD = { inf: 'levies, men-at-arms', pike: 'pikemen', ranged: 'bowmen', cav: 'lancers', scout: 'outriders', siege: 'siege engines', fort: 'arrow towers' };
const cap1 = s => s ? s[0].toUpperCase() + s.slice(1) : '–';
const strongVs = t => cap1(Object.keys(COUNTER[t] || {}).filter(k => COUNTER[t][k] > 1).map(k => TYPE_WORD[k]).join(', '));
const weakVs = t => cap1(Object.keys(COUNTER).filter(a => COUNTER[a][t] > 1).map(a => TYPE_WORD[a]).join(', '));

/* The Army page is a roster chart: one line per kind of troop, name on the left, counts on the right,
   and a bar between them so the sizes can be compared at a glance. */
function renderArmy() {
  const all = allPlayerTroops(), queued = {};
  for (const t of S.training) queued[t.key] = (queued[t.key] || 0) + t.count;
  const rows = Object.keys(UNITS).map(u => {
    const d = UNITS[u], home = S.troops[u] || 0, total = all[u] || 0;
    return { u, d, home, away: total - home, tr: queued[u] || 0, total, locked: bLevel(d.from) < d.lvl };
  });
  const sum = k => rows.reduce((n, r) => n + r[k], 0), top = Math.max(1, ...rows.map(r => r.total + r.tr));
  const cell = (n, plus) => `<td class="r ${plus ? 'rs-plus' : ''} ${n ? '' : 'zero'}">${n ? (plus ? '+' : '') + fmt(n) : '–'}</td>`;
  const seg = (n, cls) => n > 0 ? `<i class="${cls}" style="width:${(100 * n / top).toFixed(2)}%"></i>` : '';
  const out = playerMarches();

  let h = `<div class="page"><div class="page-h army-h"><h2>Army</h2>
    <div class="stat-row">
      <div class="stat"><label>Troops</label><b>${fmt(sum('total'))}</b></div>
      <div class="stat"><label>Army power</label><b>${fmt(armyPower(all))}</b></div>
      <div class="stat"><label>Food eaten</label><b>${resIco('food')}${fmt(upkeep())}${UI.phone ? '/min' : ' a minute'}</b></div>
      <div class="stat"><label>Marches out</label><b>${out.length} of ${marchLimit()}</b></div>
      <div class="stat"><label>Largest march</label><b>${fmt(bLevel('muster') ? marchCap(bLevel('muster')) : 0)}</b></div>
    </div></div>
    <div class="tbl-x"><table class="tbl roster"><thead><tr><th>Unit</th><th class="rs-bar"></th><th class="r"><i class="key home"></i>${UI.phone ? 'Home' : 'At home'}</th><th class="r"><i class="key away"></i>Away</th><th class="r">Total</th><th class="r"><i class="key train"></i>${UI.phone ? 'Training' : 'In training'}</th><th class="rs-act"></th></tr></thead><tbody>`;
  for (const r of rows) {
    h += `<tr class="${r.locked ? 'dim' : ''}"><td><div class="rs-unit" ${UI.phone && !r.locked ? `data-act="openB" data-type="${r.d.from}"` : ''}><span class="rs-art">${pic('u_' + r.u)}</span><span><b>${r.d.name}</b>${UI.phone && r.locked ? `<small>${sym('lock')}${BUILDINGS[r.d.from].name} ${r.d.lvl}</small>` : ''}</span></div></td>
      <td class="rs-bar"><div class="rs-track" title="${fmt(r.home)} at home, ${fmt(r.away)} away, ${fmt(r.tr)} in training">${seg(r.home, 'home')}${seg(r.away, 'away')}${seg(r.tr, 'train')}</div></td>
      ${cell(r.home)}${cell(r.away)}<td class="r rs-total ${r.total ? '' : 'zero'}">${fmt(r.total)}</td>${cell(r.tr, 1)}
      <td class="r rs-act">${r.locked ? lockNote(`${BUILDINGS[r.d.from].name} level ${r.d.lvl}`) : `<button class="btn sm ghost" data-act="openB" data-type="${r.d.from}">Train</button>`}</td></tr>`;
  }
  h += `</tbody><tfoot><tr class="rs-sum"><td><div class="rs-unit"><span class="rs-art">${pic('army_gold')}</span><b>Whole army</b></div></td><td class="rs-bar"></td>
    ${cell(sum('home'))}${cell(sum('away'))}<td class="r rs-total">${fmt(sum('total'))}</td>${cell(sum('tr'), 1)}<td class="rs-act"></td></tr></tfoot></table></div>
    <div class="note">Troops at home defend the city. Every soldier eats, at home or on the march.${UI.phone ? ' Touch a unit to go where it is trained.' : ''}</div>`;

  if (out.length) {
    h += '<h3>Out on the march</h3><div class="tbl-x"><table class="tbl"><thead><tr><th>March</th><th>Troops</th><th class="r">Arrives in</th></tr></thead><tbody>';
    for (const m of out) {
      const [art, label] = m.kind === 'attack' ? ['i_weapons', `Attack on (${m.tx}, ${m.ty})`] : m.kind === 'scout' ? ['u_scout', `Scouting (${m.tx}, ${m.ty})`] : m.kind === 'support' ? ['i_armor', `Company sent to help ${esc(lordById(m.lord).city)}`] : ['army_white', 'Returning home'];
      h += `<tr><td class="rs-march"><span class="rs-i">${ico(art)}</span><b>${label}</b></td><td><div class="chips">${troopChips(m.troops)}${chips(m.loot || {})}</div></td><td class="r"><b data-end="${m.end}"></b></td></tr>`;
    }
    h += '</tbody></table></div>';
  }
  if (S.garrison.length) {
    h += '<h3>Allied troops in your city</h3><div class="rows">';
    for (const g of S.garrison) h += `<div class="row"><div class="u-ico">${pic('army_green')}</div><div class="u-main"><b>${esc(lordTag(lordById(g.lord)))}</b><div class="chips">${troopChips(g.troops)}</div></div><div class="u-act"><span class="muted">leaving in <b data-end="${g.until}"></b></span></div></div>`;
    h += '</div>';
  }

  if (UI.phone) {
    h += '<h3>What each unit is good at</h3><div class="rows">';
    for (const r of rows) {
      const d = r.d;
      h += `<div class="row ${r.locked ? 'locked' : ''}"><div class="u-ico fig">${pic('u_' + r.u)}</div><div class="u-main"><b>${d.name}</b>${d.first ? ' <span class="lvl">strikes first</span>' : ''}<div class="u-stats">${statLine(d)}<span title="Food eaten per minute">${resIco('food')}${d.upkeep}</span></div><div class="vs"><span class="good">Beats ${strongVs(d.type).toLowerCase()}</span><span class="bad">Loses to ${weakVs(d.type).toLowerCase()}</span></div></div></div>`;
    }
    h += '</div><div class="note">Sword is attack, shield is defence, heart is health, arrows are speed, the sack is what one can carry and the food is what one eats each minute.';
  } else {
    h += `<h3>What each unit is good at</h3><div class="tbl-x"><table class="tbl facts"><thead><tr><th>Unit</th><th class="r">Attack</th><th class="r">Defence</th><th class="r">Health</th><th class="r" title="Leagues per minute">Speed</th><th class="r" title="How much plunder one can carry home">Carries</th><th class="r" title="Food eaten per minute">Food/min</th><th>Strong against</th><th>Weak against</th></tr></thead><tbody>`;
    for (const r of rows) {
      const d = r.d;
      h += `<tr class="${r.locked ? 'dim' : ''}"><td class="rs-march"><span class="rs-i">${ico('u_' + r.u)}</span><b>${d.name}</b>${d.first ? ' <span class="lvl">strikes first</span>' : ''}</td><td class="r">${d.atk}</td><td class="r">${d.def}</td><td class="r">${d.hp}</td><td class="r">${d.speed}</td><td class="r">${d.carry || '–'}</td><td class="r">${d.upkeep}</td><td class="good">${strongVs(d.type)}</td><td class="bad">${weakVs(d.type)}</td></tr>`;
    }
    h += '</tbody></table></div><div class="note">';
  }
  h += `${UI.phone ? ' ' : ''}Bowmen and Trebuchets strike before the lines meet. Each Ram strips away part of the protection a wall gives its defenders. Siege engines fight poorly against troops in the open.</div>`;
  return h + '</div>';
}

function renderReports() {
  let h = `<div class="page"><div class="page-h"><h2>Reports</h2>${S.reports.length ? '<button class="btn sm ghost" data-act="readAll">Mark all read</button>' : ''}</div>`;
  if (!S.reports.length) h += '<div class="notice">No reports yet. Battle, scouting and defence reports will appear here.</div>';
  h += '<div class="rows">';
  for (const r of S.reports) {
    h += `<button class="row report ${r.read ? '' : 'unread'} ${r.win === true ? 'win' : r.win === false ? 'loss' : ''}" data-act="report" data-id="${r.id}"><div class="u-ico">${pic(reportArt(r))}</div><div class="u-main"><b>${esc(r.title)}</b><div class="u-desc">${esc(r.text || '')}</div></div><div class="u-act"><span class="muted" data-ago="${r.time}"></span></div></button>`;
  }
  return h + '</div></div>';
}

function renderRanks() {
  const rows = S.lords.map(l => ({ l, name: l.name, city: l.city, al: l.al, p: lordPower(l), me: false }));
  rows.push({ name: S.player.name, city: S.city.name, al: S.player.al, p: power(), me: true });
  for (const p of humans()) rows.push({ name: p.name, city: p.city, al: null, p: p.power, human: p });
  rows.sort((a, b) => b.p - a.p);
  const als = S.alliances.map(a => ({ a, p: alPower(a.id), n: alCount(a.id) })).sort((x, y) => y.p - x.p);
  const tag = id => { const a = id && alById(id); return a ? `<span style="color:${a.color}">[${esc(a.tag)}]</span>` : '<span class="muted">—</span>'; };
  const place = i => `<span class="rk ${i < 3 ? 'rk' + (i + 1) : ''}">${i + 1}</span>`;
  let h = `<div class="page"><div class="page-h"><h2>Rankings</h2><p class="muted">Power counts your buildings, studies, walls and every soldier under your banner. ${inTouch('Click')} a lord to speak with them.</p></div><div class="two">
    <div><h3>Lords</h3><table class="tbl"><thead><tr><th>#</th><th>Lord</th>${UI.phone ? '' : '<th>City</th>'}<th>Banner</th><th class="r">Power</th></tr></thead><tbody>`;
  rows.forEach((r, i) => { h += `<tr class="${r.me ? 'me' : ''}"><td>${place(i)}</td><td>${r.l ? lordLink(r.l) : r.human ? `<button class="lnk" data-act="showHuman" data-pid="${r.human.pid}" title="Show ${esc(r.name)} on the map"><i class="hdot" style="background:${r.human.color}"></i>${esc(r.name)}</button>` : `<b>${esc(r.name)}</b>`}${UI.phone ? `<small class="sub">${esc(r.city)}</small>` : ''}</td>${UI.phone ? '' : `<td>${esc(r.city)}</td>`}<td>${r.human ? '<span class="tagc">Player</span>' : S.mp && r.me && !r.al ? '<span class="tagc good">You</span>' : tag(r.al)}</td><td class="r">${fmt(r.p)}</td></tr>`; });
  h += `</tbody></table></div><div><h3>Alliances</h3><table class="tbl"><thead><tr><th>#</th><th>Alliance</th><th>Lords</th><th class="r">Power</th></tr></thead><tbody>`;
  als.forEach((x, i) => { h += `<tr class="${S.player.al === x.a.id ? 'me' : ''}"><td>${place(i)}</td><td><b style="color:${x.a.color}">[${esc(x.a.tag)}]</b> ${esc(x.a.name)}</td><td>${x.n}</td><td class="r">${fmt(x.p)}</td></tr>`; });
  return h + '</tbody></table></div></div></div>';
}

/* ============================================================
   Alliance
   ============================================================ */
function renderAlliance() {
  const emb = bLevel('embassy') >= 1, mine = playerAl();
  const powerChip = p => `<span class="chip">${ico('i_power')}${fmt(p)}</span>`, lordsChip = n => `<span class="chip">${resIco('pop')}${n} lords</span>`;
  let h = `<div class="page"><div class="page-h"><h2>Alliances</h2><p class="muted">Lords who stand together are rarely raided. Lords who stand alone are prey.</p></div>`;
  if (!emb) h += `<div class="notice">Build an <b>Envoy Hall</b> in your city (Keep level 2) to join or found an alliance.</div>`;

  const listAll = () => {
    const als = S.alliances.map(a => ({ a, p: alPower(a.id) })).sort((x, y) => y.p - x.p);
    let s = '<div class="rows">';
    als.forEach((x, i) => {
      const a = x.a, lead = alLeader(a), rel = mine ? relation(mine.id, a.id) : 'neutral';
      const relTxt = rel === 'ally' ? '<span class="tagc good">Yours</span>' : rel === 'war' ? '<span class="tagc bad">At war</span>' : rel === 'friendly' ? '<span class="tagc good">Pact</span>' : '';
      s += `<div class="row al-row" style="--al:${a.color}"><div class="al-flag">${esc(a.tag)}</div><div class="u-main"><b>${esc(a.name)}</b> ${relTxt}<div class="u-desc">${esc(a.desc || '')}</div><div class="u-cost"><span class="chip">#${i + 1}</span>${powerChip(x.p)}${lordsChip(alCount(a.id))}${lead ? `<span class="chip">Led by ${esc(lead.name)}</span>` : a.player ? '<span class="chip">Led by you</span>' : ''}${!mine && a.minPower ? `<span class="chip ${power() < a.minPower ? 'lack' : ''}">Needs ${fmt(a.minPower)} power</span>` : ''}</div></div><div class="u-act">${!mine ? `<button class="btn sm ${emb && power() >= a.minPower ? '' : 'disabled'}" data-act="applyAl" data-id="${a.id}">Join</button>` : ''}</div></div>`;
    });
    return s + '</div>';
  };

  if (!mine) {
    h += `<div class="card found"><div><b>Raise your own banner</b><div class="muted">Found an alliance for ${resIco('gold')} ${fmt(FOUND_COST)} and invite other lords to swear to you.</div></div><button class="btn ${emb ? '' : 'disabled'}" data-act="foundOpen">Found an alliance</button></div>`;
    h += '<h3>Alliances of the marches</h3>' + listAll();
    return h + '</div>';
  }

  const rank = S.alliances.map(a => ({ id: a.id, p: alPower(a.id) })).sort((x, y) => y.p - x.p).findIndex(x => x.id === mine.id) + 1;
  const cdR = S.time < S.cd.reinforce, cdA = S.time < S.cd.aid;
  h += `<div class="card al-card" style="--al:${mine.color}"><div class="al-flag big">${esc(mine.tag)}</div>
    <div class="al-main"><h3>${esc(mine.name)}</h3><div class="muted">Rank #${rank} · ${fmt(alPower(mine.id))} power · ${alCount(mine.id)} lords · you are ${isLeader() ? 'the leader' : 'a sworn member'}</div></div>
    <div class="al-acts">
      <button class="btn sm ${cdR ? 'disabled' : ''}" data-act="reinforce" title="Nearby allies send troops to garrison your city for a while">${ico('i_armor')}Call reinforcements${cdR ? ` <span data-end="${S.cd.reinforce}"></span>` : ''}</button>
      <button class="btn sm ${cdA ? 'disabled' : ''}" data-act="aid" title="Allies send wagons of food, lumber, stone and iron">${ico('i_cart')}Ask for supplies${cdA ? ` <span data-end="${S.cd.aid}"></span>` : ''}</button>
      <button class="btn sm ghost" data-act="leaveAsk">${mine.player ? 'Disband' : 'Leave'}</button>
    </div></div>`;

  const tabs = [['members', 'Members'], ['diplomacy', 'Diplomacy']];
  if (isLeader()) tabs.push(['recruit', 'Recruit']);
  tabs.push(['all', 'All alliances']);
  if (!tabs.some(t => t[0] === UI.alTab)) UI.alTab = 'members';
  h += `<div class="tabs">${tabs.map(([k, l]) => `<button class="${UI.alTab === k ? 'on' : ''}" data-act="alTab" data-tab="${k}">${l}</button>`).join('')}</div>`;

  if (UI.alTab === 'members') {
    const mem = alMembers(mine.id).sort((a, b) => lordPower(b) - lordPower(a)), crown = `<span title="Leader">${ico('i_power')}</span>`;
    h += `<table class="tbl"><thead><tr><th>Lord</th>${UI.phone ? '' : '<th>City</th>'}<th class="r">Power</th><th class="r">${UI.phone ? 'Leagues' : 'Distance'}</th><th>${UI.phone ? 'Regard' : 'Regard for you'}</th></tr></thead><tbody>
      <tr class="me"><td><b>${esc(S.player.name)}</b> ${isLeader() ? crown : ''}${UI.phone ? `<small class="sub">${esc(S.city.name)}</small>` : ''}</td>${UI.phone ? '' : `<td>${esc(S.city.name)}</td>`}<td class="r">${fmt(power())}</td><td class="r">—</td><td>—</td></tr>`;
    const lead = alLeader(mine);
    for (const l of mem) h += `<tr><td>${lordLink(l)} ${l === lead ? crown : ''}${UI.phone ? `<small class="sub">${esc(l.city)} (${l.x}, ${l.y})</small>` : ''}</td>${UI.phone ? '' : `<td>${esc(l.city)} <span class="muted">(${l.x}, ${l.y})</span></td>`}<td class="r">${fmt(lordPower(l))}</td><td class="r">${distHome(l.x, l.y).toFixed(1)}</td><td>${mood(l.att)}</td></tr>`;
    h += '</tbody></table>';
    if (!mem.length) h += '<div class="notice">Your banner flies alone. Open the Recruit tab and invite other lords.</div>';
  } else if (UI.alTab === 'diplomacy') {
    h += `<p class="muted">${isLeader() ? 'As leader you decide who your alliance fights and who it befriends.' : 'Only the leader sets diplomacy. These are your alliance\'s current stances — its wars are your wars.'}</p><div class="rows">`;
    for (const a of S.alliances) {
      if (a.id === mine.id) continue;
      const rel = relation(mine.id, a.id);
      const badge = rel === 'war' ? '<span class="tagc bad">At war</span>' : rel === 'friendly' ? '<span class="tagc good">Pact of friendship</span>' : '<span class="tagc">Neutral</span>';
      let btn = '';
      if (isLeader()) {
        if (rel === 'war') btn = `<button class="btn sm" data-act="rel" data-id="${a.id}" data-rel="neutral">Offer peace</button>`;
        else if (rel === 'friendly') btn = `<button class="btn sm ghost" data-act="rel" data-id="${a.id}" data-rel="neutral">End pact</button>`;
        else btn = `<button class="btn sm" data-act="rel" data-id="${a.id}" data-rel="friendly">Propose pact</button><button class="btn sm danger" data-act="rel" data-id="${a.id}" data-rel="war">Declare war</button>`;
      }
      h += `<div class="row al-row" style="--al:${a.color}"><div class="al-flag">${esc(a.tag)}</div><div class="u-main"><b>${esc(a.name)}</b> ${badge}<div class="u-cost">${powerChip(alPower(a.id))}${lordsChip(alCount(a.id))}</div></div><div class="u-act">${btn}</div></div>`;
    }
    h += '</div>';
  } else if (UI.alTab === 'recruit') {
    const cands = S.lords.filter(l => l.al !== mine.id).map(l => ({ l, c: inviteChance(l) })).sort((a, b) => b.c - a.c);
    h += '<p class="muted">Lords weigh your strength against their own, and remember how you have treated them.</p><div class="rows">';
    for (const { l, c } of cands) {
      const a = l.al && alById(l.al), wait = S.time < l.inviteAt;
      h += `<div class="row"><div class="u-ico">${stand('t_city' + cityTier(l.lvl), 78, 62)}</div><div class="u-main">${lordLink(l)} <span class="muted">of ${esc(l.city)}</span><div class="u-cost">${powerChip(lordPower(l))}<span class="chip">${TRAITS[l.trait].name}</span><span class="chip">${a ? `<span style="color:${a.color}">[${esc(a.tag)}]</span>` : 'No alliance'}</span><span class="chip">${mood(l.att)}</span><span class="chip">${c <= 0 ? 'Leads an alliance' : `${Math.round(c * 100)}% likely`}</span></div></div><div class="u-act"><button class="btn sm ${wait || c <= 0 ? 'disabled' : ''}" data-act="invite" data-id="${l.id}">${wait ? `<span data-end="${l.inviteAt}"></span>` : 'Invite'}</button></div></div>`;
    }
    h += '</div>';
  } else h += listAll();
  return h + '</div>';
}

/* ============================================================
   World map tile panel
   ============================================================ */
const defenceChips = i => `${i.towers ? `<span class="chip" title="Arrow towers">${ico('f_tower')}${i.towers}</span>` : ''}${i.wall ? `<span class="chip" title="Walls">${ico('gate')}Lv ${i.wall}</span>` : ''}`;
function intelBlock(t, rumour) {
  const i = t.scouted, mine = `<div class="ti-row"><span>Your army at home</span><b>${fmt(armyPower(S.troops))}</b></div>`;
  if (!i) return `<div class="ti-row"><span>Strength</span><b>≈ ${fmt(rumour)} <small>rumoured</small></b></div>${mine}`;
  return `<div class="intel"><label>Scouted <span data-ago="${i.time}"></span></label><div class="chips">${troopChips(i.troops)}${defenceChips(i)}</div>${i.res ? `<div class="chips">${chips(i.res) || '<span class="muted">empty stores</span>'}</div>` : ''}</div>
    <div class="ti-row"><span>Their strength</span><b>${fmt(armyPower(i.troops))}</b></div>${mine}`;
}
/* Another player's city. */
function humanTile(p, head, acts, s) {
  const t = tileAt(s.x, s.y), guard = p.shield - Net.now();
  let h = head('t_city' + cityTier(p.keep), esc(p.city), `<span style="color:${p.color}">${esc(p.name)}</span> · another player`)
    + `<div class="ti-row"><span>Power</span><b>${fmt(p.power)}</b></div><div class="ti-row"><span>Keep</span><b>Level ${p.keep}${p.wall ? ` · walls ${p.wall}` : ''}</b></div>`
    + `<div class="ti-row"><span>Last seen</span><b class="${p.online ? 'good' : ''}">${p.online ? 'Here now' : fmtAgo(p.ago)}</b></div>`;
  if (guard > 0) h += `<div class="ti-row"><span>Truce</span><b>${fmtTime(guard)} left</b></div><p class="muted">Nobody may march on a city under truce. You can still scout it.</p>`;
  h += intelBlock(t, p.power);
  h += guard > 0 ? `<div class="ti-acts"><button class="btn sm ghost" data-act="dispatch" data-kind="scout" data-x="${s.x}" data-y="${s.y}">${ico('u_scout')}Scout</button></div>` : acts('Attack');
  h += `<div class="ti-gift"><span class="muted">Send supplies</span>${['food', 'wood', 'stone', 'iron'].map(r => `<button class="btn sm ghost ${S.res[r] >= 500 ? '' : 'disabled'}" data-act="hGift" data-pid="${p.pid}" data-res="${r}" title="Send 500 ${RES_INFO[r].name.toLowerCase()}">${resIco(r)}500</button>`).join('')}</div>`;
  return h;
}
function renderTileInfo() {
  const s = MapView.sel;
  if (!s) return UI.phone ? '<div class="ti hint"><p class="muted">Drag to move, pinch to zoom. Touch any tile to see what is there.</p></div>'
    : '<div class="ti"><b class="ti-t">World map</b><p class="muted">Drag to pan, scroll to zoom. Click any tile to see what is there.</p></div>';
  const t = tileAt(s.x, s.y), d = distHome(s.x, s.y);
  if (!t) { MapView.sel = null; return renderTileInfo(); }
  const head = (art, title, sub) => `<button class="ti-x" data-act="tileClose" title="Close">✕</button><div class="ti-h">${UI.phone ? stand(art, 76, 60) : stand(art, 96, 76)}<div><b>${title}</b><small>${sub}</small><small>(${s.x}, ${s.y})${d ? ` · ${d.toFixed(1)} leagues away` : ''}</small></div></div>`;
  const acts = label => `<div class="ti-acts"><button class="btn sm ghost" data-act="dispatch" data-kind="scout" data-x="${s.x}" data-y="${s.y}">${ico('u_scout')}Scout</button><button class="btn sm" data-act="dispatch" data-kind="attack" data-x="${s.x}" data-y="${s.y}">${ico('i_weapons')}${label}</button></div>`;
  let h;
  if (t.t === 'home') {
    h = head('t_home' + cityTier(bLevel('keep')), esc(S.city.name), 'Your city') + '<div class="ti-acts"><button class="btn sm" data-act="nav" data-view="city">Enter city</button></div>';
  } else if (t.t === 'plain') {
    h = head('t_plain3', 'Open grassland', 'Nothing of note');
  } else if (t.t === 'seat' && !humanAt(t)) {
    h = head('t_plain3', 'Open ground', 'A fine site for a city') + `<p class="muted">${S.mp ? 'Nobody has settled here yet. The next lord to join this server may raise a keep on it.' : 'Good water, firm ground and nobody on it.'}</p>`;
  } else if (t.t === 'seat') {
    h = humanTile(humanAt(t), head, acts, s);
  } else if (t.t === 'camp') {
    h = t.respawnAt
      ? head('t_ruin', 'Burned camp', `Level ${t.lvl}`) + `<p class="muted">Raiders will drift back in <b data-end="${t.respawnAt}"></b>.</p>`
      : head('t_camp', 'Raider Camp', `Level ${t.lvl} · plunder for the taking`) + intelBlock(t, armyPower(campTroops(t.lvl))) + acts('Attack');
  } else if (t.t === 'city') {
    const l = lordById(t.lord), a = l.al && alById(l.al), st = stanceLabel(l);
    h = head('t_city' + cityTier(l.lvl), esc(l.city), `${esc(l.name)} · ${a ? `<span style="color:${a.color}">[${esc(a.tag)}] ${esc(a.name)}</span>` : 'no alliance'}`)
      + `<div class="ti-row"><span>Power</span><b>${fmt(lordPower(l))}</b></div><div class="ti-row"><span>Stance</span><b class="${st[1]}">${st[0]}${leagueHas(l) ? ' · League' : ''}</b></div>`
      + `<div class="ti-row"><span>Temperament</span><b title="${esc(TRAITS[l.trait].desc)}">${TRAITS[l.trait].name}</b></div><div class="ti-row"><span>Regard for you</span><b class="${l.att >= 12 ? 'good' : l.att < -15 ? 'bad' : ''}">${mood(l.att)}</b></div>`;
    if (stanceTo(l) === 'ally') h += '<p class="muted">A sworn ally. Call on them from the Alliance screen.</p>';
    else h += intelBlock(t, armyPower(lordTroops(l.lvl))) + acts('Attack');
    h += `<div class="ti-acts"><button class="btn sm ghost" data-act="court" data-id="${l.id}">${ico('i_scroll')}Speak with ${esc(firstName(l))}</button></div>`;
  } else {
    const L = LANDS[t.t], bonus = Math.round(LAND_BONUS * t.lvl * 100), res = RES_INFO[L.res].name.toLowerCase();
    if (t.owner === 'player') {
      h = head('t_' + t.t, L.name, `Level ${t.lvl} · yours`) + `<p>Gives your city +${bonus}% ${res} production.</p><div class="ti-acts"><button class="btn sm ghost" data-act="abandon" data-x="${s.x}" data-y="${s.y}">Abandon</button></div>`;
    } else {
      const hp = t.owner && t.owner[0] === 'H' ? humans().find(p => 'H:' + p.pid === t.owner) || { name: 'another player', color: '#ffffff' } : null;
      const o = !hp && t.owner && lordById(t.owner), wait = hp && S.mp ? Net.landWait(tIdx(s.x, s.y)) : 0;
      h = head('t_' + t.t, L.name, `Level ${t.lvl} · ${hp ? `held by <span style="color:${hp.color}">${esc(hp.name)}</span>` : o ? 'held by ' + esc(o.name) : 'unclaimed'}`)
        + `<p class="muted">Conquer it for +${bonus}% ${res} production. You hold ${S.landIdx.length} of ${bLevel('keep')} lands your Keep allows.</p>`
        + (hp ? `<p class="muted">${wait ? `Their flag went up a little while ago. It cannot be torn down for another ${wait} min.` : 'Another player holds it, with nothing there but their flag. Take it, and they will be told who did.'}</p>${wait ? '' : acts('Conquer')}`
          : (t.respawnAt ? '<p class="muted">Its defenders are scattered for now.</p>' : intelBlock(t, armyPower(campTroops(t.lvl, 0.6)))) + acts('Conquer'));
    }
  }
  return `<div class="ti">${h}</div>`;
}

/* ============================================================
   The lords as people: coats of arms, envoys and the court
   ============================================================ */
const ARMS_FIELD = ['#8f2f2a', '#2c4f7c', '#2f6b45', '#5a3a78', '#2a2d36', '#8a4f1e'];
const ARMS_METAL = ['#e0bb62', '#e8e4d8'];
const ARMS_STAR = Array.from({ length: 10 }, (_, i) => { const r = i % 2 ? 5.4 : 13, a = Math.PI * i / 5 - Math.PI / 2; return (r * Math.cos(a)).toFixed(1) + ',' + (r * Math.sin(a)).toFixed(1); }).join(' ');
const ARMS_CHARGE = [
  '<path d="M-9 13V-3h-2v-10h4.4v3.4h3.2V-13h6.800v3.4h3.2V-13H11v10H9v16z"/>',
  `<polygon points="${ARMS_STAR}"/>`,
  '<path d="M-9.500 -3.600A11 11 0 1 0 9.500 -3.600A9.500 9.500 0 1 1 -9.500 -3.600z"/>',
  '<path d="M-3.500 -13h7v9.500h9.500v7h-9.500v9.500h-7v-9.500h-9.500v-7h9.500z"/>',
  '<circle cx="-8" cy="-7" r="5.500"/><circle cx="8" cy="-7" r="5.500"/><circle cx="0" cy="8" r="5.500"/>',
  '<path d="M-1.700 -14h3.400v16h5.300v3.200h-5.300v8.800h-3.400v-8.800h-5.300v-3.200h5.300z"/>',
];
/* Every lord carries their own arms, worked out from their name: a field, a division and a charge. The rim is their alliance's colour. */
function armsOf(l, cls) {
  const h = hashStr(l.name + '|' + l.city), a = l.al && alById(l.al);
  const f = ARMS_FIELD[h % 6], m = ARMS_METAL[(h >>> 4) % 2], div = (h >>> 6) % 5, ch = (h >>> 10) % 6;
  const part = ['', `<rect x="30" width="30" height="72" fill="${m}"/>`, `<rect width="60" height="25" fill="${m}"/>`,
    `<path d="M-4 12L12 -4 64 48 48 64z" fill="${m}"/>`, `<path d="M2 52L30 26 58 52v13L30 39 2 65z" fill="${m}"/>`][div];
  const charge = div === 0 ? `<g transform="translate(30 33)" fill="${m}">${ARMS_CHARGE[ch]}</g>`
    : div === 2 ? `<g transform="translate(30 45) scale(.85)" fill="${m}">${ARMS_CHARGE[ch]}</g>`
      : div === 4 ? `<g transform="translate(30 15) scale(.55)" fill="${m}">${ARMS_CHARGE[ch]}</g>` : '';
  return `<svg class="arms ${cls || ''}" viewBox="0 0 60 72" aria-hidden="true"><g clip-path="url(#arms-clip)"><rect width="60" height="72" fill="${f}"/>${part}${charge}<path d="M0 0h30v72H0z" fill="#fff" opacity=".07"/></g><path d="M4 4h52v30c0 18-11 28-26 34C15 62 4 52 4 34z" fill="none" stroke="${a ? a.color : '#9aa3b5'}" stroke-width="3.2" stroke-linejoin="round"/></svg>`;
}
const lordLink = l => `<button class="lnk" data-act="court" data-id="${l.id}" title="Speak with ${esc(l.name)}">${armsOf(l, 'xs')}${esc(l.name)}</button>`;
const regardTag = d => d ? `<span class="tagc ${d > 0 ? 'good' : 'bad'}">Regard ${d > 0 ? '+' : '−'}${Math.abs(d)}</span>` : '';
const resDelta = diff => RES.filter(k => diff && diff[k]).map(k => `<span class="chip ${diff[k] > 0 ? 'gain' : 'lack'}">${resIco(k)}${diff[k] > 0 ? '+' : '−'}${fmt(Math.abs(diff[k]))}</span>`).join('');
function lordHead(l) {
  const a = l.al && alById(l.al), st = stanceLabel(l), pos = clamp((l.att + 100) / 2, 2, 98);
  return `<div class="lord-h">${armsOf(l)}<div class="lord-id"><h2>${esc(l.name)}</h2>
    <p>Lord of ${esc(l.city)} · ${a ? `<span style="color:${a.color}">[${esc(a.tag)}] ${esc(a.name)}</span>` : 'no alliance'}</p>
    <div class="lord-tags"><span class="tagc trait" title="${esc(TRAITS[l.trait].desc)}">${TRAITS[l.trait].name}</span><span class="tagc ${st[1]}">${st[0]}</span>${leagueHas(l) ? '<span class="tagc bad">League</span>' : ''}<span class="chip" title="Power">${ico('i_power')}${fmt(lordPower(l))}</span></div>
    <div class="regard-row"><span>Regard for you</span><div class="regard"><i style="left:${pos.toFixed(1)}%"></i></div><b class="${l.att >= 12 ? 'good' : l.att < -15 ? 'bad' : ''}">${mood(l.att)}</b></div></div>
    <div class="lord-city">${stand('t_city' + cityTier(l.lvl), 104, 84)}</div></div>`;
}
function envoyOpt(e, o) {
  const why = o.need || (o.lack.length ? `You do not have enough ${o.lack.map(resName).join(' or ')}.` : '');
  let det = '';
  if (o.cost) det += `<span class="opt-l">You give</span>${costChips(o.cost)}`;
  if (o.troops && countTroops(o.troops)) det += `<span class="opt-l">${o.id === 'send' ? 'You send' : 'They send'}</span>${troopChips(o.troops)}`;
  if (o.gain) det += `<span class="opt-l">You receive</span>${chips(o.gain)}`;
  return `<button class="opt ${o.ok ? '' : 'off'}" data-act="answer" data-id="${e.id}" data-opt="${o.id}"><b>${esc(o.label)}</b>${det ? `<span class="opt-d">${det}</span>` : ''}${why ? `<small class="bad">${esc(why)}</small>` : o.hint ? `<small>${esc(o.hint)}</small>` : ''}</button>`;
}
/* An envoy stands before you. Time waits while you hear them; what you answer, the lord remembers. */
function modalEnvoy(m) {
  const more = n => n ? `<button class="btn" data-act="envoy">Hear the next envoy${n > 1 ? ` (${n} waiting)` : ''}</button>` : '';
  if (m.reply) {
    const r = m.reply, l = lordById(r.lord);
    let out = regardTag(r.delta) + resDelta(r.res);
    if (r.troops && countTroops(r.troops)) out += `<span class="opt-l">${r.sent ? 'Sent' : 'Received'}</span>${troopChips(r.troops)}`;
    return lordHead(l) + `<div class="env-t">${ico('i_scroll')}<span>${esc(r.title)}</span></div>
      <p class="env-you">You answered: <b>${esc(r.chose)}</b></p>${r.said ? `<blockquote class="speech">${esc(r.said)}</blockquote>` : ''}
      ${out ? `<div class="env-out">${out}</div>` : ''}${r.notes.map(n => `<p class="env-note">${esc(n)}</p>`).join('')}
      <div class="m-foot"><span class="grow"></span>${S.envoys.length ? '<button class="btn ghost" data-act="closeModal">Close</button>' + more(S.envoys.length) : '<button class="btn" data-act="closeModal">Close</button>'}</div>`;
  }
  const e = S.envoys.find(x => x.id === m.id);
  if (!e) { UI.modal = null; return ''; }
  const l = lordById(e.lord), others = S.envoys.length - 1;
  return lordHead(l) + `<div class="env-t">${ico('i_scroll')}<span>${esc(e.title)}</span></div><blockquote class="speech">${esc(e.say)}</blockquote>
    <div class="opts">${envoyOpts(e).map(o => envoyOpt(e, o)).join('')}</div>
    <div class="m-foot"><span class="muted">Time stands still while you hear an envoy. Left unanswered, this one rides home in <b data-end="${e.exp}"></b>.${others ? ` ${others} more ${others === 1 ? 'is' : 'are'} waiting.` : ''}</span><span class="grow"></span><button class="btn ghost" data-act="closeModal">Decide later</button></div>`;
}
/* Your own dealings with one lord: who they are, what they remember, and what you can send them. */
function modalCourt(m) {
  const l = lordById(m.id);
  if (!l) { UI.modal = null; return ''; }
  const T = TRAITS[l.trait], st = stanceTo(l), G = S.league, first = esc(firstName(l));
  let h = lordHead(l) + `<p class="court-trait"><b>${T.name}.</b> ${esc(T.desc)}</p>`;
  const facts = [];
  const env = S.envoys.find(e => e.lord === l.id);
  if (env) facts.push(`${ico('i_scroll')}<span>Their envoy is waiting at your gate.</span><button class="btn sm" data-act="envoy" data-id="${env.id}">Hear them</button>`);
  if (leagueHas(l)) facts.push(`${ico('i_weapons')}<span class="bad">${l.id === G.lead ? 'Leads the League of the Marches against you.' : 'Marches with the League of the Marches against you.'}</span>`);
  if (S.time < (l.peaceUntil || 0)) facts.push(`${ico('i_truce')}<span>Has sworn to leave you in peace for <b data-end="${l.peaceUntil}"></b>.</span>`);
  const jd = S.deals.find(d => d.kind === 'joint' && d.lord === l.id);
  if (jd) facts.push(`${ico('i_weapons')}<span>Will join your attack on <b>${esc(lordById(jd.target).city)}</b> if you march within <b data-end="${jd.until}"></b>.</span>`);
  if (l.owes > 0) facts.push(`${ico('i_gold')}<span>Is in your debt, and knows it.</span>`);
  if (facts.length) h += `<div class="facts-l">${facts.map(f => `<div>${f}</div>`).join('')}</div>`;

  h += '<h3>What they remember</h3>';
  if (!l.mem.length) h += `<p class="muted">Nothing yet. To ${first} you are a name on a map.</p>`;
  else h += `<div class="mem">${l.mem.map(x => `<div class="mem-r"><b class="${x.d > 0 ? 'good' : 'bad'}">${x.d > 0 ? '+' : '−'}${Math.abs(x.d)}</b><span>${esc(x.why)}</span><small data-ago="${x.t}"></small></div>`).join('')}</div>`;

  const act = (art, title, desc, btn) => `<div class="row"><div class="u-ico court-i">${pic(art)}</div><div class="u-main"><b>${title}</b><div class="u-desc">${desc}</div></div><div class="u-act">${btn}</div></div>`;
  const wait = (until, label) => S.time < (until || 0) ? `<span data-end="${until}"></span>` : label;
  h += `<h3>Send word to ${first}</h3><div class="rows">`;
  h += act('i_gold', 'Send a gift', 'Raises their regard for you. A second gift sent soon after counts for less.',
    giftChoices().map(g => `<button class="btn sm ${S.res[g.res] < g.n ? 'disabled' : ''}" data-act="gift" data-id="${l.id}" data-res="${g.res}" data-n="${g.n}" title="Send ${fmt(g.n)} ${resName(g.res)}">${resIco(g.res)}${fmt(g.n)}<span class="gw">+${giftWorth(l, g.res, g.n)}</span></button>`).join(''));
  const canAsk = l.att >= 20 && S.time >= (l.favourAt || 0);
  h += act('i_cart', 'Ask for supplies', l.att >= 20 ? 'They will send wagons of food, lumber, stone and iron. It costs you a little of their goodwill.' : `${first} would have to think better of you first (Friendly or warmer).`,
    `<button class="btn sm ${canAsk ? '' : 'disabled'}" data-act="favour" data-id="${l.id}">${wait(l.favourAt, 'Ask')}</button>`);
  if (st !== 'ally' && st !== 'friendly') {
    const canPress = bLevel('muster') >= 1 && S.time >= (l.pressAt || 0);
    h += act('army_gold', 'Demand tribute', `Threaten them with your army. The stronger you are beside them, the likelier they pay — and they will not forget it.${S.time < S.truceUntil ? ' <span class="bad">This ends your truce.</span>' : ''}`,
      `<button class="btn sm danger ${canPress ? '' : 'disabled'}" data-act="press" data-id="${l.id}">${wait(l.pressAt, `Demand (${Math.round(tributeChance(l) * 100)}%)`)}</button>`);
  }
  if (isLeader() && l.al !== S.player.al) {
    const c = inviteChance(l), off = c <= 0 || S.time < l.inviteAt;
    h += act('i_armor', 'Invite to your alliance', c <= 0 ? `${first} leads an alliance of their own and will not swear to yours.` : 'Ask them to swear to your banner. They weigh your strength, and how you have treated them.',
      `<button class="btn sm ${off ? 'disabled' : ''}" data-act="invite" data-id="${l.id}">${c <= 0 ? 'Invite' : wait(l.inviteAt, `Invite (${Math.round(c * 100)}%)`)}</button>`);
  }
  if (leagueHas(l) && l.id !== G.lead) {
    const n = buyOutCost(l);
    h += act('i_truce', 'Pay them to quit the League', `For ${fmt(n)} gold ${first} will take their host home, and the League loses heart.`,
      `<button class="btn sm ${S.res.gold >= n ? '' : 'disabled'}" data-act="buyOut" data-id="${l.id}">${resIco('gold')}${fmt(n)}</button>`);
  }
  if (leagueHas(l) && l.id === G.lead) {
    const cost = leagueTribute(), ok = Object.keys(cost).length && canAfford(cost);
    h += act('i_truce', 'Sue for peace', `Pay the League its tribute and every host goes home — for a while. <span class="chips">${costChips(cost)}</span>`,
      `<button class="btn sm ${ok ? '' : 'disabled'}" data-act="yieldAsk">Pay tribute</button>`);
  }
  return h + `</div><div class="m-foot"><button class="btn ghost" data-act="showLord" data-id="${l.id}">${ico('i_map')}Show ${esc(l.city)} on the map</button><span class="grow"></span><button class="btn ghost" data-act="closeModal">Close</button></div>`;
}
/* A new envoy is announced once, as soon as you are not in the middle of something else. */
function announceEnvoys() {
  const e = S.envoys.find(x => !UI.heard[x.id]);
  if (!e) return;
  const at = document.activeElement;
  if (!UI.modal && !(at && (at.tagName === 'INPUT' || at.tagName === 'TEXTAREA'))) { UI.heard[e.id] = true; UI.modal = { type: 'envoy', id: e.id }; return; }
  if (!UI.told[e.id]) { UI.told[e.id] = true; toast(`📜 An envoy from ${lordById(e.lord).name} is at your gate.`, ''); }   // busy: say so, and let them wait
}
const hearing = () => UI.unborn || (!!UI.modal && (UI.modal.type === 'welcome' || UI.modal.type === 'envoy'));   // the world waits while these are open

/* ============================================================
   Modals
   ============================================================ */
function upgradeBox(zone, idx, b) {
  const q = S.builds.find(x => x.zone === zone && x.idx === idx);
  if (q) return `<div class="upg"><div class="grow"><div class="q-top"><span class="q-l">${ico('i_hammer')}<span>${b.level ? 'Upgrading to level ' + q.to : 'Under construction'}</span></span><b data-end="${q.end}"></b></div><div class="bar"><i data-p0="${q.start}" data-p1="${q.end}"></i></div></div></div>`;
  if (b.level >= MAX_LEVEL) return '<div class="upg"><span class="muted">This is as grand as it gets.</span></div>';
  const to = b.level + 1, cost = buildCost(b.type, to), block = buildBlock(zone, idx, b.type), full = S.builds.length >= BUILD_SLOTS;
  const can = !block && !full && canAfford(cost);
  return `<div class="upg"><div class="grow"><div class="chips">${costChips(cost)}${timeChip(buildTime(b.type, to))}</div>${block ? lockNote(block) : full ? '<div class="warn">Both builders are busy.</div>' : ''}</div>
    <button class="btn ${can ? '' : 'disabled'}" data-act="build" data-zone="${zone}" data-idx="${idx}" data-type="${b.type}">${b.level ? 'Upgrade to level ' + to : 'Build'}</button></div>`;
}
function modalPick(m) {
  const types = Object.keys(BUILDINGS).filter(t => BUILDINGS[t].zone === m.zone && t !== 'keep' && !(BUILDINGS[t].unique && countB(t) > 0));
  let h = `<div class="m-head"><div class="m-icon">${stand('site', 84, 70)}</div><div><h2>Build on this plot</h2><p class="muted">${m.zone === 'town' ? 'Inside the town' : 'In the fields outside the walls'} · ${S.builds.length}/${BUILD_SLOTS} builders busy</p></div></div><div class="rows">`;
  for (const t of types) {
    const d = BUILDINGS[t], cost = buildCost(t, 1), block = buildBlock(m.zone, m.idx, t);
    const can = !block && S.builds.length < BUILD_SLOTS && canAfford(cost);
    h += `<div class="row ${block ? 'locked' : ''}"><div class="u-ico">${rowArt(t)}</div><div class="u-main"><b>${d.name}</b><div class="u-desc">${d.desc}</div><div class="u-cost">${costChips(cost)}${timeChip(buildTime(t, 1))}${block ? lockNote(block) : ''}</div></div><div class="u-act"><button class="btn sm ${can ? '' : 'disabled'}" data-act="build" data-zone="${m.zone}" data-idx="${m.idx}" data-type="${t}">Build</button></div></div>`;
  }
  return h + '</div>';
}
/* Fixed-height queue strip, so the rows beneath it never shift under the cursor. */
function queueList(list, defs) {
  const it = list[0];
  if (!it) return '<div class="qbox"><div class="q"><div class="q-top"><span class="muted">Nothing in the queue.</span><b class="muted">idle</b></div><div class="bar"></div></div></div>';
  const d = defs[it.key], more = list.length - 1;
  const label = `${d.name} × ${fmt(it.count)}${more ? ` <span class="muted">· +${more} more queued</span>` : ''}`;
  if (!it.next) return `<div class="qbox"><div class="q"><div class="q-top"><span class="q-l">${iconOf(it.key)}<span>${label}</span></span><b class="muted">starting</b></div><div class="bar"></div></div></div>`;
  const end = it.next + (it.count - 1) * it.per;
  return `<div class="qbox">${qItem(iconOf(it.key), label, end - it.total * it.per, end)}</div>`;
}
const listOf = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
/* What the amount typed into a train or build row would cost in all: anything the city is short of
   shows in red, and every reason the order cannot be placed is spelled out underneath.
   extra = further chips (people, wall space), why = reasons other than resources, max = [how many are possible, verb, button attributes]. */
function orderInfo(n, each, extra, perMs, why, max) {
  if (!(n > 0)) return { html: '', ok: true };
  const total = {};
  for (const r in each) total[r] = each[r] * n;
  const short = Object.keys(total).filter(r => S.res[r] < total[r]);
  const lines = short.length ? [`Not enough ${listOf(short.map(r => `${RES_INFO[r].name.toLowerCase()} (${fmt(Math.ceil(total[r] - S.res[r]))} short)`))}.`] : [];
  for (const w of why) lines.push(w);
  let html = `<div class="u-cost order"><span class="o-lbl">For ${fmt(n)}</span>${costChips(total)}${extra}${timeChip(perMs * n)}</div>`;
  if (lines.length) {
    const hint = !max ? '' : max[0] > 0 ? ` You can ${max[1]} <button class="link" ${max[2]}>${fmt(max[0])}</button> right now.` : '';
    html += `<div class="u-why">${sym('alert')}<span>${lines.join(' ')}${hint}</span></div>`;
  }
  return { html, ok: !lines.length };
}
function trainPanel(from) {
  let h = `<h3>Train troops <span class="muted">· ${resIco('pop')} ${fmt(S.pop)} idle people · queue ${S.training.length}/${TRAIN_SLOTS}</span></h3>${queueList(S.training, UNITS)}<div class="rows">`;
  for (const u in UNITS) {
    const d = UNITS[u];
    if (d.from !== from) continue;
    const locked = bLevel(from) < d.lvl, key = 'tr-' + u, n = locked ? 0 : num(UI.sel[key]);
    const pop = (d.pop || 1) * n, full = S.training.length >= TRAIN_SLOTS, why = [];
    if (S.pop < pop) why.push(`Not enough idle people (${fmt(pop - Math.floor(S.pop))} short). Build or upgrade Dwellings.`);
    if (full) why.push('The training queue is full. Wait for an order to finish.');
    const o = orderInfo(n, d.cost, `<span class="chip ${S.pop < pop ? 'lack' : ''}" title="People recruited">${resIco('pop')}${fmt(pop)}</span>`, trainTime(u), why,
      full ? null : [maxTrain(u), 'train', `data-act="trainMax" data-unit="${u}"`]);
    h += `<div class="row ${locked ? 'locked' : ''}"><div class="u-ico fig">${pic('u_' + u)}</div><div class="u-main"><b>${d.name}</b> <span class="muted">· ${fmt(S.troops[u] || 0)} at home</span><div class="u-desc">${d.desc}</div>
      <div class="u-stats">${statLine(d)}<span title="Food eaten per minute">${resIco('food')}${d.upkeep}</span></div>
      <div class="u-cost"><span class="o-lbl">Each</span>${costChips(d.cost)}<span class="chip" title="People recruited">${resIco('pop')}${d.pop || 1}</span>${timeChip(trainTime(u))}</div>${o.html}</div>
      <div class="u-act">${locked ? lockNote(`${BUILDINGS[from].name} level ${d.lvl}`) : `<input id="${key}" data-sel="${key}" inputmode="numeric" autocomplete="off" placeholder="0" value="${esc(UI.sel[key] || '')}"><button class="btn sm ghost" data-act="trainMax" data-unit="${u}">Max</button><button class="btn sm ${o.ok ? '' : 'disabled'}" data-act="train" data-unit="${u}">Train</button>`}</div></div>`;
  }
  return h + '</div>';
}
function wallPanel() {
  const w = S.wall;
  if (!w.level) return '<div class="notice">Raise the walls to level 1 and you can begin fortifying them with pits, stakes and towers.</div>';
  let h = `<h3>Fortifications <span class="muted">· space ${fortSpaceUsed()}/${wallSpace(w.level)}</span></h3>${queueList(S.fortQueue, FORTS)}<div class="rows">`;
  for (const f in FORTS) {
    const d = FORTS[f], locked = w.level < d.lvl, key = 'ft-' + f, n = locked ? 0 : num(UI.sel[key]);
    const space = d.space * n, free = wallSpace(w.level) - fortSpaceUsed(), full = S.fortQueue.length >= TRAIN_SLOTS, why = [];
    if (space > free) why.push(`Not enough room on the walls (${fmt(space)} needed, ${fmt(Math.max(0, free))} free). Upgrade the walls for more space.`);
    if (full) why.push('The wall crews have a full list already. Wait for one to finish.');
    const o = orderInfo(n, d.cost, `<span class="chip ${space > free ? 'lack' : ''}">Space ${fmt(space)}</span>`, fortTime(f), why,
      full ? null : [maxFort(f), 'build', `data-act="fortMax" data-fort="${f}"`]);
    h += `<div class="row ${locked ? 'locked' : ''}"><div class="u-ico fig">${pic('f_' + f)}</div><div class="u-main"><b>${d.name}</b> <span class="muted">· ${fmt(w.forts[f] || 0)} in place</span><div class="u-desc">${d.desc}</div><div class="u-cost"><span class="o-lbl">Each</span>${costChips(d.cost)}<span class="chip">Space ${d.space}</span>${timeChip(fortTime(f))}</div>${o.html}</div>
      <div class="u-act">${locked ? lockNote(`Walls level ${d.lvl}`) : `<input id="${key}" data-sel="${key}" inputmode="numeric" autocomplete="off" placeholder="0" value="${esc(UI.sel[key] || '')}"><button class="btn sm ghost" data-act="fortMax" data-fort="${f}">Max</button><button class="btn sm ${o.ok ? '' : 'disabled'}" data-act="fort" data-fort="${f}">Build</button>`}</div></div>`;
  }
  return h + '</div>';
}
function researchPanel() {
  const ac = bLevel('academy');
  if (!ac) return '';
  let h = '<h3>Studies</h3>';
  if (S.researching) { const r = S.researching, t = TECHS[r.k]; h += `<div class="qbox">${qItem(iconOf(r.k), `${t.name} → level ${r.to}`, r.start, r.end)}</div>`; }
  h += '<div class="rows">';
  for (const k in TECHS) {
    const t = TECHS[k], lv = tech(k), to = lv + 1, cost = researchCost(k, to), lock = to > ac;
    const can = !lock && !S.researching && lv < MAX_LEVEL && canAfford(cost);
    h += `<div class="row"><div class="u-ico fig">${pic(TECH_ART[k])}</div><div class="u-main"><b>${t.name}</b> <span class="lvl">Lv ${lv}</span><div class="u-desc">+${t.per}% ${t.what} per level · now +${t.per * lv}%</div>${lv < MAX_LEVEL ? `<div class="u-cost">${costChips(cost)}${timeChip(researchTime(k, to))}${lock ? lockNote(`Scriptorium level ${to}`) : ''}</div>` : ''}</div><div class="u-act">${lv < MAX_LEVEL ? `<button class="btn sm ${can ? '' : 'disabled'}" data-act="research" data-tech="${k}">Study</button>` : '<span class="muted">Mastered</span>'}</div></div>`;
  }
  return h + '</div>';
}
function marketPanel() {
  if (!bLevel('market')) return '';
  const amt = UI.marketAmt;
  let h = `<h3>Trade</h3><div class="seg">${[100, 500, 2000, 10000].map(a => `<button class="${a === amt ? 'on' : ''}" data-act="mAmt" data-amt="${a}">${fmt(a)}</button>`).join('')}</div><div class="rows">`;
  for (const r of ['food', 'wood', 'stone', 'iron']) {
    const sell = marketQuote('sell', r, amt), buy = marketQuote('buy', r, amt);
    h += `<div class="row"><div class="u-ico fig">${pic(RES_ART[r])}</div><div class="u-main"><b>${RES_INFO[r].name}</b><div class="u-desc">You hold ${fmt(S.res[r])}</div></div><div class="u-act"><button class="btn sm ghost ${S.res[r] >= amt ? '' : 'disabled'}" data-act="trade" data-mode="sell" data-res="${r}">Sell ${fmt(amt)} for ${resIco('gold')}${fmt(sell)}</button><button class="btn sm ${S.res.gold >= buy ? '' : 'disabled'}" data-act="trade" data-mode="buy" data-res="${r}">Buy ${fmt(amt)} for ${resIco('gold')}${fmt(buy)}</button></div></div>`;
  }
  return h + '</div>';
}
function keepPanel() {
  const r = rates(), tier = cityTier(bLevel('keep'));
  let h = `<h3>Stages of the Keep</h3><div class="stages">${KEEP_STAGES.map(([art, name, lvl], i) => `<div class="stage ${i + 1 === tier ? 'on' : i + 1 < tier ? 'done' : ''}">${UI.phone ? stand(art, 96, 76) : stand(art, 132, 104)}<b>${name}</b><span class="muted">${i + 1 === tier ? 'Your Keep now' : i + 1 < tier ? 'Outgrown' : 'At level ' + lvl}</span></div>`).join('')}</div>`;
  h += `<h3>Your realm</h3><div class="stat-row">
    <div class="stat"><label>Power</label><b>${fmt(power())}</b></div>
    <div class="stat"><label>Storage</label><b>${fmt(storageCap())}</b></div>
    <div class="stat"><label>People</label><b>${fmt(S.pop)} / ${fmt(popCap())}</b></div>
    <div class="stat"><label>Taxes</label><b>+${fmt(r.gold)}/min</b></div></div>`;
  h += `<h3>Wild lands <span class="muted">· ${S.landIdx.length}/${bLevel('keep')}</span></h3>`;
  if (!S.landIdx.length) h += '<div class="notice">You hold no wild lands yet. Conquer forests, downs, crags and meres on the World map for a lasting production bonus.</div>';
  else {
    h += '<div class="rows">';
    for (const i of S.landIdx) {
      const t = S.map[i], L = LANDS[t.t], x = i % MAP_W, y = Math.floor(i / MAP_W);
      h += `<div class="row"><div class="u-ico">${rowArt(t.t)}</div><div class="u-main"><b>${L.name}</b> <span class="lvl">Lv ${t.lvl}</span><div class="u-desc">(${x}, ${y}) · +${Math.round(LAND_BONUS * t.lvl * 100)}% ${RES_INFO[L.res].name.toLowerCase()}</div></div><div class="u-act"><button class="btn sm ghost" data-act="abandon" data-x="${x}" data-y="${y}">Abandon</button></div></div>`;
    }
    h += '</div>';
  }
  return h;
}
function buildingPanel(b) {
  if (!b.level) return '';
  switch (b.type) {
    case 'keep': return keepPanel();
    case 'barracks': case 'stable': case 'workshop': return trainPanel(b.type);
    case 'academy': return researchPanel();
    case 'market': return marketPanel();
    case 'wall': return wallPanel();
    case 'muster': return `<div class="stat-row"><div class="stat"><label>Marches</label><b>${playerMarches().length}/${marchLimit()}</b></div><div class="stat"><label>Per march</label><b>${fmt(marchCap(b.level))}</b></div><div class="stat"><label>Troops at home</label><b>${fmt(countTroops(S.troops))}</b></div></div><button class="btn wide" data-act="nav" data-view="world">Open the World map</button>`;
    case 'embassy': return `<div class="stat-row"><div class="stat"><label>Alliance</label><b>${playerAl() ? esc(playerAl().name) : 'None'}</b></div><div class="stat"><label>Allied garrisons</label><b>${S.garrison.length}/${Math.min(5, b.level)}</b></div></div><button class="btn wide" data-act="nav" data-view="alliance">Open the Alliance screen</button>`;
    case 'watchtower': {
      const raids = S.marches.filter(m => m.kind === 'raid').concat(Net.ghosts());
      return raids.length ? `<div class="notice bad">${raids.length} hostile arm${raids.length > 1 ? 'ies are' : 'y is'} on the road to you. ${UI.phone ? 'Details are under Tasks.' : 'Details are in the panel on the right.'}</div>` : '<div class="notice">The roads are quiet. No armies are marching on you.</div>';
    }
    case 'dwelling': return `<div class="stat-row"><div class="stat"><label>Idle people</label><b>${fmt(S.pop)} / ${fmt(popCap())}</b></div><div class="stat"><label>Taxes</label><b>+${fmt(rates().gold)}/min</b></div></div>`;
    case 'storehouse': return `<div class="stat-row"><div class="stat"><label>City storage</label><b>${fmt(storageCap())} each</b></div></div><div class="note">Production stops for any resource that reaches the cap. Plunder and gifts can still push you over it.</div>`;
    default: return '';
  }
}
function modalBuilding(m) {
  const b = plotOf(m.zone, m.idx);
  if (!b) { UI.modal = null; return ''; }
  const d = BUILDINGS[b.type];
  let h = `<div class="m-hero"><div class="m-art">${UI.phone ? stand(artOf(b.type), 118, 86) : stand(artOf(b.type), 210, 150)}</div><div class="m-ht"><h2>${d.name} <span class="lvl">${b.level ? 'Level ' + b.level : 'New'}</span></h2><p>${d.desc}</p></div></div>
    <div class="m-effect">${b.level ? `<div><label>Now</label>${d.effect(b.level)}</div>` : ''}${b.level < MAX_LEVEL ? `<div><label>Level ${b.level + 1}</label>${d.effect(b.level + 1)}</div>` : ''}</div>`;
  h += upgradeBox(m.zone, m.idx, b);
  return h + buildingPanel(b);
}
function dispatchSel(m) {
  const sel = {};
  for (const u in UNITS) {
    if ((m.kind === 'scout') !== (u === 'scout')) continue;
    const v = Math.min(num(UI.sel['d-' + u]), S.troops[u] || 0);
    if (v > 0) sel[u] = v;
  }
  return sel;
}
function tileName(x, y) {
  const t = tileAt(x, y);
  if (t.t === 'camp') return `Raider Camp (Lv ${t.lvl})`;
  if (t.t === 'city') { const l = lordById(t.lord); return `${l.city} — ${l.name}`; }
  if (t.t === 'seat' && humanAt(t)) { const p = humanAt(t); return `${p.city} — ${p.name}`; }
  if (LANDS[t.t]) return `${LANDS[t.t].name} (Lv ${t.lvl})`;
  return 'this place';
}
function modalDispatch(m) {
  const t = tileAt(m.x, m.y), scout = m.kind === 'scout';
  const sel = dispatchSel(m), n = countTroops(sel), cap = marchCap(bLevel('muster'));
  const units = Object.keys(UNITS).filter(u => (scout ? u === 'scout' : u !== 'scout') && (S.troops[u] || 0) > 0);
  let h = `<div class="m-head"><div class="m-icon">${pic(scout ? 'u_scout' : 'army_gold')}</div><div><h2>${scout ? 'Scout' : LANDS[t.t] ? 'Conquer' : 'Attack'} ${esc(tileName(m.x, m.y))}</h2><p class="muted">(${m.x}, ${m.y}) · ${distHome(m.x, m.y).toFixed(1)} leagues from ${esc(S.city.name)}</p></div></div>`;
  if (!bLevel('muster')) return h + '<div class="notice bad">You need a <b>Muster Field</b> in your city before any army can march.</div>';
  if (t.scouted) h += `<div class="intel"><label>Scouted <span data-ago="${t.scouted.time}"></span> · strength ${fmt(armyPower(t.scouted.troops))}</label><div class="chips">${troopChips(t.scouted.troops)}${defenceChips(t.scouted)}</div></div>`;
  else if (!scout) h += '<div class="note">You have not scouted this place. Its garrison is only rumour.</div>';
  if (!units.length) return h + `<div class="notice">${scout ? 'You have no Outriders at home. Train some in the Barracks (level 2).' : 'You have no troops at home to send.'}</div>`;
  h += '<div class="rows">';
  for (const u of units) {
    const d = UNITS[u], key = 'd-' + u;
    h += `<div class="row"><div class="u-ico fig">${pic('u_' + u)}</div><div class="u-main"><b>${d.name}</b> <span class="muted">· ${fmt(S.troops[u])} at home</span><div class="u-stats">${statLine(d)}</div></div><div class="u-act"><input id="${key}" data-sel="${key}" inputmode="numeric" autocomplete="off" placeholder="0" value="${esc(UI.sel[key] || '')}"><button class="btn sm ghost" data-act="dMax" data-unit="${u}">Max</button></div></div>`;
  }
  h += `</div><div class="stat-row">
    <div class="stat ${n > cap ? 'bad' : ''}"><label>Troops</label><b>${fmt(n)} / ${fmt(cap)}</b></div>
    <div class="stat"><label>Power</label><b>${fmt(armyPower(sel))}</b></div>
    ${scout ? '' : `<div class="stat"><label>Can carry</label><b>${fmt(carryOf(sel))}</b></div>`}
    <div class="stat"><label>March time</label><b>${n ? fmtDur(travelTime(m.x, m.y, sel)) : '—'}</b></div>
    <div class="stat"><label>Marches</label><b>${playerMarches().length}/${marchLimit()}</b></div></div>
    <div class="m-foot stick"><button class="btn ghost" data-act="dAll">${UI.phone ? 'All' : 'Select all'}</button><button class="btn ghost" data-act="dClear">Clear</button><span class="grow df-n ${n > cap ? 'bad' : ''}">${UI.phone ? `${fmt(n)} / ${fmt(cap)}` : ''}</span><button class="btn ${n && n <= cap ? '' : 'disabled'}" data-act="march">${scout ? 'Send scouts' : 'March'}</button></div>`;
  return h;
}
function sideTable(title, name, troops0, lost, forts0, fortsLost) {
  let s = `<div class="side-tbl"><label>${title}</label><b>${esc(name)}</b><table class="tbl mini"><thead><tr><th>Unit</th><th class="r">Fielded</th><th class="r">Lost</th></tr></thead><tbody>`;
  const ks = Object.keys(troops0 || {}).filter(u => troops0[u] > 0);
  if (!ks.length && !Object.keys(forts0 || {}).some(f => forts0[f] > 0)) s += '<tr><td colspan="3" class="muted">No defenders</td></tr>';
  for (const u of ks) s += `<tr><td>${iconOf(u)} ${nameOf(u)}</td><td class="r">${fmt(troops0[u])}</td><td class="r ${lost[u] ? 'bad' : ''}">${lost[u] ? '−' + fmt(lost[u]) : '0'}</td></tr>`;
  for (const f in (forts0 || {})) if (forts0[f] > 0) s += `<tr><td>${iconOf(f)} ${nameOf(f)}</td><td class="r">${fmt(forts0[f])}</td><td class="r ${fortsLost[f] ? 'bad' : ''}">${fortsLost[f] ? '−' + fmt(fortsLost[f]) : '0'}</td></tr>`;
  return s + '</tbody></table></div>';
}
function modalReport(m) {
  const r = S.reports.find(x => x.id === m.id);
  if (!r) { UI.modal = null; return ''; }
  const d = r.data || {};
  let h = `<div class="m-head"><div class="m-icon">${pic(reportArt(r))}</div><div><h2 class="${r.win === true ? 'good' : r.win === false ? 'bad' : ''}">${esc(r.title)}</h2><p class="muted"><span data-ago="${r.time}"></span></p></div></div>`;
  if (r.text) h += `<p>${esc(r.text)}</p>`;
  if (d.att) {
    h += `<div class="two">${sideTable('Attacker', d.att.name, d.att.troops0, d.att.lost)}${sideTable('Defender', d.def.name, d.def.troops0, d.def.lost, d.def.forts0, d.def.fortsLost || {})}</div>`;
    const loot = chips(d.loot || {});
    h += `<div class="stat-row"><div class="stat"><label>${d.lootLabel || (d.lootLost ? 'Plundered from you' : 'Plunder')}</label><b>${loot || '<span class="muted">none</span>'}</b></div><div class="stat"><label>Rounds fought</label><b>${d.rounds}</b></div>${d.wallMit ? `<div class="stat"><label>Wall protection</label><b>${Math.round(d.wallMit * 100)}%</b></div>` : ''}</div>`;
  }
  if (d.envoy) {
    const v = d.envoy, l = lordById(v.lord), out = regardTag(v.delta) + resDelta(v.res);
    h += `${l ? `<div class="env-c">${armsOf(l)}<div><small>${TRAITS[l.trait].name}</small><b>${esc(l.name)} of ${esc(l.city)}</b></div></div>` : ''}<blockquote class="speech">${esc(v.asked)}</blockquote>${v.said ? `<p class="env-you">And when they had your answer:</p><blockquote class="speech">${esc(v.said)}</blockquote>` : ''}${out ? `<div class="env-out">${out}</div>` : ''}${l ? `<div class="m-foot"><span class="grow"></span><button class="btn ghost" data-act="court" data-id="${l.id}">Speak with ${esc(firstName(l))}</button></div>` : ''}`;
  }
  if (d.intel) {
    const i = d.intel;
    h += `<div class="intel"><label>Garrison · strength ${fmt(armyPower(i.troops))}</label><div class="chips">${troopChips(i.troops)}${defenceChips(i)}</div>${i.res ? `<label>Stores</label><div class="chips">${chips(i.res) || '<span class="muted">empty</span>'}</div>` : ''}</div>`;
  }
  return h;
}
function modalFound() {
  return `<div class="m-head"><div class="m-icon">${pic('i_armor')}</div><div><h2>Found an alliance</h2><p class="muted">Costs ${resIco('gold')} ${fmt(FOUND_COST)}. You become its leader: you invite lords, declare wars and seal pacts.</p></div></div>
    <div class="form"><label>Alliance name<input id="al-name" data-sel="al-name" maxlength="30" autocomplete="off" placeholder="e.g. The Amber Host" value="${esc(UI.sel['al-name'] || '')}"></label>
    <label>Tag (2–4 letters)<input id="al-tag" data-sel="al-tag" maxlength="4" autocomplete="off" placeholder="AMB" value="${esc(UI.sel['al-tag'] || '')}"></label></div>
    <div class="m-foot"><span class="grow"></span><button class="btn ${S.res.gold >= FOUND_COST ? '' : 'disabled'}" data-act="found">Raise the banner</button></div>`;
}
/* Solo, or a server shared with other people. */
function modalMode() {
  const mp = S.mp;
  let solo = false;
  try { solo = !!localStorage.getItem(SOLO_KEY); } catch (e) { /* storage unavailable */ }
  return `<div class="welcome modes"><h1>${TITLE}</h1>
    <p class="lead">${UI.unborn ? 'Build a walled city, raise an army, and deal with the lords around you. How would you like to play?' : mp ? `You are playing on the server <b>${esc(mp.name)}</b>.` : 'You are playing your solo game.'}</p>
    <div class="mode-pick">
      <button class="mode-card ${!mp && !UI.unborn ? 'on' : ''}" data-act="modeSolo"><span class="mc-art">${stand('keep', 120, 96)}</span><b>Solo</b><span>An island of your own, and fifty-six computer lords to befriend or break. Pause whenever you like.</span><em>${UI.unborn ? 'Play solo' : mp ? (solo ? 'Back to your solo game' : 'Start a solo game') : 'Carry on'}</em></button>
      <button class="mode-card ${mp ? 'on' : ''}" data-act="modeMulti"><span class="mc-art">${stand('t_city3', 120, 96)}</span><b>Multiplayer server</b><span>One island shared by up to ten players, with all the computer lords as well. Make a server, or join one.</span><em>${mp ? 'See the servers' : 'Browse servers'}</em></button>
    </div>
    <p class="muted mode-note">Every game is kept in this browser: your solo game, and your city on each server you join, stay as you left them.</p></div>`;
}
function svWho() {
  const lord = cleanName(UI.sel['sv-lord']).slice(0, 20).trim(), city = cleanName(UI.sel['sv-city']).slice(0, 20).trim();
  if (lord.length < 2 || city.length < 2) { toast('Give your name and your city\'s name first: letters, digits, spaces, \' and - only.', 'bad'); return null; }
  return [lord, city];
}
function modalServers() {
  const mine = {}, cur = S.mp ? S.mp.id : '';
  for (const s of Net.joined()) mine[s.id] = s;
  let h = `<div class="m-head"><div class="m-icon">${pic('i_map')}</div><div><h2>Multiplayer servers</h2><p class="muted">A server is one island shared by up to ten players. Make your own for friends, or join one below.</p></div></div>
    <div class="form"><label>Your name<input id="sv-lord" data-sel="sv-lord" maxlength="20" autocomplete="off" placeholder="Pick a name" value="${esc(UI.sel['sv-lord'] || '')}"></label>
    <label>Your city<input id="sv-city" data-sel="sv-city" maxlength="20" autocomplete="off" value="${esc(UI.sel['sv-city'] || '')}"></label></div>
    <h3>Servers${Net.listBusy ? ' <span class="muted">· looking…</span>' : ''}</h3>`;
  if (Net.listErr) h += `<div class="notice bad"><b>${esc(Net.listErr)}</b><br>Multiplayer needs its game service to be running. Solo play works as always.</div>`;
  else if (!Net.list) h += '<div class="notice">Looking for servers…</div>';
  else if (!Net.list.length) h += '<div class="notice">Nobody has made a server yet. Make the first one below.</div>';
  else {
    h += '<div class="rows">';
    for (const s of Net.list) {
      const here = s.id === cur, back = mine[s.id], key = 'sv-code-' + s.id;
      const act = here ? '<span class="tagc good">You are here</span>'
        : back ? `<button class="btn sm" data-act="svResume" data-id="${s.id}">Carry on</button>`
          : s.players >= s.max ? '<span class="tagc">Full</span>'
            : `${s.locked ? `<input class="sv-code" id="${key}" data-sel="${key}" maxlength="24" autocomplete="off" placeholder="Join code" value="${esc(UI.sel[key] || '')}">` : ''}<button class="btn sm ${Net.joinBusy ? 'disabled' : ''}" data-act="svJoin" data-id="${s.id}">Join</button>`;
      h += `<div class="row sv"><div class="u-main"><b>${esc(s.name)}</b>${s.locked ? ` <span class="muted" title="Needs a join code">${sym('lock')}</span>` : ''}<div class="u-desc">${s.players} of ${s.max} players${s.online ? ` · ${s.online} here now` : ''}${back && !here ? ` · your city: ${esc(back.city)}` : ''}</div></div><div class="u-act">${act}</div></div>`;
    }
    h += '</div>';
  }
  h += `<h3>Make a server</h3><div class="form"><label>Server name<input id="sv-name" data-sel="sv-name" maxlength="24" autocomplete="off" placeholder="e.g. The Long Table" value="${esc(UI.sel['sv-name'] || '')}"></label>
    <label>Join code (optional)<input id="sv-new-code" data-sel="sv-new-code" maxlength="24" autocomplete="off" placeholder="Leave empty and anyone may join" value="${esc(UI.sel['sv-new-code'] || '')}"></label></div>
    <div class="m-foot"><button class="btn ghost" data-act="modeOpen">Back</button><button class="btn ghost ${Net.listBusy ? 'disabled' : ''}" data-act="svRefresh">Refresh</button><span class="grow"></span><button class="btn ${Net.joinBusy || Net.listErr ? 'disabled' : ''}" data-act="svCreate">${Net.joinBusy ? 'One moment…' : 'Make server'}</button></div>`;
  return h;
}
function modalGone(m) {
  return `<div class="m-head"><div class="m-icon">${pic('t_ruin')}</div><div><h2>${esc(m.name)} is gone</h2><p>${esc(m.text)}</p></div></div><div class="m-foot"><span class="grow"></span><button class="btn" data-act="goneOk">Back to the start</button></div>`;
}
function modalWelcome() {
  return `<div class="welcome"><h1>${TITLE}</h1>
    <p class="lead">You have been granted a small holding on the marches: a keep, a patch of farmland and a handful of nervous peasants. Build it into a walled city, raise an army, and choose which banners to stand beside.</p>
    <div class="form"><label>Your name<input id="w-lord" data-sel="w-lord" maxlength="20" autocomplete="off" value="${esc(UI.sel['w-lord'] || '')}"></label>
    <label>Your city<input id="w-city" data-sel="w-city" maxlength="20" autocomplete="off" value="${esc(UI.sel['w-city'] || '')}"></label></div>
    <ul class="tips"><li>Follow the <b>quest</b> ${UI.phone ? 'at the top' : 'on the right'} — it walks you through everything.</li>${UI.phone ? '<li><b>Drag</b> to look around your city and <b>pinch</b> to zoom. The field plots lie outside the walls, to either side.</li>' : ''}<li>A <b>truce</b> shields you for the first ${Math.round(TRUCE_MS / 60000)} minutes. After that, rival lords will test your walls.</li><li>The other lords will send <b>envoys</b>. How you answer them decides who stands with you later.</li>${TESTING ? '<li>Testing copy: use <b>3×</b> and <b>10×</b> at the top to speed time up.</li>' : '<li>The game saves itself in this browser. Come back to the same link on the same device to carry on.</li>'}</ul>
    <button class="btn wide big" data-act="begin">Raise the banner</button>
    <button class="lnk mode-back" data-act="modeOpen">‹ Solo or multiplayer</button></div>`;
}
function modalHelp() {
  return inTouch(`<div class="m-head"><div class="m-icon">${pic('i_scroll')}</div><div><h2>How to play</h2><p class="muted">A short guide to ruling a march-land holding.</p></div></div><div class="help">
    <h3>${ico('keep')} City</h3><p>Click an empty plot to build, or a building to upgrade it. Two builders work at once. Nothing can be higher level than your <b>Keep</b>. Farms, lumber camps, quarries and mines in the fields outside the walls feed everything else; <b>Dwellings</b> give you people, who pay gold and become soldiers. Scroll to look closer, and drag to move around.</p>
    <h3>${ico('i_weapons')} Army</h3><p>Train troops in the <b>Barracks</b>, <b>Stable</b> and <b>Siege Yard</b>. Pikes beat cavalry, cavalry beats bowmen, bowmen punish foot troops. Troops at home defend the city; all of them eat food every minute.</p>
    <h3>${ico('i_map')} World</h3><p>With a <b>Muster Field</b> you can march. Click a tile on the World map to <b>scout</b> it with Outriders or <b>attack</b> it. Raider camps ${ico('t_camp')} give plunder, wild lands give a lasting production bonus, and other lords' cities ${ico('t_city1')} hold the richest stores — behind walls. The further a place lies, the longer the road: the march time is shown before you send anyone. The <b>small map</b> in the corner shows the whole island — your city and every land flying your flag in gold. Click it to look there.</p>
    <h3>${ico('gate')} Defence</h3><p>Click <b>Raise walls</b> in front of your town — later, the gate itself — to build <b>Walls</b>, then fill them with spike pits, abatis and arrow towers. A <b>Watchtower</b> warns you of armies marching on you. When the truce ends, lords will come.</p>
    <h3>${ico('i_armor')} Alliances</h3><p>Build an <b>Envoy Hall</b>, then join an alliance or found your own. Allies will not attack you, can send <b>reinforcements</b> and <b>supplies</b>, and their leader decides wars and pacts. Lead your own and you make those calls yourself.</p>
    <h3>${ico('i_scroll')} Lords and envoys</h3><p>Every lord has a temperament and a memory. They send <b>envoys</b> to ask for supplies, call for help, offer trades and wars, demand tribute or invite you to their banner — and they remember what you answer. An unanswered envoy rides home insulted. Click any lord's name, or <b>Speak with</b> on their city, to see what they think of you and to send gifts, ask for supplies or demand tribute. Talk in the World chat too: ask for iron, or for an alliance, and somebody may answer.</p>
    <h3>${ico('army_red')} The League</h3><p>Grow strong enough and the lords you have not befriended band together as the <b>League of the Marches</b>. Its hosts come several at a time and each wave is stronger than the last. Wear down its <b>resolve</b>: break hosts at your walls, sack League cities, win its lords over with gifts or gold. Friends made early are lords who will not march.</p>
    <h3>${ico('t_city2')} Solo and multiplayer</h3><p>From the <b>menu</b> you can go between your <b>solo</b> game and a <b>multiplayer server</b>: one island shared by up to ten players. Make a server for your friends (give it a join code to keep it private) or join one from the list. Other players' cities, and the lands they hold, show in their own colour on the map and the small map. You can scout them, march on them, take their wild lands, send them supplies, and talk to them in the World chat. A new city, and one that has just been sacked, is under a truce from other players for half an hour. The computer lords around you are your own: each player deals with them separately.</p>
    <h3>${sym('clock')} Time</h3><p>${S.mp ? 'On a server the clock cannot be paused.' : TESTING ? 'Use the pause, 1×, 3× and 10× buttons at the top.' : 'Use the pause button at the top if you need a moment.'} The game saves itself in this browser, and ${S.mp ? 'your own city stands still while the page is closed — though other players can still march on it.' : 'the world stands still while the page is closed.'} Leave the page open in a tab and your builders keep working.</p><p>On a phone you can keep Highkeep on your home screen like any other app: choose <b>Install app</b> in the browser menu (on an iPhone: <b>Share</b>, then <b>Add to Home Screen</b>).</p></div>`);
}
/* Installing the game as an app. Chrome and Edge offer it themselves; on an iPhone it is Share, then Add to Home Screen. */
window.addEventListener('beforeinstallprompt', e => { UI.installEvt = e; });
window.addEventListener('appinstalled', () => { UI.installEvt = null; toast('Highkeep is installed. You will find it with your other apps.', 'good'); });
const standalone = () => !!((window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone);
const appleTouch = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function installRow() {
  if (standalone()) return '';
  if (UI.installEvt) return `<button class="btn wide ghost" data-act="install">${ico('keep')}Install Highkeep as an app</button>`;
  if (appleTouch()) return '<p class="muted menu-note">To keep Highkeep on your home screen like an app: tap <b>Share</b>, then <b>Add to Home Screen</b>.</p>';
  return '';
}
function modalMenu() {
  const mp = S.mp;
  return `<div class="m-head"><div class="m-icon">${stand('keep', 84, 70)}</div><div><h2>Game menu</h2><p class="muted">${TITLE} · ${mp ? `on the server ${esc(mp.name)}` : 'solo game'}${TESTING ? ' · testing copy' : ''}</p></div></div><div class="menu">
    <button class="btn wide" data-act="saveNow">Save now</button>
    <button class="btn wide ghost" data-act="modeOpen">${ico('i_map')}Solo or multiplayer…</button>
    <button class="btn wide ghost" data-act="help">How to play</button>
    ${installRow()}
    ${TESTING && !mp ? `<button class="btn wide ghost" data-act="supplies">${ico('i_cart')}Testing supplies (+5,000 of everything)</button>` : ''}
    ${mp ? '<button class="btn wide danger" data-act="leaveSrvAsk">Leave this server</button>' : '<button class="btn wide danger" data-act="newAsk">Start a new game</button>'}</div>`;
}
function modalConfirm(m) {
  return `<div class="m-head"><div class="m-icon">${pic(m.art || 'i_scroll')}</div><div><h2>${esc(m.title)}</h2><p>${esc(m.text)}</p></div></div><div class="m-foot"><span class="grow"></span><button class="btn ghost" data-act="closeModal">Cancel</button><button class="btn danger" data-act="${m.act}">${esc(m.yes)}</button></div>`;
}
function renderModal() {
  const m = UI.modal, el = $('#modal');
  if (!m) { el.classList.add('hidden'); setHTML($('#modalHero'), ''); return; }
  let h = '';
  switch (m.type) {
    case 'pick': h = modalPick(m); break;
    case 'building': h = modalBuilding(m); break;
    case 'dispatch': h = modalDispatch(m); break;
    case 'report': h = modalReport(m); break;
    case 'found': h = modalFound(); break;
    case 'welcome': h = modalWelcome(); break;
    case 'mode': h = modalMode(); break;
    case 'servers': h = modalServers(); break;
    case 'gone': h = modalGone(m); break;
    case 'help': h = modalHelp(); break;
    case 'menu': h = modalMenu(); break;
    case 'confirm': h = modalConfirm(m); break;
    case 'envoy': h = modalEnvoy(m); break;
    case 'court': h = modalCourt(m); break;
  }
  if (!UI.modal) { el.classList.add('hidden'); setHTML($('#modalHero'), ''); return; }
  el.classList.remove('hidden');
  $('#modalCard').className = 'modal-card m-' + m.type;
  $('#modalCard').classList.toggle('fixed', m.type === 'welcome' || m.type === 'gone' || (UI.unborn && m.type === 'mode'));   // no way out but through
  setHTML($('#modalHero'), m.type === 'welcome' || (m.type === 'mode' && UI.unborn) ? cityShowcase() : '');   // kept apart from the body, so typing a name never redraws it
  setHTML($('#modalBody'), h);
}

/* ============================================================
   Chat and toasts
   ============================================================ */
function renderChat() {
  const tabs = [['world', 'i_map', 'World'], ['ally', 'i_armor', 'Alliance'], ['sys', 'i_scroll', 'Events']];
  setHTML($('#chatTabs'), tabs.map(([k, art, l]) => `<button class="${UI.chatTab === k ? 'on' : ''}" data-act="chatTab" data-tab="${k}">${ico(art)}${l}</button>`).join(''));
  const log = $('#chatLog'), lines = S.chat[UI.chatTab];
  const ids = {};
  for (const l of S.lords) ids[l.name] = l.id;
  const who = c => !c.who ? '' : symbolArt(c.who) ? sym(symbolArt(c.who) === 'i_weapons' ? 'sword' : 'flag') + ' ' : `<b ${ids[c.who] ? `class="who" data-act="court" data-id="${ids[c.who]}" title="Speak with ${esc(c.who)}"` : ''} style="${c.color ? 'color:' + c.color : ''}">${esc(c.who)}</b>${c.cls === 'news' ? '' : ':'} `;
  let html = lines.map(c => `<div class="cl ${c.cls}"><span class="ct">${fmtTime(c.t)}</span> ${who(c)}<span>${esc(c.text)}</span></div>`).join('');
  if (!lines.length) html = `<div class="cl muted">${UI.chatTab === 'ally' ? (S.player.al ? 'Your alliance hall is quiet.' : 'Join an alliance to hear its council.') : UI.chatTab === 'sys' ? 'Nothing has happened yet.' : 'The roads are quiet…'}</div>`;
  if (log.__html !== html) {
    const stick = UI.chatJump || log.scrollTop + log.clientHeight >= log.scrollHeight - 40;
    log.innerHTML = html; log.__html = html;
    if (stick) log.scrollTop = log.scrollHeight;
    UI.chatJump = false;
  }
  const inp = $('#chatInput'), off = UI.chatTab === 'sys' || (UI.chatTab === 'ally' && !S.player.al);
  if (inp.disabled !== off) inp.disabled = off;
  const ph = UI.chatTab === 'sys' ? 'Events are read-only' : UI.chatTab === 'ally' ? (S.player.al ? 'Speak to your alliance…' : 'Join an alliance first') : 'Say something to the world…';
  if (inp.placeholder !== ph) inp.placeholder = ph;
}
function showToast(t) {
  const box = $('#toasts'), n = document.createElement('div');
  const m = /^([^\p{L}\p{N}\s"'(\[]+)\s+([\s\S]*)$/u.exec(t.msg), art = m && symbolArt(m[1]);   // a leading symbol becomes its picture
  n.className = 'toast ' + t.cls;
  if (art) n.innerHTML = ico(art);
  n.appendChild(document.createElement('span')).textContent = m ? m[2] : t.msg;
  box.appendChild(n);
  while (box.children.length > 4) box.removeChild(box.firstChild);
  setTimeout(() => { n.classList.add('out'); setTimeout(() => n.remove(), 400); }, 3800);
}

/* ============================================================
   Frame
   ============================================================ */
const VIEWS = { army: renderArmy, alliance: renderAlliance, reports: renderReports, ranks: renderRanks };
function updateDynamic() {
  const t = S.time;
  for (const n of $$('[data-end]')) n.textContent = fmtTime(n.dataset.end - t);
  for (const n of $$('[data-p0]')) { const a = +n.dataset.p0, b = +n.dataset.p1; n.style.width = clamp((t - a) / Math.max(1, b - a) * 100, 0, 100) + '%'; }
  for (const n of $$('[data-ago]')) n.textContent = fmtAgo(t - n.dataset.ago);
}
function frame() {
  if (!S) return;
  if (UI.view !== UI.shown) { UI.shown = UI.view; UI.sheet = null; }   // going to another screen puts the slide-over panels away
  const sheet = UI.phone ? UI.sheet : null;
  document.body.classList.toggle('sheet-side', sheet === 'side');
  document.body.classList.toggle('sheet-chat', sheet === 'chat');
  updateTop();
  setHTML($('#mini'), UI.phone ? renderMini() : '');
  setHTML($('#nav'), renderNav());
  for (const v of $$('.view')) v.classList.toggle('on', v.id === 'view-' + UI.view);
  if (UI.view === 'city') CityView.render();
  else if (VIEWS[UI.view]) setHTML($('#view-' + UI.view), VIEWS[UI.view]());
  if (UI.view === 'world') setHTML($('#tileInfo'), renderTileInfo());
  setHTML($('#side'), renderSide());
  renderChat();
  announceEnvoys();
  renderModal();
  updateDynamic();
}

/* ============================================================
   Actions
   ============================================================ */
function openBuilding(type) {
  const idx = S.town.findIndex(b => b && b.type === type);
  if (idx < 0) { toast(`Build a ${BUILDINGS[type].name} first.`, 'bad'); UI.view = 'city'; return; }
  UI.modal = { type: 'building', zone: 'town', idx };
}
const ACT = {
  nav(d) { UI.view = d.view; UI.modal = null; UI.sheet = null; },
  sheet(d) { UI.sheet = UI.sheet === d.s && !d.open ? null : d.s; UI.modal = null; if (UI.sheet === 'chat') UI.chatJump = true; },
  chatSend() { const inp = $('#chatInput'); sendChat(UI.chatTab, inp.value); inp.value = ''; UI.chatJump = true; },
  tileClose() { MapView.sel = null; },
  speed(d) { if (!S.mp) S.speed = TESTING ? +d.v : Math.min(1, +d.v); },
  help() { UI.modal = { type: 'help' }; },
  menu() { UI.modal = { type: 'menu' }; },
  closeModal() {
    const m = UI.modal;
    if (!m || m.type === 'welcome' || m.type === 'gone') return;
    if (UI.unborn && (m.type === 'mode' || m.type === 'servers')) { UI.modal = { type: 'mode' }; return; }    // nothing is being played yet: there is no game to go back to
    UI.modal = null;
  },
  modeOpen() { UI.modal = { type: 'mode' }; },
  modeSolo() {
    if (!S.mp) { UI.modal = UI.unborn ? { type: 'welcome' } : null; return; }
    if (Net.play('solo')) toast('Back in your solo game.', '');
  },
  modeMulti() {
    if (UI.sel['sv-lord'] == null) { const n = UI.sel['w-lord'] || S.player.name; UI.sel['sv-lord'] = n === 'Rowan Ashby' ? '' : n; }   // every new game starts as Rowan Ashby
    if (UI.sel['sv-city'] == null) UI.sel['sv-city'] = UI.sel['w-city'] || S.city.name;
    UI.modal = { type: 'servers' };
    Net.refresh();
  },
  svRefresh() { Net.refresh(); },
  svJoin(d) { const who = svWho(); if (who) Net.join(d.id, String(UI.sel['sv-code-' + d.id] || '').trim().slice(0, 24), who[0], who[1]); },
  svCreate() {
    const who = svWho(), name = cleanName(UI.sel['sv-name']).slice(0, 24).trim(), code = String(UI.sel['sv-new-code'] || '').trim().slice(0, 24);
    if (!who) return;
    if (name.length < 3) { toast('Give the server a name of at least three letters.', 'bad'); return; }
    if (code && code.length < 3) { toast('A join code needs at least three characters.', 'bad'); return; }
    Net.create(name, code, who[0], who[1]);
  },
  svResume(d) { if (Net.play('mp:' + d.id)) toast(`Back at ${S.city.name}.`, ''); },
  leaveSrvAsk() { UI.modal = { type: 'confirm', art: 't_ruin', title: `Leave ${S.mp.name}?`, text: 'Your city there, its army and its lands are given up for good, and its site is freed for somebody else.', yes: 'Leave', act: 'leaveSrvDo' }; },
  leaveSrvDo() { UI.modal = null; Net.leave(); },
  goneOk() { Net.forget(UI.modal.id); S = null; Net.play('solo'); UI.modal = { type: 'mode' }; },
  showHuman(d) { const p = Net.byPid(d.pid); if (!p) return; UI.view = 'world'; UI.modal = null; UI.sheet = null; MapView.center(p.x, p.y); MapView.sel = { x: p.x, y: p.y }; MapView.reveal(); },
  hGift(d) { Net.give(d.pid, d.res, 500); },
  plot(d) { UI.modal = plotOf(d.zone, +d.idx) ? { type: 'building', zone: d.zone, idx: +d.idx } : { type: 'pick', zone: d.zone, idx: +d.idx }; },
  wall() { UI.modal = { type: 'building', zone: 'wall', idx: 0 }; },
  cityZoom(d) { CityView.zoom(+d.f); },
  openB(d) { openBuilding(d.type); },
  build(d) { const r = startBuild(d.zone, +d.idx, d.type); if (r.ok && UI.modal && UI.modal.type === 'pick') UI.modal = null; },
  claim() { claimQuest(); },
  train(d) { if (trainUnits(d.unit, num(UI.sel['tr-' + d.unit])).ok) UI.sel['tr-' + d.unit] = ''; },
  trainMax(d) { UI.sel['tr-' + d.unit] = String(maxTrain(d.unit) || ''); },
  fort(d) { if (buildFort(d.fort, num(UI.sel['ft-' + d.fort])).ok) UI.sel['ft-' + d.fort] = ''; },
  fortMax(d) { UI.sel['ft-' + d.fort] = String(maxFort(d.fort) || ''); },
  research(d) { startResearch(d.tech); },
  mAmt(d) { UI.marketAmt = +d.amt; },
  trade(d) { marketTrade(d.mode, d.res, UI.marketAmt); },
  mapHome() { MapView.center(HOME_X, HOME_Y); MapView.sel = { x: HOME_X, y: HOME_Y }; MapView.reveal(); },
  zoomIn() { MapView.zoom(1.2); },
  zoomOut() { MapView.zoom(1 / 1.2); },
  dispatch(d) {
    for (const k of Object.keys(UI.sel)) if (k.startsWith('d-')) delete UI.sel[k];
    UI.modal = { type: 'dispatch', kind: d.kind, x: +d.x, y: +d.y };
  },
  dMax(d) { UI.sel['d-' + d.unit] = String(S.troops[d.unit] || ''); },
  dAll() {
    const m = UI.modal;
    let room = marchCap(bLevel('muster'));
    const us = Object.keys(UNITS).filter(u => (m.kind === 'scout') === (u === 'scout')).sort((a, b) => UNITS[b].power - UNITS[a].power);
    for (const u of us) { const n = Math.min(room, S.troops[u] || 0); UI.sel['d-' + u] = n ? String(n) : ''; room -= n; }
  },
  dClear() { for (const k of Object.keys(UI.sel)) if (k.startsWith('d-')) delete UI.sel[k]; },
  march() {
    const m = UI.modal;
    if (sendMarch(m.kind, m.x, m.y, dispatchSel(m)).ok) {
      toast(m.kind === 'scout' ? '👁 Your outriders ride out.' : '⚔ Your army marches.', '');
      UI.modal = null;
    }
  },
  abandon(d) { abandonLand(+d.x, +d.y); },
  report(d) { const r = S.reports.find(x => x.id === +d.id); if (r) { r.read = true; UI.modal = { type: 'report', id: r.id }; } },
  readAll() { for (const r of S.reports) r.read = true; },
  alTab(d) { UI.alTab = d.tab; },
  applyAl(d) { applyAlliance(d.id); },
  foundOpen() { if (!bLevel('embassy')) { toast('Build an Envoy Hall first.', 'bad'); return; } UI.modal = { type: 'found' }; },
  found() { if (foundAlliance(UI.sel['al-name'], UI.sel['al-tag']).ok) { UI.modal = null; UI.alTab = 'recruit'; } },
  leaveAsk() {
    const a = playerAl();
    UI.modal = { type: 'confirm', art: 'i_armor', title: a.player ? `Disband ${a.name}?` : `Leave ${a.name}?`, text: a.player ? 'Your members will scatter and your banner will come down. Allied garrisons go home.' : 'You will lose their protection, and they will think less of you. Allied garrisons go home.', yes: a.player ? 'Disband' : 'Leave', act: 'leaveDo' };
  },
  leaveDo() { leaveAlliance(); UI.modal = null; },
  invite(d) { inviteLord(d.id); },
  envoy(d) { const e = d.id ? S.envoys.find(x => x.id === +d.id) : S.envoys[0]; if (e) { UI.heard[e.id] = true; UI.modal = { type: 'envoy', id: e.id }; } },
  answer(d) { const r = answerEnvoy(+d.id, d.opt); if (r) UI.modal = { type: 'envoy', reply: r }; },
  court(d) { if (lordById(d.id)) UI.modal = { type: 'court', id: d.id }; },
  gift(d) { sendGift(d.id, d.res, +d.n); },
  favour(d) { askFavour(d.id); },
  press(d) { demandTribute(d.id); },
  buyOut(d) { buyOut(d.id); },
  yieldAsk() { UI.modal = { type: 'confirm', art: 'i_truce', title: 'Pay tribute to the League?', text: 'Their hosts go home and the war ends for now. The League will be back before long, and it will ask for more.', yes: 'Pay tribute', act: 'yieldDo' }; },
  yieldDo() { leagueYield(); UI.modal = null; },
  showLord(d) { const l = lordById(d.id); if (!l) return; UI.view = 'world'; UI.modal = null; UI.sheet = null; MapView.center(l.x, l.y); MapView.sel = { x: l.x, y: l.y }; MapView.reveal(); },
  rel(d) { setRelation(d.id, d.rel); },
  reinforce() { requestReinforcements(); },
  aid() { requestAid(); },
  chatTab(d) { UI.chatTab = d.tab; UI.chatJump = true; },
  saveNow() { save(); toast('Game saved.', 'good'); UI.modal = null; },
  async install() {
    const e = UI.installEvt;
    UI.installEvt = null; UI.modal = null;
    if (!e) return;
    try { await e.prompt(); } catch (err) { toast('Open your browser menu and choose Install app.', ''); }
  },
  supplies() { testSupplies(); UI.modal = null; },
  newAsk() { UI.modal = { type: 'confirm', art: 't_ruin', title: 'Start a new game?', text: 'Your current city, army and alliances will be lost for good.', yes: 'Start over', act: 'newDo' }; },
  newDo() { startFresh(); },
  begin() {
    const lord = String(UI.sel['w-lord'] || '').trim().slice(0, 20), city = String(UI.sel['w-city'] || '').trim().slice(0, 20);
    if (lord) S.player.name = lord;
    if (city) S.city.name = city;
    UI.modal = null; UI.unborn = false;
    Net.setMode('solo');
    sysLog(`${S.player.name} raised a banner over ${S.city.name}.`);
    pushChat('world', '📣', `A new lord, ${S.player.name}, has settled at ${S.city.name} (${HOME_X}, ${HOME_Y}).`, 'news');
    save();
  },
};
function runAct(el) {
  const fn = ACT[el.dataset.act];
  if (!fn || !S) return;
  fn(el.dataset, el);
  frame();
}
/* A different game is on the table: put every view back to its start. */
function freshViews() {
  MapView.reset();
  CityView.home();
  UI.view = 'city'; UI.chatTab = 'world'; UI.alTab = 'members'; UI.chatJump = true; UI.sheet = null; UI.heard = {}; UI.told = {};
  UI.sel = { 'w-lord': S.player.name, 'w-city': S.city.name };
}
function startFresh() {
  wipeSave();
  newGame();
  UI.unborn = true;
  freshViews();
  UI.modal = { type: 'welcome' };
}

/* ============================================================
   Back
   ============================================================ */
/* A phone's "back" swipe starts at the edge of the screen, just where a thumb may start dragging the map, and it used
   to close the game. So the game keeps one step of browser history of its own: a back swipe lands on it, puts away
   whatever is open, and otherwise does nothing. The next touch sets the step again; two swipes in a row still leave.
   The step is only ever added straight after a touch, click or key press, because browsers skip steps a page adds by itself. */
const BackStep = {
  armed: false,
  init() {
    if (!window.history || typeof history.pushState !== 'function') return;
    this.armed = !!(history.state && history.state.highkeep === 'step');      // a reload keeps the step it was on
    // Only presses a browser counts as the player's own: a finger or pen lifting, a mouse button going down, an ordinary key.
    document.addEventListener('pointerup', e => { if (e.pointerType !== 'mouse') this.arm(); }, true);
    document.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse' && e.button === 0) this.arm(); }, true);
    document.addEventListener('mousedown', e => { if (e.button === 0) this.arm(); }, true);
    document.addEventListener('keydown', e => {
      if (!e.ctrlKey && !e.metaKey && !e.altKey && !/^(Escape|Tab|Shift|Control|Alt|AltGraph|Meta|OS|CapsLock|Fn)$/.test(e.key)) this.arm();
    }, true);
    window.addEventListener('popstate', e => this.back(e));
  },
  arm() {
    if (this.armed || (navigator.userActivation && !navigator.userActivation.isActive)) return;
    try { history.pushState({ highkeep: 'step' }, ''); this.armed = true; } catch (e) { /* this page cannot keep history */ }
  },
  back(e) {
    this.armed = !!(e.state && e.state.highkeep === 'step');                  // going forward again lands on the step
    if (!this.armed && S && putAway()) frame();
  },
};
/* What a back swipe puts away, topmost first. False when nothing was open. */
function putAway() {
  const m = UI.modal;
  if (m) {
    if (m.type === 'welcome' || m.type === 'gone' || (UI.unborn && m.type === 'mode')) return false;   // these have to be answered
    ACT.closeModal();
    return true;
  }
  if (UI.phone && UI.sheet) { UI.sheet = null; return true; }
  if (UI.view === 'world' && MapView.sel) { MapView.sel = null; return true; }
  return false;
}

/* ============================================================
   Boot
   ============================================================ */
function boot() {
  // Carry on with whatever this browser was playing last: a server it had joined, or the solo game.
  const was = Net.mode(), id = was.startsWith('mp:') ? was.slice(3) : '';
  let had = false;
  if (/^[a-z0-9]{6}$/.test(id)) { SAVE_KEY = MP_SAVE + id; had = load() && !!S.mp; if (!had) Net.forget(id); }
  if (!had) { SAVE_KEY = SOLO_KEY; had = load(); }
  if (!had) newGame();
  UI.unborn = !had;                                   // nothing begun yet: the first thing to choose is how to play
  setMode();
  for (const mq of [PHONE_MQ, LAND_MQ]) {              // a turned phone, or a window dragged narrow
    const turn = () => { setMode(); frame(); };
    if (mq.addEventListener) mq.addEventListener('change', turn); else mq.addListener(turn);
  }
  initChrome();
  MapView.init();
  CityView.init();
  Bus.on('toast', showToast);
  Bus.on('ui', frame);
  if (!had) { UI.sel = { 'w-lord': S.player.name, 'w-city': S.city.name }; UI.modal = { type: 'mode' }; }

  // Mouse presses act immediately so a panel refresh can never swallow a click; the keyboard falls through to the ordinary click event.
  // A finger cannot act on the way down (it may be the start of a scroll), so a touch is remembered and acted on as it lifts —
  // if it has not slid, and the button under it is still the one it came down on.
  // The city scene is the exception: it has to tell a click from a drag, so it handles its own presses.
  let tap = null, calm = 0;
  const sig = el => JSON.stringify(el.dataset);
  const noClick = node => {                           // the touch just acted on must not arrive again as a click, even if its button has been redrawn away
    const stop = ev => { if (ev.cancelable) ev.preventDefault(); };
    node.addEventListener('touchend', stop, { passive: false });
    setTimeout(() => node.removeEventListener('touchend', stop), 500);
  };
  document.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'mouse') {
      tap = null;
      if (!e.isPrimary || !e.target.closest) return;
      UI.handled = false; UI.tapDone = false;         // a new touch starts clean
      const el = e.target.closest('[data-act]');
      if (e.target.id === 'modal') tap = { id: e.pointerId, x: e.clientX, y: e.clientY, node: e.target, back: true };
      else if (el && !el.closest('#cityStage')) tap = { id: e.pointerId, x: e.clientX, y: e.clientY, node: e.target, sig: sig(el) };
      return;
    }
    if (e.button !== 0) return;
    if (e.target.id === 'modal') { ACT.closeModal(); frame(); return; }
    const el = e.target.closest('[data-act]');
    if (!el || el.closest('#cityStage')) return;
    UI.handled = true;
    runAct(el);
  });
  document.addEventListener('pointermove', e => { if (tap && e.pointerId === tap.id && Math.abs(e.clientX - tap.x) + Math.abs(e.clientY - tap.y) > 12) tap = null; });
  document.addEventListener('pointercancel', () => { tap = null; });
  document.addEventListener('pointerup', e => {
    const t = tap, touch = e.pointerType !== 'mouse';
    tap = null;
    if (touch && t && e.pointerId === t.id) {
      const at = document.elementFromPoint(e.clientX, e.clientY), el = at && at.closest('[data-act]');
      if (t.back) { if (at && at.id === 'modal') { UI.handled = true; noClick(t.node); ACT.closeModal(); frame(); } }
      else if (el && !el.closest('#cityStage') && sig(el) === t.sig) { UI.handled = true; noClick(t.node); runAct(el); }
    }
    if (touch && UI.handled) UI.tapDone = true;     // dealt with here, or by the city or the map: the click that would follow is not wanted
    clearTimeout(calm);
    calm = setTimeout(() => { UI.handled = false; UI.tapDone = false; }, touch ? 450 : 60);
  });
  // ...and it must not land on whatever that tap has just opened under the finger.
  document.addEventListener('touchend', e => { if (UI.tapDone) { UI.tapDone = false; if (e.cancelable) e.preventDefault(); } }, { passive: false });
  document.addEventListener('click', e => {
    if (UI.handled) { UI.handled = false; return; }
    if (e.target.id === 'modal') { ACT.closeModal(); frame(); return; }
    const el = e.target.closest('[data-act]');
    if (el) runAct(el);
  });
  document.addEventListener('input', e => {
    const k = e.target.dataset && e.target.dataset.sel;
    if (k == null) return;
    UI.sel[k] = e.target.value;
    frame();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { ACT.closeModal(); frame(); }
    if (e.key === 'Enter' && e.target.id === 'chatInput') {
      sendChat(UI.chatTab, e.target.value);
      e.target.value = '';
      UI.chatJump = true;
      frame();
    }
  });
  BackStep.init();

  let last = performance.now();
  setInterval(() => {
    const now = performance.now(), dt = now - last;
    last = now;
    if (!hearing()) tick(dt);
    frame();
  }, 200);
  const loop = () => { if (UI.view === 'world') MapView.draw(); requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
  setInterval(() => { if (S && !UI.unborn) save(); }, 10000);
  window.addEventListener('beforeunload', () => { if (S && !UI.unborn) save(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) Net.sync(); });
  if (S.mp) Net.start();
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(() => { /* not installable here; the game plays the same */ });
  let told = true;
  try { told = !!localStorage.getItem('highkeep.news.mp'); localStorage.setItem('highkeep.news.mp', '1'); } catch (e) { /* storage unavailable */ }
  if (!told && had && !S.mp) pushChat('world', '📣', 'News from beyond the sea: islands shared with other players are open. Open the menu (☰) and choose Solo or multiplayer to see them.', 'news');
  frame();
}
document.addEventListener('DOMContentLoaded', boot);
