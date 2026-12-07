// OpenFreeMap's vector tiles for skeleton lines, one set shared (docs/decisions/ADR-2026-12-06-world-on-device.md, the
// gate): the world's squares (src/render/tier0/osm.ts) and the ground's water (src/render/tier0/dem.ts) read the same
// zoom-14 tiles, so each is fetched once. Fair use (OpenFreeMap's terms, docs/DATA.md): only the tiles the ride asks
// for, at most AT_ONCE requests at a time, each kept for the ride (KEEP, about 50 KB each) and by the browser's cache
// and the service worker's after it.

export const OFM_Z = 14;
const TILEJSON = 'https://tiles.openfreemap.org/planet';
const AT_ONCE = 4, KEEP = 160, WAIT = 15000, TRIES = 2;   // WAIT: ms a tile's request may take once sent

let template: Promise<string | null> | null = null;
const tileTemplate = (): Promise<string | null> => template ??= fetch(TILEJSON, { signal: AbortSignal.timeout(WAIT) }).then(r => (r.ok ? r.json() : null)).then((j: { tiles?: string[] } | null) => j?.tiles?.[0] ?? null).catch(() => null);

const tiles = new Map<string, Promise<Uint8Array | null>>();
const queue: (() => void)[] = []; let busy = 0;
/** What was fetched (for the checks): tiles, failures and bytes. */
export const ofmCounts = { tiles: 0, failed: 0, bytes: 0 };
function slot<T>(f: () => Promise<T>): Promise<T> {
  return new Promise<T>((res, rej) => {
    const run = () => { busy++; f().then(res, rej).finally(() => { busy--; queue.shift()?.(); }); };
    if (busy < AT_ONCE) run(); else queue.push(run);
  });
}
/** Requests waiting or in flight. */
export const ofmBusy = (): number => busy + queue.length;

/** A zoom-14 tile's bytes, fetched once for the ride (null where it can't be had: tried TRIES times). */
export function ofmTile(x: number, y: number): Promise<Uint8Array | null> {
  const key = `${x}/${y}`; let p = tiles.get(key);
  if (p) { tiles.delete(key); tiles.set(key, p); return p; }   // the most recently asked last
  p = tileTemplate().then(async t => {
    if (!t) return null;
    const url = t.replace('{z}', String(OFM_Z)).replace('{x}', String(x)).replace('{y}', String(y));
    for (let k = 0; k < TRIES; k++) {
      const b = await slot(() => fetch(url, { signal: AbortSignal.timeout(WAIT) }).then(r => (r.ok ? r.arrayBuffer() : null)).catch(() => null));
      if (b) { ofmCounts.tiles++; ofmCounts.bytes += b.byteLength; return new Uint8Array(b); }
    }
    ofmCounts.failed++; return null;
  });
  tiles.set(key, p);
  // keep the ride's tiles, the longest unasked dropped past KEEP
  if (tiles.size > KEEP) tiles.delete(tiles.keys().next().value!);
  return p;
}
