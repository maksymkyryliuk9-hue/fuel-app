// Offline support: the app page and its files are stored when this worker installs, so the app opens
// without a connection after a single visit. API calls always go to the network.
// The build fills in the three values below (vite.config.js), so every build gets its own cache.
const BUILD = '__SW_BUILD__';
const INSTALL = '__SW_INSTALL__'; // scripts, styles and default fonts: stored at install
const LATER = '__SW_LATER__'; // everything else in the build: stored when first used

const CACHE = 'fuel-' + BUILD;
const STATIC = ['/manifest.webmanifest', '/icons/icon-192.png', '/icons/apple-touch-icon.png'];
const SLOW_MS = 2500;

const isHtml = (res) => (res.headers.get('content-type') || '').includes('text/html');

/** Store the app page, but only the real one that belongs to these files: never an error or a Wi-Fi sign-in page. */
async function storePage(cache) {
  const res = await fetch('/', { cache: 'reload' });
  const html = res.ok && !res.redirected && isHtml(res) ? await res.clone().text() : '';
  if (!INSTALL.some((f) => f.endsWith('.js') && html.includes(f))) throw new Error('not the app page');
  await cache.put('/', res);
}

/** Files that didn't change between builds move over from the old cache instead of being downloaded again. */
async function keepUnchanged(cache, old) {
  for (const key of old) {
    const from = await caches.open(key);
    for (const file of LATER) {
      const hit = await from.match(file);
      if (hit && !isHtml(hit)) await cache.put(file, hit);
    }
  }
}

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => Promise.all([storePage(c), c.addAll([...STATIC, ...INSTALL])]))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    (async () => {
      const old = (await caches.keys()).filter((k) => k !== CACHE);
      await keepUnchanged(await caches.open(CACHE), old);
      await Promise.all(old.map((k) => caches.delete(k)));
      await self.clients.claim();
      // Pages that were already open may be older than this build (src/lib/update.js).
      for (const client of await self.clients.matchAll()) client.postMessage({ build: BUILD });
    })()
  );
});

self.addEventListener('message', (e) => {
  if (e.data === 'build?') e.source?.postMessage({ build: BUILD });
});

/** Fresh page when the network is quick; the stored one when it is slow, down or failing. */
async function page(req) {
  const network = fetch(req);
  const stored = await caches.match('/');
  if (!stored) return network;
  let timer;
  const slow = new Promise((r) => (timer = setTimeout(r, SLOW_MS)));
  const res = await Promise.race([network.catch(() => null), slow]);
  clearTimeout(timer);
  return res && res.status < 500 ? res : stored;
}

async function file(e) {
  const hit = await caches.match(e.request, { ignoreVary: true });
  if (hit) return hit;
  const res = await fetch(e.request);
  // A page in place of a file means the file is gone.
  if (res.status === 200 && !isHtml(res)) {
    const copy = res.clone();
    e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy)));
  }
  return res;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  if (req.mode === 'navigate') {
    // Opening a file directly (the manifest, an icon) is not opening the app.
    if (!/\.\w+$/.test(url.pathname)) e.respondWith(page(req));
  } else {
    e.respondWith(file(e));
  }
});
