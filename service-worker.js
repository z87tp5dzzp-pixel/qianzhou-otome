/* 淺晝 service worker — only touches caches whose name starts with "qz1-" */
const VER = '202612100840';
const CACHE = 'qz1-audio-' + VER;
const CORE = ['./', 'index.html', 'style.css?v=' + VER, 'js/engine.js?v=' + VER, 'js/ui.js?v=' + VER, 'data/story.json?v=' + VER, 'data/assets.json?v=' + VER, 'CREDITS.txt?v=' + VER, 'manifest.json', 'icons/icon-180.png', 'icons/icon-192.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()).catch(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('qz1-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (!u.pathname.includes(new URL(self.registration.scope).pathname)) return;
  if (e.request.headers.has('range')) return; // let audio range requests go to network
  const isPage = e.request.mode === 'navigate' || u.pathname.endsWith('/') || u.pathname.endsWith('.html');
  if (isPage) {
    e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(CACHE).then(x => x.put(e.request, c)); return r; }).catch(() => caches.match(e.request).then(r => r || caches.match('index.html'))));
    return;
  }
  e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request).then(r => { if (r.ok && r.status === 200) { const c = r.clone(); caches.open(CACHE).then(x => x.put(e.request, c)); } return r; })));
});
