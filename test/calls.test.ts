// A calling train stands at its platform (tools/line/stopping.mjs): every pattern's call, where the train stands on its
// path's track at the station, within LIMIT m of one of the station's mapped platforms. The default journey's lines
// and those already put right must keep to it; the corridors still to be put right are listed (docs/streams/
// slice-polish.md, their calls off their platforms) and come off the list as they're fixed. node:test, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
// @ts-expect-error plain Node tool, no types
import { LIMIT, callsByPath, checkPath } from '../tools/line/stopping.mjs';

const R = join(fileURLToPath(new URL('.', import.meta.url)), '../src/data/network');
const net = JSON.parse(readFileSync(join(R, 'network.json'), 'utf8'));
/** Corridors with calls off their platforms, still to be put right (6 December 2026: mostly station chainages that
 *  drifted from the platforms, some fast-line paths). */
const KNOWN = new Set(('birmingham-new-street-rugby birmingham-new-street-stafford blackpool-north-preston bradford-interchange-leeds brighton-london-victoria carlisle-skipton crewe-stafford ' +
  'edinburgh-waverley-glasgow-queen-street exeter-st-davids-plymouth hazel-grove-sheffield leeds-bradford-interchange leeds-piccadilly leeds-skipton leeds-york liverpool-lime-street-oxford-road ' +
  'london-euston-rugby london-st-pancras-international-paris-gare-du-nord london-victoria-brighton oxford-road-preston paris-gare-du-nord-london-st-pancras-international piccadilly-leeds ' +
  'plymouth-exeter-st-davids preston-blackpool-north preston-crewe rugby-birmingham-new-street rugby-london-euston rugby-stafford rugeley-trent-valley-stoke-on-trent skipton-carlisle skipton-leeds ' +
  'stafford-birmingham-new-street stafford-crewe stafford-rugby stoke-on-trent-rugeley-trent-valley thusis-st-moritz york-leeds').split(' '));

const far: string[] = [], fixed: string[] = [];
const offBy = new Map<string, boolean>();
for (const [key, calls] of callsByPath(net) as Map<string, Map<string, string>>) {
  const [cid, pid0] = key.split('|') as [string, string];
  const c = JSON.parse(readFileSync(join(R, 'corridors', cid + '.json'), 'utf8'));
  if (c.mode || c.tier === 0) continue;
  const res = checkPath(c, pid0 || c.ref || 'main', calls) as { place: string; d: number }[];
  const bad = res.filter(r => r.d > LIMIT);
  offBy.set(cid, (offBy.get(cid) ?? false) || bad.length > 0);
  if (!KNOWN.has(cid)) for (const r of bad) far.push(`${cid} [${pid0 || 'main'}] ${r.place}: ${r.d.toFixed(1)} m`);
}
for (const id of KNOWN) if (offBy.get(id) === false) fixed.push(id);

test('every calling train on the default journey stands at its platform, both ways', () => {
  for (const id of ['stockport-piccadilly', 'piccadilly-stockport', 'oxford-road-stockport', 'stockport-oxford-road']) assert.equal(offBy.get(id), false, id);
});

test('no corridor but those listed has a call off its platforms', () => {
  assert.deepEqual(far, [], far.join('\n'));
});

test('a corridor put right comes off the list', () => {
  assert.deepEqual(fixed, [], `put right, take off KNOWN: ${fixed.join(' ')}`);
});
