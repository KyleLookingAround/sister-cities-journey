// The national skeleton's index split for the page (docs/DATA.md, The skeleton): the index without its stations
// (src/data/network/skeleton/brief.json), each country's stations with those over the border its lines and places name
// (stations/<country>.json), and each station's country by id, a file for the ids starting with each character
// (where/<c>.json), each station's part of the network and whether a train only passes it with its country's stations, and
// each country's operators with its lines. The page fetches the brief and the journey's countries' stations before the
// start screen and the rest after it, instead of every station of every country (about 660 KB gzipped of the index's 800). Each station's id
// is the one it has with the whole index folded into the built network (src/sim/skeleton.ts addSkeleton, idsOf), so it
// never depends on which countries the page folds first. index.json stays as it is: the tools read it.
// Run by tools/build-network.mjs after it writes the index; alone after any change to the index or the built network:
//   node tools/line/skeleton-split.mjs
import { register } from 'tsx/esm/api';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

register();
const { addSkeleton, idsOf, shardStations } = await import('../../src/sim/skeleton.ts');
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Write the split of the skeleton in `dir` (src/data/network/skeleton by default) against the built network. */
export function splitSkeleton(dir = join(root, 'src/data/network/skeleton')) {
  const json = f => JSON.parse(readFileSync(f, 'utf8'));
  const index = json(join(dir, 'index.json'));
  if (!index.stations) throw new Error('the skeleton index has no stations list (a version 3 index)');
  const byCountry = sub => Object.fromEntries(existsSync(join(dir, sub)) ? readdirSync(join(dir, sub)).filter(f => f.endsWith('.json')).map(f => [f.slice(0, -5), json(join(dir, sub, f))]) : []);
  // the ids the page ends with once every country is in: the built network first, then the whole index
  const net = json(join(root, 'src/data/network/network.json'));
  addSkeleton(net, index);
  // (a station in a built region, Manchester's: its country as the page finds it, src/app/network.ts countryOf)
  const ids = idsOf(index), countryOf = k => { const p = net.places[ids[k]]; return (p && (net.regions[p.region]?.country ?? p.lang?.split('-')[1])) ?? ''; };
  const { brief, stations, where } = shardStations(index, ids, byCountry('lines'), byCountry('places'), countryOf);
  for (const d of ['stations', 'where']) { rmSync(join(dir, d), { recursive: true, force: true }); mkdirSync(join(dir, d), { recursive: true }); }
  // (each country's operators with its lines, those its trains run as, not every country's in the brief)
  for (const [cc, l] of Object.entries(byCountry('lines'))) {
    const ops = Object.fromEntries([...new Set(l.patterns.map(p => p.operator))].sort().filter(o => index.operators[o]).map(o => [o, index.operators[o]]));
    writeFileSync(join(dir, 'lines', `${cc}.json`), JSON.stringify({ ...l, operators: ops }) + '\n');
  }
  writeFileSync(join(dir, 'brief.json'), JSON.stringify(brief) + '\n');
  for (const [cc, f] of Object.entries(stations)) writeFileSync(join(dir, 'stations', `${cc}.json`), JSON.stringify(f) + '\n');
  for (const [c, f] of Object.entries(where)) writeFileSync(join(dir, 'where', `${c}.json`), JSON.stringify(f) + '\n');
  return { stations: index.stations.length, countries: Object.keys(stations).length, where: Object.keys(where).length };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const r = splitSkeleton();
  console.log(`skeleton split: ${r.stations} stations in ${r.countries} countries' files, ${r.where} where files`);
}
