// The page's cache on the device (docs/DESIGN.md, Loading): a journey ridden before starts at once and rides offline
// where it can. The build's files are named by their content's hash, so a file once fetched never changes: kept and
// served from the cache first. The hosted world tiles and the elevation tiles are the same (their address names their
// version): cached as they're fetched, the oldest dropped past LIMIT. The page itself (index.html) goes to the network
// first, so a new build is seen at once, and comes from the cache only offline. Nothing leaves the device.
const FILES = 'window-seat-files-v1', TILES = 'window-seat-tiles-v1', PAGE = 'window-seat-page-v1', LIMIT = 4000;
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (![FILES, TILES, PAGE].includes(k)) await caches.delete(k);
  await self.clients.claim();
})()));
const tile = u => /elevation-tiles-prod\.s3\.amazonaws\.com\/terrarium\//.test(u.href) || /\/storage\/v1\/object\/public\/window-seat-tiles\//.test(u.href);
async function cacheFirst(req, name, trim) {
  const c = await caches.open(name), hit = await c.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok && (res.type === 'basic' || res.type === 'cors')) {
    await c.put(req, res.clone());
    if (trim) { const keys = await c.keys(); for (const k of keys.slice(0, Math.max(0, keys.length - LIMIT))) await c.delete(k); }
  }
  return res;
}
async function networkFirst(req) {
  const c = await caches.open(PAGE);
  try { const res = await fetch(req); if (res.ok) await c.put(req, res.clone()); return res; }
  catch (e) { const hit = await c.match(req); if (hit) return hit; throw e; }
}
self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (u.origin === location.origin) {
    if (/\/assets\//.test(u.pathname)) e.respondWith(cacheFirst(req, FILES, false));
    else if (req.mode === 'navigate') e.respondWith(networkFirst(req));
  } else if (tile(u)) e.respondWith(cacheFirst(req, TILES, true));
});
