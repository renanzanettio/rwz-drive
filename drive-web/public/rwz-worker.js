const SHELL = 'rwz-offline-shell-v2';
const assets = ['/offline.html', '/rwz-offline.js', '/rwz-offline.css'];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(SHELL).then(cache => cache.addAll(assets)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('rwz-offline-shell-') && key !== SHELL).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || event.request.method !== 'GET') return;
  if (assets.includes(url.pathname)) {
    event.respondWith(caches.open(SHELL).then(async cache => await cache.match(url.pathname) || fetch(event.request)));
  } else if (event.request.mode === 'navigate' && (url.pathname === '/' || /^\/drive(?:\/|$)/.test(url.pathname))) {
    const offline = () => caches.open(SHELL).then(cache => cache.match('/offline.html'));
    event.respondWith(fetch(event.request).then(r => [502,503,504].includes(r.status) ? offline() : r).catch(offline));
  }
});
