// Tacos ALV · guarda la app para que abra rápido y sin internet. Siempre intenta primero la versión más nueva.
// Al cambiar cualquier archivo, sube el número de VERSION.
const VERSION = 'tacos-alv-1';
const ARCHIVOS = ['./', './index.html', './config.js', './manifest.webmanifest', './vendor/qrcode.js',
  './img/logo.png', './img/icono-64.png', './img/icono-180.png', './img/icono-192.png', './img/icono-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(ARCHIVOS))); self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copia = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copia)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('./index.html'))));
});
