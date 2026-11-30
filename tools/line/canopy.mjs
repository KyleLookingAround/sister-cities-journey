#!/usr/bin/env node
// Trees for a line's world squares from the global canopy height map (tools/line/chm.mjs: Meta and WRI's 1 m map, CC BY
// 4.0), without fetching OpenStreetMap again: each square built by rule (no LIDAR: its trees were OSM's woods filled on a
// grid and guesses along hedges) has its tree line made again from the canopy's real crowns, clear of its buildings and
// streets. Squares with the Environment Agency's LIDAR or a state's surface model (Baden-Württemberg's nDOM) keep theirs:
// a surface model less the terrain is sharper than the map. Where the map has no tile (open sea) a square keeps OSM's.
// tools/osm-to-world.mjs does the same for squares it builds from now on.
//    node tools/line/canopy.mjs --line <id> [--line ...] [--upload]   a hosted set: its squares fetched from where they're
//                                                                    hosted into data/tiles/<line>/world/ (or read from
//                                                                    there), made again, and with --upload put in Supabase
//                                                                    Storage under <line>/world-canopy/ and the manifest
//                                                                    pointed there (the old world/ left as it was)
//    node tools/line/canopy.mjs --all [--upload]                     every line in data/lines/ and the bundled sets
//    node tools/line/canopy.mjs --bundled                            the bundled sets (src/data/world, src/data/regions/*/world)
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import { register } from 'tsx/esm/api';
import { canopyGrid, canopyTrees, blockedCells, treeLine, MARGIN, CHM_SRC, CHM_CREDIT } from './chm.mjs';

register();
const { decodeWorld, corners } = await import('../../src/render/world/tiles.ts');
const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2), opts = n => args.flatMap((a, i) => a === n ? [args[i + 1]] : []);
const SQ = 1000, POOL = 4, DIR = 'world-canopy';
const net = JSON.parse(readFileSync(join(root, 'src/data/network/network.json'), 'utf8'));
const today = new Date().toISOString().slice(0, 10);
/** A hosted square, asked again after a wait when the host says too many at once (429) or doesn't answer. */
async function politeFetch(url) {
  for (let tries = 1; ; tries++) {
    const r = await fetch(url).catch(() => null);
    if ((r && r.status !== 429 && r.status < 500) || tries >= 6) return r ?? { ok: false, status: 0 };
    await new Promise(res => setTimeout(res, 3000 * tries));
  }
}

/** A frame's map from metres to WGS84 (tools/osm-to-world.mjs's: flat about the origin). */
const frame = O => { const kLat = 111320, kLon = 111320 * Math.cos(O.lat * Math.PI / 180); return (x, z) => [O.lat - z / kLat, O.lon + x / kLon]; };

/** One square's text with its trees from the canopy, or null to leave it as it is. */
async function remake(key, text, region, O) {
  const lines = text.split('\n'), head = JSON.parse(lines[0]);
  if (/Environment Agency LIDAR|nDOM/.test(head.src ?? '')) return null;
  const [si, sj] = key.split('_').map(Number);
  const grid = await canopyGrid({ x0: si * SQ - MARGIN, z0: sj * SQ - MARGIN, n: SQ + 2 * MARGIN, toLatLon: frame(O), cache: join(root, 'data/raw/canopy'), squareCache: join(root, 'data/raw', `canopy-${region}`), name: key });
  if (!grid) return null;
  const sq = decodeWorld(key, text);
  const blocked = blockedCells(si, sj, sq.pieces.map(p => corners(p)), sq.cover.filter(c => c.cls === 'r').map(c => ({ w: c.w, pts: c.pts })));
  const trees = canopyTrees(grid, blocked, si, sj);
  const was = sq.trees.length / 4;
  head.src = (head.src ?? '').replace(/trees from OSM('s trees, tree rows and woods)?/, `trees from ${CHM_SRC}`);
  if (!head.src.includes(CHM_SRC)) head.src += `; trees from ${CHM_SRC}`;
  head.note = (head.note ?? '').replace(/\d+ trees and clumps from [^;]*?(?=(; |$))/, `${trees.length} trees and clumps from the canopy height map`);
  head.canopy = `Trees from ${CHM_SRC}, sampled ${today} by tools/line/canopy.mjs (they were ${was} from OSM's woods and trees by rule)`;
  if (head.n) { head.n.trees = trees.length; delete head.n.hedgeTrees; }
  const out = [JSON.stringify(head), ...lines.slice(1).map(l => l[0] === 'T' ? treeLine(trees, si, sj) : l)];
  return { text: out.join('\n'), was, now: trees.length };
}

async function pool(items, fn) { let i = 0; await Promise.all(Array.from({ length: POOL }, async () => { while (i < items.length) { const k = items[i++]; await fn(k); } })); }

/** A set's squares made again: `read(key)` gives each one's text, `write(key, text)` keeps it. */
async function runSet(name, region, keys, read, write) {
  const O = net.regions[region]?.origin; if (!O) throw new Error(`no region ${region}`);
  let done = 0, changed = 0, was = 0, now = 0, kept = 0; const t0 = Date.now();
  await pool(keys, async key => {
    const text = await read(key); if (text == null) return;
    const r = await remake(key, text, region, O);
    if (r) { changed++; was += r.was; now += r.now; write(key, r.text); } else { kept++; write(key, text); }
    if (++done % 25 === 0) process.stdout.write(` ${done}/${keys.length}`);
  });
  console.log(`\n${name}: ${changed} squares' trees from the canopy (${was} trees by rule before, ${now} now), ${kept} kept (LIDAR, a surface model or no canopy), ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  return { changed, was, now };
}

// ---- Supabase Storage (as tools/line/tiles.mjs: the house-reno project's public bucket window-seat-tiles) ----
const REF = 'akxxnonhxipldvwsadna', BUCKET = 'window-seat-tiles', STORAGE = `https://${REF}.supabase.co/storage/v1`, PUBLIC = `${STORAGE}/object/public/${BUCKET}`;
const TOKEN = process.env.SUPABASE_ACCESS_TOKEN || 'dummy';
let key_ = null;
function serviceKey() {
  if (key_) return key_;
  const keys = JSON.parse(execFileSync('curl', ['-sS', '-H', `Authorization: Bearer ${TOKEN}`, `https://api.supabase.com/v1/projects/${REF}/api-keys?reveal=true`], { encoding: 'utf8' }));
  const k = keys.find(x => x.name === 'service_role')?.api_key ?? keys.find(x => x.type === 'secret')?.api_key;
  if (!k || k.includes('·')) throw new Error('no service key from the Management API');
  return (key_ = k);
}
async function put(path, body) {
  const k = serviceKey();
  for (let tries = 0; ; tries++) {
    const r = await fetch(`${STORAGE}/object/${BUCKET}/${path}`, { method: 'POST', headers: { Authorization: `Bearer ${k}`, apikey: k, 'content-type': 'text/plain', 'x-upsert': 'true', 'cache-control': 'max-age=604800' }, body }).catch(() => null);
    if (r?.ok) return;
    if (tries >= 3) throw new Error(`upload ${path}: ${r?.status} ${(await r?.text())?.slice(0, 120)}`);
    await new Promise(res => setTimeout(res, 1500 * (tries + 1)));
  }
}

async function runLine(line, upload) {
  const rec = JSON.parse(readFileSync(join(root, 'data/lines', line + '.json'), 'utf8'));
  const manFile = join(root, 'src/data/regions', line, 'tiles.json');
  if (rec.tiles === 'bundled' || !existsSync(manFile)) { console.log(`${line}: no hosted tiles`); return; }
  const man = JSON.parse(readFileSync(manFile, 'utf8')), dir = join(root, 'data/tiles', line, 'world');
  if (!man.world?.length) { console.log(`${line}: no world squares`); return; }
  mkdirSync(dir, { recursive: true });
  const before = new Map(), after = new Map();
  const read = async key => {
    const f = join(dir, `${key}.txt`);
    if (existsSync(f)) { const t = readFileSync(f, 'utf8'); before.set(key, t.length); return t; }
    if (!man.url) return null;
    for (let tries = 0; ; tries++) {
      const r = await politeFetch(`${man.url}/${man.worldDir ?? 'world'}/${key}.txt`);
      if (r?.ok) { const t = await r.text(); before.set(key, t.length); return t; }
      if (tries >= 3) throw new Error(`${line} ${key}: ${r?.status}`);
      await new Promise(res => setTimeout(res, 1000 * (tries + 1)));
    }
  };
  const write = (key, text) => { writeFileSync(join(dir, `${key}.txt`), text); after.set(key, text); };
  const s = await runSet(line, rec.region, man.world, read, write);
  const bytesBefore = [...before.values()].reduce((a, b) => a + b, 0), bytesAfter = [...after.values()].reduce((a, t) => a + t.length, 0);
  console.log(`${line}: world squares ${(bytesBefore / 1048576).toFixed(2)} MB before, ${(bytesAfter / 1048576).toFixed(2)} MB after`);
  if (!upload) return;
  let n = 0; const keys = [...after.keys()];
  await pool(keys, async key => { await put(`${line}/${DIR}/${key}.txt`, after.get(key)); if (++n % 50 === 0) process.stdout.write(` ${n}/${keys.length}`); });
  const probe = await fetch(`${PUBLIC}/${line}/${DIR}/${keys[0]}.txt`); if (!probe.ok) throw new Error(`the public URL answered ${probe.status}`);
  // the manifest: the world squares from the new folder, its sizes with the fine ground's as they were
  // the fine ground's share of the sizes, worked out once from the squares as first built (still in world/)
  if (man.fineBytes == null) {
    let wb = 0, wg = 0;
    await pool(keys, async key => { const r = await politeFetch(`${man.url}/world/${key}.txt`); if (!r.ok) throw new Error(`${line} ${key}: ${r.status}`); const t = await r.text(); wb += Buffer.byteLength(t); wg += gzipSync(t).length; });
    man.fineBytes = Math.max(0, (man.bytes ?? 0) - wb); man.fineGzip = Math.max(0, (man.gzip ?? 0) - wg);
    console.log(`\n${line}: the squares as first built ${(wb / 1048576).toFixed(2)} MB (${(wg / 1048576).toFixed(2)} MB gzipped)`);
  }
  const gzAfter = keys.reduce((a, k) => a + gzipSync(after.get(k)).length, 0), fineBytes = man.fineBytes, fineGz = man.fineGzip;
  man.url = `${PUBLIC}/${line}`; man.worldDir = DIR; man.bytes = fineBytes + bytesAfter; man.gzip = fineGz + gzAfter;
  man.note = `${man.note ?? ''}`.replace(/ Trees from the canopy.*$/, '') + ` Trees from the canopy height map in ${s.changed} squares (tools/line/canopy.mjs), served from ${DIR}/.`;
  writeFileSync(manFile, JSON.stringify(man) + '\n');
  rec.sizes = { ...(rec.sizes ?? {}), bytes: man.bytes, gzip: man.gzip }; writeFileSync(join(root, 'data/lines', line + '.json'), JSON.stringify(rec, null, 1) + '\n');
  // the credit CC BY asks for, on a region with its own credits (Greater Manchester's are the page's defaults, which
  // carry it: src/ui/sheets.ts)
  const nf = join(root, 'src/data/network/network.json'), nn = JSON.parse(readFileSync(nf, 'utf8')), rg = nn.regions[rec.region];
  if (s.changed && rg?.credits && !rg.credits.includes(CHM_CREDIT)) { rg.credits = [...rg.credits, CHM_CREDIT]; writeFileSync(nf, JSON.stringify(nn, null, 1) + '\n'); }
  console.log(`\n${line}: uploaded ${keys.length} squares to ${BUCKET}/${line}/${DIR}/`);
}

async function runBundled() {
  const sets = [['src/data/world', 'manchester']];
  for (const [id, r] of Object.entries(net.regions)) if (r.tiles && existsSync(join(root, 'src/data/regions', r.tiles, 'world'))) sets.push([`src/data/regions/${r.tiles}/world`, id]);
  for (const [d, region] of sets) {
    const dir = join(root, d), keys = readdirSync(dir).filter(f => f.endsWith('.txt')).map(f => f.slice(0, -4));
    await runSet(d, region, keys, async k => readFileSync(join(dir, `${k}.txt`), 'utf8'), (k, t) => writeFileSync(join(dir, `${k}.txt`), t));
  }
}

const upload = args.includes('--upload');
let lines = opts('--line');
if (args.includes('--all')) lines = readdirSync(join(root, 'data/lines')).filter(f => f.endsWith('.json') && !f.startsWith('_')).map(f => f.slice(0, -5));
if (!lines.length && !args.includes('--bundled') && !args.includes('--all')) { console.error('usage: node tools/line/canopy.mjs --line <id> [--upload] | --all [--upload] | --bundled'); process.exit(1); }
for (const l of lines) await runLine(l, upload);
if (args.includes('--bundled') || args.includes('--all')) await runBundled();
console.log(`Credit: ${CHM_CREDIT}`);
