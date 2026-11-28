// Things to do from your seat (src/sim/secrets.ts, src/sim/guard.ts): every secret in the route can be noticed on the
// trains that pass it; looking at one for a second finds it and glancing doesn't; an announcement finds the one it
// names; a photograph's words say where you are and which way you look; the guard's visit is seeded, comes after a
// call and before the passenger stands, and walks on once the ticket's shown. node:test, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Journey } from '../src/sim/journey.ts';
import { Noticer, spotsFor, onScreen, facing, viewWords, DWELL, type Eye } from '../src/sim/secrets.ts';
import { planGuard, guardAt, guardLeaves, type GuardPose } from '../src/sim/guard.ts';
import type { RouteDef } from '../src/sim/types.ts';

const route = JSON.parse(readFileSync(new URL('../src/data/routes/stockport-piccadilly.json', import.meta.url), 'utf8')) as RouteDef;
const flat = () => 40;
/** Eyes at chainage s of a journey's track, 4 m up, looking at (x, z) or along (fx, fz). */
function eyeAt(j: Journey, s: number, look: { x: number; z: number } | { fx: number; fz: number }, inTrain = true): Eye {
  const p = j.track.at(s);
  const y = 44;
  let fx: number, fz: number, fy = 0;
  if ('x' in look) { const dx = look.x - p.x, dz = look.z - p.z, d = Math.hypot(dx, dz); fx = dx / d; fz = dz / d; fy = (40 + 4 - y) / d; const n = Math.hypot(fx, fy, fz); fx /= n; fy /= n; fz /= n; }
  else { fx = look.fx; fz = look.fz; }
  return { x: p.x, y, z: p.z, fx, fy, fz, fov: 60, aspect: 1.5, inTrain, s, dx: p.dx, dz: p.dz };
}

test('secrets: every one in the route has a way to be noticed, and the stopper can find them all', () => {
  const j = new Journey(route, 1, { run: 'northern-stopper' });
  const spots = spotsFor(route, j.leg);
  assert.equal(spots.length, route.secrets!.length);
  for (const s of spots) assert.ok(s.how === 'hear' ? s.hear.length > 3 : s.how === 'ride' ? s.to > s.from : s.range > 0, s.id);
  // an express doesn't call at Ardwick or pass it as a stop, but passes it, so Ardwick's secret still counts
  const xc = new Journey(route, 1, { run: 'avanti-euston' });
  assert.ok(spotsFor(route, xc.leg).some(s => s.id === 'ardwick-quiet'));
});

test('secrets: looking at one for a second finds it; a glance does not; looking away does not', () => {
  const j = new Journey(route, 1, { run: 'northern-stopper' });
  const n = new Noticer(spotsFor(route, j.leg));
  const pyr = n.spots.find(s => s.id === 'pyramid-bank')!;
  const at = j.track.nearest(pyr.x, pyr.z).s;
  const eye = eyeAt(j, at, pyr);
  const ids = (xs: { id: string }[]) => xs.map(s => s.id).filter(id => id === 'pyramid-bank');
  assert.deepEqual(ids(n.look(eye, DWELL * 0.5, flat)), []);
  const away = eyeAt(j, at, { fx: -eye.fx, fz: -eye.fz });
  assert.deepEqual(ids(n.look(away, 0.1, flat)), []);
  assert.deepEqual(ids(n.look(eye, DWELL * 0.6, flat)), [], 'looking away resets the count');
  assert.deepEqual(ids(n.look(eye, DWELL * 0.6, flat)), ['pyramid-bank']);
  assert.deepEqual(n.look(eye, 5, flat).filter(s => s.id === 'pyramid-bank'), [], 'found only once');
});

test('secrets: out of range is not seen, the viaduct is found looking out from it, and the announcement is heard', () => {
  const j = new Journey(route, 1, { run: 'northern-stopper' });
  const n = new Noticer(spotsFor(route, j.leg));
  const bee = n.spots.find(s => s.id === 'worker-bee')!;
  assert.deepEqual(n.look(eyeAt(j, 3000, bee), 3, flat).filter(s => s.id === 'worker-bee'), []);
  const via = n.spots.find(s => s.id === 'viaduct-bricks')!, mid = (via.from + via.to) / 2, p = j.track.at(mid);
  assert.deepEqual(n.look(eyeAt(j, mid, { fx: p.dx, fz: p.dz }), 3, flat).filter(s => s.id === 'viaduct-bricks'), [], 'looking ahead is not looking out');
  assert.deepEqual(n.look(eyeAt(j, mid, { fx: -p.dz, fz: p.dx }), 1.2, flat).filter(s => s.id === 'viaduct-bricks').length, 1);
  const said = j.announcements.find(a => a.text.includes('Sorted'));
  assert.ok(said, 'the stopper says it');
  assert.deepEqual(n.hear(said.text).map(s => s.id), ['see-it-say-it']);
  assert.deepEqual(n.hear(said.text), []);
});

test('photographs: on screen maths, compass words, and the caption names the place and the landmark', () => {
  const eye: Eye = { x: 0, y: 0, z: 0, fx: 0, fy: 0, fz: -1, fov: 60, aspect: 1, inTrain: false, s: 0, dx: 0, dz: -1 };
  const p = onScreen(eye, 0, 0, -100)!; assert.ok(Math.abs(p.nx) < 1e-9 && Math.abs(p.ny) < 1e-9);
  assert.ok(onScreen(eye, 100, 0, -100)!.nx > 1, 'east of a north look, off to the right');
  assert.equal(onScreen(eye, 0, 0, 100), null);
  assert.equal(facing(0, -1), 'north'); assert.equal(facing(-1, 0), 'west'); assert.equal(facing(0.7, 0.7), 'south-east');
  const j = new Journey(route, 1, { run: 'northern-stopper' });
  const n = new Noticer(spotsFor(route, j.leg)), pyr = n.spots.find(s => s.id === 'pyramid-bank')!;
  const via = j.leg.features.find(f => f.id === 'stockport-viaduct')!, s = (via.from + via.to) / 2;
  const e = eyeAt(j, s, pyr), seen = n.photograph(e, flat);
  assert.ok(seen.some(x => x.id === 'pyramid-bank'));
  const w = viewWords(route, j.leg, e, null, seen, flat);
  assert.equal(w.where, 'Stockport Viaduct');
  assert.ok(w.inFrame[0] === pyr.name, JSON.stringify(w));
  assert.ok(!w.inFrame.includes('Stockport Pyramid'), 'the pyramid is named once');
  assert.match(viewWords(route, j.leg, eyeAt(j, 4300, { fx: 1, fz: 0 }), null, [], flat).where, /^Between Heaton Chapel and Levenshulme$|^Nearing|^Leaving/);
  assert.equal(viewWords(route, j.leg, e, { name: 'Stockport', platform: '4' }, [], flat).where, 'Stockport, platform 4');
});

test('guard: seeded, comes after a call, reaches the row before the passenger stands, and walks on once shown', () => {
  let came = 0;
  for (let seed = 1; seed <= 40; seed++) for (const run of ['northern-stopper', 'avanti-euston', 'crosscountry-bristol']) {
    const j = new Journey(route, seed, { run }), p = planGuard(j), q = planGuard(new Journey(route, seed, { run }));
    assert.deepEqual(p, q, 'same seed, same guard');
    if (!p) continue;
    came++;
    assert.ok(p.tEnter > j.stops[0]!.dep && p.tEnter > j.tSeated, `${run} ${seed}: after leaving and after sitting`);
    assert.ok(p.tReach + p.askFor < j.tStand, `${run} ${seed}: before standing`);
    assert.match(p.ask, /Stockport/);
    const pose: GuardPose = { visible: false, u: 0, v: 0, yaw: 0, walking: false, phase: 'away' };
    assert.equal(guardAt(p, p.tEnter - 1, null, pose).phase, 'away');
    assert.equal(guardAt(p, (p.tEnter + p.tReach) / 2, null, pose).phase, 'coming');
    assert.equal(guardAt(p, p.tReach + 1, null, pose).phase, 'asking');
    assert.ok(Math.abs(pose.u - p.uRow) < 1e-9);
    const shown = p.tReach + 5;
    assert.equal(guardAt(p, shown + 1, shown, pose).phase, 'checking');
    assert.equal(guardAt(p, guardLeaves(p, shown) + 1, shown, pose).phase, 'going');
    assert.ok((pose.u - p.uRow) * p.dir > 0, 'on the way the walk was going');
    assert.equal(guardAt(p, guardLeaves(p, shown) + 60, shown, pose).phase, 'gone');
    // never shown: they wait, then move on
    assert.equal(guardAt(p, p.tReach + p.askFor - 1, null, pose).phase, 'asking');
    assert.equal(guardAt(p, p.tReach + p.askFor + 1, null, pose).phase, 'going');
  }
  assert.ok(came > 40 && came < 120, `the guard comes on most journeys, not all (${came} of 120)`);
});
