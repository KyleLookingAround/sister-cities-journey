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
