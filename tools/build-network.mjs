#!/usr/bin/env node
// The skeleton builder (tier 0, docs/decisions/ADR-2026-11-29-tiers.md): every station and every passenger line of a
// set of countries from OpenStreetMap in one unattended run, written compact into src/data/network/skeleton/ for the
// page to fold into the network (src/sim/skeleton.ts). No terrain, world or station detail: the real track
// (simplified), the stations at their chainage, line speeds, wires, gauge, tunnels and viaducts, and service patterns
// made up but realistic from the route relations. Built places and corridors win: a built place keeps its id and file,
// and a line all of whose stations a built corridor serves in order is left out.
//
//    node tools/build-network.mjs [--countries GB,FR,BE,NL,LU,DE,CH,AT] [--fetch] [--cut]   (--cut: only cut the extracts)
//
// The OpenStreetMap is each country's extract (OpenStreetMap France's, data/raw/pbf/<name>-latest.osm.pbf, downloaded
// when missing), cut by osmium (tools/line/skeleton-osm.mjs) into data/raw/skeleton/<cc>/ once; --fetch downloads the
// extracts again. All of it is git-ignored, and a rerun from the same extracts gives the same output.
//
// 1. The stations: OSM's railway=station and halt in each country (inside its national boundary), by the country's
//    rule (Great Britain's national network only: a CRS code, or on National Rail or NI Railways; elsewhere any
//    station that isn't a metro, tram, funicular or heritage one), each with the region it stands in by the country's
//    rule (RULES: Great Britain's ceremonial counties, France's départements, Germany's Regierungsbezirke else its
//    Länder, ...); a built region of the same name keeps its id (Greater Manchester is `manchester`). Its names in the
//    country's other languages and English (name:en, else its town's English name put in its own: Köln Hbf, Cologne
//    Hbf), its altitude (ele), and the settlement round it.
// 2. The lines: every route=train relation in the countries (merged, so a line over a border has its track from both
//    extracts), each a corridor: its stops matched to the stations (by name, else the nearest within 400 m), its track
//    the shortest way through its member ways from stop to stop (straight across a gap the relation doesn't map),
//    simplified to 3 m; the stations it runs through without stopping, at their chainage; maxspeed (stored in mph),
//    electrified, gauge, tunnels and viaducts along it. A relation with the same stops as another adds only its train.
// 3. The trains: a pattern per relation: its operator (as it is now), where it goes, the unit by rule from the country,
//    the line's type (high speed, intercity, regional) and the wires, run times from the line speeds and the unit, the
//    trains an hour from the relation's interval or the line's type, at minutes past the hour picked from its id, its
//    announcements in the language of the region it starts in.
//
// 4. The stations' parts: each station's mapped platforms (an area's outline or a line's edge, its number, its track),
//    station buildings and the roofs over its platforms (tools/line/skeleton-platforms.mjs), the rule kit drawing the
//    rest on the page.
//
// It writes the index (every country's regions and stations, the page loads it first), a lines file a country (its
// corridors and trains, every one that calls in it, loaded for a journey through it), a file of line bodies a region
// (fetched when a journey rides one of its lines) and a platforms file a region (fetched for the stations a journey
// calls at).
import { register } from 'tsx/esm/api';
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync, renameSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { root } from './osm-fetch.mjs';
import { OPERATOR_NOW, runTimes, slug as coreSlug, hash, unitFor, rowOf } from './line/core.mjs';
import { COUNTRIES, RULES, ANNOUNCE } from './line/countries.mjs';

import { prepareCountry, preparePlatforms, prepareBridges, readBridges, closeBoundaries, mergeRoutes, readPoints, readAdmin, readRoutes } from './line/skeleton-osm.mjs';
import { writePlatformFiles } from './line/skeleton-platforms.mjs';
import { fixedStations, skeletonIds, boxOf, mergeAdded } from './line/skeleton-merge.mjs';
import { prepareRegions, keepRegions, regionAt, mostOf } from './line/regions.mjs';

register();
const { encodeLine, decodeLine, metres, translit, ukrainian, doublesBack, despike } = await import('../src/sim/skeleton.ts');
/** An id from a name: the letters NFD leaves whole spelt out first (København, kobenhavn; Gießen, giessen). */
const slug = s => coreSlug(translit(s));
const { Condensed } = await import('../src/sim/condense.ts');
/** A train's long run played shorter, by the sim's rule (src/sim/condense.ts): its line's tunnels and viaducts, its
 *  calls and the stations it passes between them; null where nothing's condensed. */
const condensedFor = (stations, feats, callIdx) => {
  const calls = callIdx.map(i => stations[i].at), lo = calls[0], hi = calls[calls.length - 1], called = new Set(callIdx);
  const c = new Condensed(feats.map(([kind, , from, to]) => ({ kind, from, to })), calls, stations.filter((x, i) => !called.has(i) && x.at > lo && x.at < hi).map(x => x.at), stations[stations.length - 1].at + 1);
  return c.active ? c : null;
};

const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i < 0 ? d : args[i + 1]; };
const CCS = opt('--countries', opt('--country', 'GB')).split(',').map(s => s.trim().toUpperCase()).filter(Boolean);
const raw = join(root, 'data/raw'), EXTRACTS = 'https://download.openstreetmap.fr/extracts/europe';
// --add: build only the countries given and merge them into the skeleton already written (tools/line/skeleton-merge.mjs):
// its stations stand as built places (a new line may call at them, a new station beside one is that one) and nothing of
// theirs is read from OpenStreetMap again, so a country lands or waits on its own and a run holds only the new countries
const ADD = args.includes('--add'), SK = join(root, 'src/data/network/skeleton');

// ---------------------------------------------------------------------------------------------------------------

for (const cc of CCS) if (!RULES[cc] || !COUNTRIES[cc]) { console.error(`no skeleton rules for ${cc} yet`); process.exit(1); }

/** An operator OSM names in long or several languages, as passengers know it (from memory, 2026). */
/** The national and regional operators, whose tourist services run to a timetable like any other. */
const KNOWN_OPS = /(?<!\p{L})(SBB|RhB|Rhätische|MGB|Matterhorn|BLS|Vy|NSB|SJ|ÖBB|DB|SNCF|Renfe|FGC|Ferrocarrils|Trenitalia|CP|České dráhy|PKP|DSB|NS|SNCB|NMBS|CFL|VR|ZSSK|Iarnród Éireann|Irish Rail|MÁV|GYSEV|SŽ|HŽ|Hellenic Train|CFR|БДЖ|BDŽ|Srbijavoz|Србијавоз|Elron|Pasažieru vilciens|LTG)(?!\p{L})/u;
const OPERATORS = { 'NMBS/SNCB': 'SNCB', 'SNCB/NMBS': 'SNCB', 'NMBS': 'SNCB', 'Nederlandse Spoorwegen': 'NS', 'Société Nationale des Chemins de fer Luxembourgeois': 'CFL',
  // (the second wave: as passengers know them, in the page's English)
  '東日本旅客鉄道': 'JR East', '西日本旅客鉄道': 'JR West', '東海旅客鉄道': 'JR Central', '九州旅客鉄道': 'JR Kyushu', '北海道旅客鉄道': 'JR Hokkaido', '四国旅客鉄道': 'JR Shikoku',
  '한국철도공사': 'Korail', '코레일': 'Korail', 'SR': 'SR', '에스알': 'SR', '國營臺灣鐵路': 'Taiwan Railway', '臺灣鐵路管理局': 'Taiwan Railway', '台灣鐵路管理局': 'Taiwan Railway', '台灣高鐵': 'Taiwan High Speed Rail', '台灣高速鐵路': 'Taiwan High Speed Rail',
  'Thalys': 'Eurostar', 'Thalys International': 'Eurostar', 'Trenitalia S.p.A.': 'Trenitalia', 'Renfe Viajeros': 'Renfe', 'Renfe Operadora': 'Renfe', 'Danske Statsbaner': 'DSB',
  'Schweizerische Bundesbahnen SBB': 'SBB', 'Comboios de Portugal': 'CP', 'CP - Comboios de Portugal': 'CP', 'České dráhy, a.s.': 'České dráhy', 'ČD': 'České dráhy', 'PKP Intercity S.A.': 'PKP Intercity', 'Statens järnvägar': 'SJ', 'Vy Tog': 'Vy', 'Irish Rail': 'Iarnród Éireann', 'Iarnrod Eireann': 'Iarnród Éireann', 'VR-Yhtymä Oy': 'VR', 'VR Group': 'VR', 'Železničná spoločnosť Slovensko': 'ZSSK', 'Železničná spoločnosť Slovensko, a.s.': 'ZSSK', 'MÁV-START Zrt.': 'MÁV-START', 'MÁV Személyszállítási Zrt.': 'MÁV-START', 'Slovenske železnice, d.o.o.': 'Slovenske železnice', 'HŽ Putnički prijevoz d.o.o.': 'HŽ Putnički prijevoz', 'TRAINOSE': 'Hellenic Train', 'SNTFC CFR Călători': 'CFR Călători', 'CFR Calatori': 'CFR Călători', 'Български държавни железници': 'БДЖ', 'BDZ': 'БДЖ', 'Srbija Voz': 'Србијавоз', 'Srbijavoz': 'Србијавоз', 'AS Pasažieru vilciens': 'Pasažieru vilciens', 'LTG Link, UAB': 'LTG Link', 'ΤΡΑΙΝΟΣΕ': 'Hellenic Train', 'NSB': 'Vy', 'Norges Statsbaner': 'Vy', 'SBB CFF FFS': 'SBB', 'ÖBB-Personenverkehr AG': 'ÖBB', 'ÖBB Personenverkehr': 'ÖBB', 'Österreichische Bundesbahnen': 'ÖBB',
  'DB Regio AG': 'DB Regio', 'DB Fernverkehr AG': 'DB Fernverkehr', 'SNCF Voyageurs': 'SNCF', 'Rhätische Bahn': 'RhB', 'Rhaetian Railway': 'RhB', 'Matterhorn Gotthard Bahn': 'MGB' };
/** Those that run the track, never the trains: the brand, or the country's operator, instead. */
const INFRA = /^(Infraestruturas de Portugal|Správa železnic|PKP Polskie Linie Kolejowe( S\.A\.)?|PKP PLK|Trafikverket|Bane NOR|Network Rail|DB (InfraGO|Netz)( AG)?|DB InfraGO AG|SNCF Réseau|Infrabel|ProRail|RFI|Rete Ferroviaria Italiana|Adif|Banedanmark|ÖBB-Infrastruktur( AG)?|CFL Infrastructure)$/i;

// ---------------------------------------------------------------------------------------------------------------
// the extracts, cut
for (const cc of CCS) {
  // (the country's one-pass cut where there is one, tools/country.mjs, and the extract gone: every layer reads the same)
  const rail = join(raw, 'skeleton', cc.toLowerCase(), 'rail.pbf'), ext = join(raw, 'pbf', `${RULES[cc].pbf}-latest.osm.pbf`);
  const pbf = existsSync(rail) && (!existsSync(ext) || statSync(rail).mtimeMs >= statSync(ext).mtimeMs) && !args.includes('--fetch') ? rail : ext;
  if (pbf === ext && (!existsSync(pbf) || args.includes('--fetch'))) {
    mkdirSync(join(raw, 'pbf'), { recursive: true });
    console.log(`${cc}: downloading ${RULES[cc].pbf}-latest.osm.pbf`);
    execFileSync('curl', ['-s', '-f', '-L', '--retry', '4', '-o', `${pbf}.part`, RULES[cc].url ?? `${EXTRACTS}/${RULES[cc].pbf}-latest.osm.pbf`], { stdio: 'inherit' }); renameSync(`${pbf}.part`, pbf);
  }
  const R = RULES[cc];
  prepareCountry(cc, pbf, join(raw, 'skeleton', cc.toLowerCase()), t => (t.admin_level === '2' && t['ISO3166-1'] === cc) || R.levels.includes(t.admin_level) || (R.ceremonial && t.boundary === 'ceremonial') || (R.one && t.admin_level === '6'), args.includes('--fetch'));
  closeBoundaries(cc, join(raw, 'skeleton', cc.toLowerCase()), join(raw, 'boundaries'));
  preparePlatforms(cc, pbf, join(raw, 'skeleton', cc.toLowerCase()), args.includes('--fetch'));
  prepareBridges(cc, pbf, join(raw, 'skeleton', cc.toLowerCase()), args.includes('--fetch'));
  // (France's régions for its TER names, and their small copy put in the shared raw store for any session's tools)
  if (cc === 'FR') { prepareRegions(cc, pbf, join(raw, 'skeleton', 'fr'), 4, args.includes('--fetch')); await keepRegions(cc, join(raw, 'skeleton', 'fr'), 4); }
}
if (args.includes('--cut')) process.exit(0);   // (only cut the extracts)

const M = 111320, r5 = v => Math.round(v * 1e5) / 1e5;
const dist = (a, b) => Math.hypot((b[0] - a[0]) * M, (b[1] - a[1]) * M * Math.cos(a[0] * Math.PI / 180));

// ---------------------------------------------------------------------------------------------------------------
// polygons, for which country and region a station is in: each ring's edges in bands of latitude, so a point is tested
// against the few edges its band holds
const BAND = 0.02;
function polygonOf(f) {
  const g = f.geometry, polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  const bands = new Map(); let w = 180, s = 90, e = -180, n = -90;
  for (const poly of polys) for (const ring of poly) for (let i = 1; i < ring.length; i++) {
    const [ax, ay] = ring[i - 1], [bx, by] = ring[i];
    w = Math.min(w, ax); e = Math.max(e, ax); s = Math.min(s, ay); n = Math.max(n, ay);
    for (let k = Math.floor(Math.min(ay, by) / BAND); k <= Math.floor(Math.max(ay, by) / BAND); k++) (bands.get(k) ?? bands.set(k, []).get(k)).push([ax, ay, bx, by]);
  }
  return { tags: f.properties, box: [w, s, e, n], bands };
}
const inPoly = (P, lat, lon) => {
  if (lon < P.box[0] || lon > P.box[2] || lat < P.box[1] || lat > P.box[3]) return false;
  let c = false; for (const [ax, ay, bx, by] of P.bands.get(Math.floor(lat / BAND)) ?? []) if ((ay > lat) !== (by > lat) && lon < (bx - ax) * (lat - ay) / (by - ay) + ax) c = !c;
  return c;
};

// ---------------------------------------------------------------------------------------------------------------
// 1. the stations and their regions
const net = JSON.parse(readFileSync(join(root, 'src/data/network/network.json'), 'utf8'));
const NOT_TRAINS = ['subway', 'light_rail', 'monorail', 'funicular', 'miniature', 'tram'];
const STATION = {
  GB: t => (t['ref:crs'] || /National Rail|NI Railways|Translink/i.test(`${t.network ?? ''};${t.operator ?? ''}`)),
  any: t => !(t.subway === 'yes' && t.train !== 'yes') && !(t.light_rail === 'yes' && t.train !== 'yes') && !(t.tram === 'yes' && t.train !== 'yes') && t.funicular !== 'yes',
};
const isStation = (cc, t) => (STATION[cc] ?? STATION.any)(t) && /^(station|halt)$/.test(t.railway ?? '') && !NOT_TRAINS.includes(t.station) && t['railway:preserved'] !== 'yes'
  && t.usage !== 'tourism' && !t.disused && t.name;
/** A region's id from its name, short: its first language's part, without the kind of region (Regierungsbezirk
 *  Stuttgart is de-stuttgart, Région de Bruxelles-Capitale - Brussels Hoofdstedelijk Gewest be-bruxelles-capitale). */
const regionSlug = n => slug(n.split(/ [-–\/] | \/ |\//)[0].replace(/^(Regierungsbezirk|Région de|Région|Region|Provincia di|Provincia de|Province de|Province|Provincie|Kanton|Canton|Département de la|Département de|Département|Land)\s+/i, '')) || slug(n);
const builtRegionByName = new Map(Object.entries(net.regions).map(([id, r]) => [r.name, id]));
// (with --add, the skeleton's stations as built places, their regions with their countries: tools/line/skeleton-merge.mjs)
const fixed = ADD ? fixedStations(SK, net, slug) : [];
const builtPlaces = Object.entries(net.places);
const stations = [], byId = new Map(), usedIds = new Set([...Object.keys(net.places), ...(ADD ? skeletonIds(SK, slug) : [])]), seenOsm = new Set();
const settlements = [], countryOfRegion = new Map(), regionLang = new Map();
const centre = g => {
  if (g.type === 'Point') return [g.coordinates[1], g.coordinates[0]];
  const pts = g.type === 'LineString' ? g.coordinates : g.type === 'Polygon' ? g.coordinates[0] : g.type === 'MultiPolygon' ? g.coordinates[0][0] : [];
  if (!pts.length) return null; let a = 0, b = 0; for (const [x, y] of pts) { a += y; b += x; } return [a / pts.length, b / pts.length];
};
/** Each country's national boundary, for where a line crosses from one to another. */
const NATIONS = [];
for (const cc of CCS) {
  const R = RULES[cc], dir = join(raw, 'skeleton', cc.toLowerCase()), country = COUNTRIES[cc];
  const polys = readAdmin(dir).filter(f => f.properties['@type'] === 'relation').map(polygonOf);
  const nation = polys.filter(p => p.tags.admin_level === '2' && p.tags['ISO3166-1'] === cc);
  for (const p of nation) NATIONS.push({ cc, p });
  // (of two boundaries at one level holding it, the smaller: Greater Manchester's combined authority, not North West England)
  const area = p => (p.box[2] - p.box[0]) * (p.box[3] - p.box[1]);
  const at = (lvl, lat, lon) => polys.filter(p => p.tags.admin_level === lvl && p.tags.boundary === 'administrative' && p.tags.name && inPoly(p, lat, lon)).sort((a, b) => area(a) - area(b))[0]?.tags.name;
  // the region by rule: Great Britain's as before (in England the ceremonial county, else the combined authority, else
  // the county; in Wales and Scotland the principal or council area; Northern Ireland as one); elsewhere the first of
  // the country's levels that holds it
  const regionName = (lat, lon) => {
    if (R.one) return R.one;
    if (cc === 'GB') {
      const n4 = at('4', lat, lon) ?? '', l6 = at('6', lat, lon);
      if (/Northern Ireland/.test(n4)) return 'Northern Ireland';
      if (/Wales|Scotland|Alba/.test(n4)) return l6 ?? n4.replace(/^.*\/ */, '');
      const cer = polys.find(p => p.tags.boundary === 'ceremonial' && p.tags.name && inPoly(p, lat, lon))?.tags.name;
      if (cer) return cer.replace(/ \(Ceremonial\)$/i, '');
      return at('5', lat, lon) ?? l6 ?? (n4 || null);
    }
    for (const l of R.levels) { const n = at(l, lat, lon); if (n) return n; }
    return null;
  };
  const regional = polys.filter(p => p.tags.boundary === 'administrative' && (R.one ? p.tags.admin_level === '6' : R.levels.includes(p.tags.admin_level)) && (!p.tags['ISO3166-2'] || p.tags['ISO3166-2'].startsWith(`${cc}-`)));
  // (a region's English name, for its id where its own has no letters to spell: 東京都, Tokyo)
  const enName = new Map(polys.filter(p => p.tags.name).map(p => [p.tags.name, p.tags['name:en'] ?? p.tags['int_name']]));
  const feats = readPoints(dir);
  let n0 = stations.length;
  const mine = [];
  for (const f of feats) {
    const t = f.properties, key = `${t['@type']}/${t['@id']}`;
    if (t.place && t['@type'] === 'node') { const [lat, lon] = centre(f.geometry); settlements.push({ kind: t.place, lat, lon, pop: parseInt(String(t.population ?? '').replace(/[, ]/g, ''), 10) || 0, name: t.name, en: t['name:en'], local: R.names.filter(k => /^name:/.test(k)).map(k => t[k]).filter(Boolean) }); continue; }
    if (!t.railway || !isStation(cc, t) || seenOsm.has(key)) continue;
    const c = centre(f.geometry); if (!c) continue;
    // in the country: inside its national boundary, else (a boundary the extract can't close, as the Netherlands' with
    // its islands in the Caribbean) inside one of the regions its rule reads
    if (nation.length ? !nation.some(p => inPoly(p, c[0], c[1])) : !regional.some(p => inPoly(p, c[0], c[1]))) continue;
    mine.push([key, t, c]);
  }
  for (const [key, t0, [lat, lon]] of mine.sort((a, b) => a[0].localeCompare(b[0]))) {
    // a name in two languages (Norwegian and Sámi, "Bodø - Bådåddjo") shown in the one the signs lead with
    const lead = (R.local ?? []).map(k => t0[k]).find(n => n && n !== t0.name && t0.name.startsWith(n) && /^\s*[-–/]\s*\S/.test(t0.name.slice(n.length)));
    const t = lead ? { ...t0, name: lead, whole: t0.name } : t0;
    const rname = regionName(lat, lon) ?? (cc === 'GB' ? 'England' : country && cc);
    const region = builtRegionByName.get(rname) ?? (cc === 'GB' ? slug(rname) : `${cc.toLowerCase()}-${regionSlug(rname) || regionSlug(enName.get(rname) ?? '') || slug(String(enName.get(rname) ?? rname)) || 'x'}`);
    countryOfRegion.set(region, cc);
    regionLang.set(region, (R.lang ?? []).find(([re]) => re.test(rname))?.[1] ?? country.lang);
    // a built place: within 150 m, or 400 m with a name one contains the other of
    // (an id from the name's letters, else, for a name in a script with none to spell (東京, 서울, 臺北), its romanised
    // name: name:en, then the country's Latin forms, then int_name; else its OSM element)
    // (a station's id by the country's own romanisation where its rule names one, Ukraine's: Київ kyiv)
    const sn = slug(R.romanise === 'uk' ? ukrainian(t.name ?? '') : t.name) || slug(t['name:en'] ?? t['name:ja-Latn'] ?? t['name:ja_rm'] ?? t['name:ko-Latn'] ?? t['name:zh-Latn-pinyin'] ?? t.int_name ?? '') || `st-${key.replace(/\D/g, '')}`, b = builtPlaces.find(([id, p]) => { const d = dist([lat, lon], [p.lat, p.lon]), bn = slug(p.name); return net.regions[p.region] && p.kind === 'station' && (d < 150 || (d < 400 && (sn.includes(bn) || bn.includes(sn) || sn.includes(id)))); });
    let id = b?.[0];
    if (!id) {
      id = sn;
      // (told apart by its region: by name, or where the name has no letters to spell (東京都), by the region's id)
      const rs = slug(rname) || region.replace(/^[a-z]{2}-/, '');
      if (usedIds.has(id)) id = `${sn}-${slug(t['ref:crs'] ?? '') || rs}`;
      for (let k = 2; usedIds.has(id); k++) id = `${sn}-${rs}-${k}`;
      usedIds.add(id);
    }
    if (byId.has(id)) continue;
    const alt = [...new Set([...R.names, 'whole'].map(k => t[k]).filter(nm => nm && nm !== t.name).flatMap(nm => nm.split(';').map(x => x.trim())))];
    const ele = Number.parseFloat(String(t.ele ?? '').replace(',', '.'));
    const s = { id, built: !!b, name: b ? b[1].name : t.name, lat: r5(lat), lon: r5(lon), region: b ? b[1].region : region, regionName: b ? net.regions[b[1].region].name : rname, cc, area: region, areaName: rname,
      code: t['ref:crs'] ?? '', alt, osm: key, keyName: sn, ...(Number.isFinite(ele) && ele > -500 && ele < 5000 ? { ele: Math.round(ele) } : {}),
      // which of two close stations stands for both: a built one, then the main line's (station=train), one with a
      // national code, a station before a halt, the shorter name
      rank: (b ? 1e6 : 0) + (t.station === 'train' ? 1e5 : 0) + (t['ref:crs'] || t.uic_ref ? 1e4 : 0) + (t.railway === 'station' ? 1e3 : 0) - t.name.length };
    stations.push(s); byId.set(id, s); seenOsm.add(key);
  }
  console.log(`${cc}: ${stations.length - n0} stations, ${polys.length} boundaries`);
}
// a station outside every region's boundary (Ryde Pier Head, out on its pier): the region of the nearest that isn't
for (const s of stations.filter(x => (x.regionName === x.cc || ['England', 'Wales', 'Scotland'].includes(x.regionName)) && !x.built)) {
  const n = stations.filter(x => x.cc === s.cc && x.regionName !== x.cc && !['England', 'Wales', 'Scotland'].includes(x.regionName)).sort((a, b) => dist([s.lat, s.lon], [a.lat, a.lon]) - dist([s.lat, s.lon], [b.lat, b.lon]))[0];
  if (n) { s.region = n.region; s.regionName = n.regionName; }
}
// (with --add, the skeleton's stations near the new countries, for their lines' stops over the border: built ones)
if (ADD) { const box = boxOf(stations, 0.5); for (const f of fixed) if (!byId.has(f.id) && f.lat > box[0] && f.lat < box[2] && f.lon > box[1] && f.lon < box[3]) { stations.push(f); byId.set(f.id, f); } }
// close pairs and duplicates, by the built places' rule: a station within 150 m of another, or 400 m with a name one
// contains the other of (Gare de Lyon's three nodes; Paris Austerlitz and Paris Austerlitz RER), or a station named only
// for what it is, is that one. And one station, one place: OSM maps some twice (a station node and its Elizabeth line
// node, a copy left behind), so two within 400 m are one when they share a code, or a name, or one's other names hold
// the other's ("London Paddington", also "Paddington"); the one that knows both names is kept. Two stations whose names
// only overlap stay two (Catford and Catford Bridge, the St Budeaux pair: different lines' stations side by side)
{
  const keep = [], kg = new Map(), KG = 0.01, merged = [];
  // (a station named only for what it is, as Frankfurt's and Munich's "Hauptbahnhof (tief)", is the named one beside it)
  const sameName = (a, b) => (a.code && a.code === b.code) || a.name === b.name || a.alt.includes(b.name) || b.alt.includes(a.name);
  const generic = x => /^(hauptbahnhof|hbf|bahnhof|bf|gare|station|stazione|estacion|centraal|centrale|central)$/.test(slug(x.name.replace(/\(.*?\)/g, '')).replace(/-/g, ''));
  for (const s of [...stations].sort((a, b) => b.rank - a.rank + (generic(a) ? 1e7 : 0) - (generic(b) ? 1e7 : 0) || a.osm.localeCompare(b.osm))) {
    const i0 = Math.floor(s.lat / KG), j0 = Math.floor(s.lon / KG);
    let twin = null;
    for (let i = i0 - 1; i <= i0 + 1 && !twin; i++) for (let j = j0 - 1; j <= j0 + 1 && !twin; j++) for (const k of kg.get(`${i},${j}`) ?? []) {
      const d = dist([s.lat, s.lon], [k.lat, k.lon]); if (d < 150 || (d < 400 && (k.keyName.includes(s.keyName) || s.keyName.includes(k.keyName) || generic(s) || generic(k) || sameName(s, k)))) { twin = k; break; }
    }
    // (of two names one contains, the shorter stands for both: München Hbf, not München Hbf Gleis 5-10; of two the same
    // station, the one knowing both names)
    if (twin && !twin.built && ((twin.keyName !== s.keyName && twin.keyName.includes(s.keyName) && !sameName(s, twin)) || (sameName(s, twin) && s.alt.includes(twin.name) && !twin.alt.includes(s.name)))) {
      merged.push([twin.id, s.id]);
      keep[keep.indexOf(twin)] = s; const l = kg.get(`${Math.floor(twin.lat / KG)},${Math.floor(twin.lon / KG)}`); l[l.indexOf(twin)] = s; continue;
    }
    if (twin && !(s.built && twin.built)) { merged.push([s.id, twin.id]); continue; }
    keep.push(s); const key = `${i0},${j0}`; (kg.get(key) ?? kg.set(key, []).get(key)).push(s);
  }
  const gone = new Set(merged.map(m => m[0]));
  for (let i = stations.length - 1; i >= 0; i--) if (gone.has(stations[i].id)) { byId.delete(stations[i].id); stations.splice(i, 1); }
  console.log(`${merged.length} close pairs and duplicates merged`);
}
console.log(`${stations.length} stations (${stations.filter(s => s.built).length} built already)`);
// the settlement round each station, a size hint for the town the scenery draws: OSM's nearest place node (city or
// town within 4 km, suburb, village or hamlet within 1.5 km, the biggest kind first) and its population where tagged
const KINDS = ['city', 'town', 'suburb', 'village', 'hamlet'], REACH = { city: 4000, town: 4000, suburb: 1500, village: 1500, hamlet: 1500 };
const SG = 0.05, sgrid = new Map();
for (const p of settlements) { const key = `${Math.floor(p.lat / SG)},${Math.floor(p.lon / SG)}`; (sgrid.get(key) ?? sgrid.set(key, []).get(key)).push(p); }
const settlementOf = (lat, lon) => {
  const i0 = Math.floor(lat / SG), j0 = Math.floor(lon / SG), near = [];
  for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = j0 - 1; j <= j0 + 1; j++) for (const p of sgrid.get(`${i},${j}`) ?? []) { const d = dist([lat, lon], [p.lat, p.lon]); if (d <= REACH[p.kind]) near.push([p, d]); }
  // the biggest kind in reach, the nearest of that kind
  near.sort((a, b) => KINDS.indexOf(a[0].kind) - KINDS.indexOf(b[0].kind) || a[1] - b[1]);
  return near[0]?.[0] ?? null;
};
const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
let english = 0;
for (const s of stations) {
  const p = settlementOf(s.lat, s.lon);
  // (the population to two figures: a size hint)
  const pop = p?.pop ? Number(p.pop.toPrecision(2)) : 0;
  s.settlement = p ? (pop ? [p.kind, pop] : [p.kind]) : null;
  // the town's English name in the station's (Köln Hbf, Cologne Hbf; Bruxelles-Central, Brussels-Central), where the
  // station has none of its own and its town's differs: searched by, never shown
  if (s.cc === 'GB' || !p?.en || s.alt.length && s.alt.some(a => a === s.name.replace(p.name, p.en))) continue;
  for (const local of [p.name, ...p.local].filter(n => n && n !== p.en)) {
    const re = new RegExp(`(^|[^\\p{L}])${escRe(local)}(?=$|[^\\p{L}])`, 'u');
    for (const nm of [s.name, ...s.alt]) if (re.test(nm)) { const e = nm.replace(re, `$1${p.en}`); if (!s.alt.includes(e) && e !== s.name) { s.alt.push(e); english++; } }
    if (english && s.alt.some(a => a.includes(p.en))) break;
  }
}
console.log(`${settlements.length} settlements; ${stations.filter(s => s.settlement).length} stations with one; ${english} English names by their town's`);
// a grid of stations, for matching stops and the stations a line runs through
const G = 0.01, grid = new Map();
for (const s of stations) { const k = `${Math.floor(s.lat / G)},${Math.floor(s.lon / G)}`; (grid.get(k) ?? grid.set(k, []).get(k)).push(s); }
const near = (lat, lon, r) => {
  const out = [], i0 = Math.floor(lat / G), j0 = Math.floor(lon / G), n = Math.ceil(r / (G * M * 0.6));
  for (let i = i0 - n; i <= i0 + n; i++) for (let j = j0 - n; j <= j0 + n; j++) for (const s of grid.get(`${i},${j}`) ?? []) { const d = dist([lat, lon], [s.lat, s.lon]); if (d <= r) out.push([s, d]); }
  return out.sort((a, b) => a[1] - b[1]);
};

// ---------------------------------------------------------------------------------------------------------------
// 2. the lines
const routesFile = join(raw, 'skeleton', `routes-${CCS.map(c => c.toLowerCase()).sort().join('-')}.opl`);
mergeRoutes(CCS.map(cc => join(raw, 'skeleton', cc.toLowerCase())), routesFile);
const { rels: rels0, ways, nodes } = await readRoutes(routesFile);
// the countries' named bridge outlines, in a grid of hundredths of a degree by their bounds
const bridgeCells = new Map();
let bridgeCount = 0;
for (const cc of CCS) for (const f of readBridges(join(raw, 'skeleton', cc.toLowerCase()))) {
  const P = polygonOf(f); bridgeCount++;
  for (let i = Math.floor(P.box[1] * 100); i <= Math.floor(P.box[3] * 100); i++) for (let j = Math.floor(P.box[0] * 100); j <= Math.floor(P.box[2] * 100); j++) (bridgeCells.get(`${i},${j}`) ?? bridgeCells.set(`${i},${j}`, []).get(`${i},${j}`)).push(P);
}
console.log(`${bridgeCount} named bridge outlines`);
/** The name of the bridge outline a stretch of track (points i0 to i1) runs over: the one holding most of its points,
 *  in the country's name or its English one; '' where none. */
function bridgeAt(P, i0, i1) {
  const votes = new Map(), step = Math.max(1, Math.floor((i1 - i0) / 12));
  for (let i = i0; i <= i1; i += step) { const [lat, lon] = P[i]; for (const b of bridgeCells.get(`${Math.floor(lat * 100)},${Math.floor(lon * 100)}`) ?? []) if (inPoly(b, lat, lon)) votes.set(b, (votes.get(b) ?? 0) + 1); }
  const best = [...votes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  return best ? (best.tags.name ?? best.tags['name:en'] ?? '') : '';
}
/** A chainage along the fine track (points P, chainage ss) as the same point's along the line kept of it (`keep`, the
 *  points `kept`), measured as the page measures the line it decodes: between two kept points, in proportion. */
function chainageOn(P, ss, keep, kept) {
  const dec = decodeLine(encodeLine(kept)), idx = [], kc = [0];
  for (let i = 0; i < P.length; i++) if (keep[i]) idx.push(i);
  for (let k = 1; k < dec.length; k++) kc.push(kc[k - 1] + metres(dec[k - 1], dec[k]));
  return s => {
    if (s <= ss[idx[0]]) return 0;
    let lo = 0, hi = idx.length - 1; if (s >= ss[idx[hi]]) return kc[hi] + (s - ss[idx[hi]]);
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (ss[idx[m]] <= s) lo = m; else hi = m; }
    const a = ss[idx[lo]], b = ss[idx[hi]]; return kc[lo] + (kc[hi] - kc[lo]) * ((s - a) / ((b - a) || 1));
  };
}
/** Where a track (points P, chainage ss) crosses from one country built to another, by their national boundaries:
 *  [chainage, the country left, the country entered], each found to a metre or so between the last point in one and
 *  the first in the next (a stretch outside every country built, the sea or one not built, left to the next it enters),
 *  and a crossing out and back within 300 m dropped (a line along the border, the boundary's precision). */
function bordersOf(P, ss) {
  const inNation = (lat, lon, hint) => (hint && inPoly(hint.p, lat, lon) ? hint : NATIONS.find(n => inPoly(n.p, lat, lon)) ?? null);
  const at = (s, i0, i1) => { let i = i0; while (i < i1 && ss[i + 1] < s) i++; const t = (s - ss[i]) / ((ss[i + 1] - ss[i]) || 1); return [P[i][0] + (P[i + 1][0] - P[i][0]) * t, P[i][1] + (P[i + 1][1] - P[i][1]) * t]; };
  const out = []; let cur = null, ci = -1;
  for (let i = 0; i < P.length; i++) {
    const n = inNation(P[i][0], P[i][1], cur); if (!n) continue;
    if (cur && n.cc !== cur.cc) {
      let lo = ss[ci], hi = ss[i];
      for (let k = 0; k < 24 && hi - lo > 1; k++) { const m = (lo + hi) / 2, [la, lo2] = at(m, ci, i); if (inPoly(cur.p, la, lo2)) lo = m; else hi = m; }
      out.push([Math.round((lo + hi) / 2), cur.cc, n.cc]);
    }
    cur = n; ci = i;
  }
  for (let k = 1; k < out.length; k++) if (out[k][2] === out[k - 1][1] && out[k][0] - out[k - 1][0] < 300) { out.splice(k - 1, 2); k = Math.max(0, k - 2); }
  return out;
}
const rels2 = rels0.filter(r => r.tags.route === 'train' && r.tags.type === 'route').sort((a, b) => a.id - b.id);
console.log(`${rels2.length} route relations, ${ways.size} ways, ${nodes.size} member nodes`);

const mph = v => { if (!v) return null; const m = String(v).match(/^(\d+(?:\.\d+)?)\s*(mph)?/); if (!m) return null; return m[2] ? +m[1] : Math.round(+m[1] / 1.609); };
const wired = t => t.electrified === undefined ? null : !['no', 'none'].includes(t.electrified);

/** A name in a script with no letters to spell, as its station's is compared: without spaces or the word for station
 *  after it (서울역 and 서울, 東京駅 and 東京, 臺北車站 and 臺北 are one). */
const ownKey = n => (n ? n.replace(/\s+/g, '').replace(/(火車站|火车站|車站|车站|역|駅|站)$/u, '') : '');
/** A stop's station: one of that name within 1.5 km (by its letters, else in its own script), else the nearest within
 *  400 m. */
function stationOf(lat, lon, name) {
  const cands = near(lat, lon, 1500), sn = name && slug(name.replace(/\b(platform|platforms|quai|gleis|bahnsteig|spoor|binario|vía|via) .*$/i, '')), nk = !sn && ownKey(name);
  // (|| between them, not ??: a name with no letters gives '' here, which must fall through to the next way, not stand)
  return (sn && cands.find(([s]) => s.keyName === sn || slug(s.name) === sn || sn.startsWith(s.keyName) || s.keyName.startsWith(sn))?.[0])
    || (nk && cands.find(([s]) => ownKey(s.name) === nk)?.[0]) || cands.find(([, d]) => d <= 400)?.[0] || null;
}

/** A relation's member ways as a graph of nodes: neighbours with the metres and the way between. */
function graphOf(rel) {
  const adj = new Map(), pos = new Map();
  for (const m of rel.members) {
    if (m.type !== 'way' || /platform|stop/.test(m.role ?? '')) continue;
    const w = ways.get(m.ref); if (!w?.geometry || !w.nodes) continue;
    for (let i = 0; i < w.nodes.length; i++) {
      pos.set(w.nodes[i], [w.geometry[2 * i], w.geometry[2 * i + 1]]);
      if (i) { const a = w.nodes[i - 1], b = w.nodes[i], d = dist(pos.get(a), pos.get(b));
        (adj.get(a) ?? adj.set(a, []).get(a)).push([b, d, w.id]); (adj.get(b) ?? adj.set(b, []).get(b)).push([a, d, w.id]); }
    }
  }
  return { adj, pos };
}
/** A tunnel's or a bridge's name from its way: `tunnel:name` or `bridge:name`, else the way's own name (or its English
 *  one) where it names a structure in the country's words (Galleria di San Donato, Viadotto sul Paglia, Ponte della
 *  Libertà, Rosshaupttunnel, Pont de la Mulatière, Most na Drini), never a line's name ("Ferrovia Firenze-Roma"). */
const TUNNEL_WORD = /tunnel|galleria|t[uú]nel|tunneli|alag[uú]t|tunelis|tunnelen|σήραγγα|тун+ел|t[uü]nel|トンネル|터널|隧道/i;
const BRIDGE_WORD = /bridge|viaduct|viadott|viadukt|viaduc|ponte|\bpont\b|puente|br[uü]cke|\bbrug|\bbro(en|n)?\b|silta|h[ií]d\b|\bmost\b|γέφυρα|мост|k[oö]pr[uü]|viyad[uü]k|橋|교|鐵橋|高架/i;
function structureName(tg, k) {
  const own = k === 'tunnel' ? tg['tunnel:name'] : tg['bridge:name'], word = k === 'tunnel' ? TUNNEL_WORD : BRIDGE_WORD;
  return own ?? [tg.name, tg['name:en']].find(n => n && word.test(n)) ?? '';
}
/** Every railway way of the countries' cut (all their train routes' tracks), as one graph, made once: where a
 *  relation's own ways don't join between two of its stops (Firenze to Roma in the Nightjet's, its ways in two pieces),
 *  the track is found through the rest of the railway instead of crossed straight. Nodes in a grid for the nearest. */
let RAIL = null;
const RAIL_WAY = /^(rail|narrow_gauge|light_rail|preserved|construction)$/;
function railGraph() {
  if (RAIL) return RAIL;
  const adj = new Map(), pos = new Map(), cells = new Map();
  for (const w of ways.values()) {
    if (!w.geometry || !w.nodes || !RAIL_WAY.test(w.tags?.railway ?? '')) continue;
    for (let i = 0; i < w.nodes.length; i++) {
      const n = w.nodes[i], p = [w.geometry[2 * i], w.geometry[2 * i + 1]];
      if (!pos.has(n)) { pos.set(n, p); const c = `${Math.floor(p[0] * 50)},${Math.floor(p[1] * 50)}`; (cells.get(c) ?? cells.set(c, []).get(c)).push(n); }
      if (i) { const a = w.nodes[i - 1], d = dist(pos.get(a), pos.get(n)); (adj.get(a) ?? adj.set(a, []).get(a)).push([n, d, w.id]); (adj.get(n) ?? adj.set(n, []).get(n)).push([a, d, w.id]); }
    }
  }
  RAIL = { adj, pos, cells };
  return RAIL;
}
/** The rail graph's node nearest a point within `r` m (the grid's cells are a fiftieth of a degree), or null. */
/** The middles of the countries' mapped platforms (OSM's railway=platform, cut with the rail: platforms.geojsonseq),
 *  in cells, for the platform nearest a station. */
let PLATS = null;
function platformNear(lat, lon, r = 400, within = null) {
  if (!PLATS) {
    PLATS = new Map();
    for (const cc of CCS) {
      const f = join(raw, 'skeleton', cc.toLowerCase(), 'platforms.geojsonseq'); if (!existsSync(f)) continue;
      for (const l of readFileSync(f, 'utf8').split('\n')) {
        if (!l.includes('"railway":"platform"')) continue;
        const g = JSON.parse(l.replace(/^\x1e/, '')).geometry, ring = g.type === 'LineString' ? g.coordinates : g.type === 'Polygon' ? g.coordinates[0] : g.type === 'MultiPolygon' ? g.coordinates[0][0] : null;
        if (!ring?.length) continue;
        // (each vertex filed with its platform's middle: a platform is near a point by its outline, and is gone to by its middle)
        const c = [ring.reduce((a, q) => a + q[1], 0) / ring.length, ring.reduce((a, q) => a + q[0], 0) / ring.length];
        for (const [lo, la] of ring) { const key = `${Math.floor(la * 50)},${Math.floor(lo * 50)}`; (PLATS.get(key) ?? PLATS.set(key, []).get(key)).push([la, lo, c]); }
      }
    }
  }
  const i0 = Math.floor(lat * 50), j0 = Math.floor(lon * 50); let b = null, bd = r;
  for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = j0 - 1; j <= j0 + 1; j++) for (const [la, lo, c] of PLATS.get(`${i},${j}`) ?? []) { if (within && dist(within.at, c) > within.r) continue; const d = dist([lat, lon], [la, lo]); if (d < bd) { bd = d; b = c; } }
  return b;
}
/** Where a relation's track ends more than 30 m from its end station's nearest mapped platform (its ways stop before the
 *  station's tracks: St Valentin's 368 m short, Summerau's 107 m): the way through the railway between the track's end and
 *  the track nearest that platform's middle, no more than 1.5 km, from there to the end (`toStation` false) or from the
 *  end to there; else null (no platform mapped, or none found nearer). */
function runOn(station, end, toStation = false, tail = [end]) {
  // (not where the track already passes within 30 m of any of the station's mapped platforms' outlines: one beside its
  // own is home, and one running on past it would turn back; else to the middle of the platform nearest the track's end
  // of those round the station)
  if (tail.some(q => platformNear(q[0], q[1], 30, { at: station, r: 500 }))) return null;
  const pf = platformNear(end[0], end[1], 600, { at: station, r: 500 }); if (!pf) return null;
  const a = railNear(pf[0], pf[1], 40), b = railNear(end[0], end[1], 30); if (!a || !b || a === b) return null;
  const G = railGraph(); if (dist(G.pos.get(a), pf) >= dist(end, pf)) return null;
  return toStation ? shortest(G, b, a, 1500) : shortest(G, a, b, 1500);
}
function railNear(lat, lon, r = 400) {
  const G = railGraph(), i0 = Math.floor(lat * 50), j0 = Math.floor(lon * 50); let b = null, bd = r;
  for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = j0 - 1; j <= j0 + 1; j++) for (const n of G.cells.get(`${i},${j}`) ?? []) { const d = dist([lat, lon], G.pos.get(n)); if (d < bd) { bd = d; b = n; } }
  return b;
}
/** The shortest way between two nodes of the graph: [node, way it came by] in order, or null; with `max`, none
 *  longer than that (m), so a search through the whole railway stops once it's gone too far. */
function shortest(g, from, to, max = Infinity) {
  if (from === to) return [[from, null]];
  const best = new Map([[from, 0]]), prev = new Map(), heap = [[0, from]];
  const push = x => { heap.push(x); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= x[0]) break; heap[i] = heap[p]; i = p; } heap[i] = x; };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < (m === i ? last[0] : heap[m][0])) m = l; if (r < heap.length && heap[r][0] < (m === i ? last[0] : heap[m][0])) m = r; if (m === i) break; heap[i] = heap[m]; i = m; } heap[i] = last; } return top; };
  while (heap.length) {
    const [d, n] = pop(); if (d > (best.get(n) ?? Infinity)) continue;
    if (n === to || d > max) break;
    for (const [m, w, way] of g.adj.get(n) ?? []) { const e = d + w; if (e < (best.get(m) ?? Infinity)) { best.set(m, e); prev.set(m, [n, way]); push([e, m]); } }
  }
  if (!prev.has(to)) return null;
  const out = []; let n = to; while (n !== from) { const [p, way] = prev.get(n); out.unshift([n, way]); n = p; } out.unshift([from, null]);
  return out;
}
const nearestNode = (g, lat, lon) => { let b = null, bd = Infinity; for (const [n, p] of g.pos) { const d = dist([lat, lon], p); if (d < bd) { bd = d; b = n; } } return bd < 800 ? b : null; };

/** The stations along a relation's ways (within 60 m of its nodes, and the stops it does have, wherever they stand by
 *  it), in order along the way between the two furthest apart. */
function lineStations(g, have = []) {
  const found = new Set(have);
  // (every node: a terminus a few dozen metres off the line, Ljubljana, is one of the ends)
  for (const p of g.pos.values()) for (const [s] of near(p[0], p[1], 60)) found.add(s);
  const st = [...found]; if (st.length < 2) return [];
  let a = st[0], b = st[1], far = -1;
  for (const x of st) for (const y of st) { const d = dist([x.lat, x.lon], [y.lat, y.lon]); if (d > far) { far = d; a = x; b = y; } }
  // the west or north end first, so the same line always comes out the same way round
  if (a.lon > b.lon) [a, b] = [b, a];
  const na = nearestNode(g, a.lat, a.lon), nb = nearestNode(g, b.lat, b.lon), path = na && nb ? shortest(g, na, nb) : null;
  if (!path) return [];
  const at = new Map(); let sAt = 0;
  const own = new Map(have.map(s => [s, [Infinity, 0]]));
  path.forEach(([n], i) => {
    const p = g.pos.get(n); if (i) sAt += dist(g.pos.get(path[i - 1][0]), p);
    for (const [s] of near(p[0], p[1], 60)) if (!at.has(s)) at.set(s, sAt);
    for (const [s, o] of own) { const d = dist([s.lat, s.lon], p); if (d < o[0]) own.set(s, [d, sAt]); }
  });
  for (const [s, [d, sA]] of own) if (!at.has(s) && d < 800) at.set(s, sA);
  return [...at.entries()].sort((x, y) => x[1] - y[1]).map(([s]) => s);
}
/** Douglas-Peucker in metres, keeping the indices asked. */
function simplify(pts, tol, keepIdx) {
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1; for (const i of keepIdx) keep[i] = 1;
  const k = Math.cos(pts[0][0] * Math.PI / 180), xy = pts.map(([a, b]) => [b * M * k, a * M]);
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(); if (b - a < 2) continue;
    const [ax, ay] = xy[a], [bx, by] = xy[b], dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1;
    let far = -1, at = -1;
    for (let i = a + 1; i < b; i++) { const [px, py] = xy[i], t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2)), d = Math.hypot(px - ax - t * dx, py - ay - t * dy); if (d > far || keep[i]) { if (keep[i]) { far = Infinity; at = i; break; } far = d; at = i; } }
    if (far > tol) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  return keep;
}
/** Runs of a value along the line: [chainage, value] where it changes, a run shorter than `min` m taking the one before. */
function runs(vals, ss, min) {
  const out = [];
  for (let i = 0; i < vals.length; i++) { const v = vals[i]; if (v === null || v === undefined) continue; if (!out.length || out[out.length - 1][1] !== v) out.push([Math.round(ss[i]), v]); }
  if (!out.length) return out;
  out[0][0] = 0;
  return out.filter((r, i) => i === 0 || i === out.length - 1 || out[i + 1][0] - r[0] >= min || r[1] === out[i - 1][1]).filter((r, i, a) => i === 0 || r[1] !== a[i - 1][1]);
}

// the line's type: high speed, intercity or regional, from the relation's service and the trains' names
// (highspeed=yes or a TGV network is high speed, an international service long; a TER, Transilien or service=regional
// stays regional however far it runs, never promoted by the distance rule below: cities' finding, 7 December)
const kindOf = t => {
  const net = t.network ?? '', s = `${t.name ?? ''} ${t.brand ?? ''} ${t.operator ?? ''} ${t.ref ?? ''} ${net}`;
  if (t.highspeed === 'yes' || /\bTGV\b/.test(net)) return 'fast';
  if (/\bTER\b|Transilien/.test(`${net} ${t.brand ?? ''} ${t.name ?? ''}`) || t.service === 'regional') return 'regional!';
  if (/international/.test(t.service ?? '')) return 'long';
  if (/high_speed/.test(t.service ?? '') || /Pendolino|Avanti|Azuma|LNER|Lumo|\bTGV|inOui|OUIGO|\bICE\b|Eurostar|Thalys|Railjet|\bRJX?\b|Frecciarossa|Frecciargento|Italo|\bAVE\b|Avlo|Iryo|Lyria|新幹線|Shinkansen|\bKTX\b|\bSRT\b|高鐵|高速鐵路|High Speed Rail|\bTHSR\b/i.test(s)) return 'fast';
  if (/long_distance|night/.test(t.service ?? '') || /Intercity|InterCity|Intercités|EuroCity|EuroNight|Nightjet|CrossCountry|Caledonian Sleeper|Night Riviera|TransPennine|\bI[CR]N?\b|\bE[CN]\b|InterRegio|Frecciabianca|Alvia|Euromed|Snälltåget/i.test(s)) return 'long';
  return 'regional';
};
// a sleeper (a night train over a long way: the Caledonian Sleeper, a Nightjet or EuroNight, the Intercités de nuit, the
// night train to Narvik), by its tags or its name; it runs once a night, its times true, to arrive in the morning. A
// short night line (the Dutch Nachtnet) runs through the small hours instead.
const SLEEPER = /Sleeper|Nightjet|EuroNight|Night Riviera|Intercités de nuit|Nattåg|Nattog|Nachtzug|nocny|Juna PYO|^(?:NJ|EN)\b/i;
// (France's ICN is the Intercités de nuit; Croatia's is a tilting train by day)
const nightOf = (t, total, cc) => (t.by_night === 'only' || (cc === 'FR' && /^ICN\b/.test(`${t.name ?? ''} ${t.ref ?? ''}`)) || SLEEPER.test(`${t.name ?? ''}|${t.description ?? ''}|${t.brand ?? ''}|${t.operator ?? ''}`) || SLEEPER.test(t.ref ?? '')
  || /night/.test(t.service ?? '') ? (total >= 250_000 || !/night/.test(t.service ?? '') || t.by_night === 'only' ? 'sleeper' : 'night') : null);
/** A sleeper leaves once a night to arrive about half past seven (between 18:00 and 23:45), a little either side by its id. */
const sleeperDep = (run, pid) => { const d = (((7 * 60 + 30 - run) % 1440) + 1440) % 1440, t = d < 12 * 60 ? 23 * 60 + 45 : Math.min(23 * 60 + 45, Math.max(18 * 60, d)), m = Math.max(18 * 60, t - (hash(pid) % 25)); return { hours: [Math.floor(m / 60), Math.floor(m / 60)], minutes: [m % 60] }; };
// who runs it: OSM's operator as it is now (an infrastructure manager named as operator gives way to the brand); a
// national operator's fast and intercity trains under their own names (SNCF's TGV INOUI, OUIGO and Intercités, DB's
// Fernverkehr)
const LEGAL = /,?\s+(GmbH|AG|S\.?p\.?A\.?|S\.?A\.?|B\.?V\.?|N\.?V\.?|Ltd\.?|plc|A\/S|SE|mbH)$/i;
const opOf = (t, kind, cc, night) => {
  // (a night train runs under its brand where the map gives one: NJ 295 is brand=ÖBB Nightjet, operator=DB
  // Fernverkehr;ÖBB-Personenverkehr AG;Trenitalia, so it's a Nightjet, not DB's; European Sleeper likewise)
  const o0 = (night ? [t.brand, t.operator] : [t.operator, t.brand]).map(x => x?.split(';')[0].trim()).find(x => x && !INFRA.test(x));
  if (!o0) return cc === 'GB' ? 'National Rail' : COUNTRIES[cc].operator;
  // as passengers know it: without its company's legal form, a national operator's regional arms as one (DB Regio NRW)
  const o1 = OPERATORS[o0] ?? o0.replace(LEGAL, ''), o = OPERATORS[o1] ?? (/^DB Regio\b/.test(o1) ? 'DB Regio' : /^Soci[ée]t[ée] Nationale des Chemins de fer Luxembourgeois$/i.test(o1) ? 'CFL' : o1);
  if (kind !== 'regional' && /^SNCF$/i.test(o)) return /ouigo/i.test(`${t.brand} ${t.name}`) ? 'OUIGO' : kind === 'fast' ? 'TGV INOUI' : 'Intercités';
  if (kind !== 'regional' && /^(DB|Deutsche Bahn)$/i.test(o)) return 'DB Fernverkehr';
  if (kind === 'regional' && /^SNCF$/i.test(o)) return 'TER';
  return OPERATOR_NOW[o] ?? o;
};
// a French regional train is the TER of the région holding most of its stops (ties to its first stop's; OSM's network
// tag is left be: Narbonne to Avignon is Occitanie's though tagged Provence-Alpes-Côte d'Azur's), one rule with the
// built lines (tools/line/regions.mjs)
const frRegion = existsSync(join(raw, 'skeleton', 'fr', 'regions-4.geojsonseq')) ? regionAt(join(raw, 'skeleton', 'fr'), 4) : null;
// (Île-de-France's are Transilien: SNCF runs no TER of its own there)
const terOf = (op, stops) => (op === 'TER' && frRegion ? (r => (!r ? op : r === 'Île-de-France' ? 'Transilien' : `TER ${r}`))(mostOf(frRegion, stops.filter(s => s.cc === 'FR').map(s => [s.lat, s.lon]))) : op);
/** When a pattern's trains leave: a sleeper once a night, a night line hourly through the small hours, any other at set
 *  minutes past each hour through the day, the last in by half past midnight. */
const timesFor = (night, every, pid, run, kind) => {
  if (night === 'sleeper') return sleeperDep(run, pid);
  const off = hash(pid) % every, minutes = []; for (let m = off; m < 60; m += every) minutes.push(m);
  // (the last train of the day in by half past midnight, as real last trains are: the night is the sleepers')
  const [h0, h1] = night === 'night' ? [0, 5] : kind === 'regional' ? [6, 23] : [7, 21];
  return { minutes, hours: night === 'night' ? [h0, h1] : [h0, Math.max(h0, Math.min(h1, Math.floor((24 * 60 + 30 - (run || 0) - minutes[minutes.length - 1]) / 60)))] };
};
/** A short sleeper (Prague to Vienna, four hours at line speed) takes the night as real ones do, easing along and
 *  standing at its calls: its calls spread in proportion to about seven hours (a little either side by its id), so it
 *  leaves late and arrives at dawn. */
const padSleeper = (calls, pid) => {
  const run = calls[calls.length - 1][1], want = 400 + (hash(`${pid}:pad`) % 50); if (!(run > 0) || run >= want) return;
  const f = want / run; let prev = 0;
  for (let k = 1; k < calls.length; k++) { const c = calls[k], arr = Math.max(prev + 1, Math.round(c[1] * f)), dep = c[2] < 0 ? -1 : Math.max(arr, Math.round(c[2] * f)); c[1] = arr; c[2] = dep; prev = dep < 0 ? arr : dep; }
};
/** The generic sleeper's coaches, until a particular one is drawn (its running the country's intercity unit's). */
const SLEEPER_UNIT = { unit: 'Sleeper coaches', cars: 12 };
/** The least ride a sleeper sells, minutes: no short hops on a night train. */
const SLEEPER_MIN_RIDE = 120;
const intervalOf = t => { const v = t.interval; if (!v) return null; const m = String(v).match(/^(?:(\d+):)?(\d+)/); if (!m) return null; const n = m[1] !== undefined ? +m[1] * 60 + +m[2] : +m[2]; return n >= 10 && n <= 120 ? n : null; };

const lines = new Map(), patterns = [], operators = {}, units = {}, skipped = { stops: 0, built: 0, tourism: 0, track: 0, back: 0 };
const builtPaths = Object.values(net.corridors).flatMap(c => Object.values(c.paths).map(p => p.stations));
const withinBuilt = st => builtPaths.some(b => { let k = -1; return st.every(s => { const j = b.indexOf(s, k + 1); k = j; return j >= 0; }); });
const unitsFrom = {}, kindsNamed = {}, KIND_OF = JSON.parse(readFileSync(join(root, 'src/data/network/kinds.json'), 'utf8')).relations;
let gaps = 0, lineRels = 0, done = 0, ended = 0, bridged = 0, roled = 0, crossed = 0, ranOn = 0, spikes = 0;
for (const rel of rels2) {
  if (++done % 500 === 0) console.log(`relations ${done}/${rels2.length}`);
  const t = rel.tags ?? {};
  // (a heritage line, by its service, or a steam, museum or park railway by its name or operator; a tourist service that
  // runs to a timetable, with a line number or by a national or regional operator, stays: the Flåm line, the Bernina Express)
  const named = `${t.name ?? ''} ${t.operator ?? ''} ${t.network ?? ''}`;
  const timetabled = /^[A-Z]{1,3} ?\d{1,3}$/.test(t.ref ?? '') || KNOWN_OPS.test(t.operator ?? '');
  if (t.disused || t.state === 'proposed' || /heritage/.test(t.service ?? '') || (/tourism/.test(t.service ?? '') && !timetabled) || t['railway:preserved'] === 'yes'
    || /Stoomtrein|Stoomtram|Museum|Muze|Dampf|historique|touristique|Heritage|Steam|Parkeisenbahn|Liliput|Park-?Express|Feldbahn/i.test(named)) { skipped.tourism++; continue; }
  // the stops, as stations, in order
  const stopM = rel.members.filter(m => /^stop/.test(m.role ?? '') && m.type === 'node');
  const platM = rel.members.filter(m => /^platform/.test(m.role ?? ''));
  // (a stop's role says where it only picks up or only sets down, PTv2's stop_entry_only and stop_exit_only: 1 and 2)
  const onlyOf = role => (/entry_only/.test(role ?? '') ? 1 : /exit_only/.test(role ?? '') ? 2 : 0);
  const pts = (stopM.length >= 2 ? stopM : platM).map(m => {
    if (m.type === 'node') { const n = nodes.get(m.ref); return n && { lat: n.lat, lon: n.lon, name: n.tags?.name, only: onlyOf(m.role) }; }
    const w = ways.get(m.ref); if (!w?.geometry?.length) return null; const g = w.geometry, n = g.length / 2; let a = 0, b = 0; for (let i = 0; i < n; i++) { a += g[2 * i]; b += g[2 * i + 1]; } return { lat: a / n, lon: b / n, name: w.tags?.name, only: onlyOf(m.role) };
  }).filter(Boolean);
  const stops0 = [], only = new Map();
  for (const p of pts) { const s = stationOf(p.lat, p.lon, p.name); if (s && stops0[stops0.length - 1] !== s && !stops0.includes(s)) { stops0.push(s); if (p.only) only.set(s, p.only); } }
  if (process.env.DEBUG_REL && String(rel.id) === process.env.DEBUG_REL) console.log('rel', rel.id, t.name, pts.map(p => [p.name, p.lat, p.lon]), '->', stops0.map(x => x.id), pts[0] && near(pts[0].lat, pts[0].lon, 1500).slice(0, 4).map(([x, d]) => [x.id, x.name, Math.round(d)]), stations.filter(x => x.cc === 'KR').length);
  const g = graphOf(rel); if (g.pos.size < 2) { skipped.track++; continue; }
  // a relation whose stops end short of the station its `to` (or `from`) names, its own ways running on to it (the
  // Genova to La Spezia regional, mapped stopping at Riomaggiore): that station added at that end
  for (const [tag, atEnd] of [['to', true], ['from', false]]) {
    const key = slug(t[tag] ?? ''), end = atEnd ? stops0[stops0.length - 1] : stops0[0]; if (!key || !end || stops0.length < 2 || slug(end.name) === key) continue;
    const s = near(end.lat, end.lon, 30000).filter(([x]) => !stops0.includes(x) && (slug(x.name) === key || slug(x.name).startsWith(`${key}-`))).sort((x, y) => x[1] - y[1])[0]?.[0];
    if (!s) continue;
    let reach = Infinity; for (const p of g.pos.values()) reach = Math.min(reach, dist([s.lat, s.lon], p));
    if (reach <= 300) { if (atEnd) stops0.push(s); else stops0.unshift(s); ended++; }
  }
  // a relation of a line with no stops, or only one matched (the Cumbrian Coast Line; Ljubljana to Novo mesto, mapped with
  // one stop): every station along its ways, from the two furthest apart, both ways
  let variants = [stops0];
  if (stops0.length < 2) { const all = lineStations(g, stops0); variants = all.length >= 2 ? [all, [...all].reverse()] : []; if (all.length >= 2) lineRels++; }
  if (variants[0]?.length < 2 || !variants.length) { skipped.stops++; if (process.env.DEBUG) console.log('skip', rel.id, t.name, pts.length, pts.slice(0, 3).map(p => p.name)); continue; }
  for (const stops of variants) {
  // the track: stop to stop through the member ways
  const track = [], wayAt = [], stopIdx = [];
  for (let k = 0; k < stops.length; k++) {
    const s = stops[k], n = nearestNode(g, s.lat, s.lon);
    if (k === 0) { const p = n ? g.pos.get(n) : [s.lat, s.lon]; track.push(p); wayAt.push(null); stopIdx.push(0); s._n = n; continue; }
    const prevN = stops[k - 1]._n, path = prevN && n ? shortest(g, prevN, n) : null;
    if (path) for (const [node, way] of path.slice(1)) { track.push(g.pos.get(node)); wayAt.push(way); }
    else {
      // (its ways don't join here: the way through the rest of the railway, no more than twice as far as the crow
      // flies and 20 km, else straight across as before)
      const from = track[track.length - 1], a = railNear(from[0], from[1]), to = n ? g.pos.get(n) : [s.lat, s.lon], b = railNear(to[0], to[1]);
      const G = railGraph(), crow = dist(from, to), rp = a && b ? shortest(G, a, b, 2 * crow + 20000) : null;
      if (rp) { for (const [node, way] of rp.slice(1)) { track.push(G.pos.get(node)); wayAt.push(way); } bridged++; if (n && dist(G.pos.get(b), to) > 1) { track.push(to); wayAt.push(null); } }
      else { gaps++; track.push(to); wayAt.push(null); }
    }
    // (and one whose ways end short of its last station's platforms: on through the railway to beside them)
    const tail = []; for (let i = track.length - 1, d = 0; i >= 0 && d < 300; i--) { tail.push(track[i]); if (i) d += dist(track[i], track[i - 1]); }
    const run = k === stops.length - 1 && n ? runOn([s.lat, s.lon], track[track.length - 1], true, tail) : null;
    if (run) { const G = railGraph(); for (const [node, way] of run.slice(1)) { track.push(G.pos.get(node)); wayAt.push(way); } ranOn++; }
    stopIdx.push(track.length - 1); s._n = n;
  }
  // (a relation whose ways start short of its first station's platforms: the railway from beside them to its ways, the
  // other stops' places along it moved on by what's put before them)
  {
    const s = stops[0], head = []; for (let i = 0, d = 0; i < track.length && d < 300; i++) { head.push(track[i]); if (i + 1 < track.length) d += dist(track[i], track[i + 1]); }
    const run = s._n ? runOn([s.lat, s.lon], track[0], false, head) : null;
    if (run) {
      const G = railGraph(), pts = run.map(([node]) => G.pos.get(node)), ws = [null, ...run.slice(1).map(([, way]) => way)];
      // (the run ends on the track's first point: that one is kept as it was, with the way into it)
      pts.pop(); const wIn = ws.pop();
      track.unshift(...pts); wayAt.unshift(...ws); wayAt[pts.length] = wIn;
      for (let k = 1; k < stopIdx.length; k++) stopIdx[k] += pts.length;
      ranOn++;
    }
  }
  for (const s of stops) delete s._n;
  // (out and back on itself where no train turns: cut at its base, the sim's rule, src/sim/skeleton.ts despike)
  {
    const keep = despike(track, stopIdx);
    if (keep.length < track.length) {
      const at = new Map(keep.map((i, j) => [i, j]));
      const t2 = keep.map(i => track[i]), w2 = keep.map(i => wayAt[i]);
      track.length = 0; track.push(...t2); wayAt.length = 0; wayAt.push(...w2);
      for (let k = 0; k < stopIdx.length; k++) stopIdx[k] = at.get(stopIdx[k]);
      spikes++;
    }
  }
  // drop repeated points
  const P = [], W = [], idxMap = new Map();
  track.forEach((p, i) => { if (P.length && dist(P[P.length - 1], p) < 0.5) { idxMap.set(i, P.length - 1); return; } idxMap.set(i, P.length); P.push(p); W.push(wayAt[i]); });
  if (P.length < 2) { skipped.track++; continue; }
  const ss = [0]; for (let i = 1; i < P.length; i++) ss.push(ss[i - 1] + dist(P[i - 1], P[i]));
  const at = stopIdx.map(i => ss[idxMap.get(i)]);
  if (at.some((a, i) => i && a <= at[i - 1])) { skipped.track++; continue; }
  // the stations it runs through without stopping
  const passes = [], stopSet = new Set(stops);
  for (let i = 0; i < P.length; i += 1) {
    if (i && ss[i] - ss[i - 1] < 1 && i % 5) continue;
    for (const [s, d] of near(P[i][0], P[i][1], 60)) if (!stopSet.has(s) && !passes.some(x => x.s === s)) passes.push({ s, at: ss[i], d });
  }
  const all = [...stops.map((s, k) => ({ s, at: at[k], stop: true })), ...passes.filter(x => x.at > 0 && x.at < at[at.length - 1]).map(x => ({ s: x.s, at: x.at, stop: false }))].sort((a, b) => a.at - b.at);
  // two stations at one chainage (St Pancras's two nodes): a passed one gives way, a called one is moved on a metre
  for (let i = 1; i < all.length; i++) if (Math.round(all[i].at) <= Math.round(all[i - 1].at)) { if (!all[i].stop) { all.splice(i--, 1); continue; } if (!all[i - 1].stop) { all.splice(i - 1, 1); i--; continue; } all[i].at = Math.round(all[i - 1].at) + 1; }
  const stIds = all.map(x => x.s.id);
  if (new Set(stIds).size !== stIds.length) { skipped.track++; continue; }
  if (withinBuilt(stops.map(s => s.id))) { skipped.built++; continue; }
  // (a relation listing several routes' stops as one doubles back: Lyria's "Culoz to Nice-Ville"; the sim's rule, src/sim/skeleton.ts)
  if (doublesBack(stops)) { skipped.back++; continue; }
  // what's along it, from the ways
  const tag = i => ways.get(W[i])?.tags ?? {};
  const spd = W.map((w, i) => i ? mph(tag(i).maxspeed) : null), ele = W.map((w, i) => i ? wired(tag(i)) : null);
  const known = spd.filter(v => v), wiredLen = ele.reduce((s, v, i) => s + (v ? ss[i] - ss[i - 1] : 0), 0), total = ss[ss.length - 1];
  // the line's type from its relation, else from the line itself: a quarter of it at 155 mph (250 km/h) or more is
  // high speed, a long line with its stops far apart (20 km on average) intercity
  const fastLen = spd.reduce((a, v, i) => a + (v && v >= 155 ? ss[i] - ss[i - 1] : 0), 0), kind0 = kindOf(t);
  const night = nightOf(t, total, stops[0].cc);
  // (a kind the rule gets wrong named in data, by relation, with its source: src/data/network/kinds.json)
  const kindNamed = KIND_OF[rel.id]?.kind; if (kindNamed) kindsNamed[stops[0].cc] = (kindsNamed[stops[0].cc] ?? 0) + 1;
  const kind = kindNamed ? (kindNamed === 'regional' ? 'regional' : 'long') : night === 'sleeper' ? 'long' : kind0 === 'regional!' ? 'regional' : kind0 === 'fast' || fastLen > 0.25 * total ? 'fast' : kind0 === 'long' || (total > 150000 && total / Math.max(1, stops.length - 1) > 20000) ? 'long' : 'regional';
  const isWired = wiredLen > 0.6 * total;
  const dflt = known.length ? Math.round(known.reduce((a, b) => a + b, 0) / known.length / 5) * 5 : (isWired ? 75 : 60);
  if (spd[1] === null) spd[1] = dflt;
  const speeds = runs(spd.map(v => v === null ? null : Math.max(15, Math.round(v / 5) * 5)), ss, 250);
  if (!speeds.length) speeds.push([0, dflt]);
  const electrified = runs(ele.map((v, i) => i ? (v ?? null) : null), ss, 250);
  // the commonest gauge along it
  const gcount = new Map(); for (let i = 1; i < W.length; i++) { const v = +tag(i).gauge || 0; if (v) gcount.set(v, (gcount.get(v) ?? 0) + 1); }
  const gauge = [...gcount.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? 1435;
  const features = [];
  for (let i = 1; i < P.length; i++) {
    const tg = tag(i), k = tg.tunnel && tg.tunnel !== 'no' ? 'tunnel' : tg.bridge === 'viaduct' || (/viaduct/i.test(tg['bridge:name'] ?? tg.name ?? '') && tg.bridge && tg.bridge !== 'no') ? 'viaduct' : tg.bridge && tg.bridge !== 'no' ? 'bridge' : null;
    if (!k) continue;
    const name = structureName(tg, k);
    const last = features[features.length - 1];
    if (last && last.k === k && last.way === W[i] || last && last.k === k && Math.abs(last.to - ss[i - 1]) < 1 && (last.name === name || !name || !last.name)) { last.to = ss[i]; last.name ||= name; last.way = W[i]; last.i1 = i; continue; }
    features.push({ k, name, from: ss[i - 1], to: ss[i], way: W[i], i0: i - 1, i1: i });
  }
  // (a bridge its ways don't name takes the name of the named outline it runs over, `man_made=bridge`)
  for (const f of features) if (f.k !== 'tunnel' && !f.name) f.name = bridgeAt(P, f.i0, f.i1);
  const feats = features.filter(f => f.to - f.from >= (f.k === 'tunnel' ? 50 : f.k === 'viaduct' ? 40 : 120)).map(f => [f.k === 'bridge' ? 'viaduct' : f.k, f.name || (f.k === 'tunnel' ? 'Tunnel' : f.k === 'viaduct' ? 'Viaduct' : 'Bridge'), Math.round(f.from), Math.round(f.to)]);
  // the line: one per stopping sequence; the same stations as another relation adds only its train
  const key = stIds.join('>');
  let line = lines.get(key);
  if (!line) {
    const keep = simplify(P, 3, all.map(x => ss.indexOf(x.at)).filter(i => i >= 0));
    const kept = P.filter((_, i) => keep[i]), crossings = bordersOf(P, ss);
    if (crossings.length) crossed++;
    // everything along it measured again along the line it carries (as decoded, the page's own measure), not the finer
    // track before it was simplified: that one is longer by its corners, about 0.017 per cent, so a structure drifted
    // ahead of where it is (the Spean Viaduct 156 m past the River Spean, 907 km from Euston)
    const along = chainageOn(P, ss, keep, kept), at = v => Math.round(along(v));
    for (const x of all) x.at = along(x.at);
    for (const r of speeds) r[0] = at(r[0]); for (const r of electrified) r[0] = at(r[0]);
    for (const f of feats) { f[2] = at(f[2]); f[3] = at(f[3]); }
    for (const b of crossings) b[0] = at(b[0]);
    line = { key, stations: all, ids: stIds, first: stops[0], last: stops[stops.length - 1], osm: rel.id, km: Math.round(total / 100) / 10,
      body: { line: encodeLine(kept), speeds, ...(electrified.length ? { electrified } : {}), stations: all.map(x => [x.s.id, Math.round(x.at)]), ...(gauge !== 1435 ? { gauge } : {}), ...(feats.length ? { features: feats } : {}), ...(crossings.length ? { borders: crossings } : {}) },
      region: stops[0].region, name: `${stops[0].name} to ${stops[stops.length - 1].name}` };
    lines.set(key, line);
  }
  // the train: the country it starts in for its unit, the region it starts in for its language
  const cc = stops[0].cc, country = COUNTRIES[cc], op = terOf(opOf(t, kind, cc, night), stops);
  // its unit by the one rule for every country (tools/line/core.mjs unitFor): OSM's route tags, its operator's row,
  // else the labelled generic stand-in of its kind; never a particular class nothing gave it. A sleeper runs as its
  // operator's sleeper where the row has one (the Caledonian's Mark 5s), else in the generic sleeper coaches
  const u0 = unitFor({ op, kind, wired: isWired, gauge, tags: t, relation: rel.id, highSpeed: fastLen > 0.25 * total });
  const u = night === 'sleeper' && !rowOf(op)?.sleeper ? { ...u0, ...SLEEPER_UNIT, from: 'generic', why: 'The generic sleeper coaches, a stand-in until a particular one is drawn.' } : u0;
  unitsFrom[cc] ??= {}; unitsFrom[cc][u.from] = (unitsFrom[cc][u.from] ?? 0) + 1;
  const callIdx = stops.map(s => line.ids.indexOf(s.id));
  const callStops = callIdx.map((i, k) => ({ at: line.stations[i].at, dwell: k === callIdx.length - 1 ? 0 : 40 }));
  // (a sleeper's times true and its calls longer, set down and picked up)
  const cond = night === 'sleeper' ? null : condensedFor(line.stations, line.body.features ?? [], callIdx), times = runTimes(callStops, speeds, u, cond);
  const calls = []; let prevDep = 0;
  callStops.forEach((_, k) => {
    if (k === 0) { calls.push([callIdx[0], -1, 0]); return; }
    const arr = Math.max(Math.ceil((times[k] - 10) / 60), prevDep + 1), dep = k < callStops.length - 1 ? arr + (night === 'sleeper' ? 3 : k % 3 === 0 ? 1 : 0) : -1;
    const o = k < callStops.length - 1 ? only.get(stops[k]) : 0;
    calls.push(o ? [callIdx[k], arr, dep, o] : [callIdx[k], arr, dep]); prevDep = dep;
  });
  if (calls.some(c => c[3])) roled++;
  // (at most hourly: a pattern's trains are at set minutes past each hour, the same for the planner and the route)
  const every = night === 'sleeper' ? 1440 : Math.min(60, intervalOf(t) ?? (kind === 'regional' ? (isWired ? 30 : 60) : 60));
  const pid0 = slug(`${op}-${stops[0].name}-${stops[stops.length - 1].name}`);
  if (patterns.some(p => p.key === `${key}|${op}`)) continue;
  let pid = pid0; for (let n = 2; patterns.some(p => p.id === pid); n++) pid = `${pid0}-${n}`;
  if (night === 'sleeper') padSleeper(calls, pid);
  const when = timesFor(night, every, pid, calls[calls.length - 1][1], kind);
  const head = stops[stops.length - 1].name, lang = regionLang.get(stops[0].region) ?? country.lang;
  patterns.push({ key: `${key}|${op}`, line, u, every, night, rel: rel.id, cc, id: pid, operator: op, headsign: stops.find(s => slug(s.name) === slug(head))?.name ?? head, unit: u.unit, cars: u.cars, kind: kind === 'regional' ? 'regional' : 'intercity', calls,
    ...when, ...(night === 'sleeper' ? { minRide: SLEEPER_MIN_RIDE } : {}), ...(lang !== country.lang ? { lang } : {}), ...(cond ? { condense: true } : {}),
    note: `From OpenStreetMap's route relation ${rel.id}${t.name ? ` (${t.name})` : ''}: who runs it, its stops and where it goes. ${night === 'sleeper' ? ' A sleeper: once a night, timed to arrive in the morning, by rule; its coaches generic.' : `The unit is by rule from the country and the wires (${isWired ? 'electrified' : 'not electrified'}${kind === 'fast' ? ', a fast train' : kind === 'long' ? ', an intercity' : ''}), not checked for this line.`}` });
  units[u.unit] ??= { cars: u.cars, ...(u.decks ? { decks: u.decks } : {}), note: u.from === 'generic' ? 'A labelled stand-in of its kind, no particular class (tools/line/core.mjs, unitFor).' : u.why };
  }
}
console.log(`kinds named in src/data/network/kinds.json: ${Object.entries(kindsNamed).sort().map(([cc, n]) => `${cc} ${n}`).join(', ') || 'none'}`);
console.log(`units by where they come from: ${Object.entries(unitsFrom).sort().map(([cc, n]) => `${cc} ${Object.entries(n).map(([k, v]) => `${k} ${v}`).join(', ')}`).join('; ')}`);
console.log(`${lines.size} lines, ${patterns.length} patterns; skipped ${JSON.stringify(skipped)}; ${lineRels} relations without stops taken as all-stations lines; ${bridged} gaps followed through the rest of the railway, ${gaps} crossed straight; ${ended} relations ended at the station they name; ${roled} trains with calls only to pick up or set down, from their stops' roles; ${crossed} lines crossing a border, where by the countries' boundaries; ${ranOn} line ends run on through the railway to beside their station's platform; ${spikes} lines' tracks cut where they ran out and back with no call`);

// a train OSM names no operator for (a line's relation): the commonest operator of the trains calling at its stations
for (const p of patterns.filter(x => x.operator === 'National Rail')) {
  const mine = new Set(p.calls.map(c => p.line.ids[c[0]])), count = new Map();
  for (const q of patterns) if (q.operator !== 'National Rail') { const n = q.calls.filter(c => mine.has(q.line.ids[c[0]])).length; if (n >= 2) count.set(q.operator, (count.get(q.operator) ?? 0) + n); }
  const best = [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0];
  if (best) { p.operator = best; p.note += ` OSM names no operator: ${best}, the commonest at its stations.`; }
}
// an operator's country and language: those of the most of its trains' first stations
for (const p of patterns) { const o = operators[p.operator] ??= { n: {} }; o.n[p.cc] = (o.n[p.cc] ?? 0) + 1; }
for (const [k, o] of Object.entries(operators)) {
  const cc = Object.entries(o.n).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0], c = COUNTRIES[cc];
  operators[k] = { country: cc, lang: c.lang, staff: c.staff, note: 'From OpenStreetMap\'s route relations (the skeleton, tools/build-network.mjs).' };
}

// ---------------------------------------------------------------------------------------------------------------
// a line OSM maps one way only (Scarborough, Looe): the other way by rule, its body the first's reversed (stored as a
// reference, `reverse`, in the same region's file) and its trains the same, their times run again the other way
/** Runs [from, value] along a line of length L, the other way round. */
const reverseRuns = (rs, L) => rs.map((r, i) => [Math.round(L - (rs[i + 1]?.[0] ?? L)), r[1]]).reverse().map((r, i) => (i ? r : [0, r[1]]));
// (not where the map has a train of the same operator between its ends the other way, over other stops: NJ 294 Roma to
// München beside NJ 295 the other way, which would otherwise be two trains each way)
let reversed = 0;
const endsOf = (op, l) => `${op}|${l.ids[0]}>${l.ids[l.ids.length - 1]}`, mapped = new Set(patterns.map(p => endsOf(p.operator, p.line)));
for (const l of [...lines.values()]) {
  const rkey = [...l.ids].reverse().join('>'); if (lines.has(rkey)) continue;
  const back = { ids: [...l.ids].reverse() }, mine = patterns.filter(x => x.line === l && !mapped.has(endsOf(x.operator, back)));
  if (!mine.length) continue;
  const L = l.stations[l.stations.length - 1].at;
  const st = [...l.stations].reverse().map(x => ({ ...x, at: L - x.at }));
  const r = { key: rkey, stations: st, ids: st.map(x => x.s.id), first: l.last, last: l.first, osm: l.osm + 0.5, km: l.km, body: { reverse: l }, region: l.region, name: `${l.last.name} to ${l.first.name}`, speedsRev: reverseRuns(l.body.speeds, L) };
  lines.set(rkey, r); reversed++;
  for (const p of mine) {
    const n = l.ids.length, callIdx = p.calls.map(c => n - 1 - c[0]).reverse();
    const featsRev = (l.body.features ?? []).map(([k, nm, f, t]) => [k, nm, L - t, L - f]).reverse(), cond = p.night === 'sleeper' ? null : condensedFor(st, featsRev, callIdx);
    const callStops = callIdx.map((i, k) => ({ at: st[i].at, dwell: k === callIdx.length - 1 ? 0 : 40 })), times = runTimes(callStops, r.speedsRev, p.u, cond);
    // (its calls' roles the other way round: one only picking up going one way only sets down coming back)
    const calls = []; let prevDep = 0;
    callStops.forEach((_, k) => { if (k === 0) { calls.push([callIdx[0], -1, 0]); return; } const arr = Math.max(Math.ceil((times[k] - 10) / 60), prevDep + 1), dep = k < callStops.length - 1 ? arr + (p.night === 'sleeper' ? 3 : k % 3 === 0 ? 1 : 0) : -1; const o = k < callStops.length - 1 ? p.calls[callStops.length - 1 - k][3] : 0; calls.push(o ? [callIdx[k], arr, dep, 3 - o] : [callIdx[k], arr, dep]); prevDep = dep; });
    const pid0 = slug(`${p.operator}-${slug(r.first.name) || r.first.id}-${slug(r.last.name) || r.last.id}`); let pid = pid0; for (let k = 2; patterns.some(x => x.id === pid); k++) pid = `${pid0}-${k}`;
    if (p.night === 'sleeper') padSleeper(calls, pid);
    const when = timesFor(p.night, p.every, pid, calls[calls.length - 1][1], p.kind === 'regional' ? 'regional' : 'long');
    const lang = regionLang.get(r.first.region) ?? COUNTRIES[r.first.cc].lang, { lang: _l, condense: _c, ...rest } = p;
    patterns.push({ ...rest, ...(lang !== COUNTRIES[r.first.cc].lang ? { lang } : {}), ...(cond ? { condense: true } : {}), cc: r.first.cc, key: `${rkey}|${p.operator}`, line: r, id: pid, headsign: r.last.name, calls, ...when, note: `${p.note} OSM has this line one way only (relation ${p.rel}): this is the other way, by rule.` });
  }
}
console.log(`${reversed} lines OSM maps one way only, run the other way too`);

// ---------------------------------------------------------------------------------------------------------------
// ids and twins, deterministic: by the first relation's id
const used = new Set(Object.keys(net.corridors));
const sorted = [...lines.values()].sort((a, b) => a.osm - b.osm);
// (a name with no letters to spell stands as its station's id, romanised: tools/build-network.mjs, the stations)
const spelt = st => slug(st.name) || st.id;
for (const l of sorted) { const base = slug(`${spelt(l.first)}-${spelt(l.last)}`); let id = base; for (let n = 2; used.has(id); n++) id = `${base}-${n}`; used.add(id); l.id = id; }
const byKey = new Map(sorted.map(l => [l.ids.join('>'), l]));
for (const l of sorted) { const tw = byKey.get([...l.ids].reverse().join('>')); if (tw && tw !== l) l.twin = tw.id; }

// only the stations a line serves, and their regions; those its trains only pass, apart (the picker lists the others)
const served = new Set(sorted.flatMap(l => l.ids)), called = new Set(patterns.flatMap(p => p.calls.map(c => p.line.ids[c[0]])));
const places = stations.filter(s => served.has(s.id) && !s.built);
const regions = {};
for (const s0 of stations.filter(x => served.has(x.id))) {
  // (a built station counts for the region it stands in, which the picker lists it under)
  const s = s0.built ? { ...s0, region: s0.area, regionName: s0.areaName } : s0;
  if (net.regions[s.region]) continue;
  const r = regions[s.region] ??= { name: s.regionName, country: s.cc, n: 0, lat: 0, lon: 0 };
  r.n++; r.lat += s.lat; r.lon += s.lon;
}
for (const [id, r] of Object.entries(regions)) { r.origin = { lat: r5(r.lat / r.n), lon: r5(r.lon / r.n) }; delete r.n; delete r.lat; delete r.lon; const l = regionLang.get(id); if (l && l !== COUNTRIES[r.country].lang) r.lang = l; }

// which countries' trains meet: a train calling in two, or a built line over a border (the Channel route); a journey
// loads the lines of the countries on the shortest ways between its ends' (src/app/network.ts)
const ccOfBuilt = id => { const p = net.places[id]; return p ? (net.regions[p.region]?.country ?? p.lang?.split('-')[1]) : undefined; };
const ccOf = id => byId.get(id)?.built ? ccOfBuilt(id) ?? byId.get(id).cc : byId.get(id)?.cc ?? ccOfBuilt(id);
const links = Object.fromEntries([...new Set([...CCS, ...(ADD ? fixed.map(f => f.cc) : [])])].map(c => [c, new Set()]));
const meet = cs => { for (const a of cs) for (const b of cs) if (a !== b && links[a] && links[b]) links[a].add(b); };
for (const p of patterns) meet(new Set(p.calls.map(c => ccOf(p.line.ids[c[0]])).filter(Boolean)));
for (const p of net.patterns) meet(new Set(p.calls.map(c => ccOfBuilt(c.place)).filter(Boolean)));

// the parts of the network no train joins to the rest (an island's railway, a line OSM leaves apart): the picker offers
// a journey only within one (the largest isn't listed), skeleton and built lines together, a station on both one
const parent = new Map(), find = x => { let r = x; while (parent.has(r) && parent.get(r) !== r) r = parent.get(r); parent.set(x, r); return r; };
const join2 = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); };
for (const p of patterns) { const ids = p.calls.map(c => p.line.ids[c[0]]); ids.forEach(id => find(id)); for (let i = 1; i < ids.length; i++) join2(ids[i - 1], ids[i]); }
for (const p of net.patterns) { const ids = p.calls.map(c => c.place); ids.forEach(id => find(id)); for (let i = 1; i < ids.length; i++) join2(ids[i - 1], ids[i]); }
for (const l of Object.values(net.links ?? {})) if (l.from && l.to) { find(l.from); find(l.to); join2(l.from, l.to); }
// and a walk between stations within 1 km (the planner's rule, src/sim/network.ts, WALK_M: Fenchurch Street to Liverpool Street)
for (const s of stations) if (parent.has(s.id)) for (const [o, d] of near(s.lat, s.lon, 1000)) if (o !== s && d <= 1000 && parent.has(o.id)) join2(s.id, o.id);
const comps = new Map(); for (const id of parent.keys()) { const r = find(id); (comps.get(r) ?? comps.set(r, []).get(r)).push(id); }
const parts = [...comps.values()].sort((a, b) => b.length - a.length).slice(1).map(c => c.sort());

// a corridor in the lines file of every country it calls in (a journey through either has it)
const ccsOf = l => new Set(l.ids.map(ccOf).filter(c => CCS.includes(c) || (ADD && links[c])));
// the index: every station in brief (the picker lists and searches them all, the planner tells their countries), each
// country's places in full in places/<country>.json (loaded with its lines)
places.sort((a, b) => a.id.localeCompare(b.id));
// (every region a station is in: the skeleton's own, and a built one's, Greater Manchester's, where the skeleton's
// stations join it)
const regionIds = [...new Set([...Object.keys(regions), ...places.map(x => x.region)])].sort(), regionIx = new Map(regionIds.map((r, i) => [r, i]));
const index = {
  version: 3,
  note: `The skeleton (tier 0) of the railway of ${CCS.join(', ')}, by tools/build-network.mjs from OpenStreetMap (ODbL, © OpenStreetMap contributors): every station a passenger line serves in brief; each country's stations in full in places/<country>.json, its corridors and trains in lines/<country>.json. Made up but realistic timetables; units by rule. Regenerated, never edited by hand.`,
  countries: Object.fromEntries(CCS.map(cc => [cc, { lang: COUNTRIES[cc].lang, date: '2026-11-28', start: '09:10', fare: { currency: COUNTRIES[cc].currency, ...COUNTRIES[cc].fare }, links: [...links[cc]].sort() }])),
  regions: Object.fromEntries(regionIds.map(r => [r, regions[r]])),
  regionIds,
  // [id ('' where it's the name's own, as the page works it out: src/sim/skeleton.ts, slugId), name, region (its place
  // in regionIds), lat, lon (to 0.01 degrees, until its country's places come), other names?]
  stations: places.map(s => { const t = [s.id === slug(s.name) ? '' : s.id, s.name, regionIx.get(s.region) ?? -1, Math.round(s.lat * 100) / 100, Math.round(s.lon * 100) / 100]; if (s.alt.length) t.push(s.alt); return t; }),
  passed: places.filter(s => !called.has(s.id)).map(s => s.id).sort(),
  // the region each built station a line serves stands in, where that isn't its frame's (Euston, built in Greater
  // Manchester's frame, in Greater London): the picker lists it there
  areas: Object.fromEntries(stations.filter(s => s.built && served.has(s.id) && s.area !== s.region && (regions[s.area] || net.regions[s.area])).map(s => [s.id, s.area]).sort()),
  parts,
  operators: Object.fromEntries(Object.entries(operators).sort((a, b) => a[0].localeCompare(b[0]))),
  units: Object.fromEntries(Object.entries(units).sort((a, b) => a[0].localeCompare(b[0]))),
  announce: Object.fromEntries([...new Set(['en-GB', ...patterns.map(p => p.lang ?? COUNTRIES[p.cc].lang)])].sort().map(l => [l, ANNOUNCE[l] ?? ANNOUNCE['en-GB']])),
};
const out = ADD ? join(raw, 'skeleton-add') : SK;
for (const d of ['regions', 'lines', 'places', 'platforms']) { rmSync(join(out, d), { recursive: true, force: true }); mkdirSync(join(out, d), { recursive: true }); }
writeFileSync(join(out, 'index.json'), JSON.stringify(index) + '\n');
const pats = patterns.sort((a, b) => a.id.localeCompare(b.id));
// the line bodies a file of about 150 KB at most, a region's in as few as hold them (a line and the one it reverses
// together): a journey fetches only the files of the lines it rides
const fileOf = new Map(), byFile = new Map();
{
  const sizeOf = l => (l.body.reverse ? 30 : JSON.stringify(l.body).length);
  const byReg = new Map(); for (const l of sorted) if (!l.body.reverse) (byReg.get(l.region) ?? byReg.set(l.region, []).get(l.region)).push(l);
  const revOf = new Map(sorted.filter(l => l.body.reverse).map(l => [l.body.reverse.id, l]));
  for (const [r, ls] of byReg) {
    let n = 1, size = 0;
    for (const l of ls) {
      const both = [l, ...(revOf.has(l.id) ? [revOf.get(l.id)] : [])], z = both.reduce((a, x) => a + sizeOf(x), 0);
      if (size && size + z > 150000) { n++; size = 0; }
      const f = n === 1 ? r : `${r}-${n}`; size += z;
      for (const x of both) { fileOf.set(x.id, f); (byFile.get(f) ?? byFile.set(f, {}).get(f))[x.id] = x.body.reverse ? { reverse: x.body.reverse.id } : x.body; }
    }
  }
}
// a station in a lines file by its place in the index (a built one by its id)
const placeIx = new Map(places.map((s, i) => [s.id, i]));
// (a line whose stations are its other direction's the other way round leaves them out)
const byId2 = new Map(sorted.map(l => [l.id, l]));
const lineBytes = {}, placeBytes = {};
for (const cc of ADD ? Object.keys(links) : CCS) {
  const mine = sorted.filter(l => ccsOf(l).has(cc)), ids = new Set(mine.map(l => l.id));
  if (ADD && !CCS.includes(cc) && !mine.length) continue;
  const file = {
    country: cc,
    corridors: Object.fromEntries(mine.map(l => [l.id, { region: l.region, ...(fileOf.get(l.id) !== l.region ? { file: fileOf.get(l.id) } : {}), ...(l.twin && l.id > l.twin && byId2.get(l.twin)?.ids.join('>') === [...l.ids].reverse().join('>') ? {} : { stations: l.ids.map(id => placeIx.get(id) ?? id) }), km: l.km, osm: l.osm, ...(l.twin ? { twin: l.twin } : {}) }])),
    patterns: pats.filter(p => ids.has(p.line.id)).map(({ key, line, u, every, night: _n, rel, cc: _c, ...p }) => ({ id: p.id, corridor: line.id, ...p })),
  };
  const t = JSON.stringify(file) + '\n'; lineBytes[cc] = t.length;
  writeFileSync(join(out, 'lines', `${cc}.json`), t);
  // its places in full: its own stations and those over the border its lines call at, [station (its place in the
  // index), lat, lon, code, settlement ([] for none), altitude?]
  const want = new Set([...places.filter(x => x.cc === cc).map(x => placeIx.get(x.id)), ...mine.flatMap(l => l.ids.map(id => placeIx.get(id)).filter(i => i !== undefined))]);
  const pf = { country: cc, places: [...want].sort((a, b) => a - b).map(i => { const x = places[i], t = [i, x.lat, x.lon, x.code, x.settlement ?? []]; if (x.ele !== undefined) t.push(x.ele); return t; }) };
  const pt = JSON.stringify(pf) + '\n'; placeBytes[cc] = pt.length;
  writeFileSync(join(out, 'places', `${cc}.json`), pt);
}
const byRegion = byFile;
let bytes = 0;
for (const [r, corridors] of [...byRegion.entries()].sort()) { const t = JSON.stringify({ region: r, corridors }) + '\n'; bytes += t.length; writeFileSync(join(out, 'regions', `${r}.json`), t); }
const ib = JSON.stringify(index).length;
console.log(`wrote index ${(ib / 1024).toFixed(0)} KB (${index.stations.length} stations, ${Object.keys(index.regions).length} new regions, ${parts.length} parts apart), places ${Object.entries(placeBytes).map(([c, b]) => `${c} ${(b / 1024).toFixed(0)} KB`).join(', ')}, lines ${Object.entries(lineBytes).map(([c, b]) => `${c} ${(b / 1024).toFixed(0)} KB`).join(', ')} (${sorted.length} corridors, ${patterns.length} patterns), ${byRegion.size} region files ${(bytes / 1024).toFixed(0)} KB`);
for (const cc of CCS) console.log(`  ${cc}: ${places.filter(s => s.cc === cc).length} stations, ${sorted.filter(l => l.first.cc === cc).length} lines starting there, links ${[...links[cc]].join(' ') || 'none'}`);
// and each station's mapped platforms and buildings, a file a region (tools/line/skeleton-platforms.mjs; also run alone)
await writePlatformFiles(root, ADD ? { dir: out, only: CCS } : {});
// (with --add, the new countries merged into the skeleton)
if (ADD) mergeAdded(out, SK, CCS, slug);
// and the index split for the page: its brief, each country's stations and where each is (tools/line/skeleton-split.mjs)
{ const { splitSkeleton } = await import('./line/skeleton-split.mjs'); const r = splitSkeleton(SK); console.log(`split the index: ${r.stations} stations in ${r.countries} countries' files`); }
