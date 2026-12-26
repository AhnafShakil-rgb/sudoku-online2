// Network first, so updates show immediately; the saved copy is used when offline.
const CACHE = 'sudoku-online-v1';
const FILES = ['./', 'index.html', 'css/style.css', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png',
  ...['app', 'backend', 'board', 'config', 'engine', 'ui'].map(n => `js/${n}.js`)];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return res;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
