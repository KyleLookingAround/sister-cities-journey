// The start screen over the live platform (src/ui/start.ts): its picker's data and another journey chosen from it
// (kept for next time, and the page loads it behind the loading screen), the day's trains on its board, the ways, the
// sky's choices and the Daily journey's count riding with others. Read from the page's live parts.
import { secs } from '../sim/journey.ts';
import { streakOf } from '../sim/daily.ts';
import { dailyChannel } from '../sim/shared.ts';
import { WHENS, type When } from '../sim/timeofday.ts';
import { SEASON_CHOICES } from '../sim/season.ts';
import { WEATHER_CHOICES } from '../sim/weather.ts';
import { bestWords, type SeatPref } from '../sim/units.ts';
import { NET, journeyLine, stations, iconic, startPlaces, destinationsFrom, today, rideable, nightTrain, askedAt, type dailyJourney } from '../app/network.ts';
import { drop, SAVE_KEY } from '../app/storage.ts';
import { TRAVELLER_KEY } from '../app/traveller.ts';
import { h } from '../ui/dom.ts';
import { buildStart } from '../ui/start.ts';
import type { PickerData } from '../ui/picker.ts';
import { buildBoard, type OtherDep } from '../ui/board.ts';
import { wayInfo, type buildWays } from '../ui/legs.ts';
import { notice } from '../ui/notice.ts';
import type { Loading } from '../ui/loading.ts';
import type { Sheet } from '../ui/sheet.ts';
import type { Page } from './page.ts';

/** The When row's choice for a journey's sleeper. */
const NIGHT = 'night-train';

/** What the start screen needs from the page besides its live parts. */
export interface StartScreenDeps {
  screen: Loading;
  /** The Daily journey (src/sim/daily.ts), if the network can plan one. */
  daily: ReturnType<typeof dailyJourney>;
  ways: ReturnType<typeof buildWays>;
  fromName: string;
  credits: Sheet;
  replan(): void;
  restart(): void;
  openReport(): void;
  setSky(when: string, choice: string, season: string): void;
  localAt(clock: number, place: string): string;
  skyWords(): string;
  dateWords(): string;
  /** The station's other trains leaving soon, for All departures. */
  others(n: number): OtherDep[];
}

/** The start screen, its picker's data, and `refreshStart` for when the trains or the way change. */
export function startScreen(pg: Page, d: StartScreenDeps): { start: ReturnType<typeof buildStart>; refreshStart(): void; tripData(): PickerData } {
  /** Another journey from the start screen: kept for next time, and the page loads it (its files, its region); `at`, a
   *  named journey's departure (a sleeper's evening: src/data/iconic.json), loads it at that clock. */
  function goTo(from: string, to: string, at?: string): void {
    if (from === pg.journey.from && to === pg.journey.to) return;
    // a journey with no train within a day at any time offered: say so and stay, rather than load nothing to ride
    if (!rideable(from, to)) { notice(`No trains from ${NET.places[from]?.name ?? from} to ${NET.places[to]?.name ?? to} in a day yet. Try a stop on the way.`, 6000); return; }
    // the journeys chosen lately, for the picker: the one chosen, and the one left
    const recent = [{ from, to }, { from: pg.journey.from, to: pg.journey.to }, ...(pg.prefs.recent ?? [])];
    pg.prefs.recent = recent.filter((r, i) => recent.findIndex(x => x.from === r.from && x.to === r.to) === i).slice(0, 8);
    pg.prefs.from = from; pg.prefs.to = to; pg.keepPrefs(); drop(SAVE_KEY); drop(TRAVELLER_KEY);   // (another journey picked: not carried on from the last)
    const q = new URLSearchParams(location.search); q.delete('route'); q.set('from', from); q.set('to', to);
    if (at) { q.set('at', at); q.delete('run'); }
    reload(from, to, q);
  }
  /** The page loads a journey's address afresh, behind the same loading screen (its files, its region). */
  function reload(from: string, to: string, q: URLSearchParams): void {
    d.screen.show(`${NET.places[from]?.name ?? from} → ${NET.places[to]?.name ?? to}`, NET.regions[NET.places[from]?.region ?? '']?.name); d.screen.progress('files', 0);
    setTimeout(() => { location.search = q.toString(); }, 350);   // cosmetic: lets it fade in first
  }
  // the Night train (docs/DESIGN.md, Choosing a journey): a choice of When wherever a sleeper serves the journey, which
  // loads it at the sleeper's departure (?at=); another time of day takes the address's clock away again
  const night = nightTrain(pg.journey.from, pg.journey.to), onNight = !!night && !!askedAt() && pg.route.legs.some(l => l.kind === 'rail' && l.sleeper);
  function setWhen(w: string, c: string, sn: string): void {
    const q = new URLSearchParams(location.search);
    if (w === NIGHT && night && !onNight) { q.set('at', night); q.delete('run'); reload(pg.journey.from, pg.journey.to, q); return; }
    if (w !== NIGHT && onNight) { pg.prefs.when = w as When; pg.prefs.weather = c as typeof pg.prefs.weather; pg.prefs.season = sn as typeof pg.prefs.season; pg.keepPrefs(); q.delete('at'); q.delete('run'); reload(pg.journey.from, pg.journey.to, q); return; }
    d.setSky(w === NIGHT ? pg.prefs.when : w, c, sn);
  }
  /** The journey loaded in a few words, from the train chosen on the board (the sleeper picked, not the day's quickest
   *  way: round 43): "About 545 min · direct", or with its changes; another journey's from the planner. */
  function chosenLine(): string {
    // (none yet while the start screen is first made: the planner's till the trip's in)
    let t: typeof pg.trip | undefined; try { t = pg.trip; } catch { t = undefined; }
    const first = t?.firstJourney, s0 = first?.stops[0];
    if (!t) return journeyLine(pg.journey.from, pg.journey.to);
    if (!first || !s0 || !Number.isFinite(s0.ttDep)) return journeyLine(pg.journey.from, pg.journey.to);
    const mins = Math.max(1, Math.round((t.arrives - (first.start + s0.ttDep)) / 60));
    const rides = t.steps.filter(x => x.kind === 'rail' || x.kind === 'bus'), at = rides.slice(1).map(x => x.kind === 'rail' ? x.journey.stops[0]?.name ?? '' : x.kind === 'bus' ? x.ride.stops[x.ride.from]?.name ?? '' : '');
    return `About ${mins} min · ${!at.length ? 'direct' : `${at.length === 1 ? '1 change' : `${at.length} changes`} at ${at.join(', ')}`}`;
  }
  const lineOf = (from: string, to: string): string => (from === pg.journey.from && to === pg.journey.to ? chosenLine() : journeyLine(from, to));
  /** The journey's picker's data, from the network as loaded (all of it once the skeleton is in). */
  function tripData(): PickerData {
    return { from: pg.journey.from, to: pg.journey.to, stations: stations(), starts: startPlaces(), destinations: destinationsFrom, line: lineOf,
      iconic: iconic(NET.places[pg.journey.from]!.region), saved: pg.prefs.saved ?? [], recent: pg.prefs.recent ?? [],
      countries: pg.prefs.pickCountries ?? [], tier: pg.prefs.pickTier ?? 'all', change: goTo,
      daily: d.daily ? { ...d.daily, streak: streakOf(pg.prefs.dailyDays ?? [], pg.localDay()) } : null,
      keep: saved => { pg.prefs.saved = saved.map(x => ({ ...x })); pg.keepPrefs(); },
      filter: (countries, tier) => { pg.prefs.pickCountries = countries; pg.prefs.pickTier = tier; pg.keepPrefs(); } };
  }
  const start = buildStart({ ...(pg.together ? {} : { ways: d.ways }),
    title: 'Window Seat', route: pg.route.name,
    when: d.dateWords(),
    place: d.fromName, trip: tripData(),
    plans: pg.plans, seat: pg.prefs.seat,
    pick: id => { pg.choose(id); refreshStart(); },
    seatChange: (s: SeatPref) => { pg.prefs.seat = s; pg.keepPrefs(); d.replan(); refreshStart(); },
    start: () => pg.begin(true), fresh: () => d.restart(), credits: () => d.credits.open(), report: () => d.openReport(),
    ...(pg.together ? {} : { sky: { whens: [...WHENS.map(w => [w.id, w.name] as [string, string]), ...(night ? [[NIGHT, 'Night train'] as [string, string]] : [])], when: onNight ? NIGHT : pg.prefs.when, weathers: WEATHER_CHOICES, weather: pg.prefs.weather, seasons: SEASON_CHOICES, season: pg.prefs.season, words: d.skyWords(), change: setWhen } }),
    extra: h('div', { class: 'together-slot' }),
  });
  // With others, signed in: how many others are on today's journey (its lobby), on the Daily card
  if (pg.together && d.daily && !pg.together.token) pg.together.watchDaily(dailyChannel(today()), pg.onDaily, n => start.setDailyCount(n));
  const START_ROWS = 3;   // trains on the start screen's board before More
  function refreshStart(): void {
    start.setDecks(pg.j.unit.decks === 2);
    start.setBest(pg.j.unit.best ? bestWords(pg.j.unit) : null);
    // the board's rows belong to the plans they were built from: rebuild it when the plans change
    // only the trains for this journey; the station's other traffic behind All departures (off unless chosen)
    const fresh = buildBoard(pg.plans, id => { pg.choose(id); refreshStart(); }, false, pg.prefs.allDeps ? d.others(3) : [], d.fromName,
      { cap: START_ROWS, all: !!pg.prefs.allDeps, setAll: on => { pg.prefs.allDeps = on; pg.keepPrefs(); refreshStart(); }, local: d.localAt });
    start.board.el.replaceWith(fresh.el); Object.assign(start.board, fresh);
    // (the journey's words under From and To follow the train picked)
    const words = start.el.querySelector('.trip-line'); if (words) words.textContent = chosenLine();
    // the start screen's board shows the platform as the passenger finds it, whichever train is picked: the earliest
    // moment any of the day's journeys begins, so picking a later train never hides the earlier ones
    const firstSeen = Math.min(...pg.plans.flatMap(p => p.journey ? [p.journey.start] : []), secs(pg.route.start));
    start.board.update(pg.started ? pg.j.start + pg.T : firstSeen, pg.plan.state.id);
    // the way: a bus way shows its word in place of the trains; a blocked line says so
    const word = wayInfo(pg.trip), coach = pg.trip.steps.find(x => x.kind === 'bus');
    d.ways.info(word); start.board.el.hidden = !!word; d.ways.set(pg.wayId);
    const cut = pg.route.legs.find(l => l.id === pg.trip.way.replace?.legs[0]), cutWords = cut ? `${pg.route.places[cut.from]?.name ?? cut.from} and ${pg.route.places[cut.to]?.name ?? cut.to}` : '';
    const out = pg.trip.way.replace ? pg.route.legs.find(l => l.id === pg.trip.way.replace!.with[0]) : undefined, from = out?.kind === 'walk' && out.target ? ` from ${out.target.replace(/^Rail replacement coaches, /, '')}` : '';
    d.ways.blocked(pg.trip.blocked.blocked && pg.trip.way.replace ? `<b>No trains between ${cutWords}</b> · due to ${pg.trip.blocked.cause}. Rail replacement coaches run${from} every ${coach?.kind === 'bus' ? coach.leg.timetable.every : 10} minutes.` : null);
  }

  return { start, refreshStart, tripData };
}
