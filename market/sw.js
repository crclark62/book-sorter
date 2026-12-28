// Keeps the app shell available; all data always comes live from the server.
const CACHE = 'chd-market-v11', SHELL = ['./', 'index.html', 'app.js', 'supabase.js', 'terms.html', 'icon-192.png', 'scan.js', 'zxing.min.js', 'qrcode.js', 'install.html', 'safety.html', 'cleaning.html', 'art.js', 'guide.js', 'zip3.js', 'shipping.js', 'shipping.html'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if(e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(CACHE).then(x => x.put(e.request, c)); return r; }).catch(() => caches.match(e.request)));
});
