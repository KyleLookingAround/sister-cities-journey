// The weather, wherever and whenever the passenger is: drawn from the journey's seed and the climate of the place and
// the month (src/sim/climate.ts: the Languedoc mostly sunny, the Alps snowy in winter, Franconia foggy in autumn,
// Manchester grey and wet), or fixed by the player on the start screen (Clear, Rain, Fog, Storm).
//
// The day is a seeded field over the map and the hours: a smooth random value (a Gaussian at every node of a 4-degree
// grid and every six hours, blended between them and kept to a unit spread, so its share below any level is the same
// everywhere) read through the local climate's odds. A value low in the field is the place's clearest kind of day,
// high its wettest, so neighbours share a day (a front, a high) while each keeps its own climate, and a long journey
// passes from one weather into another smoothly; near the line between two kinds, their looks blend (each kind's share
// of a small window round the value). A second field
// decides where the wet falls as snow (more of it higher up and in winter: climate.ts). The rain comes and goes in
// showers and lulls (a smooth seeded wave), the ground stays wet for hours after it, snow lies where the month is cold
// enough, and a clear night or morning brings frost. A wet day with a strong wind is a gale (`gale`, 0 to 1 from about
// 13 m/s across the line, Beaufort 7, to 20 m/s): the Storm choice is one at full strength, and the view draws the same
// storm for either (src/render/weather.ts, the sea and the surf). The clock is the journey's base clock (src/sim/zones.ts); the
// field runs on UTC. Pure: the same seed, date, choice, place and clock give the same weather. The view draws it;
// nothing here changes the journey.
import { rand } from './random.ts';
import { climateAt, snowCover, KIND_LOOKS, type WeatherKind, type MonthClimate } from './climate.ts';
import { utcOffset } from './zones.ts';

export type { WeatherKind } from './climate.ts';
export type WeatherChoice = 'seeded' | 'clear' | 'rain' | 'fog' | 'storm';
export const WEATHER_CHOICES: [WeatherChoice, string][] = [['seeded', 'As it comes'], ['clear', 'Clear'], ['rain', 'Rain'], ['fog', 'Fog'], ['storm', 'Storm']];

export interface Weather {
  kind: WeatherKind;
  /** Cloud cover 0 to 1, the rain's usual strength 0 to 1, how far you can see (m), how wet the ground is 0 to 1. */
  cloud: number; rain: number; fog: number; wet: number;
  frost: boolean;
  /** The air temperature (°C) at the hour, and the wind across the line (m/s, + from the left). */
  temp: number; wind: number;
  /** How much of a gale is blowing (0 none, 1 a full storm): rain on a wind of 13 to 20 m/s. */
  gale: number;
  /** How much of what falls is snow (0 rain to 1 snow), and how much snow lies on the ground and the roofs (0 to 1). */
  snow: number; cover: number;
  /** The showers' wave: phases and periods (s), seeded. */
  wave: [number, number, number, number];
}

/** Where the weather is wanted: a point and its height (m above sea level; the climate grid's own when absent). */
export interface WeatherPlace { lat: number; lon: number; height?: number }
/** Stockport, for a caller that names no place. */
export const MANCHESTER: WeatherPlace = { lat: 53.405, lon: -2.163, height: 60 };

/** The kinds from the clearest day to the wettest, the order the field reads the odds in (a still foggy day sits by
 *  the clear one: both come with high pressure). */
const ORDER: WeatherKind[] = ['clear', 'fog', 'fair', 'overcast', 'drizzle', 'rain'];
const STEP = 4, BLOCK = 6, BLEND = 0.05;
const WET: Record<WeatherKind, number> = { clear: 0.1, fair: 0.2, overcast: 0.45, drizzle: 1, rain: 1, fog: 0.5 };

/** A stable 32-bit mix of the seed and a node. */
function mix(seed: number, a: number, b: number, c: number, salt: number): number {
  let h = (seed ^ 0x9e3779b9) >>> 0;
  for (const v of [a, b, c, salt]) { h = Math.imul(h ^ (v | 0), 0x85ebca6b) >>> 0; h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35) >>> 0; h ^= h >>> 16; }
  return h || 1;
}
/** A seeded standard Gaussian for a node of the field (Box-Muller on two draws). */
function gauss(seed: number, i: number, j: number, b: number, salt: number): number {
  const g = { rngState: mix(seed, i, j, b, salt) }, u1 = Math.max(1e-9, rand(g)), u2 = rand(g);
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(6.283185307 * u2);
}
const smooth = (t: number) => t * t * (3 - 2 * t);
/** The standard normal's share below z (Abramowitz and Stegun 7.1.26 on erf, good to 1e-7). */
function phi(z: number): number {
  const x = Math.abs(z) / Math.SQRT2, t = 1 / (1 + 0.3275911 * x);
  const erf = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return 0.5 * (1 + (z < 0 ? -erf : erf));
}
/** The field's value at a point and an hour (hours from the date's UTC midnight), 0 to 1, evenly spread. */
function field(seed: number, lat: number, lon: number, hours: number, salt: number): number {
  const y = lat / STEP, x = lon / STEP, t = hours / BLOCK;
  const i = Math.floor(y), j = Math.floor(x), b = Math.floor(t);
  const fy = smooth(y - i), fx = smooth(x - j), ft = smooth(t - b);
  let sum = 0, w2 = 0;
  for (let di = 0; di < 2; di++) for (let dj = 0; dj < 2; dj++) for (let db = 0; db < 2; db++) {
    const w = (di ? fy : 1 - fy) * (dj ? fx : 1 - fx) * (db ? ft : 1 - ft);
    if (w <= 0) continue;
    sum += w * gauss(seed, i + di, j + dj, b + db, salt); w2 += w * w;
  }
  return phi(sum / Math.sqrt(w2 || 1));
}
/** Days from 2000-01-01 to an ISO date, so the field runs on through midnight. */
const dayNumber = (date: string): number => { const [y = 2026, m = 1, d = 1] = date.split('-').map(Number); return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(2000, 0, 1)) / 86400000); };

/** The kind of day a field value falls in through the climate's odds, and the share of each kind within BLEND of it
 *  (the window clipped to 0 to 1), for blending the looks smoothly across the lines between kinds, however rare one. */
interface Read { kind: WeatherKind; weights: number[] }
function kindFor(c: MonthClimate, u: number): Read {
  const total = ORDER.reduce((a, k) => a + Math.max(0, c.kinds[k]), 0) || 1;
  const a = Math.max(0, u - BLEND), b = Math.min(1, u + BLEND), weights: number[] = [];
  let lo = 0, kind: WeatherKind = ORDER[ORDER.length - 1]!;
  for (let q = 0; q < ORDER.length; q++) {
    const hi = q === ORDER.length - 1 ? 1 : lo + Math.max(0, c.kinds[ORDER[q]!]) / total;
    if (u >= lo && u < hi) kind = ORDER[q]!;
    weights.push(Math.max(0, Math.min(b, hi) - Math.max(a, lo)) / (b - a));
    lo = hi;
  }
  return { kind, weights };
}

interface Look { cloud: number; rain: number; fog: number; wet: number }
/** The looks of the kinds round a field value, blended by their shares (the distance you can see blended in its log). */
function lookOf(r: Read, out: Look): Look {
  out.cloud = 0; out.rain = 0; out.wet = 0; let logFog = 0;
  r.weights.forEach((w, q) => {
    if (w <= 0) return;
    const k = ORDER[q]!, l = KIND_LOOKS[k];
    out.cloud += l.cloud * w; out.rain += l.rain * w; out.wet += WET[k] * w; logFog += Math.log(l.fog) * w;
  });
  out.fog = Math.exp(logFog);
  return out;
}
const fixedRead = (k: WeatherKind): Read => ({ kind: k, weights: ORDER.map(x => (x === k ? 1 : 0)) });
const CHOSEN: Record<Exclude<WeatherChoice, 'seeded'>, WeatherKind> = { clear: 'clear', rain: 'rain', fog: 'fog', storm: 'rain' };
/** A storm's wind across the line (m/s): a severe gale. */
const STORM_WIND = 21;

/** The weather at a place and a moment: the seed, the ISO date, the base clock (s after midnight in the base country's
 *  time), the player's choice, the place and the base country. */
export function drawWeather(seed: number, date: string, clock: number, choice: WeatherChoice = 'seeded', at: WeatherPlace = MANCHESTER, base = 'GB'): Weather {
  const s = seed >>> 0, month = Number(date.slice(5, 7)) || 11;
  const c = climateAt(at.lat, at.lon, month, at.height);
  const hours = (clock - utcOffset(base, date)) / 3600 + dayNumber(date) * 24;
  // the day's own draws: the frost, the wind, the showers
  const g = { rngState: ((s ^ 0x2545f491) >>> 0) || 1 };
  const rFrost = rand(g), rWind = rand(g), w: number[] = [rand(g), rand(g), rand(g), rand(g)];
  const fixed = choice === 'seeded' ? null : CHOSEN[choice];
  const read = (h: number) => fixed ? fixedRead(fixed) : kindFor(c, field(s, at.lat, at.lon, h, 1));
  const now = read(hours), look = lookOf(now, { cloud: 0, rain: 0, fog: 0, wet: 0 });
  // the ground stays wet for hours after rain: how hard it rained three hours ago
  const before = fixed ? look : lookOf(read(hours - 3), { cloud: 0, rain: 0, fog: 0, wet: 0 });
  // the solar hour where the passenger is: the day's warmth and the night's cold
  const solar = (((hours % 24) + at.lon / 15) % 24 + 24) % 24, nightish = solar < 8.5 || solar > 17.5;
  const warm = Math.max(0, Math.sin(Math.PI * (solar - 6) / 15));    // 0 before dawn, 1 mid-afternoon
  // where the wet falls as snow: a second field against the share of wet days that are snow here
  const uSnow = field(s, at.lat, at.lon, hours, 2);
  const frost = (now.kind === 'clear' || now.kind === 'fog' || now.kind === 'fair') && nightish && rFrost < c.frost * 1.6;
  let temp = frost ? Math.min(c.low, -0.5) - rWind * 2 : c.low + (c.high - c.low) * warm * (1 - 0.5 * look.cloud) + (c.high - c.low) * 0.25 * look.cloud;
  // (none where no wet day is snow; fading out as the air warms past 3 °C)
  const snow = Math.max(0, Math.min(1, (c.snow - uSnow) / 0.06)) * Math.max(0, Math.min(1, (5 - temp) / 2));
  if (snow > 0.5 && look.rain > 0) temp = Math.min(temp, 1);
  // snow on the ground: the month's, and a fresh fall's
  const cover = Math.max(snowCover(c), look.rain > 0 && snow > 0.5 ? 0.35 + 0.5 * snow : 0) * (temp > 6 ? 0.3 : 1);
  // wet: in the rain, after it, damp under grey skies; white instead of wet where snow lies
  const wet = Math.max(look.wet * (look.rain > 0 ? 1 : 0.6 + 0.4 * w[0]!), before.rain * 0.9) * (frost ? 0 : 1) * (1 - 0.6 * cover);
  // the wind across the line, + from the left; a storm a severe gale from whichever side the day's draw says
  const storm = choice === 'storm';
  const wind = storm ? (rWind < 0.35 ? -STORM_WIND : STORM_WIND) : (rWind - 0.35) * 2.6 * c.wind * (0.8 + 0.6 * look.rain);   // (wet days come on the windier fronts)
  const gale = storm ? 1 : look.rain > 0 ? Math.max(0, Math.min(1, (Math.abs(wind) - 13) / 7)) : 0;
  return { kind: now.kind, cloud: storm ? 1 : look.cloud, rain: storm ? 1 : look.rain, fog: (storm ? 2500 : look.fog) * (snow > 0.5 && look.rain > 0 ? 0.7 : 1), wet: storm ? 1 : Math.round(wet * 100) / 100, frost,
    temp: Math.round(temp * 10) / 10, wind, gale: Math.round(gale * 100) / 100, snow: look.rain > 0 ? snow : 0, cover: Math.round(cover * 100) / 100,
    wave: [w[0]! * 6.283, 300 + w[1]! * 400, w[2]! * 6.283, 70 + w[3]! * 90] };
}

/** How hard it's raining (or snowing) at a clock time (0 to 1): the weather's rain in showers and lulls. */
export function rainAt(w: Weather, clock: number): number {
  if (w.rain <= 0) return 0;
  const [p1, t1, p2, t2] = w.wave;
  const s = 0.62 + 0.28 * Math.sin(p1 + (clock / t1) * 6.283) + 0.12 * Math.sin(p2 + (clock / t2) * 6.283);
  return Math.max(0.12, Math.min(1, w.rain * s));
}

/** A few words for the start screen and the ticket. */
export function weatherWords(w: Weather): string {
  const falling = w.rain > 0 && w.snow > 0.5;
  const k = falling ? (w.kind === 'drizzle' ? 'Light snow' : 'Snow') : w.kind === 'fair' ? 'Bright spells' : w.kind === 'clear' ? (w.frost ? 'Clear and frosty' : 'Clear') : w.kind === 'overcast' ? 'Overcast' : w.kind === 'drizzle' ? 'Drizzle' : w.kind === 'rain' ? 'Rain' : 'Fog';
  return `${w.gale > 0.5 && !falling ? 'Gale and rain' : k}${w.cover > 0.4 && !falling ? ', snow lying' : ''}, ${Math.round(w.temp)}°C`;
}
