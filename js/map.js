'use strict';
/* ============================================================
   Highkeep — world map: an isometric canvas of rendered tiles.
   Pan, zoom, select, marching armies.
   ============================================================ */

const MapView = {
  cv: null, ctx: null, z: 0.42, cam: { x: 0, y: 0 }, w: 0, h: 0,
  sel: null, hover: null, drag: null, pts: new Map(), pinch: null, slide: null, want: 0, needCenter: true, img: {},

  init() {
    const cv = this.cv = $('#mapCanvas');
    this.ctx = cv.getContext('2d');
    const pos = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    // Two fingers pinch: the map grows or shrinks about the point between them, and follows them as they move.
    const span = () => {
      const [a, b] = [...this.pts.values()], r = cv.getBoundingClientRect();
      return { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2 - r.left, y: (a.y + b.y) / 2 - r.top };
    };
    cv.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      try { cv.setPointerCapture(e.pointerId); } catch (err) { /* synthetic pointer */ }
      if (e.isPrimary) this.pts.clear();
      this.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.slide = null;
      if (this.pts.size > 2) return;
      if (this.pts.size === 2) { this.drag = null; this.pinch = span(); return; }
      this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, cx: this.cam.x, cy: this.cam.y, moved: false };
    });
    cv.addEventListener('pointermove', e => {
      const pt = this.pts.get(e.pointerId);
      if (pt) { pt.x = e.clientX; pt.y = e.clientY; }
      if (this.pinch) {
        if (this.pts.size < 2) return;
        const a = this.pinch, b = span();
        this.cam.x -= (b.x - a.x) / this.z; this.cam.y -= (b.y - a.y) / this.z;
        if (a.d > 8 && b.d > 8) this.zoom(b.d / a.d, b.x, b.y); else this.clampCam();
        this.pinch = b;
      } else if (this.drag) {
        if (this.drag.id !== e.pointerId) return;
        const dx = e.clientX - this.drag.x, dy = e.clientY - this.drag.y;
        if (Math.abs(dx) + Math.abs(dy) > (e.pointerType === 'mouse' ? 6 : 10)) this.drag.moved = true;
        if (this.drag.moved) { this.cam.x = this.drag.cx - dx / this.z; this.cam.y = this.drag.cy - dy / this.z; this.clampCam(); }
      } else {
        const p = pos(e);
        this.hover = this.tileAtPx(p[0], p[1]);
      }
    });
    const up = e => {
      this.pts.delete(e.pointerId);
      if (this.pinch) {                               // one finger of a pinch lifts: the other carries on as a drag, never as a tap
        if (this.pts.size >= 2) { this.pinch = span(); return; }
        this.pinch = null;
        const left = [...this.pts.entries()][0];
        this.drag = left ? { id: left[0], x: left[1].x, y: left[1].y, cx: this.cam.x, cy: this.cam.y, moved: true } : null;
        return;
      }
      const d = this.drag;
      if (d && d.id !== e.pointerId) return;
      this.drag = null;
      if (!d || d.moved || e.type !== 'pointerup') return;
      const p = pos(e), t = this.tileAtPx(p[0], p[1]);
      if (!t) return;
      if (e.pointerType !== 'mouse') UI.handled = true;   // a finger's tap is dealt with here, so no click lands on the panel that opens under it
      this.sel = t;
      Bus.emit('ui');
      this.reveal(true);
    };
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
    cv.addEventListener('pointerleave', () => { this.hover = null; });
    cv.addEventListener('wheel', e => {
      e.preventDefault();
      const p = pos(e);
      this.zoom(e.deltaY < 0 ? 1.12 : 1 / 1.12, p[0], p[1]);
    }, { passive: false });

    // The pictures: every map piece, plus half- and quarter-size copies so they stay crisp when zoomed out.
    const marks = ['u_scout', 'i_cart', 'i_armor', 'i_weapons'];
    for (const name in ART.sprites) {
      if (ART.sprites[name].g !== 'm' && name.indexOf('army_') !== 0 && marks.indexOf(name) < 0) continue;
      const im = new Image();
      im.onload = () => {
        const set = [im];
        let src = im, w = im.naturalWidth, h = im.naturalHeight;
        for (let i = 0; i < 2 && w > 16 && h > 16; i++) {
          const c = document.createElement('canvas');
          w = Math.round(w / 2); h = Math.round(h / 2);
          c.width = w; c.height = h;
          c.getContext('2d').drawImage(src, 0, 0, w, h);
          set.push(c); src = c;
        }
        this.img[name] = set;
      };
      im.src = artSrc(name);
    }
  },

  reset() { this.sel = null; this.needCenter = true; },

  /* Tile -> picture position, measured from the player's own tile at the middle of the island. */
  at(x, y) { return [(x - y - HOME_X + HOME_Y) * ART.tw / 2, (x + y - HOME_X - HOME_Y) * ART.th / 2]; },
  sx(X) { return this.w / 2 + (X - this.cam.x) * this.z; },
  sy(Y) { return this.h / 2 + (Y - this.cam.y) * this.z; },

  tileAtPx(px, py) {
    const a = ((px - this.w / 2) / this.z + this.cam.x) / (ART.tw / 2) + HOME_X - HOME_Y;
    const b = ((py - this.h / 2) / this.z + this.cam.y) / (ART.th / 2) + HOME_X + HOME_Y;
    const x = Math.round((a + b) / 2), y = Math.round((b - a) / 2);
    return (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H) ? null : { x, y };
  },
  center(x, y) {
    const p = this.at(x, y);
    this.cam.x = p[0]; this.cam.y = p[1];
    this.slide = null;
    this.clampCam();
  },
  /* On a phone the panel about the chosen tile covers part of the map, so the map moves until the tile shows clear of it.
     Asked for here, done on the next drawing, once that panel has been laid out. */
  reveal(smooth) { this.want = smooth ? 2 : 1; },
  settle(smooth) {
    const box = $('#tileInfo');
    if (!UI.phone || !this.sel || !box) return;
    const p = this.at(this.sel.x, this.sel.y), X = this.sx(p[0]), Y = this.sy(p[1]);
    let dx = 0, dy = 0;
    if (UI.land) { const min = Math.min(box.offsetWidth + 70, this.w * 0.7); if (X < min) dx = X - min; }
    else { const max = Math.max(70, this.h - box.offsetHeight - 64); if (Y > max) dy = Y - max; }
    if (!dx && !dy) return;
    const x1 = this.cam.x + dx / this.z, y1 = this.cam.y + dy / this.z;
    if (smooth) this.slide = { x0: this.cam.x, y0: this.cam.y, x1, y1, t0: performance.now() };
    else { this.cam.x = x1; this.cam.y = y1; }
  },
  /* The camera may roam as far as the picture of the island reaches, and pull back until that picture just fills the view. */
  limits() {
    const s = ART.sprites.world, k = ART.px / (s.px || ART.px);
    const hw = Math.min(s.ax, s.w - s.ax) * k - 4, hh = Math.min(s.ay, s.h - s.ay) * k - 4;
    return { hw, hh, min: Math.max(this.w / (2 * hw), this.h / (2 * hh)), max: 0.8 };
  },
  clampCam() {
    if (!this.w) return;
    const L = this.limits();
    this.z = clamp(this.z, L.min, Math.max(L.min, L.max));
    const rx = Math.max(0, L.hw - this.w / (2 * this.z)), ry = Math.max(0, L.hh - this.h / (2 * this.z));
    this.cam.x = clamp(this.cam.x, -rx, rx);
    this.cam.y = clamp(this.cam.y, -ry, ry);
  },
  zoom(f, px, py) {
    if (px == null) { px = this.w / 2; py = this.h / 2; }
    const L = this.limits(), nz = clamp(this.z * f, L.min, Math.max(L.min, L.max));
    const wx = (px - this.w / 2) / this.z + this.cam.x, wy = (py - this.h / 2) / this.z + this.cam.y;
    this.z = nz;
    this.cam.x = wx - (px - this.w / 2) / nz; this.cam.y = wy - (py - this.h / 2) / nz;
    this.clampCam();
  },

  noise(x, y) {
    let n = Math.imul(x + 11, 374761393) ^ Math.imul(y + 7, 668265263);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  },

  /* Which picture stands on a tile. */
  piece(t, x, y) {
    if (t.t === 'home') return 't_home' + cityTier(bLevel('keep'));
    if (t.t === 'city') return 't_city' + cityTier(lordById(t.lord).lvl);
    if (t.t === 'camp') return t.respawnAt ? 't_ruin' : 't_camp';
    if (LANDS[t.t]) return 't_' + t.t;
    const n = this.noise(x, y);
    return n < 0.09 ? 't_plain1' : n < 0.16 ? 't_plain2' : n < 0.21 ? 't_plain3' : null;
  },

  put(name, X, Y, alpha) {
    const set = this.img[name], s = ART.sprites[name];
    if (!set) return;
    const k = this.z * ART.px / (s.px || ART.px), fine = k * (window.devicePixelRatio || 1), lv = Math.min(set.length - 1, fine <= 0.26 ? 2 : fine <= 0.52 ? 1 : 0);
    if (alpha != null) this.ctx.globalAlpha = alpha;
    this.ctx.drawImage(set[lv], Math.round(X - s.ax * k), Math.round(Y - s.ay * k), s.w * k, s.h * k);
    if (alpha != null) this.ctx.globalAlpha = 1;
  },

  diamond(X, Y, grow) {
    const ctx = this.ctx, a = ART.tw / 2 * this.z * (grow || 1), b = ART.th / 2 * this.z * (grow || 1);
    ctx.beginPath();
    ctx.moveTo(X, Y - b); ctx.lineTo(X + a, Y); ctx.lineTo(X, Y + b); ctx.lineTo(X - a, Y);
    ctx.closePath();
  },

  draw() {
    const cv = this.cv, w = cv.clientWidth, h = cv.clientHeight;
    if (!w || !h || !S) return;
    const dpr = window.devicePixelRatio || 1;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    }
    this.w = w; this.h = h;
    if (this.needCenter) { this.needCenter = false; this.center(HOME_X, HOME_Y); }
    if (this.want) { const smooth = this.want > 1; this.want = 0; this.settle(smooth); }
    if (this.slide) {                                 // gliding to where the chosen tile can be seen
      const s = this.slide, k = Math.min(1, (performance.now() - s.t0) / 240), e = 1 - Math.pow(1 - k, 3);
      this.cam.x = s.x0 + (s.x1 - s.x0) * e; this.cam.y = s.y0 + (s.y1 - s.y0) * e;
      if (k >= 1) this.slide = null;
    }
    this.clampCam();
    const ctx = this.ctx, z = this.z, tw = ART.tw * z, th = ART.th * z, now = performance.now();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#2d7396';
    ctx.fillRect(0, 0, w, h);
    this.put('world', this.sx(0), this.sy(0));

    // faint tile lines, so distances can be read off the land
    if (z >= 0.2) {
      ctx.strokeStyle = 'rgba(24,48,16,.16)'; ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i <= MAP_W; i++) {
        const a = this.at(i - 0.5, -0.5), b = this.at(i - 0.5, MAP_H - 0.5);
        ctx.moveTo(this.sx(a[0]), this.sy(a[1])); ctx.lineTo(this.sx(b[0]), this.sy(b[1]));
      }
      for (let j = 0; j <= MAP_H; j++) {
        const a = this.at(-0.5, j - 0.5), b = this.at(MAP_W - 0.5, j - 0.5);
        ctx.moveTo(this.sx(a[0]), this.sy(a[1])); ctx.lineTo(this.sx(b[0]), this.sy(b[1]));
      }
      ctx.stroke();
    }

    // gather what is in view, back to front
    const seen = [], labels = [];
    for (let d = 0; d <= MAP_W + MAP_H - 2; d++) {
      for (let x = Math.max(0, d - MAP_H + 1); x <= Math.min(MAP_W - 1, d); x++) {
        const y = d - x, p = this.at(x, y), X = this.sx(p[0]), Y = this.sy(p[1]);
        if (X < -tw || X > w + tw || Y < -th || Y > h + th * 3) continue;
        seen.push([x, y, X, Y, S.map[tIdx(x, y)]]);
      }
    }

    // banners on the ground: whose land is whose
    for (const [x, y, X, Y, t] of seen) {
      let col = null;
      if (t.t === 'home') col = '#f3d488';
      else if (t.t === 'city') { const l = lordById(t.lord), a = l.al && alById(l.al); col = a ? a.color : '#d8d2c2'; }
      else if (LANDS[t.t] && t.owner === 'player') col = '#f3d488';
      else if (LANDS[t.t] && t.owner) { const l = lordById(t.owner), a = l && l.al && alById(l.al); col = a ? a.color : '#d8d2c2'; }
      if (!col) continue;
      this.diamond(X, Y, 0.93);
      ctx.globalAlpha = t.t === 'home' ? 0.34 : 0.22; ctx.fillStyle = col; ctx.fill();
      ctx.globalAlpha = 0.95; ctx.strokeStyle = col; ctx.lineWidth = t.t === 'home' ? 2.5 : 1.8; ctx.stroke();
      ctx.globalAlpha = 1;
    }
    if (this.hover && !this.drag) {
      const p = this.at(this.hover.x, this.hover.y);
      this.diamond(this.sx(p[0]), this.sy(p[1]), 0.97);
      ctx.fillStyle = 'rgba(255,255,255,.2)'; ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.lineWidth = 1.5; ctx.stroke();
    }
    if (this.sel) {
      const p = this.at(this.sel.x, this.sel.y), pulse = 0.5 + 0.5 * Math.sin(now / 320);
      this.diamond(this.sx(p[0]), this.sy(p[1]), 0.99);
      ctx.fillStyle = `rgba(255,255,255,${0.14 + 0.1 * pulse})`; ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5; ctx.stroke();
    }

    // the land itself
    for (const [x, y, X, Y, t] of seen) {
      const name = this.piece(t, x, y);
      if (name) this.put(name, X, Y);
      if (name === 't_camp' && z >= 0.25) {                    // camp fires flicker
        const f = ART.sprites.t_camp.fx.fire[0], s = ART.sprites.t_camp;
        const fx = X + (f[0] - s.ax) * z, fy = Y + (f[1] - s.ay) * z, r = 40 * z * (0.85 + 0.15 * Math.sin(now / 90 + x * 3 + y));
        const g = ctx.createRadialGradient(fx, fy, 0, fx, fy, r);
        g.addColorStop(0, 'rgba(255,170,80,.42)'); g.addColorStop(1, 'rgba(255,130,50,0)');
        ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(fx, fy, r, 0, Math.PI * 2); ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
      }
      if (name === 't_ruin' && z >= 0.25) {                    // and burned ones smoulder
        const s = ART.sprites.t_ruin;
        for (let k = 0; k < 4; k++) {
          const f = s.fx.smoke[k % 2], life = ((now / 2600 + k * 0.25 + x * 0.37) % 1);
          const fx = X + (f[0] - s.ax) * z + Math.sin(life * 5 + k) * 10 * z, fy = Y + (f[1] - s.ay) * z - life * 150 * z;
          ctx.fillStyle = `rgba(70,66,62,${0.3 * (1 - life)})`;
          ctx.beginPath(); ctx.arc(fx, fy, (14 + 34 * life) * z, 0, Math.PI * 2); ctx.fill();
        }
      }
      let lvl = 0, label = '', col = '#fff', gold = false;
      if (t.t === 'home') { label = S.city.name; col = '#f3d488'; }
      else if (t.t === 'city') { const l = lordById(t.lord), a = l.al && alById(l.al); lvl = Math.round(l.lvl); label = l.city; if (a) col = a.color; }
      else if (t.t === 'camp') lvl = t.lvl;
      else if (LANDS[t.t]) { lvl = t.lvl; gold = t.owner === 'player'; }
      if (lvl || label) labels.push([X, Y, lvl, label, col, gold, t.t === 'home' ? ART.sprites[name].ay : 0]);
    }

    // marching armies
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const m of S.marches) {
      if (m.kind === 'raid' && !raidVisible(m)) continue;
      const a = this.at(m.fx, m.fy), b = this.at(m.tx, m.ty);
      const ax = this.sx(a[0]), ay = this.sy(a[1]), bx = this.sx(b[0]), by = this.sy(b[1]);
      const p = clamp((S.time - m.start) / Math.max(1, m.end - m.start), 0, 1);
      const col = m.kind === 'raid' ? '#ff6b5a' : m.kind === 'return' ? '#efe9da' : (m.kind === 'reinforce' || m.kind === 'aid') ? '#7fd39a' : '#f3d488';
      const who = m.kind === 'raid' ? 'army_red' : m.kind === 'return' ? 'army_white' : (m.kind === 'reinforce' || m.kind === 'aid') ? 'army_green' : 'army_gold';
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(10,14,8,.45)'; ctx.lineWidth = 5; ctx.setLineDash([9, 9]); ctx.lineDashOffset = -(now / 45) % 18;
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
      ctx.strokeStyle = col; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
      ctx.setLineDash([]);
      const mx = ax + (bx - ax) * p, my = ay + (by - ay) * p, zz = Math.max(z, 0.3);
      const keep = this.z;
      this.z = zz;                                             // armies never shrink out of sight
      this.put(who, mx, my + Math.sin(now / 160 + m.start) * 1.5);
      this.z = keep;
      const mark = m.kind === 'scout' ? 'u_scout' : m.kind === 'aid' ? 'i_cart' : (m.kind === 'reinforce' || m.kind === 'support') ? 'i_armor' : m.kind === 'return' ? null : 'i_weapons';
      const ms = mark && this.img[mark];
      if (ms) {                                                // a small mark over the banner: what this march is for
        const ty = my - 160 * zz, sp = ART.sprites[mark], mk = 17 / Math.max(sp.w, sp.h);
        ctx.fillStyle = 'rgba(12,16,22,.88)';
        ctx.beginPath(); ctx.arc(mx, ty, 12.5, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.stroke();
        ctx.drawImage(ms[ms.length - 1], mx - sp.w * mk / 2, ty - sp.h * mk / 2, sp.w * mk, sp.h * mk);
      }
    }

    // drifting cloud shadows
    for (let i = 0; i < 5; i++) {
      const span = w + 900, cx = ((now / (90 + i * 14) + i * 517) % span) - 450, cy = (i * 0.23 % 1) * h + Math.sin(now / 9000 + i) * 30;
      const rx = 260 + i * 40, g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rx);
      g.addColorStop(0, 'rgba(10,25,40,.13)'); g.addColorStop(1, 'rgba(10,25,40,0)');
      ctx.fillStyle = g;
      ctx.save(); ctx.translate(cx, cy); ctx.scale(1, 0.5); ctx.translate(-cx, -cy);
      ctx.beginPath(); ctx.arc(cx, cy, rx, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    // levels and names go on last so nothing paints over them
    ctx.lineJoin = 'round';
    const far = clamp((z - 0.27) / 0.13, 0, 1), badges = z >= 0.27;   // level badges shrink, then drop out, as the map is zoomed out
    const r = 6.5 + 2.5 * far, lvFont = `700 ${(8 + 3 * far).toFixed(1)}px "Segoe UI",system-ui,sans-serif`;
    for (const [X, Y, lvl, label, col, gold, home] of labels) {
      const by = Y + th * 0.4;
      if (lvl && badges) {
        ctx.fillStyle = gold ? '#d8ad4f' : 'rgba(12,16,22,.84)';
        ctx.beginPath(); ctx.arc(X, by, r, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = gold ? '#241b06' : 'rgba(255,255,255,.4)'; ctx.lineWidth = 1; ctx.stroke();
        ctx.fillStyle = gold ? '#241b06' : '#fff'; ctx.font = lvFont;
        ctx.fillText(String(lvl), X, by + 0.5);
      }
      if (label && z >= 0.24) {                               // a name plate in the colours of its alliance
        const ly = by + (lvl && badges ? r + 12 : 6);
        ctx.font = (home ? '700 13px ' : '600 12px ') + '"Segoe UI",system-ui,sans-serif';
        const pw = ctx.measureText(label).width + 16, ph = home ? 20 : 18;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(X - pw / 2, ly - ph / 2, pw, ph, ph / 2); else ctx.rect(X - pw / 2, ly - ph / 2, pw, ph);
        ctx.fillStyle = home ? 'rgba(46,34,10,.93)' : 'rgba(12,16,22,.8)'; ctx.fill();
        ctx.globalAlpha = home ? 1 : 0.7; ctx.strokeStyle = col; ctx.lineWidth = home ? 1.5 : 1; ctx.stroke(); ctx.globalAlpha = 1;
        ctx.fillStyle = col;
        ctx.fillText(label, X, ly + 0.5);
      }
      if (home && z >= 0.19) {                                // and a gold marker bobbing over your own city
        const my = Y - (home + 30) * z + Math.sin(now / 420) * 3;
        ctx.beginPath(); ctx.moveTo(X, my + 11); ctx.lineTo(X - 9, my - 4); ctx.lineTo(X, my - 9); ctx.lineTo(X + 9, my - 4); ctx.closePath();
        ctx.fillStyle = '#f3d488'; ctx.fill();
        ctx.strokeStyle = '#3a2a0a'; ctx.lineWidth = 1.5; ctx.stroke();
      }
    }
  },
};
