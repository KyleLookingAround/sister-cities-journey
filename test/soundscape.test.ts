// The soundscape's pure parts (src/render/soundscape/): noise that loops cleanly and is softer than white, control
// curves that wander without a grid, echoes that decay and are as loud as each other, the mix's promises (quiet at
// rest, the carriage's high-cut, little air hiss, squeal only on tight curves, quieter at night, Light lighter, nothing
// allocated per call), the line's curves and switches from the real tracks, the stations' roofs, and the packs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { brown, pink, wander } from '../src/render/soundscape/noise.ts';
import { impulse, SPACES } from '../src/render/soundscape/reverb.ts';
import { blankMix, mixFor, spaceFor, unitKind, type Listen } from '../src/render/soundscape/mix.ts';
import { curveAt, lineAcoustics, roofAt, roofsOf, switchesCrossed } from '../src/render/soundscape/acoustics.ts';
import { birdsOf, chimeNotes, countryOf } from '../src/render/soundscape/packs.ts';
import { Track } from '../src/sim/route.ts';
import { toLatLon } from '../src/sim/geo.ts';
import type { RailLegDef } from '../src/sim/types.ts';
import { stockport } from './net.ts';

/** A seeded generator, so the tests repeat. */
function seeded(s = 1): () => number { return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }
const rms = (d: ArrayLike<number>) => { let s = 0; for (let i = 0; i < d.length; i++) s += d[i]! * d[i]!; return Math.sqrt(s / d.length); };
/** The mean squared step from one sample to the next: high for hiss, low for rumble. */
const roughness = (d: ArrayLike<number>) => { let s = 0; for (let i = 1; i < d.length; i++) s += (d[i]! - d[i - 1]!) ** 2; return s / (d.length - 1) / (rms(d) ** 2 || 1); };

test('noise loops without a step and is softer than white', () => {
  for (const [name, d] of [['pink', pink(44100, seeded(3))], ['brown', brown(44100, seeded(4))]] as const) {
    const step = Math.abs(d[d.length - 1]! - d[0]!), typical = rms(d);
    assert.ok(step < typical * 1.5, `${name}: the loop's join steps ${step.toFixed(3)} against ${typical.toFixed(3)}`);
    assert.ok(Math.max(...Array.from(d, Math.abs)) <= 0.91, `${name} stays under full scale`);
  }
  const white = Float32Array.from({ length: 44100 }, seeded(5)).map(x => x * 2 - 1);
  assert.ok(roughness(pink(44100, seeded(6))) < roughness(white) * 0.6, 'pink is smoother than white');
  assert.ok(roughness(brown(44100, seeded(7))) < roughness(pink(44100, seeded(8))) * 0.2, 'brown is a rumble');
});

test('control curves wander from 0 to 1, loop, and turn at irregular times', () => {
  const d = wander(30000, 1000, seeded(9));
  assert.ok(Math.min(...d) >= 0 && Math.max(...d) <= 1);
  assert.ok(Math.abs(d[d.length - 1]! - d[0]!) < 0.02, 'it ends where it starts');
  // the turning points (where the slope changes sign) aren't on a grid: their gaps vary
  const turns: number[] = [];
  for (let i = 1; i < d.length - 1; i++) if ((d[i]! - d[i - 1]!) * (d[i + 1]! - d[i]!) < 0) turns.push(i);
  const gaps = turns.slice(1).map((t, i) => t - turns[i]!), mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
  const spread = Math.sqrt(gaps.reduce((a, b) => a + (b - mean) ** 2, 0) / gaps.length);
  assert.ok(gaps.length > 10 && spread / mean > 0.2, `turns every ${mean.toFixed(0)} ± ${spread.toFixed(0)} samples`);
});

test('every space has an echo that decays, as loud as the others', () => {
  const sr = 22050;
  for (const s of Object.keys(SPACES) as (keyof typeof SPACES)[]) {
    const [l, r] = impulse(s, sr, 1, seeded(11));
    assert.equal(l.length, r.length);
    const e = rms(l) ** 2 * l.length + rms(r) ** 2 * r.length;
    assert.ok(Math.abs(e / 2 - 1) < 0.01, `${s}: energy ${e.toFixed(3)}`);
    const q = Math.floor(l.length / 4), early = rms(l.subarray(0, q)), late = rms(l.subarray(3 * q));
    assert.ok(late < early * 0.5, `${s} decays`);
  }
  assert.ok(impulse('carriage', sr)[0].length < impulse('shed', sr)[0].length / 4, 'a carriage is far drier than a train shed');
  assert.ok(impulse('shed', sr, 0.5)[0].length < impulse('shed', sr)[0].length, 'Light shortens the tail');
});

const base: Listen = { place: 'carriage', unit: 'emu', line: 'open', habitat: 'urban', detail: 'full', speed: 0, accel: 0, near: 1, doors: 0, curve: 0, rain: 0, wind: 3, night: 0 };
const at = (o: Partial<Listen>) => mixFor({ ...base, ...o });

test('the mix: the train is quiet at rest, rises with speed, and the carriage cuts the treble', () => {
  const rest = at({}), going = at({ speed: 30 });
  assert.equal(rest.rumble, 0); assert.equal(rest.roar, 0); assert.equal(rest.air, 0);
  assert.ok(rest.hvac > 0, 'the air conditioning runs at a stand');
  assert.ok(going.rumble > 0 && going.roar > 0);
  assert.ok(at({ speed: 40 }).roar > at({ speed: 15 }).roar);
  assert.ok(going.trainCut < 3500, 'a gentle high-cut inside');
  assert.ok(at({ place: 'outside', speed: 30 }).trainCut > 8000, 'none outside');
  assert.ok(going.air < going.roar * 0.4, 'the air rush stays well under the roll: no hiss');
  assert.ok(going.airF < 2500 && going.rainCut <= 1500, 'and the noise inside is low-passed');
  assert.equal(at({ place: 'outside', speed: 30, near: 0 }).rumble, 0, 'out of earshot, nothing');
});

test('the mix: the drive by unit, squeal on tight curves only, a viaduct\'s hollow', () => {
  assert.ok(at({ speed: 10, accel: 0.8 }).motor > at({ speed: 10 }).motor * 3, 'the whine pulling away');
  assert.equal(at({ speed: 10 }).diesel, 0);
  const v = at({ unit: 'diesel' }); assert.ok(v.diesel > 0, 'a diesel idles at a stand');
  assert.ok(at({ unit: 'diesel', speed: 10, accel: 0.8 }).dieselF > v.dieselF, 'and revs to pull away');
  assert.ok(at({ unit: 'tilt', speed: 40, curve: 1 / 800 }).tilt > 0); assert.equal(at({ speed: 40, curve: 1 / 800 }).tilt, 0);
  assert.ok(at({ speed: 9, curve: 1 / 180 }).squeal > 0, 'squeal on a 180 m curve');
  assert.equal(at({ speed: 9, curve: 1 / 1000 }).squeal, 0, 'none on a gentle one');
  assert.equal(at({ speed: 0.5, curve: 1 / 180 }).squeal, 0, 'none at a crawl');
  assert.ok(at({ speed: 20, line: 'viaduct' }).hollow > 0); assert.equal(at({ speed: 20 }).hollow, 0);
});

test('the mix: places, weather, night and detail', () => {
  assert.ok(at({ place: 'shed' }).murmur > at({ place: 'platform' }).murmur, 'a shed is busier than an open platform');
  assert.ok(at({ place: 'platform' }).rates.pigeons > 0 && at({ place: 'carriage' }).rates.pigeons === 0);
  assert.ok(at({ place: 'carriage', speed: 20 }).rates.rattles > at({ place: 'carriage', speed: 5 }).rates.rattles);
  assert.ok(at({ rain: 1 }).rainRoof > at({ rain: 1 }).rainHiss * 4, 'inside, rain drums on the roof more than it hisses');
  assert.ok(at({ place: 'platform', rain: 1 }).rainHiss > at({ rain: 1 }).rainHiss);
  const day = at({ place: 'platform' }), night = at({ place: 'platform', night: 1 });
  assert.ok(night.murmur < day.murmur * 0.5 && night.level < day.level && night.rates.birds === 0, 'quieter at night');
  assert.ok(at({ place: 'shed', detail: 'light' }).rates.steps < day.rates.steps + at({ place: 'shed' }).rates.steps, 'Light makes fewer small sounds');
  assert.equal(at({ place: 'shed', detail: 'light' }).rates.steps, at({ place: 'shed' }).rates.steps / 2);
  assert.ok(at({ place: 'carriage', doors: 1 }).murmur > at({}).murmur, 'the platform comes in through open doors');
  // filled in place, not made anew each frame
  const out = blankMix(); assert.equal(mixFor(base, out), out);
});

test('the space follows the place and the line', () => {
  assert.equal(spaceFor('carriage', 'open'), 'carriage');
  assert.equal(spaceFor('carriage', 'tunnel'), 'tunnel');
  assert.equal(spaceFor('outside', 'viaduct'), 'viaduct');
  assert.equal(spaceFor('shed', 'open'), 'shed');
  assert.equal(unitKind('390'), 'tilt'); assert.equal(unitKind('221'), 'diesel'); assert.equal(unitKind('323'), 'emu'); assert.equal(unitKind('331'), 'emu');
});

test('the line: a circle\'s curvature, a straight\'s none, switches counted as they are crossed', () => {
  const origin = { lat: 53.4, lon: -2.15 }, R = 200, pts: [number, number][] = [];
  for (let i = 0; i <= 60; i++) { const a = (i / 60) * Math.PI; const p = toLatLon(R * Math.cos(a), R * Math.sin(a), origin); pts.push([p.lat, p.lon]); }
  const arc = new Track(pts, origin), net = { pieces: [], nodes: [{ at: pts[30]!, kind: 'switch' as const }, { at: pts[45]!, kind: 'crossing' as const }, { at: [origin.lat + 0.01, origin.lon] as [number, number], kind: 'switch' as const }] };
  const l = lineAcoustics(arc, net, origin);
  const k = curveAt(l, arc.length / 2);
  assert.ok(Math.abs(k - 1 / R) < 0.15 / R, `curvature ${k.toFixed(5)} against ${(1 / R).toFixed(5)}`);
  assert.equal(l.switches.length, 2, 'the far switch is on another line');
  assert.equal(switchesCrossed(l, 0, arc.length), 2);
  assert.equal(switchesCrossed(l, arc.length, 0), 2, 'either way round');
  assert.equal(switchesCrossed(l, 0, l.switches[0]! - 1), 0);
  const straight = new Track([[53.4, -2.15], [53.41, -2.15]], origin);
  assert.ok(curveAt(lineAcoustics(straight, undefined, origin), 300) < 1e-6);
});

test('the real line to Piccadilly: switches at the throats, no impossible curves', () => {
  const route = stockport(), leg = route.legs.find(x => x.kind === 'rail') as RailLegDef;
  const track = new Track(leg.track, route.origin), l = lineAcoustics(track, leg.network, route.origin);
  assert.ok(l.switches.length > 10, `${l.switches.length} switches on the run's track`);
  assert.ok(l.switches.some(s => s > track.length - 1500), 'some in Piccadilly\'s throat');
  assert.ok(Math.max(...l.curve) < 1 / 60, `the tightest curve, radius ${(1 / Math.max(...l.curve)).toFixed(0)} m`);
  const roofs = roofsOf(Object.values(route.places), route.origin);
  assert.ok(roofs.length > 0, 'the stations have canopies or a shed');
  const r = roofs[0]!, cx = r.xs.reduce((a, b) => a + b, 0) / r.xs.length, cz = r.zs.reduce((a, b) => a + b, 0) / r.zs.length;
  assert.ok(roofAt(roofs, cx, cz) !== null || r.xs.length > 4, 'under its own roof');
  assert.equal(roofAt(roofs, 1e6, 1e6), null);
});

test('packs: chimes and birds by country and tags, the most specific winning', () => {
  assert.equal(countryOf('fr-FR'), 'fr'); assert.equal(countryOf('de-DE'), 'de'); assert.equal(countryOf('xx'), 'gb');
  assert.deepEqual(chimeNotes('gb', false, 'Avanti West Coast'), [587.3, 880, 740]);
  assert.deepEqual(chimeNotes('gb', false, 'Northern'), [659.3, 523.3]);
  assert.equal(chimeNotes('gb', true, '').length, 3);
  assert.notDeepEqual(chimeNotes('de', true, ''), chimeNotes('gb', true, ''));
  assert.ok(birdsOf('gb', 'coast', false).includes('gull'));
  assert.ok(!birdsOf('gb', 'urban', false).includes('pigeon') && birdsOf('gb', 'urban', true).includes('pigeon'));
});

test('Calm, the default mix: nothing grating, softer, few small sounds, near silence at rest', () => {
  const calm = (o: Partial<Listen>) => mixFor({ ...base, mode: 'calm', ...o }), full = (o: Partial<Listen>) => mixFor({ ...base, mode: 'full', ...o });
  for (const o of [{ speed: 30 }, { speed: 9, curve: 1 / 200 }, { place: 'canopy' as const, rain: 1 }, { place: 'concourse' as const }, { speed: 40, unit: 'tilt' as const, curve: 1 / 1500 }]) {
    const c = calm(o), f = full(o);
    assert.equal(c.air, 0, 'no air hiss'); assert.equal(c.squeal, 0, 'no flange squeal'); assert.equal(c.pa, 0, 'no PA hum');
    assert.equal(c.rainHiss, 0, 'no rain hiss'); assert.equal(c.tilt, 0, 'no tilt hum');
    assert.equal(c.rates.rattles, 0); assert.equal(c.rates.clicks, 0); assert.equal(c.rates.pages, 0);
    assert.ok(c.roar <= f.roar && c.murmur <= f.murmur && c.level < f.level, 'softer than Full');
    const sum = (m: typeof c) => Object.values(m.rates).reduce((a, b) => a + b, 0);
    assert.ok(sum(c) <= sum(f) * 0.5, `small sounds ${sum(c).toFixed(1)} a minute against ${sum(f).toFixed(1)}`);
    assert.ok(c.trainCut <= 1300 && c.rainCut <= 1200, 'and darker');
  }
  // standing still in the carriage with the doors shut: only the air conditioning's soft rush and a little talk
  const still = calm({});
  assert.equal(still.rumble + still.roar + still.air + still.motor, 0);
  assert.ok(still.hvac <= 0.02 && still.murmur <= 0.04, `near silence: hvac ${still.hvac}, murmur ${still.murmur}`);
  assert.equal(mixFor({ ...base }).air, full({}).air, 'no mode given is Full');
});

test('Full: nothing grating either (no PA hum, squeal and hiss capped, rattles and clicks rare)', () => {
  const f = (o: Partial<Listen>) => mixFor({ ...base, mode: 'full', ...o });
  assert.equal(f({ place: 'canopy' }).pa, 0, 'no PA hum');
  assert.ok(f({ speed: 9, curve: 1 / 200 }).squeal <= 0.004, 'squeal capped');
  assert.ok(f({ place: 'platform', rain: 1 }).rainHiss <= 0.02, 'rain hiss low');
  assert.ok(f({ speed: 40 }).rates.rattles <= 6, 'a few rattles a minute at most');
  assert.ok(f({ place: 'concourse' }).rates.clicks <= 0.5, 'clicks rare');
});

test('Speaker: the lows a phone can\'t play turned down and cut, the mids left; Headphones the whole mix', () => {
  for (const o of [{ speed: 30 }, { speed: 20, line: 'viaduct' as const }, { unit: 'diesel' as const, speed: 6, accel: 0.8 }]) {
    const sp = mixFor({ ...base, ...o, output: 'speaker' }), hp = mixFor({ ...base, ...o, output: 'headphones' });
    assert.ok(sp.outHP >= 120 && hp.outHP <= 30, `cut ${sp.outHP} Hz on a speaker, open (${hp.outHP}) on headphones`);
    assert.ok(sp.rumble <= hp.rumble * 0.3 && sp.hollow <= hp.hollow * 0.4 && sp.diesel <= hp.diesel * 0.5, 'the lows well down');
    assert.equal(sp.roar, hp.roar, 'the roll of the wheels kept');
  }
  assert.equal(mixFor({ ...base }).outHP, 20, 'no output given is Headphones');
});

test('ears adapt: a steady layer eases about 3 dB over three minutes, a new or louder one is heard afresh, quiet recovers', async () => {
  const { EarAdapt, ADAPT_FLOOR, ADAPT_SECS } = await import('../src/render/soundscape/mix.ts');
  const ears = new EarAdapt(), ride = () => mixFor({ ...base, speed: 30, mode: 'calm' });
  const first = ears.apply(ride(), 0.05).roar;
  let m = ride();
  for (let t = 0; t < ADAPT_SECS + 10; t += 1) m = ears.apply(ride(), 1);
  assert.ok(Math.abs(m.roar / first - ADAPT_FLOOR) < 0.01, `after ${ADAPT_SECS} s the roll is at ${(m.roar / first).toFixed(2)}`);
  const rain = ears.apply(mixFor({ ...base, speed: 30, mode: 'calm', rain: 1 }), 1);
  assert.ok(Math.abs(rain.rainRoof - mixFor({ ...base, speed: 30, mode: 'calm', rain: 1 }).rainRoof) < 1e-9, 'the rain starting is heard at its full level');
  assert.ok(rain.roar < first, 'while the roll stays eased');
  for (let t = 0; t < ADAPT_SECS + 10; t += 1) ears.apply(mixFor({ ...base, mode: 'calm' }), 1);   // standing still a while
  assert.ok(Math.abs(ears.apply(ride(), 1).roar - first) < first * 0.02, 'after a quiet spell the roll comes back fresh');
});

test('recorded beds: under the synthesis when loaded, none without them; the synthesis they stand in for comes down', () => {
  const ride = (o: Partial<Listen> = {}) => mixFor({ ...base, speed: 30, rain: 1, ...o });
  const without = ride(), withBeds = ride({ beds: true });
  assert.equal(without.bedCarriage + without.bedRain + without.bedStation, 0, 'no beds unless loaded');
  assert.ok(withBeds.bedCarriage > 0 && withBeds.bedRain > 0, 'the carriage and the rain recorded');
  assert.ok(withBeds.roar < without.roar && withBeds.rainRoof < without.rainRoof, 'their synthesis down');
  assert.equal(withBeds.bedStation, 0, 'no station bed inside');
  const plat = mixFor({ ...base, place: 'platform', beds: true });
  assert.ok(plat.bedStation > 0 && plat.bedCarriage === 0 && plat.murmur < mixFor({ ...base, place: 'platform' }).murmur, 'a station\'s hall on the platform, the murmur down');
  assert.equal(mixFor({ ...base, beds: true }).bedCarriage, 0, 'standing still, no carriage roll');
});

test('the sea: surf by the share of sea round and the wind, a gale from about 10 m/s, both muffled inside', () => {
  const plat = { place: 'platform' as const, beds: true };
  assert.equal(at({ ...plat, sea: 0, wind: 4 }).bedSurf, 0, 'no sea, no surf');
  assert.ok(at({ ...plat, sea: 0.5, wind: 4 }).bedSurf > 0, 'surf where the sea is');
  assert.ok(at({ ...plat, sea: 0.5, wind: 20 }).bedSurf > at({ ...plat, sea: 0.5, wind: 4 }).bedSurf, 'a storm\'s surf is bigger');
  assert.equal(at({ ...plat, sea: 0.5, wind: 6 }).bedGale, 0, 'no gale in a breeze');
  const storm = at({ ...plat, sea: 0.5, wind: 20 });
  assert.ok(storm.bedGale > 0 && storm.wind < at({ ...plat, sea: 0.5, wind: 20, beds: false }).wind, 'the gale takes over the synthesised wind');
  const inside = at({ sea: 0.5, wind: 20, beds: true, speed: 20 });
  assert.ok(inside.bedSurf < storm.bedSurf && inside.bedOutCut < storm.bedOutCut, 'through the walls, softer and duller');
  assert.equal(at({ ...plat, sea: 0.5, wind: 20, beds: false }).bedSurf, 0, 'nothing without the beds');
  assert.ok(at({ ...plat, sea: 0.5, wind: 20, mode: 'calm' }).bedSurf < storm.bedSurf, 'Calm softer');
});
