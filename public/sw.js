// Daybook service worker (SPEC D-1): caches the app shell only, never data.
//
// - Page loads: network first, so new versions and an expired Cloudflare
//   Access session (a redirect to the login page) behave normally; the cached
//   shell is the fallback when offline.
// - /assets/* (hashed, immutable), fonts and icons: cache first.
// - /api/* and everything else: not touched (straight to the network).
// Bump VERSION to drop old caches.

const VERSION = 'v1';
const SHELL = `daybook-shell-${VERSION}`;
const ASSETS = `daybook-assets-${VERSION}`;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL)
      .then((cache) => cache.add(new Request('/', { credentials: 'same-origin' })))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== SHELL && k !== ASSETS).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          // Only keep real pages; never cache a redirect to the Access login.
          if (res.ok && res.type === 'basic' && !res.redirected) {
            const copy = res.clone();
            void caches.open(SHELL).then((c) => c.put('/', copy));
          }
          return res;
        })
        .catch(() => caches.match('/').then((r) => r ?? Response.error())),
    );
    return;
  }

  if (/^\/(assets|icons)\//.test(url.pathname)) {
    event.respondWith(
      caches.open(ASSETS).then((cache) =>
        cache.match(req).then(
          (hit) =>
            hit ??
            fetch(req).then((res) => {
              if (res.ok && res.type === 'basic') void cache.put(req, res.clone());
              return res;
            }),
        ),
      ),
    );
  }
});
