// The data checked against its schemas (src/data/schema/, docs/decisions/ADR-2026-12-13-architecture.md, Schemas):
// the network's index and its corridors and places, the culture packs, the ratings and the iconic list, each file
// against its JSON Schema (ajv), then what a schema can't say (a corridor's file named for its id, its reference path
// among its paths, the index's corridors and patterns pointing at what exists). Plain Node, a second or two.
//   node tools/schemas.mjs            every file; exits 1 with `path: where what` per fault
// The rules (tools/rules.mjs) run it as one of theirs: `check()` returns the faults.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv from 'ajv';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SCHEMAS = join(root, 'src/data/schema');
const json = f => JSON.parse(readFileSync(f, 'utf8'));
const files = (dir, deep = false, skip = []) => !existsSync(dir) ? [] : readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? (deep && !skip.includes(e.name) ? files(join(dir, e.name), true, skip) : []) : e.name.endsWith('.json') ? [join(dir, e.name)] : []).sort();

/** Which files each schema checks. */
const TARGETS = [
  ['network', () => [join(root, 'src/data/network/network.json')]],
  ['corridor', () => files(join(root, 'src/data/network/corridors'))],
  ['place', () => files(join(root, 'src/data/network/places'))],
  // (the map's spots, packs/spots/, are tools/osm-to-spots.mjs's output, not packs)
  ['pack', () => files(join(root, 'src/data/packs'), true, ['spots'])],
  ['ratings', () => [join(root, 'src/data/ratings.json')]],
  ['iconic', () => [join(root, 'src/data/iconic.json')]],
];

/** The schemas loaded once (ajv compiles each on first use). */
let ajvOnce = null;
const schemas = () => { if (!ajvOnce) { ajvOnce = new Ajv({ allErrors: true, strict: false }); for (const f of files(SCHEMAS)) ajvOnce.addSchema(json(f)); } return ajvOnce; };

/** One file's data against a schema by id ('corridor', 'network', ...): its faults as `where what`. */
export function faultsOf(id, data) {
  const validate = schemas().getSchema(id); if (!validate) return [`no schema "${id}"`];
  return validate(data) ? [] : validate.errors.map(e => `${e.instancePath || '/'} ${e.message}${e.params?.additionalProperty ? ` (${e.params.additionalProperty})` : ''}${e.params?.allowedValues ? ` (${e.params.allowedValues.join(', ')})` : ''}`);
}

/** Every fault, as `path: where what`. */
export function check() {
  const out = [], rel = f => relative(root, f);
  const read = new Map();
  for (const [id, list] of TARGETS) {
    for (const f of list()) {
      let data; try { data = json(f); } catch (e) { out.push(`${rel(f)}: not JSON (${e.message})`); continue; }
      read.set(f, data);
      for (const fault of faultsOf(id, data).slice(0, 8)) out.push(`${rel(f)}: ${fault}`);
    }
  }
  out.push(...crossChecks(read, rel));
  return out;
}

/** What a schema can't say: names and references between the files. */
function crossChecks(read, rel) {
  const out = [];
  const netFile = join(root, 'src/data/network/network.json'), net = read.get(netFile);
  for (const f of files(join(root, 'src/data/network/corridors'))) {
    const c = read.get(f); if (!c) continue;
    const id = f.split('/').pop().slice(0, -5);
    if (c.id !== id) out.push(`${rel(f)}: /id is "${c.id}", not its file's name "${id}"`);
    if (c.paths && !c.paths[c.ref]) out.push(`${rel(f)}: /ref "${c.ref}" isn't one of its paths`);
    const ix = net?.corridors?.[id];
    if (net && !ix) out.push(`${rel(f)}: not in network.json's corridors`);
    if (ix && c.region !== ix.region) out.push(`${rel(f)}: /region "${c.region}" but network.json says "${ix.region}"`);
  }
  for (const f of files(join(root, 'src/data/network/places'))) {
    const p = read.get(f); if (!p) continue;
    const id = f.split('/').pop().slice(0, -5);
    if (p.id !== id) out.push(`${rel(f)}: /id is "${p.id}", not its file's name "${id}"`);
  }
  if (net) {
    const corridorFile = id => existsSync(join(root, 'src/data/network/corridors', id + '.json'));
    for (const [id, c] of Object.entries(net.corridors ?? {})) {
      if (!net.regions?.[c.region]) out.push(`${rel(netFile)}: /corridors/${id}/region "${c.region}" isn't a region`);
      if (c.tier === undefined && !corridorFile(id)) out.push(`${rel(netFile)}: /corridors/${id} has no corridors/${id}.json`);
      if (c.paths && !c.paths[c.ref]) out.push(`${rel(netFile)}: /corridors/${id}/ref "${c.ref}" isn't one of its paths`);
    }
    for (const [id, p] of Object.entries(net.places ?? {})) if (!net.regions?.[p.region]) out.push(`${rel(netFile)}: /places/${id}/region "${p.region}" isn't a region`);
    (net.patterns ?? []).forEach((p, i) => {
      const c = net.corridors?.[p.corridor];
      if (!c) out.push(`${rel(netFile)}: /patterns/${i} (${p.id}) runs on corridor "${p.corridor}", which isn't one`);
      else if (c.paths && !c.paths[p.path]) out.push(`${rel(netFile)}: /patterns/${i} (${p.id}) takes path "${p.path}", not one of ${p.corridor}'s`);
      for (const k of p.calls ?? []) if (!net.places?.[k.place]) out.push(`${rel(netFile)}: /patterns/${i} (${p.id}) calls at "${k.place}", which isn't a place`);
      if (p.operator === undefined && p.service?.operator && !net.operators?.[p.service.operator]) out.push(`${rel(netFile)}: /patterns/${i} (${p.id}) operator "${p.service.operator}" isn't one`);
    });
    (net.junctions ?? []).forEach((j, i) => { for (const c of j.corridors ?? []) if (!net.corridors?.[c]) out.push(`${rel(netFile)}: /junctions/${i} (${j.id}) joins "${c}", which isn't a corridor`); });
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const t = Date.now(), faults = check();
  for (const f of faults) console.log(f);
  console.log(faults.length ? `schemas: ${faults.length} faults` : `schemas: every data file keeps its schema (${Date.now() - t} ms)`);
  process.exit(faults.length ? 1 : 0);
}
