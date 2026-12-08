#!/usr/bin/env node
// A country onto the skeleton (docs/DATA.md, The skeleton): its extract fetched, one osmium pass kept (rail.pbf: all the
// skeleton reads of it, about 2 per cent; tools/line/skeleton-osm.mjs, cutRail) and the extract dropped, so the
// skeleton's build (tools/build-network.mjs) reads every country from its small cut. Run by the countries workflow
// (.github/workflows/countries.yml, a job a country) or in a session for one country.
//
//    node tools/country.mjs <cc>[,<cc>...] [--source geofabrik|host] [--keep]
//
// --source geofabrik reads Geofabrik's extracts (the workflow's; RULES[cc].gf), host the ones the sessions reach
// (RULES[cc].url, else OpenStreetMap France's); --keep keeps the extract. The rules are tools/line/countries.mjs's.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { root } from './osm-fetch.mjs';
import { RULES } from './line/countries.mjs';
import { cutRail, RAIL_FILTERS } from './line/skeleton-osm.mjs';

const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i < 0 ? d : args[i + 1]; };
const ccs = (args.find(a => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--source') ?? '').split(',').map(s => s.trim().toUpperCase()).filter(Boolean);
const source = opt('--source', 'host'), keep = args.includes('--keep'), raw = join(root, 'data/raw');
const GEOFABRIK = 'https://download.geofabrik.de', FRANCE = 'https://download.openstreetmap.fr/extracts/europe';
if (!ccs.length) { console.error('node tools/country.mjs <cc>[,<cc>...] [--source geofabrik|host] [--keep]'); process.exit(2); }

/** A country in several extracts: each part fetched politely, cut to what the skeleton reads and dropped, then the cuts
 *  merged (a relation over a part's edge is in two, and osmium joins them). */
async function parts(cc, R) {
  const dir = join(raw, 'skeleton', cc.toLowerCase()); mkdirSync(dir, { recursive: true }); const cuts = [];
  for (const [name, url0, gf] of R.parts) {
    const url = source === 'geofabrik' ? `${GEOFABRIK}/${gf}-latest.osm.pbf` : url0, ext = join(raw, 'pbf', `${name}-latest.osm.pbf`), cut = join(dir, `part-${name}.pbf`);
    if (!existsSync(cut)) {
      if (!existsSync(ext)) { mkdirSync(join(raw, 'pbf'), { recursive: true }); console.log(`${cc}: fetching ${url}`); if (!fetchPolitely(cc, url, ext)) process.exit(3); }
      execFileSync('osmium', ['tags-filter', ext, ...RAIL_FILTERS, '-O', '-o', cut], { stdio: ['ignore', 'ignore', 'inherit'] });
      if (!keep) rmSync(ext);
    }
    cuts.push(cut);
  }
  execFileSync('osmium', ['merge', ...cuts, '-O', '-o', join(dir, 'rail.pbf')], { stdio: ['ignore', 'ignore', 'inherit'] });
  console.log(`${cc}: ${R.parts.length} parts merged, ${(statSync(join(dir, 'rail.pbf')).size / 1e6).toFixed(1)} MB kept`);
}
/** Fetch a file politely: one try, then a growing wait of minutes before each of a few more (docs/DATA.md). */
function fetchPolitely(cc, url, ext) {
  let why = '';
  for (const wait of [0, 1, 2, 4, 8, 16]) {
    if (wait) { console.log(`${cc}: waiting ${wait} min before trying again (${why})`); execFileSync('sleep', [String(wait * 60)]); }
    try { execFileSync('curl', ['-s', '-f', '-L', '--connect-timeout', '60', '-o', `${ext}.part`, url], { stdio: 'inherit' }); renameSync(`${ext}.part`, ext); return true; }
    catch (e) { why = `curl ${e.status}`; rmSync(`${ext}.part`, { force: true }); }
  }
  console.error(`${cc}: ${url} refused after six tries over half an hour (${why}): stopping`); return false;
}

for (const cc of ccs) {
  const R = RULES[cc]; if (!R) { console.error(`${cc}: no rules yet (tools/line/countries.mjs)`); process.exitCode = 1; continue; }
  // (a country in several extracts, the USA in four regions: each fetched and cut in turn, the cuts merged into one)
  if (R.parts) { await parts(cc, R); continue; }
  const url = source === 'geofabrik' ? (R.gf ? `${GEOFABRIK}/${R.gf}-latest.osm.pbf` : null) : R.url ?? `${FRANCE}/${R.pbf}-latest.osm.pbf`;
  if (!url) { console.error(`${cc}: no Geofabrik path (RULES.gf)`); process.exitCode = 1; continue; }
  const dir = join(raw, 'skeleton', cc.toLowerCase()), ext = join(raw, 'pbf', `${R.pbf}-latest.osm.pbf`), t0 = Date.now();
  if (!existsSync(ext)) {
    mkdirSync(join(raw, 'pbf'), { recursive: true });
    console.log(`${cc}: fetching ${url}`);
    // (a country whose extract can't be fetched fails alone: the others go on)
    // (politely: one try, then a growing wait of minutes before each of a few more, and a host that keeps refusing
    // stops the run: a provider's limit is never routed round, docs/DATA.md)
    let got = false, why = '';
    for (const wait of [0, 1, 2, 4, 8, 16]) {
      if (wait) { console.log(`${cc}: waiting ${wait} min before trying again (${why})`); execFileSync('sleep', [String(wait * 60)]); }
      try { execFileSync('curl', ['-s', '-f', '-L', '--connect-timeout', '60', '-o', `${ext}.part`, url], { stdio: 'inherit' }); renameSync(`${ext}.part`, ext); got = true; break; }
      catch (e) { why = `curl ${e.status}`; rmSync(`${ext}.part`, { force: true }); }
    }
    if (!got) { console.error(`${cc}: ${url} refused after six tries over half an hour (${why}): stopping, the rest not asked for`); process.exit(3); }
  }
  const rail = cutRail(cc, ext, dir, true), mb = f => (statSync(f).size / 1e6).toFixed(1);
  console.log(`${cc}: ${mb(ext)} MB extract, ${mb(rail)} MB kept in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  if (!keep) rmSync(ext);
}
