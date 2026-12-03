// Draws the Highkeep app icon (a rook on a brass tile) and writes assets/highkeep.ico, plus the pictures a phone
// uses for the installed app (assets/icon-192.png, icon-512.png, icon-maskable-512.png, apple-touch-icon.png).
// No dependencies:  node tools/make-icon.js [preview.png]
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const OUT = path.join(__dirname, '..', 'assets', 'highkeep.ico');
const SIZES = [256, 128, 64, 48, 32, 24, 16];
const SS = 6; // supersamples per axis

// ---------- shapes (the design space is 256 x 256) ----------
const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);
const inRect = (x, y, rx, ry, w, h) => x >= rx && x < rx + w && y >= ry && y < ry + h;
function inRR(x, y, rx, ry, w, h, r) {
  if (!inRect(x, y, rx, ry, w, h)) return false;
  const cx = x < rx + r ? rx + r : x > rx + w - r ? rx + w - r : x;
  const cy = y < ry + r ? ry + r : y > ry + h - r ? ry + h - r : y;
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}
function inPoly(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function inRook(x, y) {
  // arched doorway cut out of the shaft
  if (inRect(x, y, 117, 146, 22, 22) || (x - 128) ** 2 + (y - 146) ** 2 <= 121) return false;
  return inRect(x, y, 70, 48, 30, 36) || inRect(x, y, 113, 48, 30, 36) || inRect(x, y, 156, 48, 30, 36)
    || inRect(x, y, 70, 78, 116, 22)
    || inPoly(x, y, [[80, 100], [176, 100], [164, 120], [92, 120]])
    || inRect(x, y, 92, 120, 72, 48)
    || inPoly(x, y, [[92, 168], [164, 168], [182, 190], [74, 190]])
    || inRR(x, y, 60, 190, 136, 24, 7);
}

// ---------- colour ----------
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const C_HI = hex('#f7e09e'), C_LO = hex('#bd8a2c'), C_EDGE = hex('#7a591c');
const C_INK = hex('#241b06'), C_INK_TOP = hex('#35280b');
const WHITE = [255, 255, 255], BLACK = [0, 0, 0];

// Colour of one sample point, or null where the icon is transparent. k scales the rook.
// full: brass to every edge, for icons the phone itself cuts to shape.
function sample(x, y, k, full) {
  if (!full && !inRR(x, y, 10, 10, 236, 236, 54)) return null;
  const rx = 128 + (x - 128) / k, ry = 131 + (y - 131) / k;
  if (inRook(rx, ry)) return mix(C_INK_TOP, C_INK, clamp01((ry - 48) / 166));
  if (!full && !inRR(x, y, 17, 17, 222, 222, 47)) return C_EDGE;
  const t = clamp01((0.3 * x + 0.7 * y - 20) / 216);
  let c = mix(C_HI, C_LO, t);
  c = mix(c, WHITE, 0.38 * Math.exp(-((x - 78) ** 2 + (y - 56) ** 2) / (2 * 62 * 62)));
  if (!full && !inRR(x, y, 21, 21, 214, 214, 43)) c = mix(c, WHITE, 0.32 * (1 - t));   // bevel
  let shade = 0;                                                               // drop shadow
  for (const d of [3, 6, 9]) if (inRook(rx, ry - d / k)) shade += 0.085;
  return shade ? mix(c, BLACK, shade) : c;
}

function render(N, o) {
  o = o || {};
  const px = Buffer.alloc(N * N * 4);          // RGBA, straight alpha
  const k = o.k || (N <= 24 ? 1.12 : 1);       // a slightly bolder rook at tiny sizes
  const ss = o.ss || SS, step = 256 / N;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    let r = 0, g = 0, b = 0, hits = 0;
    for (let sj = 0; sj < ss; sj++) for (let si = 0; si < ss; si++) {
      const c = sample((i + (si + 0.5) / ss) * step, (j + (sj + 0.5) / ss) * step, k, o.full);
      if (c) { r += c[0]; g += c[1]; b += c[2]; hits++; }
    }
    const q = (j * N + i) * 4;
    if (hits) { px[q] = Math.round(r / hits); px[q + 1] = Math.round(g / hits); px[q + 2] = Math.round(b / hits); }
    px[q + 3] = Math.round(hits * 255 / (ss * ss));
  }
  return px;
}

// ---------- PNG ----------
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let i = 0; i < 8; i++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(buf) { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function png(w, h, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// ---------- ICO ----------
function dib(N, rgba) {                        // 32-bit bottom-up BGRA plus the 1-bit AND mask
  const maskRow = Math.ceil(N / 32) * 4;
  const head = Buffer.alloc(40);
  head.writeUInt32LE(40, 0); head.writeInt32LE(N, 4); head.writeInt32LE(N * 2, 8);
  head.writeUInt16LE(1, 12); head.writeUInt16LE(32, 14); head.writeUInt32LE(N * N * 4 + maskRow * N, 20);
  const xor = Buffer.alloc(N * N * 4), and = Buffer.alloc(maskRow * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const s = (y * N + x) * 4, row = N - 1 - y, d = (row * N + x) * 4;
    xor[d] = rgba[s + 2]; xor[d + 1] = rgba[s + 1]; xor[d + 2] = rgba[s]; xor[d + 3] = rgba[s + 3];
    if (rgba[s + 3] === 0) and[row * maskRow + (x >> 3)] |= 0x80 >> (x & 7);
  }
  return Buffer.concat([head, xor, and]);
}
function ico(images) {
  const head = Buffer.alloc(6); head.writeUInt16LE(1, 2); head.writeUInt16LE(images.length, 4);
  let offset = 6 + 16 * images.length;
  const entries = images.map(im => {
    const e = Buffer.alloc(16);
    e[0] = im.size & 255; e[1] = im.size & 255;          // 256 is stored as 0
    e.writeUInt16LE(1, 4); e.writeUInt16LE(32, 6);
    e.writeUInt32LE(im.data.length, 8); e.writeUInt32LE(offset, 12);
    offset += im.data.length;
    return e;
  });
  return Buffer.concat([head, ...entries, ...images.map(im => im.data)]);
}

// ---------- contact sheet, for checking the result by eye ----------
function sheet(rendered) {
  const gap = 16, W = rendered.reduce((s, r) => s + r.size + gap, gap), rowH = 256 + gap * 2, H = rowH * 2;
  const out = Buffer.alloc(W * H * 4);
  const bgs = [[24, 28, 38], [232, 232, 236]];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const o = (y * W + x) * 4, bg = bgs[y < rowH ? 0 : 1];
    out[o] = bg[0]; out[o + 1] = bg[1]; out[o + 2] = bg[2]; out[o + 3] = 255;
  }
  for (let row = 0; row < 2; row++) {
    let x0 = gap;
    for (const r of rendered) {
      const y0 = row * rowH + gap + (256 - r.size);
      for (let y = 0; y < r.size; y++) for (let x = 0; x < r.size; x++) {
        const s = (y * r.size + x) * 4, d = ((y0 + y) * W + x0 + x) * 4, a = r.rgba[s + 3] / 255;
        for (let c = 0; c < 3; c++) out[d + c] = Math.round(r.rgba[s + c] * a + out[d + c] * (1 - a));
      }
      x0 += r.size + gap;
    }
  }
  return png(W, H, out);
}

const rendered = SIZES.map(size => ({ size, rgba: render(size) }));
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, ico(rendered.map(r => ({
  size: r.size, data: r.size === 256 ? png(256, 256, r.rgba) : dib(r.size, r.rgba),
}))));
console.log(`Wrote ${OUT} (${fs.statSync(OUT).size} bytes, sizes ${SIZES.join(', ')})`);
// The installed app. A maskable icon keeps the rook inside the middle four-fifths, where every phone's mask leaves it whole.
for (const [name, N, o] of [['icon-192.png', 192, { ss: 4 }], ['icon-512.png', 512, { ss: 4 }], ['icon-maskable-512.png', 512, { full: true, k: 0.74, ss: 4 }], ['apple-touch-icon.png', 180, { full: true, k: 0.84, ss: 4 }]]) {
  const file = path.join(path.dirname(OUT), name);
  fs.writeFileSync(file, png(N, N, render(N, o)));
  console.log(`Wrote ${file} (${fs.statSync(file).size} bytes)`);
}
if (process.argv[2]) { fs.writeFileSync(process.argv[2], sheet(rendered)); console.log(`Preview: ${process.argv[2]}`); }
