// When the journey is set (the owner, 30 November 2026: "the date for the journey should be around the best time to
// travel to that location as the default, and then the player can pick a season otherwise"). By rule, the best month
// to visit the destination is the one with the most clear and fair days in comfortable warmth (src/sim/climate.ts,
// travelScore); a culture pack can name its own (`best`, the most specific pack round the destination wins: the Alps
// in February for the snow, Nuremberg in December for its Christmas market). A season chosen on the start screen
// keeps to its months: the pack's month if it falls in them, else the rule's best of them. The day within the month is
// a hash of the journey and the year, so everyone riding the same journey (the Daily, a shared departure) on the same
// day has the same date; the year is the next one in which the month comes round, from today. Pure.
import { bestMonth, monthsOf, type Season } from './climate.ts';
import { chainAt, hash, type LatLon, type Packs } from './packs.ts';

export type SeasonChoice = 'best' | Season;
export const SEASON_CHOICES: [SeasonChoice, string][] = [['best', 'Best time'], ['spring', 'Spring'], ['summer', 'Summer'], ['autumn', 'Autumn'], ['winter', 'Winter']];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export interface JourneyDate { date: string; month: number; why: string }

/** The date a journey is set on: from and to (network ids, for the day's hash), the destination's point and height,
 *  the season chosen and today's ISO date. */
export function journeyDate(packs: Packs, o: { from: string; to: string; at: LatLon & { height?: number }; season: SeasonChoice; today: string }): JourneyDate {
  const months = o.season === 'best' ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : monthsOf(o.season);
  // the most specific pack round the destination that names its best time
  const chain = chainAt(packs, o.at, o.to);
  let named: { month: number; why: string } | null = null;
  for (const id of chain) { const b = packs[id]?.best; if (b) named = b; }
  let month: number, why: string;
  if (named && months.includes(named.month)) { month = named.month; why = named.why; }
  else { month = bestMonth(o.at.lat, o.at.lon, months, o.at.height); why = o.season === 'best' ? `${MONTHS[month - 1]}, the best of the year for sun and warmth` : `${MONTHS[month - 1]}, the best of the ${o.season}`; }
  const [ty = 2026, tm = 1] = o.today.split('-').map(Number);
  const year = month >= tm ? ty : ty + 1;
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const day = 1 + (hash(`${o.from}:${o.to}:${year}-${month}`) % days);
  return { date: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`, month, why };
}

/** The broadleaves' leaves on a date, by rule for anywhere (docs/DESIGN.md, Time, light and weather): the shares of
 *  broadleaf trees bare, in fresh spring leaf, in full summer leaf, and turned (bronze and rust), from the day of the
 *  year, the latitude (the southern hemisphere's seasons half a year on; the far north later into leaf and earlier to
 *  turn, the south the other way) and the height (a few days later in leaf for every 100 m). Shares sum to 1. Pure. */
export interface Foliage { bare: number; fresh: number; green: number; bronze: number; rust: number }
export function foliage(date: string, lat: number, height = 0): Foliage {
  const [y = 2026, m = 1, d = 15] = date.split('-').map(Number);
  let day = (Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 1)) / 864e5;
  if (lat < 0) day = (day + 182.5) % 365;
  // leaf-out and leaf-fall, days of the year: Manchester (53.4°N, near sea level) coming into leaf from about day 105
  // (mid April), fully by mid May, turning from day 280 (early October), bare by day 355 (late December; in late
  // November about half the broadleaves are bare and most of the rest bronze); a degree of latitude
  // moves them about 3 days (later in spring, earlier in autumn) and 100 m of height about 2.5 days, both ways.
  const a = Math.abs(lat), shift = (a - 53.4) * 3 + height / 40;
  const leafOut = 105 + shift, full = leafOut + 30, turn = 280 - shift, bare = 355 - shift * 0.8;
  const clamp = (x: number) => Math.max(0, Math.min(1, x));
  if (a < 23) return { bare: 0, fresh: 0, green: 1, bronze: 0, rust: 0 };   // the tropics: in leaf all year
  if (day < leafOut || day >= bare) return { bare: 0.92, fresh: 0, green: 0.08, bronze: 0, rust: 0 };   // winter: a few holly and ivy-clad
  if (day < full) { const t = clamp((day - leafOut) / (full - leafOut)); return { bare: 0.9 * (1 - t), fresh: 0.92 * t + 0.02, green: 0.08 - 0.02 * t, bronze: 0, rust: 0 }; }
  if (day < turn) { const t = clamp((day - full) / 30); return { bare: 0, fresh: 0.94 * (1 - t), green: 0.06 + 0.94 * t, bronze: 0, rust: 0 }; }
  // autumn: turning, then falling
  const t = clamp((day - turn) / (bare - turn)), fall = clamp((t - 0.35) / 0.65);
  const left = 1 - 0.92 * fall, turned = clamp(t * 1.4);
  return { bare: 1 - left, fresh: 0, green: left * (1 - turned * 0.85), bronze: left * turned * 0.85 * 0.62, rust: left * turned * 0.85 * 0.38 };
}

/** The kinds of field the painted farmland is sown with on a date, by rule (the same everywhere farmland is mapped):
 *  the shares of grass (grazing), lush leys and young crops, pale grass, oilseed rape in flower, hay cut and drying,
 *  ripening corn, stubble after the harvest, and ploughland, by the month (the southern hemisphere half a year on).
 *  Shares sum to 1. Pure. */
export type FieldKind = 'grass' | 'lush' | 'pale' | 'rape' | 'hay' | 'corn' | 'stubble' | 'plough';
const FIELD_MONTHS: Record<FieldKind, number[]> = {
  //       J     F     M     A     M     J     J     A     S     O     N     D
  grass:  [0.30, 0.30, 0.25, 0.25, 0.20, 0.20, 0.15, 0.15, 0.20, 0.25, 0.22, 0.25],
  lush:   [0.15, 0.15, 0.30, 0.35, 0.45, 0.40, 0.30, 0.20, 0.25, 0.30, 0.34, 0.25],
  pale:   [0.25, 0.25, 0.10, 0.10, 0.10, 0.07, 0.10, 0.10, 0.10, 0.10, 0.22, 0.25],
  rape:   [0, 0, 0, 0.05, 0.10, 0.03, 0, 0, 0, 0, 0, 0],
  hay:    [0, 0, 0, 0, 0, 0.15, 0.20, 0.10, 0, 0, 0, 0],
  corn:   [0, 0, 0, 0, 0, 0.10, 0.20, 0.25, 0, 0, 0, 0],
  stubble:[0.10, 0.10, 0.05, 0, 0, 0, 0, 0.20, 0.30, 0.10, 0.11, 0.10],
  plough: [0.20, 0.20, 0.30, 0.25, 0.15, 0.05, 0.05, 0, 0.15, 0.25, 0.11, 0.15],
};
export function fields(date: string, lat: number): Record<FieldKind, number> {
  const m = Number(date.split('-')[1] ?? 11) - 1, k = lat < 0 ? (m + 6) % 12 : m;
  const out = {} as Record<FieldKind, number>; let sum = 0;
  for (const [kind, v] of Object.entries(FIELD_MONTHS) as [FieldKind, number[]][]) { out[kind] = v[k]!; sum += v[k]!; }
  for (const kind of Object.keys(out) as FieldKind[]) out[kind] /= sum;
  return out;
}
