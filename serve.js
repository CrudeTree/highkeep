// Tiny static server for local play: `node serve.js` then open http://localhost:5173
// For multiplayer on your own computer, also run:  python server/highkeep_server.py
// Sends no-cache headers so a reload always picks up edited files.
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 5173;
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
};

// Multiplayer: anything under /api/ is handed to the game service (python server/highkeep_server.py), if it is running.
const API_PORT = Number(process.env.API_PORT) || 8791;
function passToService(req, res) {
  const up = http.request({ host: '127.0.0.1', port: API_PORT, path: req.url, method: req.method, headers: req.headers }, r => {
    res.writeHead(r.statusCode, r.headers);
    r.pipe(res);
  });
  up.on('error', () => {
    res.writeHead(502, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: false, err: 'off', msg: 'The multiplayer service is not running.' }));
  });
  req.pipe(up);
}

const server = http.createServer((req, res) => {
  if (req.url.startsWith('/api/')) return passToService(req, res);
  let rel = decodeURIComponent(req.url.split('?')[0]);
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.normalize(path.join(ROOT, rel));
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end('Forbidden'); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    res.end(data);
  });
});

// If the port is taken, say why instead of crashing: it is usually this same game already running.
server.on('error', err => {
  if (err.code !== 'EADDRINUSE') throw err;
  const other = `Port ${PORT} is being used by another program. Pick a different one:  $env:PORT=${PORT + 1}; node serve.js`;
  http.get({ host: '127.0.0.1', port: PORT, path: '/', timeout: 1500 }, r => {
    let body = '';
    r.on('data', d => { body += d; });
    r.on('end', () => console.log(body.includes(`<title>Highkeep</title>`)
      ? `Highkeep is already running at http://localhost:${PORT} - just open that address in your browser.`
      : other));
  }).on('error', () => console.log(other));
});
server.listen(PORT, '127.0.0.1', () => console.log(`Highkeep running at http://localhost:${PORT}`));
