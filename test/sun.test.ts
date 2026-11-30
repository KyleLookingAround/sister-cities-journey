// The sun (src/sim/sun.ts): sunrise and sunset from latitude, longitude and date, against published times; the sun
// higher in the south than in Manchester at the same moment; and the sky's clock read through the base country's
// offset, so Fürth's morning sun is Fürth's. node:test, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sunAt, sunTimes } from '../src/sim/sun.ts';
import { utcOffset } from '../src/sim/zones.ts';

const hm = (s: number) => `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}`;
const near = (got: number, want: string, mins: number, what: string) => {
  const [h = 0, m = 0] = want.split(':').map(Number), w = h * 3600 + m * 60;
  assert.ok(Math.abs(got - w) <= mins * 60, `${what}: ${hm(got)} against ${want}`);
};

test('sun: sunrise and sunset where the train is, against the published times', () => {
  // Manchester, 28 November: about 07:56 and 15:55 GMT (timeanddate.com)
  const m = sunTimes('2026-11-28', 53.48, -2.24)!;
  near(m.rise, '07:56', 6, 'Manchester rise'); near(m.set, '15:55', 6, 'Manchester set');
  // Paris, 28 November: about 08:19 and 16:57 CET (timeanddate.com); Béziers, further south, a later dusk
  const p = sunTimes('2026-11-28', 48.86, 2.35)!, b = sunTimes('2026-11-28', 43.34, 3.22)!, cet = utcOffset('FR', '2026-11-28');
  near(p.rise + cet, '08:19', 6, 'Paris rise'); near(p.set + cet, '16:57', 6, 'Paris set');
  assert.ok(b.set - b.rise > p.set - p.rise + 30 * 60, 'a longer day in the Languedoc');
  // Manchester at midsummer: about 04:40 and 21:40 BST
  const s = sunTimes('2026-06-21', 53.48, -2.24)!;
  near(s.rise + 3600, '04:40', 8, 'June rise'); near(s.set + 3600, '21:40', 8, 'June set');
  assert.equal(sunTimes('2026-12-21', 78.2, 15.6), null, 'polar night in Svalbard');
});

test('sun: at the same moment, higher in the south, and the azimuth turns through the day', () => {
  const noon = 12 * 3600;
  const man = sunAt('2026-11-28', noon, 53.4, -2.16), bez = sunAt('2026-11-28', noon, 43.34, 3.22);
  assert.ok(bez.elevation > man.elevation + 8 * Math.PI / 180, `${bez.elevation} against ${man.elevation}`);
  const am = sunAt('2026-11-28', 9 * 3600, 53.4, -2.16), pm = sunAt('2026-11-28', 15 * 3600, 53.4, -2.16);
  assert.ok(am.azimuth < Math.PI && pm.azimuth > Math.PI, 'south-east in the morning, south-west in the afternoon');
  // at a base clock of 10:00 on London's clock, the sun over Fürth is an hour further on than over Stockport
  const fu = sunAt('2026-11-28', 10 * 3600 - utcOffset('GB', '2026-11-28'), 49.46, 10.86), st = sunAt('2026-11-28', 10 * 3600, 53.4, -2.16);
  assert.ok(fu.azimuth > st.azimuth + 0.2, 'further round to the south in Franconia');
});
