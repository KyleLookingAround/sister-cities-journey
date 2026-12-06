// OpenStreetMap from a bulk extract instead of the main API (the owner's decision, 29 November 2026: osmium-tool with
// extracts such as Geofabrik's or OpenStreetMap France's, used only by the data tools, never at runtime). A long line's
// hundreds of kilometre squares would be thousands of polite requests to api.openstreetmap.org, which throttles them to
// days; an extract is one download, cut here into a file a square. Each square's file holds what the
// API's map call gives for its box (every node in it, every way with a node in it and all that way's nodes, the relations
// those are in), as osmium's OPL text, and readSquare turns it into the API's JSON elements, so a tool reads either alike.
// © OpenStreetMap contributors, ODbL; the extracts are the same data, cut by region.
//
//    await prepareSquares({ pbfs, squares, bbox, squareOf, dir })   cut every square not yet in dir from each extract
//                                                    that reaches it (one osmium cut, then split a square a file)
//    readSquare(dir, key)                            the square's elements, as the API's JSON gives them
//
// Needs the osmium-tool CLI (apt-get install osmium-tool).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { basename, join, relative } from 'node:path';
import { RAW, rawKeep, rawPull, storeNames } from './rawstore.mjs';

/** An extract's bounds [west, south, east, north] (osmium fileinfo, from its data: the headers often have none). */
function boundsOf(pbf) {
  const t = execFileSync('osmium', ['fileinfo', '-e', '-g', 'data.bbox', pbf], { encoding: 'utf8' }), m = t.match(/-?[\d.]+/g);
  return m && m.length >= 4 ? m.slice(0, 4).map(Number) : null;
}
const overlaps = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
/** A short name for an extract, for its pieces' files. */
const tagOf = pbf => createHash('sha1').update(pbf).digest('hex').slice(0, 8);

/** Cut every square of `squares` (keys i_j) not yet cut from each extract that reaches it. bbox(key) gives a square's
 *  [west, south, east, north] and squareOf(lat, lon) the key of the square a point is in. Extracts overlap at their
 *  edges (a region's boundary, each with its own copy of what's on it), so each is cut on its own, a piece a square
 *  from each (key~tag.opl), and readSquare joins them. osmium cuts the extract once to all the squares together (one
 *  output: osmium holds node-id sets for each output, and a few dozen city squares at once run out of memory), as
 *  OPL; this splits that into the squares in two streaming passes, as the API's map call would give each. */
export async function prepareSquares({ pbfs, squares, bbox, squareOf, dir }) {
  mkdirSync(dir, { recursive: true });
  const all = [...squares].sort();
  // the squares another session has cut already, from the shared raw store (tools/rawstore.mjs): not cut again
  const local = new Set(readdirSync(dir).filter(f => f.endsWith('.opl')).map(f => f.slice(0, f.indexOf('~'))));
  for (const k of all) if (!local.has(k) && await pullSquare(dir, k)) local.add(k);
  for (const pbf of pbfs) {
    const tag = tagOf(pbf);
    const todo = all.filter(k => !local.has(k) && !existsSync(join(dir, `${k}~${tag}.opl`)) && !existsSync(join(dir, `${k}~${tag}.none`)));
    if (!todo.length) continue;
    const box = boundsOf(pbf), mine = todo.filter(k => box && overlaps(box, bbox(k)));
    for (const k of todo) if (!mine.includes(k)) writeFileSync(join(dir, `${k}~${tag}.none`), '');
    if (!mine.length) continue;
    // one cut to every square at once, a polygon of their boxes
    const poly = join(dir, `cut~${tag}.geojson`), cut = join(dir, `cut~${tag}.opl`);
    writeFileSync(poly, JSON.stringify({ type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: mine.map(k => { const [w, s, e, n] = bbox(k); return [[[w, s], [e, s], [e, n], [w, n], [w, s]]]; }) } }));
    console.log(`${basename(pbf)}: cutting ${mine.length} squares`);
    execFileSync('osmium', ['extract', '-p', poly, '-s', 'complete_ways', '-f', 'opl,add_metadata=false', '-O', '-o', cut, pbf], { stdio: 'inherit' });
    await split(cut, new Set(mine), squareOf, dir, tag);
    rmSync(cut); rmSync(poly);
    for (const k of mine) await rawKeep(relative(RAW, join(dir, `${k}~${tag}.opl`)));   // for the next session
  }
}

/** Grow a typed array to hold n. */
const grow = (a, n) => { if (n <= a.length) return a; const b = new a.constructor(Math.max(n, a.length * 2)); b.set(a); return b; };

/** The cut extract into a file a square: its nodes, the ways with a node in it (with all their nodes, wherever), and the
 *  relations with a member in it. Nodes come first in OPL, in order of id, so a way's nodes are found by halving. */
async function split(cut, want, squareOf, dir, tag) {
  let ids = new Float64Array(1 << 20), lat = new Float64Array(1 << 20), lon = new Float64Array(1 << 20), sq = [], n = 0;
  const buf = new Map(), size = new Map(), part = k => join(dir, `${k}~${tag}.opl.part`);
  for (const k of want) writeFileSync(part(k), '');
  const put = (k, line) => { let b = buf.get(k); if (!b) buf.set(k, b = []); b.push(line); const z = (size.get(k) ?? 0) + line.length + 1; size.set(k, z); if (z > 1 << 21) flush(k); };
  const flush = k => { const b = buf.get(k); if (b?.length) appendFileSync(part(k), b.join('\n') + '\n'); buf.set(k, []); size.set(k, 0); };
  const find = id => { let lo = 0, hi = n - 1; while (lo <= hi) { const m = (lo + hi) >> 1, v = ids[m]; if (v === id) return m; if (v < id) lo = m + 1; else hi = m - 1; } return -1; };
  const field = (f, c) => { for (let i = 1; i < f.length; i++) if (f[i][0] === c) return f[i].slice(1); return ''; };
  const waySquares = new Map(), extra = new Map();   // way id: its squares; node index: the squares it's wanted in besides its own
  const lines = () => createInterface({ input: createReadStream(cut), crlfDelay: Infinity });
  for await (const line of lines()) {
    if (!line) continue;
    const t = line[0], f = line.split(' ');
    if (t === 'n') {
      const y = Number(field(f, 'y')), x = Number(field(f, 'x'));
      ids = grow(ids, n + 1); lat = grow(lat, n + 1); lon = grow(lon, n + 1);
      ids[n] = Number(f[0].slice(1)); lat[n] = y; lon[n] = x;
      const k = Number.isFinite(y) ? squareOf(y, x) : null; sq[n] = k; n++;
      if (k && want.has(k)) put(k, line);
    } else if (t === 'w') {
      const refs = field(f, 'N'); if (!refs) continue;
      const idx = refs.split(',').map(r => find(Number(r.slice(1)))).filter(i => i >= 0), here = new Set();
      for (const i of idx) { const k = sq[i]; if (k && want.has(k)) here.add(k); }
      if (!here.size) continue;
      waySquares.set(Number(f[0].slice(1)), here);
      for (const k of here) { put(k, line); for (const i of idx) if (sq[i] !== k) { let e = extra.get(i); if (!e) extra.set(i, e = new Set()); e.add(k); } }
    } else if (t === 'r') {
      const mem = field(f, 'M'); if (!mem) continue;
      const here = new Set();
      for (const m of mem.split(',')) {
        const id = Number(m.slice(1, m.indexOf('@')));
        if (m[0] === 'w') for (const k of waySquares.get(id) ?? []) here.add(k);
        else if (m[0] === 'n') { const i = find(id), k = i >= 0 ? sq[i] : null; if (k && want.has(k)) here.add(k); }
      }
      for (const k of here) put(k, line);
    }
  }
  // the second pass: each way's nodes beyond the square, into the square it's in
  if (extra.size) { let i = 0; for await (const line of lines()) { if (line[0] !== 'n') break; const e = extra.get(i++); if (e) for (const k of e) put(k, line); } }
  for (const k of want) { flush(k); renameSync(part(k), join(dir, `${k}~${tag}.opl`)); }
  console.log(`  ${n} nodes, ${waySquares.size} ways into ${want.size} squares`);
}

/** OPL's escapes (%hex% for a code point) undone. */
const unescape = s => s.replace(/%([0-9a-fA-F]+)%/g, (_, h) => String.fromCodePoint(parseInt(h, 16)));
const tagsOf = t => {
  if (!t) return undefined;
  const out = {}; for (const kv of t.split(',')) { const i = kv.indexOf('='); if (i > 0) out[unescape(kv.slice(0, i))] = unescape(kv.slice(i + 1)); }
  return Object.keys(out).length ? out : undefined;
};
const TYPE = { n: 'node', w: 'way', r: 'relation' };
let pieces = null;

/** Fetch a square's pieces from the shared raw store into dir (each extract's piece another session cut); whether
 *  there were any. For a session with no extract, a square another has cut is read as if this one had cut it. */
export async function pullSquare(dir, key) {
  const rel = relative(RAW, dir); let any = false;
  for (const n of await storeNames(rel, `${key}~`)) if (n.endsWith('.opl') && await rawPull(`${rel}/${n}`)) any = true;
  if (any) pieces = null;
  return any;
}
/** A square's elements, as the API's map call gives them (nodes with lat and lon, ways with their node ids, relations
 *  with their members), from its cut OPL file. */
export function readSquare(dir, key) {
  const out = [], seen = new Set();
  pieces ??= readdirSync(dir).filter(f => f.endsWith('.opl'));
  for (const file of pieces.filter(f => f.startsWith(`${key}~`))) for (const line of readFileSync(join(dir, file), 'utf8').split('\n')) {
    if (!line) continue;
    const head = line.slice(0, line.indexOf(' ') >>> 0); if (seen.has(head)) continue; seen.add(head);   // on two extracts' edges
    const f = line.split(' '), type = TYPE[f[0][0]], id = Number(f[0].slice(1)), e = { type, id };
    for (const x of f.slice(1)) {
      const c = x[0], v = x.slice(1);
      if (c === 'T') { const t = tagsOf(v); if (t) e.tags = t; }
      else if (c === 'x') e.lon = Number(v);
      else if (c === 'y') e.lat = Number(v);
      else if (c === 'N') e.nodes = v ? v.split(',').map(n => Number(n.slice(1))) : [];
      else if (c === 'M') e.members = v ? v.split(',').map(m => { const at = m.indexOf('@'); return { type: TYPE[m[0]], ref: Number(m.slice(1, at)), role: unescape(m.slice(at + 1)) }; }) : [];
    }
    if (type === 'node' && !Number.isFinite(e.lat)) continue;   // a node the cut left without a place
    out.push(e);
  }
  return out;
}
