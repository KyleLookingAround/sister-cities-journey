// The climate anywhere (src/data/climate.json): a few anchors, each a region you'd know by its weather (Manchester's
// drizzle, the Languedoc's sun, Franconia's autumn fog, the Alps' snow, Paris in spring), with each season's odds of
// each kind of day, the mean high and low, how often it freezes at night, the share of wet days that fall as snow, and
// the wind. A point takes a blend of the anchors, each weighted 1 / (1 + (d / reach)^6): its own region's almost whole,
// the next one's coming in towards the border, so the weather changes smoothly along a journey, and anywhere far from
// every anchor a blend of the nearest. The seasons are read between their middle months (January, April, July,
// October). Then moved to the point's height by rule (from the height an anchor's temperatures are for: a mountain
// cell's valley floor, not its mean height): the air cools 6.5 °C a kilometre up, so the frost comes more often
// and more of the wet days are snow (a quarter more for each degree colder). Pure.
import climateJson from '../data/climate.json';

export type WeatherKind = 'clear' | 'fair' | 'overcast' | 'drizzle' | 'rain' | 'fog';
export const KINDS: WeatherKind[] = ['clear', 'fair', 'overcast', 'drizzle', 'rain', 'fog'];
export type Season = 'winter' | 'spring' | 'summer' | 'autumn';
export const SEASONS: Season[] = ['winter', 'spring', 'summer', 'autumn'];

export interface KindLook { cloud: number; rain: number; fog: number }
interface SeasonClimate { kinds: Record<WeatherKind, number>; high: number; low: number; frost: number; snow: number; wind: number }
export interface MonthClimate extends SeasonClimate {
  /** The height (m) the figures are for. */
  height: number;
}
interface Anchor { name: string; at: [number, number]; km: number; height: number;
  /** The height its temperatures are really for, where that isn't its cell's mean height: a mountain cell's figures are
   *  its valleys' (the cell's mean height is the peaks' and the valleys' together), so they're moved from the valley
   *  floor, not the mean, and a valley town isn't made warmer than its own measured normals. */
  floor?: number; seasons: Record<Season, SeasonClimate>; note?: string }
const T = climateJson as unknown as { anchors: Record<string, Anchor>; kinds: Record<WeatherKind, KindLook> };
const ANCHORS = Object.values(T.anchors);
export const KIND_LOOKS = T.kinds;

/** The air's cooling with height (°C a metre). */
export const LAPSE = 0.0065;
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const RAD = Math.PI / 180;
/** Great-circle distance (km). */
const km = (a: number, b: number, c: number, d: number) => {
  const x = Math.sin((c - a) * RAD / 2) ** 2 + Math.cos(a * RAD) * Math.cos(c * RAD) * Math.sin((d - b) * RAD / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(Math.min(1, x)));
};

/** A season's months. */
export const monthsOf = (s: Season): number[] => { const i = SEASONS.indexOf(s); return [i * 3 || 12, i * 3 + 1, i * 3 + 2]; };

/** An anchor's climate in a month: between the two seasons round it (their middles January, April, July, October). */
function anchorMonth(a: Anchor, month: number, out: SeasonClimate): void {
  const m = ((Math.round(month) - 1) % 12 + 12) % 12, i0 = Math.floor(m / 3), f = (m % 3) / 3;
  const A = a.seasons[SEASONS[i0]!], B = a.seasons[SEASONS[(i0 + 1) % 4]!];
  for (const k of KINDS) out.kinds[k] = A.kinds[k] + (B.kinds[k] - A.kinds[k]) * f;
  out.high = A.high + (B.high - A.high) * f; out.low = A.low + (B.low - A.low) * f; out.frost = A.frost + (B.frost - A.frost) * f;
  out.snow = A.snow + (B.snow - A.snow) * f; out.wind = A.wind + (B.wind - A.wind) * f;
}

/** The climate at a point (lat, lon), in a month (1 to 12), at a height (m above sea level; the anchors' own when not
 *  given). */
export function climateAt(lat: number, lon: number, month: number, height?: number): MonthClimate {
  const sum: MonthClimate = { kinds: { clear: 0, fair: 0, overcast: 0, drizzle: 0, rain: 0, fog: 0 }, high: 0, low: 0, frost: 0, snow: 0, wind: 0, height: 0 };
  const one: SeasonClimate = { kinds: { clear: 0, fair: 0, overcast: 0, drizzle: 0, rain: 0, fog: 0 }, high: 0, low: 0, frost: 0, snow: 0, wind: 0 };
  let total = 0;
  for (const a of ANCHORS) {
    const w = 1 / (1 + (km(lat, lon, a.at[0], a.at[1]) / a.km) ** 6);
    anchorMonth(a, month, one); total += w;
    for (const k of KINDS) sum.kinds[k] += one.kinds[k] * w;
    // temperatures to sea level, so anchors at different heights blend fairly
    const at = a.floor ?? a.height;
    sum.high += (one.high + at * LAPSE) * w; sum.low += (one.low + at * LAPSE) * w;
    sum.frost += one.frost * w; sum.snow += one.snow * w; sum.wind += one.wind * w; sum.height += at * w;
  }
  for (const k of KINDS) sum.kinds[k] /= total;
  const ref = sum.height / total, h = height ?? ref, cool = (h - ref) * LAPSE;
  const high = sum.high / total - h * LAPSE, low = sum.low / total - h * LAPSE;
  // the height's extra frost and snow only where the nights there come near freezing: a degree colder adds frosts to a
  // winter's nights, not to a June night at 8 °C (which drew a frost and rime over the glens at Upper Tyndrum at
  // midsummer, area review, 20 December); and snow only where the days' mean is cold enough for some to fall
  const nearFrost = clamp01((5 - low) / 5), nearSnow = clamp01((6 - (high + low) / 2) / 6);
  return { kinds: sum.kinds, high, low,
    frost: clamp01(sum.frost / total + cool / 8 * nearFrost), snow: clamp01(sum.snow / total + cool / 4 * nearSnow), wind: sum.wind / total, height: h };
}

/** Whether snow lies on the ground in a month at a point and height, 0 to 1: where the month's mean is near or below
 *  freezing and a good share of its wet days are snow. */
export function snowCover(c: MonthClimate): number {
  const mean = (c.high + c.low) / 2;
  return clamp01((1.5 - mean) / 4) * clamp01(c.snow * 1.6);
}

/** How good a month is to travel in at a place, 0 to 1: the share of clear and fair days, times how comfortable the
 *  day's warmth is (best with highs from 18 to 25 °C, falling off a degree at a time either side). */
export function travelScore(c: MonthClimate): number {
  const comfort = c.high < 18 ? Math.max(0, 1 - (18 - c.high) / 14) : c.high > 25 ? Math.max(0, 1 - (c.high - 25) / 10) : 1;
  return (c.kinds.clear + c.kinds.fair) * comfort;
}

/** The best month to travel to a point, by the rule (travelScore), among the months given (every month by default). */
export function bestMonth(lat: number, lon: number, months: number[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], height?: number): number {
  let best = months[0] ?? 6, score = -1;
  for (const m of months) { const s = travelScore(climateAt(lat, lon, m, height)); if (s > score + 1e-9) { score = s; best = m; } }
  return best;
}
