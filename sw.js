// Service worker: makes the site installable, and will receive push alerts.
// when the files below change, bump the cache name here and the ?v= numbers in index.html and app.js
const CACHE = 'fa-auction-v41';
const SHELL = ['./', 'index.html', 'styles.css?v=41', 'app.js?v=41', 'office.js?v=41', 'sleeper.js?v=33', 'rookies.js?v=26', 'config.js?v=23', 'icons.js?v=28', 'trophies.js?v=36', 'manifest.json', 'icons/icon-192.png?v=37'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});

// Network first (always fresh bids/code), fall back to cache when offline.
// Only the site's own files are handled; database calls go straight to the network.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return res; })
      .catch(() => caches.match(e.request))
  );
});

// Phone notifications (sent by the send-push Edge Function)
self.addEventListener('push', (e) => {
  let data = {};
  try { data = e.data ? e.data.json() : {}; } catch { data = { title: e.data?.text() }; }
  e.waitUntil(self.registration.showNotification(data.title || 'Free agency update', {
    body: data.body || '',
    icon: 'icons/icon-192.png?v=37',
    badge: 'icons/icon-192.png?v=37',
    tag: data.tag,
    renotify: !!data.tag,
    data: { url: data.url || './' },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const target = new URL(e.notification.data?.url || './', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) { if ('focus' in c) { c.navigate(target); return c.focus(); } }
    return self.clients.openWindow(target);
  }));
});
