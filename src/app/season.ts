// The journey's date on the page (src/sim/season.ts): the best time to visit the destination, or the best of the
// season chosen, from the climate and the culture packs; ?date= (or window.__date, for the checks and the shots) fixes
// it. Everyone on the same journey on the same day gets the same date, so the Daily and shared departures agree.
import { journeyDate, type JourneyDate, type SeasonChoice } from '../sim/season.ts';
import { NET, askedDate, today, type Choice } from './network.ts';
import { PACKS } from './packs.ts';

export function dateFor(c: Choice, season: SeasonChoice): JourneyDate {
  const asked = askedDate();
  if (asked) return { date: asked, month: Number(asked.slice(5, 7)), why: '' };
  const p = NET.places[c.to] ?? NET.places[c.from];
  return journeyDate(PACKS, { from: c.from, to: c.to, at: p ? { lat: p.lat, lon: p.lon } : { lat: 53.4, lon: -2.2 }, season, today: today() });
}
