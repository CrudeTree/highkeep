'use strict';
/* ============================================================
   Highkeep — the city, as an isometric scene.
   One big ground picture and the walls stay put; every plot is
   its own small element, patched only when that plot changes.
   Positions come from the grid the artwork was rendered on:
   a plot at (u, v) sits (u - v) half-tiles across and (u + v)
   half-tiles down from the Keep, and u + v is also its depth.
   ============================================================ */

const citySpot = (u, v) => { const g = ART.sprites.city; return [g.ax + (u - v) * ART.tw / 2, g.ay + (u + v) * ART.th / 2]; };
/* Paint order: far fields, back wall (20), town by depth, front wall (600), gate (650), near fields, labels (800). */
const cityDepth = (u, v, field) => !field ? 160 + Math.round((u + v) * 10) : u + v < 0 ? Math.round(12 + u + v) : 700 + Math.round((u + v) * 10);

function spriteAt(name) {
  const s = ART.sprites[name];
  return `<img class="spr" src="${artSrc(name)}" style="left:${-s.ax}px;top:${-s.ay}px;width:${s.w}px;height:${s.h}px" alt="" draggable="false">`;
}
/* Chimney smoke, braziers and lit windows, at the points the renderer marked on each picture. */
function spriteFx(name, seed) {
  const s = ART.sprites[name], f = s.fx;
  if (!f) return '';
  let h = '', n = seed || 0;
  const at = p => `left:${(p[0] - s.ax).toFixed(1)}px;top:${(p[1] - s.ay).toFixed(1)}px`;
  for (const p of f.smoke || []) {
    h += `<i class="fx smoke" style="${at(p)}">${[0, 1, 2].map(i => `<b style="--dl:${(-(i * 1.4 + (n % 7) * 0.37)).toFixed(2)}s"></b>`).join('')}</i>`;
    n++;
  }
  for (const p of f.fire || []) h += `<i class="fx fire" style="${at(p)};--dl:${(-(n++ % 5) * 0.13).toFixed(2)}s"></i>`;
  for (const p of f.glow || []) h += `<i class="fx glow" style="${at(p)};--dl:${(-(n++ % 5) * 0.7).toFixed(2)}s"></i>`;
  return h;
}
/* The clickable shape of a plot: its diamond of ground, pulled upward to cover the walls and roof standing on it. */
function hitShape(hw, hh, rise) {
  hw = Math.round(hw); hh = Math.round(hh); rise = Math.round(rise);
  const w = 2 * hw, h = 2 * hh + rise;
  const pts = [[0, rise + hh], [hw, h], [w, rise + hh], [w, hh], [hw, 0], [0, hh]];
  return `left:${-hw}px;top:${-(hh + rise)}px;width:${w}px;height:${h}px;--d:${2 * hh}px;clip-path:polygon(${pts.map(p => p[0] + 'px ' + p[1] + 'px').join(',')})`;
}

/* Everything in the city that can change, as a list of small pieces. */
function cityParts() {
  const parts = [], busy = {};
  for (const b of S.builds) busy[b.zone + ':' + b.idx] = b;
  const pill = q => `<span class="pill">${ico('i_hammer')}<b data-end="${q.end}"></b><span class="pbar"><i data-p0="${q.start}" data-p1="${q.end}"></i></span></span>`;

  const add = (zone, idx, b, u, v, z, cells) => {
    const key = zone + ':' + idx, q = busy[key], at = citySpot(u, v);
    if (!b && zone === 'town' && u === -1.5 && v === -1.5) {      // the plot straight behind the Keep can't be seen or reached: leave it as the Keep's back court
      parts.push({ key, cls: 'plot', style: 'display:none', html: '' }, { key: 'tag:' + key, cls: 'tag', style: 'display:none', html: '' });
      return;
    }
    const grip = cells > 1 ? 0.45 : 0.62;                          // the Keep is tall: keep its clickable shape off the plots beside it
    const attrs = `data-act="plot" data-zone="${zone}" data-idx="${idx}" data-key="${key}"`;
    const hw = cells * ART.tw / 2, hh = cells * ART.th / 2;
    let cls = 'plot', html, tag, top;
    if (!b) {
      cls += ' empty';
      html = `<button class="hit" ${attrs} aria-label="Empty plot" style="${hitShape(0.84 * hw, 0.84 * hh, 0)}"><i class="plus"></i></button>`;
      tag = '<span class="nm">Empty plot<small>Click to build</small></span>';
      top = 22;
    } else {
      const d = BUILDINGS[b.type], name = !b.level ? 'site' : b.type === 'keep' ? keepArt(b.level) : b.type, s = ART.sprites[name];
      if (q) cls += ' busy';
      html = `<button class="hit" ${attrs} aria-label="${d.name}" style="${hitShape(grip * hw, grip * hh, Math.max(0, 0.9 * s.ay - grip * hh))}"></button>${spriteAt(name)}${spriteFx(name, idx)}`;
      tag = `<span class="nm">${d.name}${b.level ? '' : '<small>Under construction</small>'}</span>${q ? pill(q) : ''}${b.level ? `<span class="lv">${b.level}</span>` : ''}`;
      top = s.ay + 5;
    }
    parts.push({ key, cls, style: `left:${at[0].toFixed(1)}px;top:${at[1].toFixed(1)}px;z-index:${z}`, html });
    parts.push({ key: 'tag:' + key, cls: 'tag', style: `left:${at[0].toFixed(1)}px;top:${(at[1] - top).toFixed(1)}px`, html: `<div class="tg">${tag}</div>` });
  };
  add('town', 0, S.town[0], 0, 0, cityDepth(0, 0), 2);
  ART.city.town.forEach((p, i) => add('town', i + 1, S.town[i + 1], p[0], p[1], cityDepth(p[0], p[1]), 1));
  ART.city.fields.forEach((p, i) => add('field', i, S.fields[i], p[0], p[1], cityDepth(p[0], p[1], true), 1));

  // the gate: where the walls are raised, and afterwards the way in to their fortifications
  const w = S.wall, wq = busy['wall:0'], tier = wallTier(w.level), at = citySpot(ART.city.gate[0], ART.city.gate[1]);
  const forts = Object.keys(FORTS).filter(f => w.forts[f] > 0).map(f => `<span>${iconOf(f)}${fmt(w.forts[f])}</span>`).join('');
  parts.push({
    key: 'gate', cls: 'plot gate' + (tier ? '' : ' empty') + (wq ? ' busy' : ''), style: `left:${at[0].toFixed(1)}px;top:${at[1].toFixed(1)}px;z-index:650`,
    html: `<button class="hit" data-act="wall" data-key="gate" aria-label="Walls" style="${hitShape(tier ? 170 : 116, tier ? 76 : 68, [0, 150, 235, 285][tier])}">${tier || wq ? '' : '<i class="plus"></i>'}</button>${!tier && wq ? spriteAt('site') : ''}`,
  });
  parts.push({
    key: 'tag:gate', cls: 'tag', style: `left:${at[0].toFixed(1)}px;top:${(at[1] + (tier ? 104 : 84)).toFixed(1)}px`,
    html: `<div class="tg down">${w.level ? `<span class="plate">Walls <b>Lv ${w.level}</b>${forts}</span>` : wq ? '<span class="plate">Raising the walls</span>' : '<span class="plate cta">Raise walls</span>'}${wq ? pill(wq) : ''}</div>`,
  });
  return parts;
}

/* A finished city, drawn once for the title screen. */
let showcaseHTML = '';
function cityShowcase() {
  if (showcaseHTML) return showcaseHTML;
  const g = ART.sprites.city;
  const town = ['watchtower', 'academy', 'dwelling', 'storehouse', 'dwelling', 'embassy', 'dwelling', 'barracks', 'stable', 'dwelling',
    'storehouse', 'dwelling', 'workshop', 'dwelling', 'dwelling', 'market', 'muster', 'dwelling', 'dwelling', 'storehouse'];
  const fields = ['farm', 'farm', 'lumber', 'quarry', 'farm', 'mine', 'farm', 'lumber', 'farm', 'mine', 'quarry', 'farm'];
  const put = (name, u, v, z, n) => { const at = citySpot(u, v); return `<div class="plot" style="left:${at[0].toFixed(1)}px;top:${at[1].toFixed(1)}px;z-index:${z}">${spriteAt(name)}${spriteFx(name, n)}</div>`; };
  const wall = (side, z) => { const n = 'wall3_' + side, s = ART.sprites[n]; return `<img class="wallpic" src="${artSrc(n)}" style="left:${g.ax - s.ax}px;top:${g.ay - s.ay}px;width:${s.w}px;height:${s.h}px;z-index:${z}" alt="">`; };
  let h = put('keep3', 0, 0, cityDepth(0, 0), 0);
  ART.city.town.forEach((p, i) => { h += put(town[i], p[0], p[1], cityDepth(p[0], p[1]), i); });
  ART.city.fields.forEach((p, i) => { h += put(fields[i], p[0], p[1], cityDepth(p[0], p[1], true), i + 3); });
  showcaseHTML = `<div class="showcase"><div class="sc-stage" style="width:${g.w}px;height:${g.h}px"><img class="sc-ground" src="${artSrc('city')}" alt="">${wall('back', 20)}${h}${wall('front', 600)}</div><div class="sc-fade"></div></div>`;
  return showcaseHTML;
}

const CityView = {
  z: 1, cx: 0, cy: -70,                               // zoom (1 shows the whole city) and the point at the middle of the view
  k: 0, fit: 0, vw: 0, vh: 0, at: '',
  press: null, pts: new Map(), pinch: null, homed: false, nodes: {}, hot: null, walls: -1, pre: [],
  CORE: { l: -1060, r: 1060, t: -790, b: 650 },       // the part of the picture, around the Keep, that has to fit in the view
  NEAR: 0.36,                                         // on a phone: screen pixels for each pixel of the picture when the view first opens

  init() {
    const view = this.view = $('#view-city'), stage = this.stage = $('#cityStage'), g = ART.sprites.city;
    this.layer = $('#cityLayer');
    stage.style.width = g.w + 'px'; stage.style.height = g.h + 'px';
    $('#cityGround').src = artSrc('city');
    for (const name in ART.sprites) {                 // fetch every piece now, so nothing pops in when it is first built
      if (ART.sprites[name].g !== 'b' && ART.sprites[name].g !== 'c') continue;
      const im = new Image();
      im.src = artSrc(name);
      this.pre.push(im);
    }

    // A press that does not move is a click on whatever was under it; one that moves drags the view.
    // Two fingers pinch: the view grows or shrinks about the point between them, and follows them as they move.
    const span = () => {
      const [a, b] = [...this.pts.values()], r = view.getBoundingClientRect();
      return { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2 - r.left, y: (a.y + b.y) / 2 - r.top };
    };
    view.addEventListener('pointerdown', e => {
      if (e.button !== 0 || e.target.closest('#cityTools')) return;
      if (e.isPrimary) this.pts.clear();
      this.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try { view.setPointerCapture(e.pointerId); } catch (err) { /* synthetic pointer */ }
      if (this.pts.size > 2) return;
      if (this.pts.size === 2) { this.press = null; this.pinch = span(); view.classList.add('drag'); this.setHot(null); return; }
      const hit = e.target.closest('.hit');
      this.press = { id: e.pointerId, x: e.clientX, y: e.clientY, cx: this.cx, cy: this.cy, moved: false, act: hit ? Object.assign({}, hit.dataset) : null };
    });
    view.addEventListener('pointermove', e => {
      const pt = this.pts.get(e.pointerId);
      if (pt) { pt.x = e.clientX; pt.y = e.clientY; }
      if (this.pinch) {
        if (this.pts.size < 2) return;
        const a = this.pinch, b = span();
        this.cx -= (b.x - a.x) / this.k; this.cy -= (b.y - a.y) / this.k;
        if (a.d > 8 && b.d > 8) this.zoom(b.d / a.d, b.x, b.y); else this.layout();
        this.pinch = b;
        return;
      }
      const p = this.press;
      if (!p || p.id !== e.pointerId) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      if (!p.moved && Math.abs(dx) + Math.abs(dy) > (e.pointerType === 'mouse' ? 6 : 10)) { p.moved = true; view.classList.add('drag'); this.setHot(null); }
      if (p.moved) { this.cx = p.cx - dx / this.k; this.cy = p.cy - dy / this.k; this.layout(); }
    });
    const up = e => {
      this.pts.delete(e.pointerId);
      if (this.pinch) {                               // one finger of a pinch lifts: the other carries on as a drag, never as a click
        if (this.pts.size >= 2) { this.pinch = span(); return; }
        this.pinch = null;
        const left = [...this.pts.entries()][0];
        this.press = left ? { id: left[0], x: left[1].x, y: left[1].y, cx: this.cx, cy: this.cy, moved: true, act: null } : null;
        if (!left) view.classList.remove('drag');
        UI.handled = true;
        return;
      }
      const p = this.press;
      if (p && p.id !== e.pointerId) return;
      this.press = null;
      view.classList.remove('drag');
      if (!p) return;
      if (e.type !== 'pointerup') return;
      UI.handled = true;                              // the click that follows this release has been dealt with here
      if (!p.moved && p.act && ACT[p.act.act]) { ACT[p.act.act](p.act); frame(); }
    };
    view.addEventListener('pointerup', up);
    view.addEventListener('pointercancel', up);
    view.addEventListener('wheel', e => {
      e.preventDefault();
      const r = view.getBoundingClientRect();
      this.zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - r.left, e.clientY - r.top);
    }, { passive: false });

    const hot = e => { const h = e.target.closest && e.target.closest('.hit'); this.setHot(h && !this.press ? h.dataset.key : null); };
    stage.addEventListener('pointerover', hot);
    stage.addEventListener('focusin', hot);
    stage.addEventListener('pointerleave', () => this.setHot(null));
    stage.addEventListener('focusout', () => this.setHot(null));
    if (window.ResizeObserver) new ResizeObserver(() => this.layout()).observe(view);
  },

  /* Show the name of the plot under the pointer. */
  setHot(key) {
    key = key || null;
    if (this.hot === key) return;
    for (const k of [this.hot, key]) { const n = k && this.nodes['tag:' + k]; if (n) n.classList.toggle('hot', k === key); }
    this.hot = key;
  },

  /* Where the view starts: the whole city on a wide screen; on a phone, close enough that every plot is big enough for a finger. */
  homeZ() { return UI.phone && this.fit ? clamp(this.NEAR / this.fit, 1, Math.max(1, 1.05 / this.fit)) : 1; },
  home() { this.z = 1; this.homed = false; this.cx = 0; this.cy = (this.CORE.t + this.CORE.b) / 2; },   // the zoom is settled at the next layout, when the size of the view is known

  /* Place the picture: scaled so the city fits, never showing past the picture's own edges. */
  layout() {
    const view = this.view, vw = view.clientWidth, vh = view.clientHeight, g = ART.sprites.city, C = this.CORE;
    if (!vw || !vh) return;
    const fit = Math.max(Math.min(vw / (C.r - C.l), vh / (C.b - C.t)), vw / g.w, vh / g.h);
    this.fit = fit;
    if (!this.homed) { this.homed = true; this.z = this.homeZ(); }
    this.z = clamp(this.z, 1, Math.max(1, 1.05 / fit));
    const k = fit * this.z, hx = vw / (2 * k), hy = vh / (2 * k);
    this.cx = clamp(this.cx, hx - g.ax, g.w - g.ax - hx);
    this.cy = clamp(this.cy, hy - g.ay, g.h - g.ay - hy);
    this.k = k; this.fit = fit; this.vw = vw; this.vh = vh;
    const at = `translate(${(vw / 2 - (g.ax + this.cx) * k).toFixed(1)}px,${(vh / 2 - (g.ay + this.cy) * k).toFixed(1)}px) scale(${k.toFixed(4)})`;
    if (at === this.at) return;
    this.at = at;
    this.stage.style.transform = at;
    this.stage.style.setProperty('--ik', (1 / k).toFixed(4));   // labels are scaled back up by this, so they stay one size
  },

  zoom(f, px, py) {
    if (!this.k) return;
    if (!f) { this.home(); this.layout(); return; }
    if (px == null) { px = this.vw / 2; py = this.vh / 2; }
    const wx = this.cx + (px - this.vw / 2) / this.k, wy = this.cy + (py - this.vh / 2) / this.k;
    this.z = clamp(this.z * f, 1, Math.max(1, 1.05 / this.fit));
    const k = this.fit * this.z;
    this.cx = wx - (px - this.vw / 2) / k; this.cy = wy - (py - this.vh / 2) / k;
    this.layout();
  },

  render() {
    const g = ART.sprites.city, tier = wallTier(S.wall.level);
    if (this.walls !== tier) {
      this.walls = tier;
      for (const side of ['back', 'front']) {
        const im = $(side === 'back' ? '#wallBack' : '#wallFront');
        if (!tier) { im.style.display = 'none'; continue; }
        const name = 'wall' + tier + '_' + side, s = ART.sprites[name];
        im.src = artSrc(name);
        im.style.cssText = `left:${g.ax - s.ax}px;top:${g.ay - s.ay}px;width:${s.w}px;height:${s.h}px;z-index:${side === 'back' ? 20 : 600}`;
      }
    }
    for (const p of cityParts()) {
      let n = this.nodes[p.key];
      if (!n) { n = this.nodes[p.key] = document.createElement('div'); this.layer.appendChild(n); }
      const sig = p.cls + '|' + p.style + '|' + p.html;
      if (n.__sig === sig) continue;
      n.__sig = sig;
      n.className = p.cls + (this.hot && p.key === 'tag:' + this.hot ? ' hot' : '');
      n.style.cssText = p.style;
      n.innerHTML = p.html;
    }
    setHTML($('#cityHead'), `<h2>${esc(S.city.name)}</h2><span>Seat of ${esc(S.player.name)} · (${S.city.x}, ${S.city.y}) · ${S.landIdx.length}/${bLevel('keep')} wild lands held</span>`);
    this.layout();
  },
};
