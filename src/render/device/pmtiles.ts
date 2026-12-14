// A remote PMTiles v3 archive read on the device by range requests (https://github.com/protomaps/PMTiles/blob/main/spec/v3/spec.md),
// for the open archives the world reads tiles from near the train (src/render/device/overture.ts): the header and root
// directory once, each leaf directory once, then each tile by its own range. The same reading as the data tools'
// tools/line/pmtiles.mjs, in the browser: gzip through the platform's DecompressionStream, no library.

/** A tile's id: the tiles of every zoom before it, then its place along the Hilbert curve at its own. */
export function tileId(z: number, x: number, y: number): number {
  let acc = 0; for (let a = 0; a < z; a++) acc += 4 ** a;
  let d = 0; for (let s = 2 ** (z - 1); s >= 1; s /= 2) {
    const rx = (x & s) > 0 ? 1 : 0, ry = (y & s) > 0 ? 1 : 0; d += s * s * ((3 * rx) ^ ry);
    if (ry === 0) { if (rx === 1) { x = s - 1 - x; y = s - 1 - y; } const t = x; x = y; y = t; }
  }
  return acc + d;
}
interface Dir { ids: number[]; run: number[]; len: number[]; off: number[] }
function directory(b: Uint8Array): Dir {
  let p = 0;
  const next = (): number => { let v = 0, m = 1, c: number; do { c = b[p++]!; v += (c & 0x7f) * m; m *= 128; } while (c & 0x80); return v; };
  const n = next(), ids: number[] = [], run: number[] = [], len: number[] = [], off: number[] = [];
  let last = 0; for (let i = 0; i < n; i++) { last += next(); ids.push(last); }
  for (let i = 0; i < n; i++) run.push(next());
  for (let i = 0; i < n; i++) len.push(next());
  for (let i = 0; i < n; i++) { const v = next(); off.push(v === 0 && i > 0 ? off[i - 1]! + len[i - 1]! : v - 1); }
  return { ids, run, len, off };
}
export async function gunzip(b: Uint8Array): Promise<Uint8Array> {
  const s = new Blob([b as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}

/** An archive at `url`: tile(z, x, y) gives its bytes (as stored: gzipped if the archive's tiles are), null where it
 *  has none; it throws where the archive or the tile can't be read (the caller falls back). */
export class RemoteArchive {
  private head: Promise<{ dir: Dir; leafOff: number; dataOff: number; gz: boolean } | null> | null = null;
  private leaves = new Map<number, Promise<Dir>>();
  constructor(readonly url: string, private get: (url: string, from: number, to: number) => Promise<Uint8Array> = rangeGet) {}
  private header() {
    return this.head ??= this.get(this.url, 0, 16383).then(async b => {
      if (!b || b.length < 127 || String.fromCharCode(...b.subarray(0, 7)) !== 'PMTiles' || b[7] !== 3) return null;
      const v = new DataView(b.buffer, b.byteOffset, b.byteLength), u64 = (o: number) => Number(v.getBigUint64(o, true));
      const rootOff = u64(8), rootLen = u64(16), gz = b[97] === 2;
      const raw = b.subarray(rootOff, rootOff + rootLen);
      return { dir: directory(gz ? await gunzip(raw) : raw), leafOff: u64(40), dataOff: u64(56), gz };
    }).catch(() => { this.head = null; return null; });
  }
  /** Where a tile's bytes are, reading the header and the directories on the way (each once): null where the archive
   *  has none; throws where the archive can't be read. Asked ahead (`where` alone), the tile's own read later is one
   *  request, not three in a row. */
  async where(z: number, x: number, y: number): Promise<{ from: number; to: number } | null> {
    const h = await this.header(); if (!h) throw new Error(`${this.url}: no header`);
    const id = tileId(z, x, y); let d: Dir | null = h.dir;
    for (let depth = 0; depth < 4 && d; depth++) {
      let lo = 0, hi = d.ids.length - 1, at = -1;
      while (lo <= hi) { const m = (lo + hi) >> 1; if (d.ids[m]! <= id) { at = m; lo = m + 1; } else hi = m - 1; }
      if (at < 0) return null;
      if (d.run[at]! > 0) { if (id >= d.ids[at]! + d.run[at]!) return null; const o = h.dataOff + d.off[at]!; return { from: o, to: o + d.len[at]! - 1 }; }
      const lo2: number = h.leafOff + d.off[at]!, ln: number = d.len[at]!;
      let leaf = this.leaves.get(lo2);
      if (!leaf) { leaf = this.get(this.url, lo2, lo2 + ln - 1).then(async b => directory(h.gz ? await gunzip(b) : b)); leaf.catch(() => this.leaves.delete(lo2)); this.leaves.set(lo2, leaf); }
      d = await leaf;
    }
    return null;
  }
  async tile(z: number, x: number, y: number): Promise<Uint8Array | null> {
    const at = await this.where(z, x, y);
    return at ? this.get(this.url, at.from, at.to) : null;
  }
}
/** A byte range of `url` (inclusive); throws where it can't be had. */
async function rangeGet(url: string, from: number, to: number): Promise<Uint8Array> {
  const r = await fetch(url, { headers: { range: `bytes=${from}-${to}` } });
  if (r.status !== 206 && r.status !== 200) throw new Error(`${url}: ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
}
/** rangeGet, the ranges kept in the device's cache `name` (each range a stored response of its own, under its url and
 *  range), at most `max` of them (the oldest dropped first); the caches of other names starting `prefix` (an older
 *  release's) deleted once. Where there's no cache (a test, a private window) it's rangeGet. */
export function cachedRange(prefix: string, name: string, max = 3000): (url: string, from: number, to: number) => Promise<Uint8Array> {
  const store = typeof caches === 'undefined' ? Promise.resolve(null) : caches.keys().then(async ks => { for (const k of ks) if (k.startsWith(prefix) && k !== name) await caches.delete(k); return caches.open(name); }).catch(() => null);
  let puts = 0;
  return async (url, from, to) => {
    const c = await store, key = `${url}?range=${from}-${to}`;
    const hit = await c?.match(key).catch(() => undefined);
    if (hit) return new Uint8Array(await hit.arrayBuffer());
    const b = await rangeGet(url, from, to);
    if (c) {
      void c.put(key, new Response(b as BlobPart)).catch(() => undefined);
      if (++puts % 100 === 0) void c.keys().then(ks => { for (const k of ks.slice(0, Math.max(0, ks.length - max))) void c.delete(k); }).catch(() => undefined);
    }
    return b;
  };
}
