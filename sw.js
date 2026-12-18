// Mise en cache pour que l'app s'ouvre vite et marche sans réseau.
const CACHE = 'benfit-reps-v10';
const CORE = [
  './', 'index.html', 'css/style.css', 'manifest.webmanifest',
  'js/app.js', 'js/analysis.js', 'js/movements.js', 'js/render.js', 'js/store.js', 'js/tracker.js', 'js/plate.js', 'js/pdf.js', 'js/vbt.js', 'vendor/jspdf.umd.min.js',
  'vendor/mediapipe/pose.js', 'icons/icon-192.png',
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const isVendor = url.pathname.includes('/vendor/') || url.hostname.includes('fonts.');
  if (isVendor) {
    // moteur + polices : cache d'abord (gros fichiers qui ne changent pas)
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok || res.type === 'opaque') { const cp = res.clone(); caches.open(CACHE).then((c) => c.put(req, cp)); }
      return res;
    })));
  } else if (url.origin === location.origin) {
    // code de l'app : réseau d'abord pour avoir les mises à jour, cache si hors ligne
    e.respondWith(fetch(req).then((res) => {
      const cp = res.clone(); caches.open(CACHE).then((c) => c.put(req, cp)); return res;
    }).catch(() => caches.match(req)));
  }
});
