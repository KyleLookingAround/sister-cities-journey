// The skeleton's OpenStreetMap from country extracts (the owner's decision, 29 November 2026: osmium-tool with extracts
// such as Geofabrik's or OpenStreetMap France's, used only by the data tools), for tools/build-network.mjs. One pass of
// osmium a country cuts what the skeleton reads, cached beside the extract in data/raw/skeleton/<cc>/ (git-ignored):
//
//    points.geojsonseq   the stations (railway=station and halt) and the place nodes (city to hamlet), with their tags
//    admin.geojsonseq    the boundaries the country's region rule reads, as polygons
//    routes.pbf          every route=train relation with its member ways and their nodes, and its stops
//    platforms.geojsonseq  the stations' furniture: railway=platform (and public_transport=platform ways), station
//                        buildings (building=train_station), roofs (building=roof) and shelters (amenity=shelter)
//
// and the countries' routes are merged into one file (routes.opl, every way with its nodes' positions), so a line that
// crosses a border has its track from both extracts. © OpenStreetMap contributors, ODbL.
//
//    cutRail(cc, extract, dir)                 one pass over a country's extract keeping all the skeleton reads (about 2 per
//                                              cent of it: Austria's 975 MB to 22 MB), dir/rail.pbf; the rest cut from it
//    prepareCountry(cc, pbf, dir, levels)     cut a country's points, boundaries and routes (once; --fetch again)
//    preparePlatforms(cc, pbf, dir)            cut a country's platforms, station buildings, roofs and shelters (once)
//    prepareBridges(cc, pbf, dir) / readBridges(dir)  its named bridge outlines, for the names of the lines' bridges
//    readPlatforms(dir)                        them, as GeoJSON features
//    mergeRoutes(dirs, out)                    the countries' routes as one OPL file with positions on the ways
//    closeBoundaries(cc, dir, store)           the country's own boundaries the extract can't close, fetched whole (once)
//    readPoints(dir) / readAdmin(dir)          the cut points and boundaries, as GeoJSON features
//    readRoutes(file)                          the merged routes: relations, ways (with positions) and tagged nodes
//
// Needs the osmium-tool CLI (apt-get install osmium-tool).
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { join } from 'node:path';

const osmium = (...a) => execFileSync('osmium', a, { stdio: ['ignore', 'ignore', 'inherit'], maxBuffer: 1 << 30 });
/** osmium getid, which ends 1 when some members aren't in the extract (a route's track over the border): those are in
 *  the next country's. */
const getid = (...a) => { try { osmium('getid', ...a); } catch (e) { if (e.status !== 1) throw e; } };
const fresh = (f, src) => existsSync(f) && statSync(f).mtimeMs >= statSync(src).mtimeMs;
/** The relation ids in an OSM file, as osmium getid reads them (r123 a line). */
const relIds = (pbf, keep = () => true) => {
  const out = [];
  const t = execFileSync('osmium', ['cat', '-t', 'relation', '-f', 'opl,add_metadata=false', pbf], { encoding: 'utf8', maxBuffer: 1 << 30 });
  for (const line of t.split('\n')) { if (!line) continue; const [id, tags = ''] = line.split(' '), tg = optTags(tags.slice(1)); if (keep(tg)) out.push(id); }
  return out;
};
/** OPL's tags (k=v,k=v with %xx% escapes) as an object. */
export function optTags(s) {
  const t = {}; if (!s) return t;
  for (const kv of s.split(',')) { const i = kv.indexOf('='); if (i < 0) continue; t[unesc(kv.slice(0, i))] = unesc(kv.slice(i + 1)); }
  return t;
}
const unesc = s => (s.includes('%') ? s.replace(/%([0-9a-f]+)%/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))) : s);

/** What the skeleton reads of a country, in one osmium pass: stations, halts and platforms, the route=train relations, the
 *  boundaries, station buildings, roofs and shelters, the place nodes, and bridges' outlines (`man_made=bridge`, where
 *  a bridge's own name usually is: Ponte della Libertà, Viadotto sul Paglia); with what they reference (a relation's ways and
 *  nodes). Every later cut (prepareCountry, preparePlatforms, tools/line/regions.mjs) reads it in seconds, and the
 *  extract can go. The filters must cover what those cuts ask for. */
export const RAIL_FILTERS = ['nwr/railway=station,halt,platform', 'wr/public_transport=platform', 'r/route=train', 'r/boundary=administrative,ceremonial', 'r/admin_level', 'wr/building=train_station,roof', 'nw/amenity=shelter', 'n/place=city,town,suburb,village,hamlet', 'wr/man_made=bridge'];
export function cutRail(cc, extract, dir, again = false) {
  mkdirSync(dir, { recursive: true });
  const out = join(dir, 'rail.pbf');
  if (!again && fresh(out, extract)) return out;
  console.log(`${cc}: one pass over ${extract}`);
  osmium('tags-filter', extract, ...RAIL_FILTERS, '-O', '-o', out);
  return out;
}

/** Cut a country's points, boundaries and routes from its extract into dir, unless done since the extract changed.
 *  `admin(tags)` says which boundary relations its region rule reads. */
export function prepareCountry(cc, pbf, dir, admin, again = false) {
  mkdirSync(dir, { recursive: true });
  const pts = join(dir, 'points.geojsonseq'), adm = join(dir, 'admin.geojsonseq'), routes = join(dir, 'routes.pbf');
  if (!again && fresh(pts, pbf) && fresh(adm, pbf) && fresh(routes, pbf)) return;
  console.log(`${cc}: cutting ${pbf}`);
  // one read of the big extract for everything, then the small file for each part
  const all = join(dir, 'all.pbf');
  osmium('tags-filter', pbf, 'nwr/railway=station,halt', 'n/place=city,town,suburb,village,hamlet', 'r/route=train', 'r/boundary=administrative,ceremonial', '-R', '-O', '-o', all);
  // the points: stations (with a station area's way nodes, from the extract) and the place nodes
  const ptsPbf = join(dir, 'points.pbf');
  osmium('tags-filter', pbf, 'nwr/railway=station,halt', 'n/place=city,town,suburb,village,hamlet', '-O', '-o', ptsPbf);
  osmium('export', ptsPbf, '-f', 'geojsonseq', '-a', 'type,id', '-O', '-o', pts, '--geometry-types=point,linestring,polygon');
  // the boundaries the region rule reads, whole (their ways and nodes), as polygons
  const aIds = relIds(all, t => (t.boundary === 'administrative' || t.boundary === 'ceremonial') && admin(t));
  const ids = join(dir, 'admin.ids'); writeFileSync(ids, aIds.join('\n') + '\n');
  const admPbf = join(dir, 'admin.pbf');
  if (aIds.length) { getid('-r', pbf, '-i', ids, '-O', '-o', admPbf); osmium('export', admPbf, '-f', 'geojsonseq', '-a', 'type,id', '-O', '-o', adm, '--geometry-types=polygon'); }
  else writeFileSync(adm, '');
  // the routes, whole
  const rIds = relIds(all, t => t.route === 'train' && t.type === 'route');
  const rids = join(dir, 'routes.ids'); writeFileSync(rids, rIds.join('\n') + '\n');
  getid('-r', pbf, '-i', rids, '-O', '-o', routes);
  console.log(`${cc}: ${aIds.length} boundaries, ${rIds.length} route relations`);
}

/** Cut a country's platforms, station buildings, roofs and shelters into dir/platforms.geojsonseq, unless done since
 *  the extract changed (its own pass, so adding it didn't mean cutting the rest again). */
export function preparePlatforms(cc, pbf, dir, again = false) {
  mkdirSync(dir, { recursive: true });
  const out = join(dir, 'platforms.geojsonseq'), cut = join(dir, 'platforms.pbf');
  if (!again && fresh(out, pbf)) return;
  console.log(`${cc}: cutting the platforms from ${pbf}`);
  osmium('tags-filter', pbf, 'nwr/railway=platform', 'wr/public_transport=platform', 'wr/building=train_station', 'wr/building=roof', 'nw/amenity=shelter', '-O', '-o', cut);
  osmium('export', cut, '-f', 'geojsonseq', '-a', 'type,id', '-O', '-o', out, '--geometry-types=point,linestring,polygon');
}

/** Cut a country's named bridge outlines (`man_made=bridge` with a name) into dir/bridges.geojsonseq, unless done since
 *  the cut changed: a skeleton line's bridge takes the name of the outline it runs over (tools/build-network.mjs). */
export function prepareBridges(cc, pbf, dir, again = false) {
  mkdirSync(dir, { recursive: true });
  const out = join(dir, 'bridges.geojsonseq'), cut = join(dir, 'bridges.pbf');
  if (!again && fresh(out, pbf)) return;
  console.log(`${cc}: cutting the bridges from ${pbf}`);
  osmium('tags-filter', pbf, 'wr/man_made=bridge', '-O', '-o', cut);
  osmium('export', cut, '-f', 'geojsonseq', '-a', 'type,id', '-O', '-o', out, '--geometry-types=polygon');
}
export const readBridges = dir => readSeq(join(dir, 'bridges.geojsonseq')).filter(f => f.properties.name || f.properties['name:en']);

/** The countries' routes merged as one OPL file, every way with its nodes' positions (untagged nodes dropped), unless
 *  it's newer than all of them. */
export function mergeRoutes(dirs, out) {
  const ins = dirs.map(d => join(d, 'routes.pbf'));
  if (existsSync(out) && ins.every(f => fresh(out, f))) return;
  const merged = out.replace(/\.opl$/, '.pbf'), located = out.replace(/\.opl$/, '-loc.pbf');
  if (ins.length > 1) osmium('merge', ...ins, '-O', '-o', merged); else osmium('cat', ins[0], '-O', '-o', merged);
  osmium('add-locations-to-ways', merged, '--ignore-missing-nodes', '-O', '-o', located);
  osmium('cat', located, '-f', 'opl,add_metadata=false,locations_on_ways=true', '-O', '-o', out);
}

/** A GeoJSON-seq file's features. */
function readSeq(f) {
  if (!existsSync(f)) return [];
  return readFileSync(f, 'utf8').split('\n').filter(l => l.length > 2).map(l => JSON.parse(l.replace(/^\x1e/, '')));
}
export const readPoints = dir => readSeq(join(dir, 'points.geojsonseq'));
export const readAdmin = dir => [...readSeq(join(dir, 'admin.geojsonseq')), ...readSeq(join(dir, 'admin-whole.geojsonseq'))];

/** The country's own boundaries (its national one, and its regions', by their ISO 3166 codes) that the extract can't
 *  close: an extract cut by a shape drops the ways of a boundary that runs outside it (Ontario's down the Great Lakes,
 *  Tokyo's out to its islands), and osmium can't make a polygon of the rest. Each is fetched whole, by its id, from
 *  OpenStreetMap France's polygons service (the same data, © OpenStreetMap contributors, ODbL), once, politely (one
 *  at a time, a pause between), into data/raw/boundaries/<id>.geojson, and written to dir/admin-whole.geojsonseq for
 *  readAdmin. A boundary the service can't give stays missing, said so. */
export function closeBoundaries(cc, dir, store) {
  const ids = join(dir, 'admin.ids'), adm = join(dir, 'admin.geojsonseq'), pbf = join(dir, 'admin.pbf'), out = join(dir, 'admin-whole.geojsonseq');
  if (!existsSync(ids) || !existsSync(pbf)) return;
  if (existsSync(out) && fresh(out, adm)) return;
  const got = new Set(readSeq(adm).map(f => `${f.properties['@type'][0]}${f.properties['@id']}`));
  const opl = execFileSync('osmium', ['cat', pbf, '-t', 'relation', '-f', 'opl'], { maxBuffer: 1 << 30 }).toString().split('\n');
  const unesc = s => s.replace(/%([0-9a-f]+)%/g, (_, h) => String.fromCodePoint(parseInt(h, 16)));
  const tags = new Map(opl.filter(Boolean).map(l => [l.split(' ')[0], Object.fromEntries((l.match(/ T(\S*)/)?.[1] ?? '').split(',').filter(Boolean).map(kv => kv.split('=').map(unesc)))]));
  const own = t => (t.admin_level === '2' && t['ISO3166-1'] === cc) || String(t['ISO3166-2'] ?? '').startsWith(`${cc}-`);
  const want = readFileSync(ids, 'utf8').split('\n').filter(id => id && !got.has(id) && own(tags.get(id) ?? {}));
  const lines = [];
  mkdirSync(store, { recursive: true });
  for (const id of want) {
    const n = id.slice(1), f = join(store, `${n}.geojson`), t = tags.get(id);
    if (!existsSync(f)) {
      const get = url => { try { return execFileSync('curl', ['-sS', '-f', '-m', '300', url], { maxBuffer: 1 << 30 }).toString(); } catch { return ''; } };
      const pause = s => execFileSync('sleep', [String(s)]);
      let body = get(`https://polygons.openstreetmap.fr/get_geojson.py?id=${n}&params=0`);
      // (a boundary nobody has asked for yet: the service makes it on its page's first visit, then gives it)
      if (!body.startsWith('{')) { get(`https://polygons.openstreetmap.fr/index.py?id=${n}`); pause(20); body = get(`https://polygons.openstreetmap.fr/get_geojson.py?id=${n}&params=0`); }
      if (!body.startsWith('{')) { console.log(`${cc}: ${t.name} (${id}) can't be closed: the polygons service has no shape for it`); pause(2); continue; }
      writeFileSync(f, body); pause(2);
    }
    const g = JSON.parse(readFileSync(f, 'utf8')), geometry = g.type === 'GeometryCollection' ? g.geometries.find(x => /Polygon/.test(x.type)) : g;
    if (!geometry) continue;
    lines.push(JSON.stringify({ type: 'Feature', properties: { '@type': 'relation', '@id': Number(n), ...t }, geometry }));
    console.log(`${cc}: ${t.name} (${id}) closed from the polygons service`);
  }
  writeFileSync(out, lines.join('\n') + (lines.length ? '\n' : ''));
}
export const readPlatforms = dir => readSeq(join(dir, 'platforms.geojsonseq'));

/** The merged routes: relations (tags, members), ways (tags, node ids, positions) and tagged nodes, by id. A way's
 *  nodes are a Float64Array of ids and its geometry one of [lat, lon, lat, lon, ...]. */
export async function readRoutes(file) {
  // (an object in two countries' extracts of different dates is in the merged file at each version, oldest first, as
  // osmium sorts: the last read is kept, so a relation edited between them is built once, as it is now)
  const rels = new Map(), ways = new Map(), nodes = new Map();
  const rl = createInterface({ input: createReadStream(file), crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line) continue;
    const f = line.split(' '), kind = line[0], id = Number(f[0].slice(1));
    const field = c => { for (let i = 1; i < f.length; i++) if (f[i][0] === c) return f[i].slice(1); return ''; };
    if (kind === 'n') {
      const tags = field('T'); if (!tags) continue;
      nodes.set(id, { type: 'node', id, lat: Number(field('y')), lon: Number(field('x')), tags: optTags(tags) });
    } else if (kind === 'w') {
      // (the nodes and their positions as typed arrays: a dozen countries' railways in memory at once)
      const refs = field('N').split(','), ids0 = [], ll = [];
      for (const r of refs) { const m = r.match(/^n(\d+)(?:x(-?[\d.]+)y(-?[\d.]+))?$/); if (!m || m[2] === undefined) continue; ids0.push(Number(m[1])); ll.push(Number(m[3]), Number(m[2])); }
      const ids = Float64Array.from(ids0), geometry = Float64Array.from(ll);
      const t = optTags(field('T')), keep = {};
      for (const k of ['maxspeed', 'electrified', 'gauge', 'tunnel', 'bridge', 'tunnel:name', 'bridge:name', 'name', 'railway', 'usage', 'service']) if (t[k] !== undefined) keep[k] = t[k];
      ways.set(id, { type: 'way', id, nodes: ids, geometry, tags: keep });
    } else if (kind === 'r') {
      const members = field('M').split(',').filter(Boolean).map(m => { const at = m.indexOf('@'), ref = m.slice(1, at); return { type: { n: 'node', w: 'way', r: 'relation' }[m[0]], ref: Number(ref), role: unesc(m.slice(at + 1)) }; });
      rels.set(id, { type: 'relation', id, tags: optTags(field('T')), members });
    }
  }
  return { rels: [...rels.values()], ways, nodes };
}
