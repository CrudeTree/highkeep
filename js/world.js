'use strict';
/* ============================================================
   Highkeep — the island: how it is laid out, and how it is
   peopled for the one who plays on it.
   ============================================================ */

/* A random-number maker that starts from a seed, so the same seed always lays out the same island. */
function seeded(seed) {
  let a = seed >>> 0;
  const f = () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  f.range = (lo, hi) => lo + f() * (hi - lo);
  f.int = (lo, hi) => Math.floor(f.range(lo, hi + 1));
  f.pick = arr => arr[Math.floor(f() * arr.length)];
  f.shuffle = arr => { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(f() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; };
  return f;
}
const newSeed = () => (Math.random() * 4294967296) >>> 0;

/* The lie of the land, before anybody lives on it.
   Ten sites for cities stand in a ring, each with gentle country on its doorstep: three small houses, a few
   easy camps, one wild land of each kind. Everything else grows stronger the further it lies from any site,
   so the heartland inside the ring and the far corners hold the great houses.
   o.hole = [x0, y0, x1, y1] leaves a square untouched (an older, smaller island is set down there);
   o.skip = names already in use; o.firstId numbers the houses from there; o.far = how many distant houses. */
function genLayout(seed, o) {
  o = o || {};
  const R = seeded(seed), W = WORLD_SIZE, H = WORLD_SIZE, mid = (W - 1) / 2;
  const tiles = [];
  for (let i = 0; i < W * H; i++) tiles.push({ t: 'plain' });
  const at = (x, y) => tiles[y * W + x];
  const hole = o.hole, inHole = (x, y) => !!hole && x >= hole[0] && y >= hole[1] && x <= hole[2] && y <= hole[3];
  const free = (x, y) => x >= 1 && y >= 1 && x < W - 1 && y < H - 1 && !inHole(x, y) && at(x, y).t === 'plain';

  // the ten sites
  const seats = [], a0 = R.range(0, Math.PI * 2);
  for (let i = 0; i < SEATS; i++) {
    const a = a0 + i * Math.PI * 2 / SEATS + R.range(-0.05, 0.05), r = mid * 0.74 + R.range(-1, 1);
    const x = Math.round(mid + r * Math.cos(a)), y = Math.round(mid + r * Math.sin(a));
    seats.push([x, y]);
    at(x, y).t = 'seat'; at(x, y).seat = i;
  }
  const far = (x, y) => { let m = 1e9; for (const s of seats) m = Math.min(m, Math.hypot(x - s[0], y - s[1])); return m; };   // how far from the nearest site
  const around = (cx, cy, rmin, rmax, ok) => {
    for (let i = 0; i < 300; i++) {
      const r = R.range(rmin, rmax), a = R.range(0, Math.PI * 2);
      const x = Math.round(cx + r * Math.cos(a)), y = Math.round(cy + r * Math.sin(a));
      if (free(x, y) && (!ok || ok(x, y))) return [x, y];
    }
    return null;
  };

  // rival houses
  const taken = new Set(o.skip || []);
  const names = R.shuffle(LORD_NAMES.filter(n => !taken.has(n))), cities = R.shuffle(CITY_NAMES.filter(n => !taken.has(n)));
  const lords = [], baseAtt = { a1: -30, a2: 0, a3: 15 };
  const addLord = (x, y, lvl, al) => {
    const i = lords.length;
    if (i >= names.length || i >= cities.length) return;
    const id = 'L' + ((o.firstId || 0) + i);
    lords.push({ id, name: names[i], city: cities[i], x, y, lvl: +clamp(lvl, 1, 10).toFixed(2), al: al || null, base: (al ? baseAtt[al] : -10) + R.int(-8, 8) });
    at(x, y).t = 'city'; at(x, y).lord = id;
  };
  const gap = (x, y) => { let m = 1e9; for (const l of lords) m = Math.min(m, Math.hypot(l.x - x, l.y - y)); return m; };
  // three small houses beside every site: the nearest is the weakest, and none of them belongs to the wolves
  const NEAR_AL = [['a3', 'a2', null], ['a2', null, 'a3'], [null, 'a3', 'a2']];
  seats.forEach((s, si) => {
    [3.3, 4.6, 5.9].forEach((r0, k) => {
      const from = (x, y) => Math.hypot(x - s[0], y - s[1]);
      const p = around(s[0], s[1], r0 - 0.5, r0 + 0.5, (x, y) => from(x, y) >= 2.9 && gap(x, y) >= 2.5 && far(x, y) >= from(x, y) - 0.01);
      if (p) addLord(p[0], p[1], 1 + (from(p[0], p[1]) - 3.2) * 0.8 + R.range(-0.2, 0.2), NEAR_AL[si % 3][k]);
    });
  });
  // the houses further out, spread evenly over the rest of the island
  const FAR_AL = ['a1', 'a2', 'a1', 'a3', null, 'a1', 'a2', 'a3'];
  for (let n = 0, want = o.far == null ? 26 : o.far; n < want; n++) {
    let best = null, bd = -1;
    for (let c = 0; c < 14; c++) {
      const x = R.int(2, W - 3), y = R.int(2, H - 3);
      if (!free(x, y) || far(x, y) < 7) continue;
      const d = gap(x, y);
      if (d > bd) { bd = d; best = [x, y]; }
    }
    if (best && bd >= 4) addLord(best[0], best[1], 1 + (far(best[0], best[1]) - 3.2) * 0.55 + R.range(-0.3, 0.3), FAR_AL[n % FAR_AL.length]);
  }

  // raider camps: a few easy ones on every doorstep, tougher ones further out
  const camp = (x, y, lvl) => { const t = at(x, y); t.t = 'camp'; t.lvl = lvl; };
  for (const s of seats) for (const [a, b, lvl] of [[1.4, 2.4, 1], [1.8, 2.8, 1], [2.5, 3.5, 2], [3, 4, 2], [3.5, 4.5, 3]]) {
    const p = around(s[0], s[1], a, b);
    if (p) camp(p[0], p[1], lvl);
  }
  for (let i = Math.round(W * H * 0.074); i > 0; i--) {
    const x = R.int(1, W - 2), y = R.int(1, H - 2);
    if (!free(x, y)) continue;
    const d = far(x, y);
    if (d >= 2.5) camp(x, y, clamp(Math.round(d * 0.6 + R.range(-1, 1)), 1, 10));
  }

  // wild lands
  const kinds = Object.keys(LANDS);
  const land = (x, y, type, lvl) => { const t = at(x, y); t.t = type; t.lvl = lvl; };
  for (const s of seats) for (const type of kinds) { const p = around(s[0], s[1], 1, 3); if (p) land(p[0], p[1], type, 1); }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (inHole(x, y) || at(x, y).t !== 'plain' || R() > 0.3) continue;
    land(x, y, R.pick(kinds), clamp(Math.round(far(x, y) * 0.52 + R.range(-1.2, 1.2)), 1, 10));
  }
  // some lands beside a house already fly its banner
  for (const l of lords) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const x = l.x + dx, y = l.y + dy;
    if (x < 0 || y < 0 || x >= W || y >= H || inHole(x, y)) continue;
    const t = at(x, y);
    if (LANDS[t.t] && !t.owner && R() < 0.4) t.owner = l.id;
  }
  return { v: 1, seed, w: W, h: H, seats, tiles, lords };
}

/* People the island for one player: every camp gets its raiders, every wild land its garrison, every house
   its army and its opinion of the newcomer. `seat` is the site this player's city takes (-1 for none). */
function populate(st, L, seat) {
  st.map = L.tiles.map(t => {
    if (t.t === 'camp') return { t: 'camp', lvl: t.lvl, troops: campTroops(t.lvl), res: campLoot(t.lvl), respawnAt: 0 };
    if (LANDS[t.t]) return { t: t.t, lvl: t.lvl, owner: t.owner || null, troops: campTroops(t.lvl, 0.6), respawnAt: 0 };
    if (t.t === 'city') return { t: 'city', lord: t.lord };
    if (t.t === 'seat') return t.seat === seat ? { t: 'home' } : { t: 'seat', seat: t.seat };
    return { t: 'plain' };
  });
  st.lords = L.lords.map(l => ({
    id: l.id, name: l.name, city: l.city, x: l.x, y: l.y, lvl: l.lvl, al: l.al || null, att: l.base, base: l.base,
    troops: lordTroops(l.lvl), res: campLoot(l.lvl, 3), towers: Math.round(l.lvl * 2), inviteAt: 0, revengeAt: 0,
  }));
  st.mw = L.w; st.mh = L.h; st.seats = L.seats; st.seed = L.seed; st.seat = seat;
  if (seat >= 0) { st.city.x = L.seats[seat][0]; st.city.y = L.seats[seat][1]; }
  return st;
}

/* A game begun on the first, smaller island keeps everything it had: the old island becomes the heartland
   of the new one, and the wider world is laid out around it. */
function growWorld(st) {
  const OW = 25, OH = 25, off = Math.floor((WORLD_SIZE - OW) / 2);
  if (!Array.isArray(st.map) || st.map.length !== OW * OH) throw new Error('not a first-island game');
  const used = [];
  for (const l of st.lords) used.push(l.name, l.city);
  const L = genLayout(newSeed(), { hole: [off, off, off + OW - 1, off + OH - 1], skip: used, firstId: 100, far: 22 });
  const wide = populate({ city: {} }, L, -1);
  for (let y = 0; y < OH; y++) for (let x = 0; x < OW; x++) wide.map[(y + off) * L.w + x + off] = st.map[y * OW + x];
  for (const l of st.lords) { l.x += off; l.y += off; }
  for (const m of st.marches || []) { m.fx += off; m.fy += off; m.tx += off; m.ty += off; }
  st.landIdx = (st.landIdx || []).map(i => (Math.floor(i / OW) + off) * L.w + (i % OW) + off);
  st.lords = st.lords.concat(wide.lords);
  st.map = wide.map;
  st.mw = L.w; st.mh = L.h; st.seats = L.seats; st.seed = L.seed; st.seat = -1;
  st.city.x += off; st.city.y += off;
  return st;
}

/* The layout in a small form, to hand to a server and to everyone who joins it: one short code a tile. */
const TILE_CODE = { seat: 's', camp: 'c', city: 'y', forest: 'f', hill: 'h', mount: 'm', lake: 'l' };
const TILE_NAME = { s: 'seat', c: 'camp', y: 'city', f: 'forest', h: 'hill', m: 'mount', l: 'lake' };
function packLayout(L) {
  const no = {};
  L.lords.forEach((l, i) => { no[l.id] = i; });
  return {
    v: 1, seed: L.seed, w: L.w, h: L.h, seats: L.seats,
    lords: L.lords.map(l => [l.name, l.city, l.x, l.y, +(+l.lvl).toFixed(3), l.al || '', +(+l.base).toFixed(2)]),
    tiles: L.tiles.map(t => t.t === 'plain' ? '' : TILE_CODE[t.t] + (t.t === 'seat' ? t.seat : t.t === 'city' ? no[t.lord] : t.lvl) + (t.owner ? '.' + no[t.owner] : '')).join(','),
  };
}
function unpackLayout(P) {
  // A packed island may have come from somebody else's browser by way of a server, so nothing in it is taken on trust.
  const word = s => String(s == null ? '' : s).replace(/[^\p{L}\p{N}' \-]/gu, '').slice(0, 24) || 'Nameless';
  const lords = P.lords.slice(0, 90).map((a, i) => ({ id: 'L' + i, name: word(a[0]), city: word(a[1]), x: clamp(a[2] | 0, 0, P.w - 1), y: clamp(a[3] | 0, 0, P.h - 1), lvl: clamp(+a[4] || 1, 1, 10),
    al: ALLIANCE_SEED.some(q => q.id === a[5]) ? a[5] : null, base: clamp(+a[6] || 0, -70, 70) }));
  const tiles = String(P.tiles).split(',').map(c => {
    const type = TILE_NAME[c[0]];
    if (!type) return { t: 'plain' };
    const parts = c.slice(1).split('.'), n = parseInt(parts[0], 10) || 0;
    if (type === 'seat') return { t: 'seat', seat: n };
    if (type === 'city') return lords[n] ? { t: 'city', lord: lords[n].id } : { t: 'plain' };
    const t = { t: type, lvl: clamp(n, 1, 10) };
    if (parts[1] != null && lords[+parts[1]]) t.owner = lords[+parts[1]].id;
    return t;
  });
  if (tiles.length !== P.w * P.h) throw new Error('the map does not fit its size');
  return { v: 1, seed: P.seed >>> 0, w: P.w | 0, h: P.h | 0, seats: P.seats.slice(0, 20).map(s => [clamp(s[0] | 0, 0, P.w - 1), clamp(s[1] | 0, 0, P.h - 1)]), tiles, lords };
}
