// Guarda la app en el teléfono para que abra sin internet. Cambiar VERSION al publicar una versión nueva.
const VERSION = 'w1';
const ARCHIVOS = ['./', 'index.html', 'estilo.css', 'logica.js', 'datos.js', 'app.js', 'manifest.webmanifest',
  'iconos/icono-180.png', 'iconos/icono-192.png', 'iconos/icono-512.png',
  'leaflet/leaflet.js', 'leaflet/leaflet.css', 'leaflet/images/layers-2x.png'];

// Sin skipWaiting automático: la app avisa «Hay una versión nueva · Actualizar» y manda 'saltar' al tocarlo.
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(ARCHIVOS)));
});

self.addEventListener('message', e => { if (e.data === 'saltar') self.skipWaiting(); });

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Archivos de la app: primero la caché. Teselas y lo demás: la red (el navegador ya guarda las teselas vistas).
self.addEventListener('fetch', e => {
  if (new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request)));
});
