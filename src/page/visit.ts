// This visit's settings over the saved ones: a shared journey's time of day (?when=), the checks' sky, riding with
// others (one shared morning), or a moment reopened from a report's link (its sky and quality). The saved settings
// keep the player's own choices: keepPrefs saves them with this visit's put back.
import { WHENS } from '../sim/timeofday.ts';
import { SEASON_CHOICES } from '../sim/season.ts';
import { WEATHER_CHOICES } from '../sim/weather.ts';
import { savePrefs, type Prefs } from '../app/prefs.ts';
import { whenAsked } from '../app/share.ts';
import { readMoment, type Moment } from '../app/moment.ts';
import { loadMode } from '../together.ts';

/** This visit's settings put over `prefs` (changed in place); whether riding with others, the moment reopened, and how
 *  to save the settings without this visit's. */
export function visit(prefs: Prefs): { sharedMode: boolean; moment: Moment | null; keepPrefs(): void } {
  // a shared journey's time of day (?when=, src/app/share.ts), then the checks'
  const whenLink = whenAsked(location.search); if (whenLink) prefs.when = whenLink;
  if (window.__when) prefs.when = window.__when;
  if (window.__weather) prefs.weather = window.__weather;
  // riding with others (src/together.ts): only when the player chose it; solo makes none and runs as it always has.
  // With others everyone shares one morning (the route's own time, the seeded weather; the solo choices stay saved)
  // and rides the first train alone (SHARED_WAY): the walks and onward legs are solo only for now.
  const soloSky = { when: prefs.when, weather: prefs.weather, season: prefs.season }, sharedMode = loadMode() === 'shared';
  if (sharedMode) { prefs.when = 'morning'; prefs.weather = 'seeded'; prefs.season = 'best'; }
  // a moment reopened from a report's link (src/app/moment.ts): its sky and quality for this visit only, and neither the
  // settings nor the journey saved on the device are touched (never riding with others: the shared clock is its own)
  const moment = sharedMode ? null : readMoment(new URLSearchParams(location.search)), ownQuality = prefs.quality;
  if (moment) {
    const w = WHENS.find(x => x.id === moment.when)?.id, c = WEATHER_CHOICES.find(x => x[0] === moment.weather)?.[0], sn = SEASON_CHOICES.find(x => x[0] === moment.season)?.[0];
    if (w) prefs.when = w;
    if (c) prefs.weather = c;
    if (sn) prefs.season = sn;
    if (moment.quality) prefs.quality = moment.quality;
  }
  const keepPrefs = () => savePrefs(sharedMode || moment ? { ...prefs, ...soloSky, ...(moment?.quality ? { quality: ownQuality } : {}) } : prefs);
  return { sharedMode, moment, keepPrefs };
}
