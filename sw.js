// WebPulse service worker: offline dashboard + safe cache updates
const VERSION = 'webpulse-v3';   // must match OFFLINE_CACHE in app.js. Bump both when you change files; old caches are deleted on activate
const IMAGES = ['networking', 'ml-basics', 'web-performance', 'cyber-security'].flatMap(n => [`assets/images/${n}-hd.jpg`, `assets/images/${n}-sd.jpg`]);
const LESSONS = ['tcp-congestion', 'how-cdns-work', 'http-caching'].map(n => `assets/lessons/${n}.txt`);
const FILES = ['./', 'index.html', 'styles.css', 'app.js', ...IMAGES, ...LESSONS,
  'https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.min.js'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION)
    .then(c => Promise.all(FILES.map(f => c.add(f).catch(() => {}))))   // one failed file won't block install
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  // Monitoring and simulated requests (?wp=...) must always hit the real network.
  if (req.method !== 'GET' || url.searchParams.has('wp') || !url.protocol.startsWith('http')) return;
  e.respondWith(url.origin === location.origin ? networkFirst(req) : cacheFirst(req));
});

// App files: use the network when it answers within 3 s (so edits show up straight away),
// otherwise fall back to the cached copy. Only successful responses replace the cache.
async function networkFirst(req) {
  const cache = await caches.open(VERSION);
  try {
    const res = await Promise.race([fetch(req), new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 3000))]);
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch {
    return (await cache.match(req)) || (req.mode === 'navigate' ? await cache.match('index.html') : Response.error());
  }
}
// Libraries on a CDN rarely change: cache first.
async function cacheFirst(req) {
  const cache = await caches.open(VERSION);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone());
  return res;
}
