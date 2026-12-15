// The soundscape's mix as numbers: from what the passenger hears from (the place, the unit, the speed and the braking,
// the line under the wheels, the weather, the hour), the target level and colour of every continuous layer and how
// often each kind of small sound happens, in the player's mix (Calm by default, or Full). Pure, so the tests can hold
// it to its promises (quiet at rest, no hiss, the carriage's high-cut, quieter at night, Light detail lighter, Calm
// soft and sparse); the engine (engine.ts) only sets these targets on nodes it built once.
import type { Space } from './reverb.ts';

/** Where the passenger hears from. */
export type Place = 'platform' | 'canopy' | 'shed' | 'concourse' | 'carriage' | 'vestibule' | 'outside' | 'street';
/** How the train is driven: electric (motor whine), diesel (an engine's throb under the floor), tilting electric (the
 *  whine and the tilt's hum), or a bus (a diesel, smaller). */
export type UnitKind = 'emu' | 'diesel' | 'tilt' | 'bus';
/** What's beside the line here. */
export type LineKind = 'open' | 'viaduct' | 'bridge' | 'cutting' | 'tunnel';
export type Habitat = 'urban' | 'suburban' | 'rural' | 'coast';
export type Detail = 'full' | 'light';
/** The mix the player chose: Calm (the default: a soft, sparse carriage you'd leave on for an hour, only the wheels'
 *  roll, the rain, a little of the people and the announcements) or Full (every layer, still with nothing grating). */
export type Mode = 'calm' | 'full';
/** What it plays through: a phone's speaker (no lows to speak of: synthesised rumble there only buzzes, so the mix
 *  leans on the mids) or headphones and proper speakers (the whole mix). */
export type Output = 'speaker' | 'headphones';

export interface Listen {
  place: Place; unit: UnitKind; line: LineKind; habitat: Habitat; detail: Detail;
  /** The train's speed (m/s) and acceleration (m/s², negative braking). */
  speed: number; accel: number;
  /** How near the train is, 1 inside or beside it to 0 out of earshot. */
  near: number;
  /** The doors, 0 shut to 1 open. */
  doors: number;
  /** The curve under the train, 1/radius (1/m). */
  curve: number;
  /** Rain 0 to 1, the wind's strength (m/s), the night 0 to 1. */
  rain: number; wind: number; night: number;
  /** Calm or Full (Full when not given). */
  mode?: Mode;
  /** Speaker or Headphones (Headphones when not given). */
  output?: Output;
  /** Recorded beds under the synthesis (a carriage's roll, rain on the roof, a station's hall), when loaded. */
  beds?: boolean;
  /** How much of the ground round the listener is sea, 0 to 1 (sampled in a ring a few hundred metres out). */
  sea?: number;
}

/** The continuous layers' targets: gains (linear) and frequencies (Hz), and the small sounds' rates (a minute). */
export interface Mix {
  rumble: number; rumbleF: number;
  roar: number; roarF: number;
  air: number; airF: number;
  /** The low-pass over everything the train makes: the body's high-cut inside. */
  trainCut: number;
  motor: number; motorF: number;
  diesel: number; dieselF: number; throb: number;
  tilt: number;
  squeal: number; squealF: number;
  hollow: number;
  hvac: number;
  rainRoof: number; rainHiss: number; rainCut: number;
  wind: number;
  murmur: number; murmurScale: number; murmurCut: number;
  pa: number;
  traffic: number;
  space: Space;
  /** The whole scene's level (quieter at night). */
  level: number;
  /** The high-pass at the very end (Hz): open on headphones, about 160 Hz on a phone's speaker. */
  outHP: number;
  /** The recorded beds' gains (0 without them). */
  bedCarriage: number; bedRain: number; bedStation: number;
  /** The sea's beds: surf on the shore and a gale's roar, and the high-cut they're heard through (low inside). */
  bedSurf: number; bedGale: number; bedOutCut: number;
  rates: { steps: number; pigeons: number; birds: number; rattles: number; pages: number; clicks: number; distant: number; drops: number };
}

const clamp = (x: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x));
const INSIDE = new Set<Place>(['carriage', 'vestibule']);
const STATION = new Set<Place>(['platform', 'canopy', 'shed', 'concourse']);
const ROOFED = new Set<Place>(['canopy', 'shed', 'concourse']);

/** The unit's kind from its class (src/sim/units.ts ids): a Pendolino tilts, a Voyager is diesel, the rest electric. */
export function unitKind(id: string): UnitKind {
  if (id === '390') return 'tilt';
  if (id === '220' || id === '221' || /^1[4-9]\d$/.test(id)) return 'diesel';
  return 'emu';
}

/** The reverb's space for a place on a kind of line. */
export function spaceFor(place: Place, line: LineKind): Space {
  if (place === 'carriage' || place === 'vestibule') return line === 'tunnel' ? 'tunnel' : line === 'cutting' ? 'cutting' : place;
  if (place === 'outside') return line === 'viaduct' || line === 'bridge' ? 'viaduct' : line === 'cutting' ? 'cutting' : line === 'tunnel' ? 'tunnel' : 'open';
  if (place === 'street') return 'open';
  return place;
}

export function mixFor(h: Listen, out: Mix = blankMix()): Mix {
  const inside = INSIDE.has(h.place), station = STATION.has(h.place), roofed = ROOFED.has(h.place);
  const v = Math.abs(h.speed), k = clamp(v / 40), moving = v > 0.3 ? 1 : clamp(v / 0.3);
  const near = inside ? 1 : clamp(h.near);
  const pull = clamp(Math.max(0, h.accel) / 0.8), brake = clamp(Math.max(0, -h.accel) / 0.8);
  const drive = clamp(pull + 0.4 * brake) * moving;
  const dayK = 1 - 0.6 * clamp(h.night), light = h.detail === 'light';
  const viaduct = h.line === 'viaduct' || h.line === 'bridge', cutting = h.line === 'cutting' || h.line === 'tunnel';
  const reflect = cutting ? 1.3 : 1;
  // the train: a rumble felt more than heard, the rolling roar in the middle, air only at speed; through the body inside
  const rumble = (0.025 + 0.19 * Math.pow(k, 0.7)) * moving * near * (viaduct ? 1.2 : 1);
  const roar = (inside ? 0.38 : 0.45) * Math.pow(k, 0.8) * near * reflect * (viaduct ? 0.8 : 1);
  const air = (inside ? 0.05 : 0.1) * Math.pow(k, 1.5) * near;
  // the drive: an electric's whine rising with the speed, loud pulling away, softer braking (regenerating)
  const electric = h.unit === 'emu' || h.unit === 'tilt';
  const motor = electric ? (0.022 * drive + 0.006 * k * moving) * near * (inside ? 1 : 0.7) : 0;
  const motorF = 45 + 26 * v;
  // a diesel's engine: idling at a station, revving with the notch; its firing frequency and the crank's throb
  const dieselUnit = h.unit === 'diesel' || h.unit === 'bus';
  const rpm = 600 + 1200 * clamp(pull * 1.2), dieselF = (rpm / 60) * 3;
  const diesel = dieselUnit ? (0.035 + 0.06 * clamp(pull * 1.2)) * near * (h.unit === 'bus' ? 0.8 : 1) : 0;
  // the tilt: its actuators' hum, more on the curves it leans into
  const tilt = h.unit === 'tilt' && inside ? (0.004 + 0.01 * clamp(h.curve * 600)) * moving : 0;
  // flange squeal: tight curves (under about 400 m radius) at modest speed, hardly at walking pace or at line speed
  const tight = clamp((h.curve - 1 / 450) / (1 / 180 - 1 / 450)), squealSpeed = clamp((v - 2) / 4) * clamp((28 - v) / 10);
  const squeal = 0.004 * tight * squealSpeed * near * (inside ? 0.6 : 1);
  // the hollow of a viaduct: the deck and the arches answering
  const hollow = viaduct && v > 2 ? 0.2 * k * near : 0;
  // the carriage's air conditioning: always on, a low hum
  const hvac = inside ? 0.03 : 0;
  // the rain: drumming on the roof overhead (the carriage's, a canopy's, a shed's), a soft hiss of it falling in the open
  const rainRoof = h.rain * (inside ? 0.09 : roofed ? 0.1 : 0.015);
  const rainHiss = h.rain * (inside ? 0.003 : roofed ? 0.008 : 0.018);
  const rainCut = inside ? 1500 : roofed ? 3500 : 5500;
  // the wind, in gusts: outside, more over a viaduct; a whisper round the body inside
  const windK = clamp(Math.abs(h.wind) / 14);
  const wind = inside ? 0.004 * windK : (0.012 + 0.03 * windK) * (viaduct ? 1.5 : 1) * (h.place === 'concourse' ? 0.2 : 1);
  // people: a station's murmur by how enclosed it is; low talk in the carriage; the platform's through open doors
  const crowd = h.place === 'concourse' ? 0.55 : h.place === 'shed' ? 0.5 : h.place === 'canopy' ? 0.4 : h.place === 'platform' ? 0.34 : h.place === 'street' ? 0.14 : 0;
  const murmur = (inside ? 0.09 + 0.15 * h.doors : crowd) * dayK;
  // (the PA's mains hum grated more than it told: gone; the announcements carry the PA)
  const pa = 0;
  const town = h.habitat === 'urban' ? 1 : h.habitat === 'suburban' ? 0.6 : 0.25;
  const traffic = (h.place === 'street' ? 0.05 : station && h.place !== 'concourse' ? 0.045 : h.place === 'outside' ? 0.025 : inside ? 0.01 * h.doors : 0) * town * (1 - 0.5 * clamp(h.night));
  const ev = light ? 0.5 : 1, day = clamp(1 - h.night * 1.5), o = out, r = o.rates;
  o.rumble = rumble; o.rumbleF = inside ? 70 + 160 * k : 110 + 300 * k;
  o.roar = roar; o.roarF = (inside ? 220 : 300) + 380 * k;
  o.air = air; o.airF = inside ? 700 + 900 * k : 1200 + 2000 * k;
  o.trainCut = inside ? 1600 + 1200 * k : 9000;
  o.motor = motor; o.motorF = motorF;
  o.diesel = diesel; o.dieselF = dieselF; o.throb = rpm / 120;
  o.tilt = tilt; o.squeal = squeal; o.squealF = 1900 + 500 * tight;
  o.hollow = hollow; o.hvac = hvac;
  o.rainRoof = rainRoof; o.rainHiss = rainHiss; o.rainCut = rainCut;
  o.wind = wind;
  o.murmur = murmur; o.murmurScale = inside ? 0.85 : 1; o.murmurCut = inside ? 1400 + 1600 * h.doors : 4000;
  o.pa = pa; o.traffic = traffic;
  o.space = spaceFor(h.place, h.line);
  o.level = 1 - 0.15 * clamp(h.night);
  const pl = h.place;
  r.steps = ev * (pl === 'concourse' ? 8 : pl === 'shed' ? 6 : pl === 'canopy' ? 5 : pl === 'platform' ? 4 : pl === 'street' ? 5 : 0) * dayK;
  r.pigeons = ev * day * (pl === 'shed' ? 2.5 : pl === 'canopy' ? 1.5 : pl === 'platform' ? 1 : pl === 'concourse' ? 0.5 : 0);
  r.birds = ev * day * (pl === 'platform' || pl === 'outside' || pl === 'street' ? (h.habitat === 'rural' ? 3 : 1.2) : inside ? 0.2 * h.doors : 0);
  r.rattles = inside && v > 3 ? ev * (1 + 5 * k) : 0;
  r.pages = inside ? ev * 0.8 : 0;
  r.clicks = ev * (pl === 'concourse' ? 0.4 : pl === 'shed' ? 0.25 : pl === 'canopy' ? 0.15 : 0);
  r.distant = ev * (station ? 1 : pl === 'outside' ? 0.6 : 0);
  r.drops = ev * h.rain * (inside ? 40 : roofed ? 25 : 0);
  o.bedCarriage = 0; o.bedRain = 0; o.bedStation = 0; o.bedSurf = 0; o.bedGale = 0; o.bedOutCut = inside ? 1800 : 7000;
  if (h.beds) beds(o, h, inside, station || roofed, moving * near, dayK);
  if (h.mode === 'calm') calm(o);
  o.outHP = 20;
  if (h.output === 'speaker') speaker(o);
  return o;
}

/** Calm: the full mix made soft and sparse. The train a low, darker roll (no air rush, no tilt hum, no squeal, a
 *  quieter whine and engine), the rain on the roof but not its hiss, the people and the town far back, and few small
 *  sounds (no rattles, page turns or clicks; footsteps, birds, distant trains and drops much rarer). Standing still
 *  with the doors shut is near silence: the air conditioning's soft rush and a little talk. */
export function calm(o: Mix): Mix {
  o.bedCarriage *= 0.75; o.bedRain *= 0.7; o.bedStation *= 0.4; o.bedSurf *= 0.7; o.bedGale *= 0.5;
  o.rumble *= 0.75; o.roar *= 0.5; o.roarF *= 0.8; o.air = 0; o.trainCut = Math.min(o.trainCut, 1300);
  o.motor *= 0.35; o.diesel *= 0.6; o.tilt = 0; o.squeal = 0; o.hollow *= 0.6; o.hvac *= 0.5;
  o.rainRoof *= 0.7; o.rainHiss = 0; o.rainCut = Math.min(o.rainCut, 1200);
  o.wind *= 0.4; o.murmur *= 0.35; o.murmurCut = Math.min(o.murmurCut, 1800); o.pa = 0; o.traffic *= 0.45;
  o.level *= 0.8;
  const r = o.rates;
  r.steps *= 0.3; r.pigeons *= 0.3; r.birds *= 0.4; r.rattles = 0; r.pages = 0; r.clicks = 0; r.distant *= 0.5; r.drops *= 0.3;
  return o;
}

/** With the recorded beds: a carriage's recorded roll under the synthesised one (which comes down), rain on the roof
 *  recorded rather than drummed, a station's hall recorded under a quieter murmur. The synthesis keeps what follows the
 *  sim moment by moment (speed, braking, curves, points, passing trains); the beds are steady. */
export function beds(o: Mix, h: Listen, inside: boolean, station: boolean, moving: number, dayK: number): Mix {
  const k = Math.min(1, Math.abs(h.speed) / 25);
  o.bedCarriage = inside ? 0.3 * Math.pow(k, 0.7) * moving : 0;
  if (inside) { o.roar *= 0.45; o.rumble *= 0.7; }
  o.bedRain = h.rain * (inside ? 0.3 : station ? 0.3 : 0.15); o.rainRoof *= 0.35;
  o.bedStation = station && !inside ? 0.15 * dayK : 0;
  if (station && !inside) o.murmur *= 0.45;
  // the sea: surf where the ground round is sea, rising with the wind into a storm's; a gale's roar from about
  // 10 m/s, fullest on the coast, taking over the synthesised wind; both far softer through the carriage's walls
  const sea = Math.min(1, Math.max(0, h.sea ?? 0)), gust = clamp((Math.abs(h.wind) - 9) / 9);
  const walls = inside ? 0.35 : 1;
  o.bedSurf = 0.22 * Math.sqrt(sea) * (0.35 + 0.65 * clamp(Math.abs(h.wind) / 18)) * walls;
  o.bedGale = 0.16 * gust * (0.5 + 0.5 * Math.sqrt(sea)) * walls * (h.place === 'concourse' ? 0.2 : 1);
  if (o.bedGale > 0) o.wind *= 1 - 0.7 * gust;
  return o;
}

/** On a phone's speaker: the lows it can't play turned well down and cut below about 160 Hz (the diesel's note and
 *  the rumble would only buzz), the rest left to carry it, so the roll of the wheels is heard in the mids. */
export function speaker(o: Mix): Mix {
  o.rumble *= 0.25; o.hollow *= 0.35; o.diesel *= 0.5; o.hvac *= 0.6; o.traffic *= 0.6; o.wind *= 0.7;
  o.bedSurf *= 1.25;   // the surf's wash is all mids and highs: a phone carries it, so it leads there
  o.outHP = 160;
  return o;
}

/** Ears adapt: a steady layer that's been on a while eases down, as real ears tune it out, and a new one is heard
 *  afresh. Each continuous layer keeps an exposure clock: while it plays near the level it settled at, the clock runs
 *  and its gain eases to ADAPT_FLOOR (about 3 dB down) over ADAPT_SECS; a clear rise (half as loud again) restarts it,
 *  and time spent quiet winds the clock back as fast. Deterministic (the real seconds between updates), so the tests
 *  can hold it; it changes only how loud, never what plays. */
export const ADAPT_SECS = 180, ADAPT_FLOOR = 0.7;
const ADAPTING = ['rumble', 'roar', 'air', 'motor', 'diesel', 'hollow', 'hvac', 'rainRoof', 'rainHiss', 'wind', 'murmur', 'traffic'] as const;
export class EarAdapt {
  private t: Record<string, number> = {};
  private ref: Record<string, number> = {};
  /** Scale the mix's layers by how long each has been on; dt the real seconds since the last call. */
  apply(m: Mix, dt: number): Mix {
    for (const k of ADAPTING) {
      const v = m[k], ref = this.ref[k] ?? 0;
      if (v > ref * 1.5 + 1e-4) { this.ref[k] = v; this.t[k] = 0; }               // a new sound, or clearly louder
      else if (v < ref * 0.1) { this.t[k] = Math.max(0, (this.t[k] ?? 0) - dt); if ((this.t[k] ?? 0) === 0) this.ref[k] = v; }
      else this.t[k] = Math.min(ADAPT_SECS, (this.t[k] ?? 0) + dt);
      m[k] = v * this.factor(k);
    }
    return m;
  }
  /** How far a layer has eased: 1 when new, ADAPT_FLOOR after ADAPT_SECS on. */
  factor(k: string): number { return 1 - (1 - ADAPT_FLOOR) * Math.min(1, (this.t[k] ?? 0) / ADAPT_SECS); }
}

/** A mix of silence, to fill. */
export function blankMix(): Mix {
  return {
    rumble: 0, rumbleF: 100, roar: 0, roarF: 300, air: 0, airF: 1000, trainCut: 9000, motor: 0, motorF: 60, diesel: 0, dieselF: 30, throb: 5,
    tilt: 0, squeal: 0, squealF: 2000, hollow: 0, hvac: 0, rainRoof: 0, rainHiss: 0, rainCut: 5000, wind: 0, murmur: 0, murmurScale: 1, murmurCut: 4000,
    pa: 0, traffic: 0, space: 'open', level: 1, outHP: 20, bedCarriage: 0, bedRain: 0, bedStation: 0, bedSurf: 0, bedGale: 0, bedOutCut: 7000,
    rates: { steps: 0, pigeons: 0, birds: 0, rattles: 0, pages: 0, clicks: 0, distant: 0, drops: 0 },
  };
}
