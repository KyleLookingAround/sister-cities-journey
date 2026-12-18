// The page's cache on the device (docs/DESIGN.md, Loading): a journey ridden before starts at once and rides offline
// where it can. The build's files are named by their content's hash, so a file once fetched never changes: kept and
// served from the cache first, the oldest dropped past FILE_LIMIT (old builds' files). The hosted world tiles and the
// elevation tiles can be rebuilt under the same address, so they're served from the cache at once and checked with the
// network behind it (the newer copy kept for next time), the oldest dropped past LIMIT, and so are the trains' models
// (models/*.glb, named by the unit, not by their content). The page itself (index.html) goes to the network
// first, so a new build is seen at once, and comes from the cache only offline. Nothing leaves the device.
const FILES = 'window-seat-files-v1', TILES = 'window-seat-tiles-v1', PAGE = 'window-seat-page-v1', LIMIT = 4000, FILE_LIMIT = 800;
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (![FILES, TILES, PAGE].includes(k)) await caches.delete(k);
  await self.clients.claim();
})()));
const model = u => /\/models\/[\w-]+\.glb$/.test(u.pathname);
const tile = u => /elevation-tiles-prod\.s3\.amazonaws\.com\/terrarium\//.test(u.href) || /tiles\.mapterhorn\.com\/\d+\/\d+\/\d+\.webp$/.test(u.href) || /\/storage\/v1\/object\/public\/window-seat-tiles\//.test(u.href);
const keep = async (c, req, res, limit) => {
  if (!res.ok || (res.type !== 'basic' && res.type !== 'cors')) return;
  await c.put(req, res);
  const keys = await c.keys(); for (const k of keys.slice(0, Math.max(0, keys.length - limit))) await c.delete(k);
};
/** From the cache if there, else the network (kept). With `revalidate`, a hit is checked with the network behind it. */
async function cacheFirst(e, req, name, limit, revalidate) {
  const c = await caches.open(name), hit = await c.match(req);
  if (hit) {
    if (revalidate) e.waitUntil(fetch(req).then(res => keep(c, req, res, limit)).catch(() => {}));
    return hit;
  }
  const res = await fetch(req);
  await keep(c, req, res.clone(), limit);
  return res;
}
async function networkFirst(req) {
  const c = await caches.open(PAGE);
  try { const res = await fetch(req); if (res.ok) await c.put(req, res.clone()); return res; }
  catch (e) { const hit = await c.match(req); if (hit) return hit; throw e; }
}
// the page's list of what it fetched before this worker was there (a first visit's start): each kept that isn't yet
self.addEventListener('message', e => {
  const urls = Array.isArray(e.data?.keep) ? e.data.keep : null; if (!urls) return;
  e.waitUntil((async () => {
    const files = await caches.open(FILES), tiles = await caches.open(TILES);
    for (const href of urls) {
      let u; try { u = new URL(href); } catch { continue; }
      const c = u.origin === location.origin && /\/assets\//.test(u.pathname) ? files : tile(u) || (u.origin === location.origin && model(u)) ? tiles : null;
      if (!c || await c.match(href)) continue;
      try { await keep(c, new Request(href), await fetch(href), c === files ? FILE_LIMIT : LIMIT); } catch { /* next time */ }
    }
  })());
});
self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (u.origin === location.origin) {
    if (/\/assets\//.test(u.pathname)) e.respondWith(cacheFirst(e, req, FILES, FILE_LIMIT, false));
    else if (model(u)) e.respondWith(cacheFirst(e, req, TILES, LIMIT, true));
    else if (req.mode === 'navigate') e.respondWith(networkFirst(req));
  } else if (tile(u)) e.respondWith(cacheFirst(e, req, TILES, LIMIT, true));
});
