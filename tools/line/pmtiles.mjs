// PMTiles for the data tools (the pmtiles CLI, a data tool like osmium: the owner's approval, tools/ only): read a cut
// archive (PMTiles v3, https://github.com/protomaps/PMTiles/blob/main/spec/v3/spec.md) and cut a box out of a remote
// one by range requests. One module for Mapterhorn's terrain (tools/line/mapterhorn.mjs) and the detail pack's
// buildings (tools/line/detail-pack.mjs).
//
//    tileId(z, x, y)                         a tile's id in an archive
//    openArchive(file)                       { tile(z, x, y) } -> its bytes, or null
//    await pmtilesCli()                      the CLI's path: on the path, else data/raw/bin/pmtiles, fetched once
//    await extract(url, out, bbox, minz, maxz)  cut [west, south, east, north] at those zooms into out (a few tries)
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');

/** A tile's id: the tiles of every zoom before it, then its place along the Hilbert curve at its own. */
export function tileId(z, x, y) {
  let acc = 0; for (let a = 0; a < z; a++) acc += 4 ** a;
  let d = 0; for (let s = 2 ** (z - 1); s >= 1; s /= 2) {
    const rx = (x & s) > 0 ? 1 : 0, ry = (y & s) > 0 ? 1 : 0; d += s * s * ((3 * rx) ^ ry);
    if (ry === 0) { if (rx === 1) { x = s - 1 - x; y = s - 1 - y; } [x, y] = [y, x]; }
  }
  return acc + d;
}
function varints(b) { let p = 0; return () => { let v = 0, m = 1, c; do { c = b[p++]; v += (c & 0x7f) * m; m *= 128; } while (c & 0x80); return v; }; }
function directory(b) {
  const next = varints(b), n = next(), ids = new Array(n), run = new Array(n), len = new Array(n), off = new Array(n);
  let last = 0; for (let i = 0; i < n; i++) { last += next(); ids[i] = last; }
  for (let i = 0; i < n; i++) run[i] = next();
  for (let i = 0; i < n; i++) len[i] = next();
  for (let i = 0; i < n; i++) { const v = next(); off[i] = v === 0 && i > 0 ? off[i - 1] + len[i - 1] : v - 1; }
  return { ids, run, len, off };
}
/** A cut archive on disk: tile(z, x, y) gives its bytes, or null. */
export function openArchive(file) {
  const f = readFileSync(file), u64 = o => Number(f.readBigUInt64LE(o));
  if (f.toString('latin1', 0, 7) !== 'PMTiles' || f[7] !== 3) throw new Error(`${file}: not a PMTiles v3 archive`);
  const rootOff = u64(8), rootLen = u64(16), leafOff = u64(40), dataOff = u64(56), gz = f[97] === 2;
  const dir = (o, l) => directory(gz ? gunzipSync(f.subarray(o, o + l)) : f.subarray(o, o + l));
  const find = id => {
    let d = dir(rootOff, rootLen);
    for (let depth = 0; depth < 4; depth++) {
      let lo = 0, hi = d.ids.length - 1, at = -1;
      while (lo <= hi) { const m = (lo + hi) >> 1; if (d.ids[m] <= id) { at = m; lo = m + 1; } else hi = m - 1; }
      if (at < 0) return null;
      if (d.run[at] > 0) return id < d.ids[at] + d.run[at] ? f.subarray(dataOff + d.off[at], dataOff + d.off[at] + d.len[at]) : null;
      d = dir(leafOff + d.off[at], d.len[at]);
    }
    return null;
  };
  return { tile: (z, x, y) => find(tileId(z, x, y)) };
}

/** The pmtiles CLI: on the path, else data/raw/bin/pmtiles, fetched once from its release (go-pmtiles, Linux x86-64). */
const PMTILES = 'https://github.com/protomaps/go-pmtiles/releases/download/v1.28.0/go-pmtiles_1.28.0_Linux_x86_64.tar.gz';
export async function pmtilesCli() {
  try { execFileSync('pmtiles', ['version'], { stdio: 'ignore' }); return 'pmtiles'; } catch { /* not on the path */ }
  const bin = join(root, 'data/raw/bin/pmtiles'); if (existsSync(bin)) return bin;
  const r = await fetch(PMTILES); if (!r.ok) throw new Error(`the pmtiles CLI: ${r.status} from ${PMTILES}`);
  mkdirSync(dirname(bin), { recursive: true }); const tgz = `${bin}.tar.gz`; writeFileSync(tgz, Buffer.from(await r.arrayBuffer()));
  execFileSync('tar', ['-xzf', tgz, '-C', dirname(bin), 'pmtiles']); rmSync(tgz, { force: true }); return bin;
}

/** Cut a box out of a remote archive at those zooms into a local one (a range request now and then fails on the way). */
export async function extract(url, out, bbox, minz, maxz) {
  for (let tries = 0; ; tries++) {
    try { execFileSync(await pmtilesCli(), ['extract', url, out, `--bbox=${bbox.map(v => v.toFixed(7)).join(',')}`, `--minzoom=${minz}`, `--maxzoom=${maxz}`], { stdio: ['ignore', 'ignore', 'inherit'] }); return out; }
    catch (err) { if (tries >= 3) throw err; await new Promise(r => setTimeout(r, 5000 * (tries + 1))); }
  }
}
