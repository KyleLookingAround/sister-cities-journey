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
