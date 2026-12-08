// Stage D of docs/decisions/ADR-2026-12-06-world-on-device.md: a line's hosted fine terrain removed where the device makes
// it (the line's tiles.json says `"fineSource": "device"`, src/render/device/fine.ts), only once the owner has said so
// for that line. A fine tile is the device's when every zoom-13 tile of the heights' source under its corners is there
// (Mapterhorn answers nothing above zoom 12 where it has only GLO-30, and the page then reads the tile's hosted copy, so
// those stay); the rest are removed from the bucket (window-seat-tiles, only that line's terrain/fine/ there), and the
// manifest records which stay hosted (`fineHosted`), its sizes, and a note.
//    node tools/line/retire-fine.mjs --line <id>            what would go, and its bytes (asks the source, deletes nothing)
//    node tools/line/retire-fine.mjs --line <id> --delete   and remove them
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUCKET, STORAGE, serviceKey } from './storage.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2), opt = n => { const i = args.indexOf(n); return i < 0 ? null : args[i + 1]; };
const line = opt('--line'), del = args.includes('--delete');
if (!line) { console.error('usage: node tools/line/retire-fine.mjs --line <id> [--delete]'); process.exit(1); }
const read = f => JSON.parse(readFileSync(join(root, f), 'utf8'));
const manFile = `src/data/regions/${line}/tiles.json`, man = read(manFile);
if (man.fineSource !== 'device') { console.error(`${line}: its tiles.json doesn't say fineSource: "device"`); process.exit(1); }
const heights = read('src/data/terrain/heights.json'), src = heights.sources[heights.use], Z = 13;
const base = read(`src/data/regions/${line}/terrain/base.json`), net = read('src/data/network/network.json');
const region = Object.values(net.regions).find(r => r.tiles === line) ?? Object.values(net.regions).find(r => (r.more ?? []).includes(line));
const O = region.origin, kLat = 111320, kLon = 111320 * Math.cos(O.lat * Math.PI / 180);
const toLatLon = (x, z) => [O.lat - z / kLat, O.lon + x / kLon];
const tx = lon => (lon + 180) / 360 * 2 ** Z, ty = lat => { const r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** Z; };
const S = base.fineCell * base.tile;

// the zoom-13 tiles each fine tile needs (its corners' and edges' every 64 m, as the reader samples every cell)
const needs = new Map(), web = new Set();
for (const key of man.fine) {
  const [i, j] = key.split('_').map(Number), ids = new Set();
  for (let a = 0; a <= 4; a++) for (let b = 0; b <= 4; b++) { const [lat, lon] = toLatLon(i * S + a * S / 4, j * S + b * S / 4); ids.add(`${Math.floor(tx(lon))}/${Math.floor(ty(lat))}`); }
  needs.set(key, [...ids]); for (const id of ids) web.add(id);
}
// which of them the source has (a HEAD each, one at a time: a few hundred for a long line)
const has = new Map();
for (const id of web) {
  const [x, y] = id.split('/'), url = src.url.replace('{z}', Z).replace('{x}', x).replace('{y}', y);
  let r = null; for (let k = 0; k < 4 && !(r?.ok || r?.status === 404); k++) { r = await fetch(url, { method: 'HEAD' }).catch(() => null); if (!r?.ok && r?.status !== 404) await new Promise(res => setTimeout(res, 2000)); }
  if (!r || (!r.ok && r.status !== 404)) throw new Error(`${url}: ${r?.status}`);
  has.set(id, r.ok);
}
const gone = man.fine.filter(k => needs.get(k).every(id => has.get(id))), stay = man.fine.filter(k => !gone.includes(k));
// their hosted sizes (the bucket's listing of the line's terrain/fine/, a thousand at a time)
const sizes = new Map(), sk = serviceKey();
for (let off = 0; ; off += 1000) {
  const r = await fetch(`${STORAGE}/object/list/${BUCKET}`, { method: 'POST', headers: { Authorization: `Bearer ${sk}`, apikey: sk, 'content-type': 'application/json' }, body: JSON.stringify({ prefix: `${line}/terrain/fine/`, limit: 1000, offset: off }) });
  if (!r.ok) throw new Error(`list: ${r.status}`);
  const got = await r.json(); for (const o of got) sizes.set(o.name.replace(/\.txt$/, ''), o.metadata?.size ?? 0);
  if (got.length < 1000) break;
}
const gonePresent = gone.filter(k => sizes.has(k)), bytes = gonePresent.reduce((a, k) => a + sizes.get(k), 0);
console.log(`(${sizes.size} fine tiles in the bucket now, ${gonePresent.length} of those to go)`);
console.log(`${line}: ${web.size} zoom-${Z} tiles under it, ${[...has.values()].filter(Boolean).length} there; ${gone.length} of ${man.fine.length} fine tiles made on the device (${(bytes / 1048576).toFixed(1)} MB hosted), ${stay.length} stay hosted`);
if (!del) process.exit(0);

const k = sk, prefixes = gonePresent.map(g => `${line}/terrain/fine/${g}.txt`);
for (let q = 0; q < prefixes.length; q += 500) {
  for (let tries = 0; ; tries++) {
    const r = await fetch(`${STORAGE}/object/${BUCKET}`, { method: 'DELETE', headers: { Authorization: `Bearer ${k}`, apikey: k, 'content-type': 'application/json' }, body: JSON.stringify({ prefixes: prefixes.slice(q, q + 500) }) }).catch(() => null);
    if (r?.ok) break;
    if (tries >= 3) throw new Error(`delete: ${r?.status} ${(await r?.text())?.slice(0, 120)}`);
    await new Promise(res => setTimeout(res, 2000 * (tries + 1)));
  }
  process.stdout.write(` ${Math.min(q + 500, prefixes.length)}/${prefixes.length}`);
}
man.fineHosted = stay;
if (man.fineBytes != null) { man.fineBytes -= bytes; man.bytes -= bytes; }
man.note = `${man.note ?? ''}`.replace(/ Fine terrain made on the device.*$/, '') + ` Fine terrain made on the device (stage D, the owner's word, 7 December 2026): ${gone.length} fine tiles removed from the bucket (${(bytes / 1048576).toFixed(1)} MB), ${stay.length} kept hosted where the heights' source has nothing finer than zoom 12 (fineHosted).`;
writeFileSync(join(root, manFile), JSON.stringify(man) + '\n');
console.log(`\n${line}: removed ${gone.length} fine tiles (${(bytes / 1048576).toFixed(1)} MB) from ${BUCKET}/${line}/terrain/fine/`);
