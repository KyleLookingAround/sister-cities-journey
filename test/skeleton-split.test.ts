// The national skeleton split for the page (tools/line/skeleton-split.mjs, src/sim/skeleton.ts shardStations): folding
// the brief and the countries' stations in any order, the journey's country first and the rest after the start screen,
// makes the same network as folding the whole index; and the files on disk are the index's split as it stands.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { addSkeleton, briefIndex, fillStations, idsOf, indexOf, shardStations, whereKey } from '../src/sim/skeleton.ts';
import type { NetworkDef, SkeletonIndexDef, SkeletonStationsDef } from '../src/sim/types.ts';

const dir = 'src/data/network/skeleton';
const json = <T>(f: string): T => JSON.parse(readFileSync(f, 'utf8')) as T;
const have = existsSync(join(dir, 'index.json')) && existsSync(join(dir, 'brief.json'));
const files = <T>(sub: string): Record<string, T> => Object.fromEntries(readdirSync(join(dir, sub)).filter(f => f.endsWith('.json')).map(f => [f.slice(0, -5), json<T>(join(dir, sub, f))]));
const built = (): NetworkDef => json<NetworkDef>('src/data/network/network.json');

test('the skeleton split folds, country by country, into the same network as the whole index', { skip: !have }, () => {
  const whole = built(), idx = json<SkeletonIndexDef>(join(dir, 'index.json'));
  addSkeleton(whole, idx);
  const shards = files<SkeletonStationsDef>('stations');
  // (Britain first, as for Plymouth to Inverness, then every other country, last first)
  const order = ['GB', ...Object.keys(shards).filter(c => c !== 'GB').reverse()];
  const net = built(), page = briefIndex(json<SkeletonIndexDef>(join(dir, 'brief.json')));
  addSkeleton(net, page);
  for (const cc of order) { fillStations(page, shards[cc]!); addSkeleton(net, page); }
  assert.deepEqual(idsOf(page), idsOf(idx));
  const sk = (n: NetworkDef) => Object.fromEntries(Object.entries(n.places).map(([id, p]) => [id, [p.name, p.lat, p.lon, p.region, p.area ?? '']]));
  assert.deepEqual(sk(net), sk(whole));
  assert.equal(indexOf(page, idsOf(idx)[123]!), 123);
  // (each station's part of the network and whether it's only passed, which come with its country's stations, and
  // the operators, which come with its country's lines)
  const parts = (x: SkeletonIndexDef) => (x.parts ?? []).map(p => [...new Set(p)].sort());
  assert.deepEqual(parts(page), parts(idx));
  assert.deepEqual([...new Set(page.passed)].sort(), [...new Set(idx.passed)].sort());
  const ops = new Set(Object.values(files<{ operators?: Record<string, unknown> }>('lines')).flatMap(l => Object.keys(l.operators ?? {})));
  for (const p of Object.values(files<{ patterns: { operator: string }[] }>('lines')).flatMap(l => l.patterns)) assert.ok(ops.has(p.operator) || !idx.operators[p.operator], p.operator);
});

test('every skeleton station is in a where file under its own country', { skip: !have }, () => {
  const where = files<Record<string, string>>('where'), shards = files<SkeletonStationsDef>('stations');
  for (const [cc, f] of Object.entries(shards)) f.k.forEach((k, n) => {
    const st = f.stations[n]!, id = st[0] || '';
    if (id) assert.ok(where[whereKey(id)]?.[id], `${id} (${cc}) in no where file`);
  });
  const brief = json<SkeletonIndexDef>(join(dir, 'brief.json'));
  assert.equal(brief.stations, undefined);
  assert.equal(Object.values(where).reduce((a, w) => a + Object.keys(w).length, 0) > 0.9 * (brief.stationCount ?? 0), true);
});

test('the skeleton split on disk is the index\'s as it stands (run tools/line/skeleton-split.mjs after changing it)', { skip: !have }, () => {
  const net = built(), idx = json<SkeletonIndexDef>(join(dir, 'index.json'));
  addSkeleton(net, idx);
  const ids = idsOf(idx), countryOf = (k: number) => { const p = net.places[ids[k]!]; return (p && (net.regions[p.region]?.country ?? p.lang?.split('-')[1])) ?? ''; };
  const s = shardStations(idx, ids, files('lines'), files('places'), countryOf);
  assert.deepEqual(json(join(dir, 'brief.json')), s.brief);
  assert.deepEqual(files('stations'), s.stations);
  assert.deepEqual(files('where'), s.where);
});
