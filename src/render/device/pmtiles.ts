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
 *  has none; null too where the archive can't be read (the caller falls back). */
export class RemoteArchive {
  private head: Promise<{ dir: Dir; leafOff: number; dataOff: number; gz: boolean } | null> | null = null;
  private leaves = new Map<number, Promise<Dir | null>>();
  constructor(readonly url: string, private get: (url: string, from: number, to: number) => Promise<Uint8Array | null> = rangeGet) {}
  private header() {
    return this.head ??= this.get(this.url, 0, 16383).then(async b => {
      if (!b || b.length < 127 || String.fromCharCode(...b.subarray(0, 7)) !== 'PMTiles' || b[7] !== 3) return null;
      const v = new DataView(b.buffer, b.byteOffset, b.byteLength), u64 = (o: number) => Number(v.getBigUint64(o, true));
      const rootOff = u64(8), rootLen = u64(16), gz = b[97] === 2;
      const raw = b.subarray(rootOff, rootOff + rootLen);
      return { dir: directory(gz ? await gunzip(raw) : raw), leafOff: u64(40), dataOff: u64(56), gz };
    }).catch(() => null);
  }
  async tile(z: number, x: number, y: number): Promise<Uint8Array | null> {
    const h = await this.header(); if (!h) return null;
    const id = tileId(z, x, y); let d: Dir | null = h.dir;
    for (let depth = 0; depth < 4 && d; depth++) {
      let lo = 0, hi = d.ids.length - 1, at = -1;
      while (lo <= hi) { const m = (lo + hi) >> 1; if (d.ids[m]! <= id) { at = m; lo = m + 1; } else hi = m - 1; }
      if (at < 0) return null;
      if (d.run[at]! > 0) { if (id >= d.ids[at]! + d.run[at]!) return null; const o = h.dataOff + d.off[at]!; return this.get(this.url, o, o + d.len[at]! - 1); }
      const lo2: number = h.leafOff + d.off[at]!, ln: number = d.len[at]!;
      let leaf = this.leaves.get(lo2);
      if (!leaf) { leaf = this.get(this.url, lo2, lo2 + ln - 1).then(async b => (b ? directory(h.gz ? await gunzip(b) : b) : null)).catch(() => null); this.leaves.set(lo2, leaf); }
      d = await leaf;
    }
    return null;
  }
}
/** A byte range of `url` (inclusive), or null. */
async function rangeGet(url: string, from: number, to: number): Promise<Uint8Array | null> {
  const r = await fetch(url, { headers: { range: `bytes=${from}-${to}` } }).catch(() => null);
  return r && (r.status === 206 || r.status === 200) ? new Uint8Array(await r.arrayBuffer()) : null;
}
