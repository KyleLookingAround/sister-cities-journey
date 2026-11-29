// OpenStreetMap from a bulk extract instead of the main API (the owner's decision, 29 November 2026: osmium-tool with
// extracts such as Geofabrik's or OpenStreetMap France's, used only by the data tools, never at runtime). A long line's
// hundreds of kilometre squares would be thousands of polite requests to api.openstreetmap.org, which throttles them to
// days; an extract is one download, cut here into a file a square in a few passes. Each square's file holds what the
// API's map call gives for its box (every node in it, every way with a node in it and all that way's nodes, the relations
// those are in), as osmium's OPL text, and readSquare turns it into the API's JSON elements, so a tool reads either alike.
// © OpenStreetMap contributors, ODbL; the extracts are the same data, cut by region.
//
//    prepareSquares({ pbfs, squares, bbox, dir })   cut every square not yet in dir from each extract that reaches it
//                                                    (osmium extract, BATCH squares a pass)
//    readSquare(dir, key)                            the square's elements, as the API's JSON gives them
//
// Needs the osmium-tool CLI (apt-get install osmium-tool).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

/** Squares cut in one pass over the extract (osmium keeps node-id sets for each: more than about 40 of a city at once
 *  runs out of memory in 15 GB). */
const BATCH = 25;

/** An extract's bounds [west, south, east, north] (osmium fileinfo, from its data: the headers often have none). */
function boundsOf(pbf) {
  const t = execFileSync('osmium', ['fileinfo', '-e', '-g', 'data.bbox', pbf], { encoding: 'utf8' }), m = t.match(/-?[\d.]+/g);
  return m && m.length >= 4 ? m.slice(0, 4).map(Number) : null;
}
const overlaps = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
/** A short name for an extract, for its pieces' files. */
const tagOf = pbf => createHash('sha1').update(pbf).digest('hex').slice(0, 8);

/** Cut every square of `squares` (keys i_j) not yet cut from each extract that reaches it; bbox(key) gives [west,
 *  south, east, north]. Extracts overlap at their edges (a region's boundary, each with its own copy of what's on it),
 *  so each is cut on its own, a piece a square from each (key~tag.opl), and readSquare joins them. */
export function prepareSquares({ pbfs, squares, bbox, dir }) {
  mkdirSync(dir, { recursive: true });
  const all = [...squares].sort();
  for (const pbf of pbfs) {
    const tag = tagOf(pbf), box = boundsOf(pbf);
    const todo = all.filter(k => !existsSync(join(dir, `${k}~${tag}.opl`)) && !existsSync(join(dir, `${k}~${tag}.none`)));
    const mine = todo.filter(k => box && overlaps(box, bbox(k)));
    for (const k of todo) if (!mine.includes(k)) writeFileSync(join(dir, `${k}~${tag}.none`), '');
    for (let a = 0; a < mine.length; a += BATCH) {
      const part = mine.slice(a, a + BATCH), cfg = join(dir, 'extract.json');
      writeFileSync(cfg, JSON.stringify({ directory: dir, extracts: part.map(k => ({ output: `${k}~${tag}.opl`, output_format: 'opl,add_metadata=false', bbox: bbox(k) })) }));
      console.log(`${basename(pbf)}: cutting squares ${a + 1}-${a + part.length} of ${mine.length}`);
      execFileSync('osmium', ['extract', '-c', cfg, '-s', 'complete_ways', '-O', pbf], { stdio: 'inherit' });
    }
  }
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
