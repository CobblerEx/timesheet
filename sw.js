// ── Timesheet PWA — Service Worker ──────────────────────────────────────────
// Bump the cache name any time you deploy updated files so old caches are
// cleared automatically on the next visit.
const CACHE = 'timesheet-v106';

// App shell + all CDN assets needed to run fully offline
const FILES = [
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  // PDF generation
  'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.3/jspdf.plugin.autotable.min.js',
  // Spreadsheet export
  'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js',
  // Zip export
  'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js',
  // Icons
  'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.2/css/all.min.css',
];

// Cached too, but an install never fails because of them: 3D for the Pipe layout.
const OPTIONAL_FILES = [
  'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js',
];

// ── Install: pre-cache everything ───────────────────────────────────────────
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      // cache: 'reload' skips the browser's HTTP cache (GitHub Pages lets it keep
      // files ~10 min), so a new version never stores a stale copy of a file.
      .then(cache => cache.addAll(FILES.map(url => new Request(url, { cache: 'reload' })))
        .then(() => Promise.all(OPTIONAL_FILES.map(url =>
          cache.add(new Request(url, { cache: 'reload' })).catch(() => {})))))
      .then(() => self.skipWaiting())
  );
});

// ── Activate: delete any old caches ─────────────────────────────────────────
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys =>
        Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

// ── Fetch: cache-first for app files, network-first for everything else ──────
self.addEventListener('fetch', event => {
  const { request } = event;

  // Leave POSTs (AI Parse / AI Write calls) and other non-GET requests to the
  // browser: they cannot be cached, and an offline fallback to index.html
  // would look like an empty AI reply.
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Private and always changing (the automatic backup): never keep a copy.
  if (url.hostname === 'api.github.com' || request.cache === 'no-store') return;

  // Serve root or bare path from cached index.html
  if (url.pathname === '/' || url.pathname === '') {
    event.respondWith(caches.match('./index.html'));
    return;
  }

  // Cache-first strategy: perfect for a static offline app
  event.respondWith(
    caches.match(request).then(cached => {
      if (cached) return cached;

      // Not in cache — try the network then cache the result
      return fetch(request)
        .then(response => {
          // Only cache valid responses
          if (response && response.status === 200 && response.type !== 'opaque') {
            const clone = response.clone();
            caches.open(CACHE).then(cache => cache.put(request, clone));
          }
          return response;
        })
        .catch(() => {
          // Offline and not cached: opening the app gets the app shell; other
          // files (scripts, images) fail normally instead of getting HTML.
          if (request.mode === 'navigate') return caches.match('./index.html');
          return Response.error();
        });
    })
  );
});

// ── Message handler: force update on user confirmation ──────────────────────
self.addEventListener('message', event => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});
