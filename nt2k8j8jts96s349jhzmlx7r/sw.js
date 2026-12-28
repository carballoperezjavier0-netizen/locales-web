// Guarda la app en el teléfono para que abra sin internet. Cambiar VERSION al publicar una versión nueva.
const VERSION = 'w9';
// w9 (28/12/2026): la visita de ventas dice cuántos toneles debe tener el cliente y avisa si llenos + vacíos no coincide.
// w8 (27/12/2026): explicación del cliente en su ficha y cajas de cerveza por semana en la visita de prospección.
// w7 (24/12/2026): ficha de desempeño del cliente al tocarlo en la liga (viene en el paquete).
// w6 (24/12/2026): liga de clientes del comercial (viene en el paquete) y, en la visita de ventas, lotes de los toneles llenos y precios de la competencia.
// w5 (21/12/2026): visitas «Cerrado» cuentan como visita; estado 2 solo con proceso Completado.
// w4 (18/12/2026): en localhost el mapa usa las teselas locales (OSM bloquea localhost).
// w2 (10/12/2026): el mapa que se ve con internet queda guardado para verlo sin conexión (no se descarga nada por adelantado).
// shortcut: la caché de teselas no tiene tope ni caducidad; si el teléfono se queda sin espacio, poner un tope.
const TESELAS = 'teselas';
const ARCHIVOS = ['./', 'index.html', 'estilo.css', 'logica.js', 'datos.js', 'app.js', 'manifest.webmanifest',
  'iconos/icono-180.png', 'iconos/icono-192.png', 'iconos/icono-512.png',
  'leaflet/leaflet.js', 'leaflet/leaflet.css', 'leaflet/images/layers-2x.png'];

// Sin skipWaiting automático: la app avisa «Hay una versión nueva · Actualizar» y manda 'saltar' al tocarlo.
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(ARCHIVOS.map(a => new Request(a, { cache: 'reload' })))));  // reload: sin la caché HTTP, que daba archivos viejos
});

self.addEventListener('message', e => { if (e.data === 'saltar') self.skipWaiting(); });

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION && k !== TESELAS).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Archivos de la app: primero la caché. Teselas de OSM: primero la caché «teselas»; si no está, la red y se guarda.
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (u.hostname === 'tile.openstreetmap.org') {
    e.respondWith(caches.open(TESELAS).then(c => c.match(e.request).then(r => r || fetch(e.request).then(res => {
      if (res.ok) c.put(e.request, res.clone());
      return res;
    }))));
    return;
  }
  if (u.origin !== location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request)));
});
