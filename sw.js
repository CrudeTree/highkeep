'use strict';
/* Highkeep's service worker. It is what lets a phone install the game as an app, and it lets the game open
   without a connection once it has been played. It always asks the network first, so a new version of the
   game arrives at once; the copies it keeps are only used when there is no connection.
   Multiplayer never passes through it. */
const CACHE = 'highkeep-1';
const CORE = ['./', 'index.html', 'css/style.css', 'js/sprites.js', 'js/data.js', 'js/world.js', 'js/engine.js', 'js/diplomacy.js',
  'js/net.js', 'js/map.js', 'js/city.js', 'js/ui.js', 'manifest.json', 'assets/highkeep.ico', 'assets/icon-192.png', 'assets/icon-512.png'];

self.addEventListener('install', e => {
  // Best effort: a file that cannot be fetched now is simply fetched later.
  e.waitUntil(caches.open(CACHE)
    .then(c => Promise.all(CORE.map(u => c.add(new Request(u, { cache: 'reload' })).catch(() => null))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('highkeep-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || url.pathname.includes('/api/')) return;
  e.respondWith(fetch(req)
    .then(res => {
      if (res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)).catch(() => null); }
      return res;
    })
    .catch(() => caches.match(req, { ignoreSearch: true })
      .then(hit => hit || (req.mode === 'navigate' ? caches.match('./') : null))
      .then(hit => hit || Response.error())));
});
