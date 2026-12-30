// Keeps a copy of the app on the phone, so it also opens when the PC is off.
const NAME = 'standby-4', FILES = ['/', '/style.css', '/app.js', '/music.js', '/soundcloud.js', '/lyrics.js', '/icon.png', '/manifest.json'];
self.addEventListener('install', e => e.waitUntil(caches.open(NAME).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n !== NAME).map(n => caches.delete(n)))).then(() => clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin || !FILES.includes(u.pathname)) return;
  e.respondWith(caches.open(NAME).then(async c => {
    const old = await c.match(u.pathname);
    const fresh = fetch(u.pathname, { cache: 'no-cache' }).then(r => { if (r.ok) c.put(u.pathname, r.clone()); return r; });
    if (old) { e.waitUntil(fresh.catch(() => {})); return old; }
    return fresh;
  }));
});
