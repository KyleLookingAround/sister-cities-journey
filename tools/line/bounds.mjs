#!/usr/bin/env node
// Fences, walls and hedges for a line's world squares from data, without building them again (tools/line/barriers.mjs):
// OpenStreetMap's fences and walls (dry-stone walls, brick and stone walls, retaining walls, close-board, rail, wire and
// mesh fences, railings) as B lines, fetched for the line's squares through Overpass (the public mirror at maps.mail.ru,
// OVERPASS_URL to change it; one query a 4 km block, cached in data/raw/bounds-<region>/), and where a square has no
// LIDAR its hedges made again: OSM's own and the field edges the global canopy height map shows growing (tools/line/
// chm.mjs), in place of Britain's hedges by rule. Squares with the LIDAR keep their hedges (OSM's and the LIDAR's) and
// take OSM's fences and walls. The page lays everything else by rule (src/render/world/bounds.ts).
//    node tools/line/bounds.mjs --line <id> [--line ...] [--upload]   a hosted set, read from data/tiles/<line>/world/ or
//                                                                    from where it's hosted; with --upload put back in
//                                                                    the folder its manifest serves (worldDir, left as
//                                                                    it is) in Supabase Storage
//    ... --local                                                     only the squares a rebuild wrote to data/tiles/<line>/
//                                                                    world/, in place there (nothing hosted read)
//    ... --gates                                                     only the gates and stiles (G lines) made again,
//                                                                    every other line kept as it is
//    node tools/line/bounds.mjs --all [--upload]                     every line in data/lines/, and the bundled sets
//    node tools/line/bounds.mjs --bundled                            the bundled sets (src/data/world, src/data/regions/*/world)
import { RAW, rawKeep, rawPull } from '../rawstore.mjs';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { register } from 'tsx/esm/api';
import { BUCKET, PUBLIC, put } from './storage.mjs';
import { canopyGrid, blockedCells, MARGIN } from './chm.mjs';
import { squareBarriers, canopyHedges, boundLine, hedgeLine, squareAccess, gateLine } from './barriers.mjs';

register();
const { decodeWorld, corners } = await import('../../src/render/world/tiles.ts');
const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2), opts = n => args.flatMap((a, i) => a === n ? [args[i + 1]] : []);
const SQ = 1000, BLOCK = 4, POOL = 4;
const OVERPASS = process.env.OVERPASS_URL ?? 'https://maps.mail.ru/osm/tools/overpass/api/interpreter';
const UA = 'window-seat world builder (a passenger journey simulator; polite, cached)';
const net = JSON.parse(readFileSync(join(root, 'src/data/network/network.json'), 'utf8'));

const frame = O => { const kLat = 111320, kLon = 111320 * Math.cos(O.lat * Math.PI / 180); return { toLatLon: (x, z) => [O.lat - z / kLat, O.lon + x / kLon], toGame: (lat, lon) => [(lon - O.lon) * kLon, (O.lat - lat) * kLat] }; };

// ---- OSM's barriers, a block of BLOCK squares each way a query, one at a time ----
let lastQuery = 0;
const blocks = new Map();
/** One Overpass query's elements for a block, cached in data/raw/<what>-<region>/ (and the shared raw store). */
async function blockQuery(what, select, region, F, bi, bj) {
  const key = `${what}:${region}:${bi}_${bj}`; if (blocks.has(key)) return blocks.get(key);
  const p = (async () => {
    const dir = join(root, 'data/raw', `${what}-${region}`), file = join(dir, `${bi}_${bj}.json`); mkdirSync(dir, { recursive: true });
    await rawPull(relative(RAW, file));   // (the shared raw store's copy, if it has one: tools/rawstore.mjs)
    let data = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
    if (!data) {
      const m = 30, [n, w] = F.toLatLon(bi * BLOCK * SQ - m, bj * BLOCK * SQ - m), [s, e] = F.toLatLon((bi + 1) * BLOCK * SQ + m, (bj + 1) * BLOCK * SQ + m);
      const q = `[out:json][timeout:180];${select(`(${s.toFixed(6)},${w.toFixed(6)},${n.toFixed(6)},${e.toFixed(6)})`)}out tags geom;`;
      for (let tries = 0; ; tries++) {
        const wait = lastQuery + 1500 - Date.now(); if (wait > 0) await new Promise(r => setTimeout(r, wait));
        lastQuery = Date.now();
        const r = await fetch(OVERPASS, { method: 'POST', headers: { 'user-agent': UA, 'content-type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(q) }).catch(() => null);
        if (r?.ok) { const t = await r.text(); try { data = JSON.parse(t); break; } catch { /* a timeout page: try again */ } }
        if (tries >= 5) throw new Error(`Overpass: ${r?.status} for ${what} block ${bi}_${bj}`);
        await new Promise(res => setTimeout(res, 5000 * (tries + 1)));
      }
      writeFileSync(file, JSON.stringify(data)); await rawKeep(relative(RAW, file));
    }
    return data.elements;
  })();
  blocks.set(key, p); return p;
}
// OSM's barriers (ways), a block of BLOCK squares each way a query
const blockWays = async (region, F, bi, bj) => (await blockQuery('bounds', b => `way["barrier"~"^(hedge|hedge_bank|fence|wall|retaining_wall|city_wall)$"]${b};`, region, F, bi, bj))
  .filter(e => e.type === 'way' && e.geometry).map(e => ({ tags: e.tags ?? {}, pts: e.geometry.map(g => F.toGame(g.lat, g.lon)) }));
// its gates and stiles (nodes) and paths across country (ways)
const blockAccess = async (region, F, bi, bj) => {
  const els = await blockQuery('access', b => `(node["barrier"~"^(gate|lift_gate|stile|kissing_gate|swing_gate)$"]${b};way["highway"~"^(footway|path|bridleway)$"]${b};);`, region, F, bi, bj);
  return {
    nodes: els.filter(e => e.type === 'node').map(e => { const [x, z] = F.toGame(e.lat, e.lon); return { tags: e.tags ?? {}, x, z }; }),
    paths: els.filter(e => e.type === 'way' && e.geometry).map(e => ({ tags: e.tags ?? {}, pts: e.geometry.map(g => F.toGame(g.lat, g.lon)) })),
  };
};

/** One square's text with only its gates and stiles made again (--gates): every other line kept as it is, the gates
 *  snapped to the boundaries and hedges it already has. */
async function regate(key, text, region, F) {
  const [si, sj] = key.split('_').map(Number), lines = text.split('\n'), head = JSON.parse(lines[0]), sq = decodeWorld(key, text);
  const ptsOf = f => { const o = []; for (let k = 0; k < f.length; k += 2) o.push([f[k], f[k + 1]]); return o; };
  const acc = await blockAccess(region, F, Math.floor(si / BLOCK), Math.floor(sj / BLOCK));
  const { gates, mapped, crossings } = squareAccess(acc.nodes, acc.paths, [...(sq.bounds ?? []), ...sq.hedges].map(b => ptsOf(b.pts)), si, sj);
  const body = lines.slice(1).filter(l => l[0] !== 'G'), trailing = body.length && body[body.length - 1] === '' ? body.pop() : null;
  if (gates.length) head.v = Math.max(+(head.v ?? 2), 4);
  head.gates = `${mapped} gates and stiles from OSM and ${crossings} paths' crossings (tools/line/bounds.mjs)`;
  const out = [JSON.stringify(head), ...body, ...gates.map(g => gateLine(g, si, sj))];
  return { text: out.join('\n') + (trailing != null ? '\n' : ''), bounds: 0, hedges: null, gates: gates.length };
}

/** One square's text with its fences, walls and (without LIDAR) hedges from data, and what was added. */
async function remake(key, text, region, F) {
  if (GATES_ONLY) return regate(key, text, region, F);
  const [si, sj] = key.split('_').map(Number), lines = text.split('\n'), head = JSON.parse(lines[0]);
  const lidar = /Environment Agency LIDAR|nDOM/.test(head.src ?? '');
  const ways = (await blockWays(region, F, Math.floor(si / BLOCK), Math.floor(sj / BLOCK))).filter(w => w.pts.some(([x, z]) => x >= si * SQ - 50 && x < (si + 1) * SQ + 50 && z >= sj * SQ - 50 && z < (sj + 1) * SQ + 50));
  const { bounds, hedges: osmHedges } = squareBarriers(ways, si, sj);
  let hedges = null, grown = 0;
  if (!lidar) {
    // the hedges again: OSM's, and the field edges the canopy shows growing
    const sq = decodeWorld(key, text);
    const grid = await canopyGrid({ x0: si * SQ - MARGIN, z0: sj * SQ - MARGIN, n: SQ + 2 * MARGIN, toLatLon: F.toLatLon, cache: join(root, 'data/raw/canopy'), squareCache: join(root, 'data/raw', `canopy-${region}`), name: key });
    const fields = sq.cover.filter(c => c.cls === 'f').map(c => { const r = []; for (let k = 0; k < c.pts.length; k += 2) r.push([c.pts[k], c.pts[k + 1]]); return r; });
    const fromCanopy = grid ? canopyHedges(grid, blockedCells(si, sj, sq.pieces.map(p => corners(p)), sq.cover.filter(c => c.cls === 'r').map(c => ({ w: c.w, pts: c.pts }))), fields, si, sj, MARGIN) : [];
    // a canopy hedge where OSM maps one already is OSM's
    const near = (d, list) => list.some(o => o.pts.some(([x, z]) => d.pts.some(([a, b]) => Math.hypot(a - x, b - z) < 4)));
    const kept = fromCanopy.filter(d => !near(d, osmHedges));
    grown = kept.length; hedges = [...osmHedges, ...kept];
  }
  const keep = lines.slice(1).filter(l => l && l[0] !== 'B' && l[0] !== 'G' && (lidar || l[0] !== 'H'));
  // the gates and stiles on them: OSM's, and an x where a path crosses one with none mapped
  const ptsOf = f => { const o = []; for (let k = 0; k < f.length; k += 2) o.push([f[k], f[k + 1]]); return o; };
  const allHedges = hedges ?? decodeWorld(key, text).hedges.map(h => ({ pts: ptsOf(h.pts) }));
  const acc = await blockAccess(region, F, Math.floor(si / BLOCK), Math.floor(sj / BLOCK));
  const { gates, mapped, crossings } = squareAccess(acc.nodes, acc.paths, [...bounds.map(b => b.pts), ...allHedges.map(h => h.pts)], si, sj);
  const out = [...keep, ...(hedges ?? []).map(d => hedgeLine(d, si, sj)), ...bounds.map(b => boundLine(b, si, sj)), ...gates.map(g => gateLine(g, si, sj))];
  if (gates.length) head.v = Math.max(+(head.v ?? 2), 4);
  head.bounds = `${bounds.length} fences and walls from OSM (barrier=*, through Overpass) by tools/line/bounds.mjs; ${mapped} gates and stiles from OSM and ${crossings} paths' crossings${lidar ? '; hedges as built' : `; hedges: ${osmHedges.length} OSM's, ${grown} along field edges where the canopy height map shows them growing (no more by rule)`}`;
  return { text: [JSON.stringify(head), ...out].join('\n') + '\n', bounds: bounds.length, hedges: hedges?.length ?? null, gates: gates.length };
}

async function pool(items, fn) { let i = 0; await Promise.all(Array.from({ length: POOL }, async () => { while (i < items.length) { const k = items[i++]; await fn(k); } })); }

async function runSet(name, region, keys, read, write) {
  const O = net.regions[region]?.origin; if (!O) throw new Error(`no region ${region}`);
  const F = frame(O); let done = 0, nb = 0, nh = 0, ng = 0, rehedged = 0; const t0 = Date.now();
  // the blocks in order, so the queries run one after another as the squares want them
  keys = [...keys].sort((a, b) => { const [ai, aj] = a.split('_').map(Number), [bi, bj] = b.split('_').map(Number); return Math.floor(ai / BLOCK) - Math.floor(bi / BLOCK) || Math.floor(aj / BLOCK) - Math.floor(bj / BLOCK); });
  await pool(keys, async key => {
    const text = await read(key); if (text == null) return;
    const r = await remake(key, text, region, F); write(key, r.text); nb += r.bounds; ng += r.gates; if (r.hedges != null) { nh += r.hedges; rehedged++; }
    if (++done % 25 === 0) process.stdout.write(` ${done}/${keys.length}`);
  });
  console.log(`\n${name}: ${nb} fences and walls from OSM; ${ng} gates, stiles and paths' crossings; ${rehedged} squares' hedges from OSM and the canopy (${nh}); ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}

async function runLine(line, upload) {
  const rec = JSON.parse(readFileSync(join(root, 'data/lines', line + '.json'), 'utf8')), manFile = join(root, 'src/data/regions', line, 'tiles.json');
  if (!existsSync(manFile)) { console.log(`${line}: no hosted tiles`); return; }
  const man = JSON.parse(readFileSync(manFile, 'utf8')), dir = join(root, 'data/tiles', line, 'world');
  if (!man.world?.length) { console.log(`${line}: no world squares`); return; }
  mkdirSync(dir, { recursive: true });
  const after = new Map();
  // --local: only the squares a rebuild has written here (tools/osm-to-world.mjs --rebuild), in place; nothing hosted read
  if (LOCAL) {
    const keys = man.world.filter(k => existsSync(join(dir, `${k}.txt`)));
    await runSet(line, rec.region, keys, async k => readFileSync(join(dir, `${k}.txt`), 'utf8'), (k, t) => writeFileSync(join(dir, `${k}.txt`), t));
    console.log(`${line}: ${keys.length} squares in data/tiles/${line}/world/ made again in place`); return;
  }
  const read = async key => {
    // (a copy here only when not uploading: what's hosted may be newer, another stream's lines with it)
    const f = join(dir, `${key}.txt`); if (!upload && existsSync(f)) return readFileSync(f, 'utf8');
    for (let tries = 0; ; tries++) {
      const r = await fetch(`${man.url}/${man.worldDir ?? 'world'}/${key}.txt`).catch(() => null);
      if (r?.ok) return r.text();
      if (tries >= 3) throw new Error(`${line} ${key}: ${r?.status}`);
      await new Promise(res => setTimeout(res, 1000 * (tries + 1)));
    }
  };
  await runSet(line, rec.region, man.world, read, (key, text) => { writeFileSync(join(dir, `${key}.txt`), text); after.set(key, text); });
  const bytes = [...after.values()].reduce((a, t) => a + Buffer.byteLength(t), 0);
  console.log(`${line}: world squares ${(bytes / 1048576).toFixed(2)} MB`);
  if (!upload) return;
  // into the folder the manifest already serves (the junctions stream's world-junctions/ or world-coast/), which stays
  let n = 0; const keys = [...after.keys()], folder = man.worldDir ?? 'world';
  if (!man.url?.startsWith(PUBLIC)) throw new Error(`${line}: its squares aren't in ${BUCKET} (${man.url})`);
  await pool(keys, async key => { await put(`${line}/${folder}/${key}.txt`, after.get(key)); if (++n % 50 === 0) process.stdout.write(` ${n}/${keys.length}`); });
  const probe = await fetch(`${PUBLIC}/${line}/${folder}/${keys[0]}.txt`); if (!probe.ok) throw new Error(`the public URL answered ${probe.status}`);
  // the sizes again, where the manifest knows the fine ground's share
  if (man.fineBytes != null) {
    const gz = keys.reduce((a, k) => a + gzipSync(after.get(k)).length, 0);
    man.bytes = man.fineBytes + bytes; man.gzip = man.fineGzip + gz; writeFileSync(manFile, JSON.stringify(man) + '\n');
    rec.sizes = { ...(rec.sizes ?? {}), bytes: man.bytes, gzip: man.gzip }; writeFileSync(join(root, 'data/lines', line + '.json'), JSON.stringify(rec, null, 1) + '\n');
  }
  console.log(`\n${line}: uploaded ${keys.length} squares to ${BUCKET}/${line}/${folder}/`);
}

async function runBundled() {
  const sets = [['src/data/world', 'manchester']];
  for (const [id, r] of Object.entries(net.regions)) if (r.tiles && existsSync(join(root, 'src/data/regions', r.tiles, 'world'))) sets.push([`src/data/regions/${r.tiles}/world`, id]);
  for (const [d, region] of sets) {
    const dir = join(root, d), keys = readdirSync(dir).filter(f => /^-?\d+_-?\d+\.txt$/.test(f)).map(f => f.slice(0, -4));
    await runSet(d, region, keys, async k => readFileSync(join(dir, `${k}.txt`), 'utf8'), (k, t) => writeFileSync(join(dir, `${k}.txt`), t));
  }
}

const upload = args.includes('--upload'), GATES_ONLY = args.includes('--gates'), LOCAL = args.includes('--local');
let lines = opts('--line');
if (args.includes('--all')) lines = readdirSync(join(root, 'data/lines')).filter(f => f.endsWith('.json') && !f.startsWith('_')).map(f => f.slice(0, -5));
if (!lines.length && !args.includes('--bundled') && !args.includes('--all')) { console.error('usage: node tools/line/bounds.mjs --line <id> [--upload] | --all [--upload] | --bundled'); process.exit(1); }
for (const l of lines) await runLine(l, upload);
if (args.includes('--bundled') || args.includes('--all')) await runBundled();
