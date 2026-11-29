// The first crossing, London St Pancras to Paris Gare du Nord (and back), on the network as built: it plans; the train
// is the generic high-speed one and its run is condensed (a seam leaving out the middle of the Channel Tunnel, the
// train never between a seam's ends); it plays in under an hour and arrives within a minute or two of its own
// timetable, which was worked out by the same rule; and crossing the border it says the welcome in the new country's
// language, then its own, once out of the tunnel. node:test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Journey } from '../src/sim/journey.ts';
import { routeOf } from './net.ts';

for (const [from, to, lang, word] of [['london-st-pancras-international', 'paris-gare-du-nord', 'fr-FR', 'France'], ['paris-gare-du-nord', 'london-st-pancras-international', 'en-GB', 'United Kingdom']] as const) {
  test(`${from} to ${to}: condensed, on time, welcomed over the border`, () => {
    const j = new Journey(routeOf(from, to), 7, { state: { delay: 0, known: [], crowd: 0.3, cars: 8, alter: false } as never });
    assert.equal(j.unit.name, 'High-speed train');
    assert.ok(j.condensed, 'condensed');
    const tunnel = j.condensed!.seams.find(m => m.to - m.from > 30_000);
    assert.ok(tunnel, `the Channel Tunnel's seam: ${JSON.stringify(j.condensed!.seams)}`);
    for (const x of j.samples()) assert.ok(!j.condensed!.skipped(x.s), `between a seam's ends at ${x.s}`);
    const first = j.stops[0]!, last = j.stops[j.stops.length - 1]!, mins = (last.arr - first.dep) / 60;
    assert.ok(mins > 20 && mins < 60, `${mins.toFixed(1)} min`);
    assert.ok(Math.abs(last.arr - last.ttArr) < 150, `arrives ${((last.arr - last.ttArr) / 60).toFixed(1)} min off its timetable`);
    const welcome = j.announcements.filter(a => a.text.includes(word));
    assert.ok(welcome.length >= 1 && welcome[0]!.lang === lang, JSON.stringify(welcome));
    assert.ok(welcome[0]!.t > j.timeAt(tunnel!.to), 'said after the tunnel');
  });
}
