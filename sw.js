const CACHE_NAME = 'doe-roster-v33';
const ASSETS = [
  './',
  './index.html',
  './styles.css?v=33',
  './parser.js?v=33',
  './app.js?v=33',
  './watch.html',
  './watch.css?v=33',
  './watch.js?v=33',
  './vendor/xlsx.full.min.js',
  './manifest.json'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.hostname === 'api.github.com' || url.hostname.includes('googleapis.com')) return;

  // Network-first để luôn nhận bản mới đồng bộ giữa HTML/JS/CSS; mất mạng mới dùng cache
  event.respondWith(
    fetch(event.request)
      .then((res) => {
        if (res && res.status === 200 && url.origin === self.location.origin) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return res;
      })
      .catch(() => caches.match(event.request))
  );
});
