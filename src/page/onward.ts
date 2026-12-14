// Arrived: the passenger stays on the platform and the card in the board's corner offers the trains on from here
// (src/ui/onward.ts; a journey that goes on, docs/DESIGN.md): the next trains out, refreshed as the clock moves on, and
// the page loading the one chosen behind the loading screen, the traveller kept where they are (src/app/traveller.ts).
import { NET, destinationsFrom, nextTrainsOut } from '../app/network.ts';
import { arrivedAt } from '../app/traveller.ts';
import { drop, SAVE_KEY } from '../app/storage.ts';
import { notice } from '../ui/notice.ts';
import { onwardCard } from '../ui/onward.ts';
import type { Loading } from '../ui/loading.ts';
import type { Page } from './page.ts';

/** What the onward card needs from the page besides its live parts. */
export interface OnwardDeps {
  hud: { el: HTMLElement; mini: HTMLElement };
  screen: Loading;
  keepPrefs(): void;
  /** A clock time as shown at a place (its zone). */
  localAt(clock: number, place: string): string;
  /** Start the journey again (the card's Again). */
  restart(): void;
}

/** The onward card: shown on arrival, hidden on a new start; `at` is where the passenger has arrived, or null. */
export function onwardOf(pg: Page, d: OnwardDeps): { show(place: string, name: string, time: string, line: string, clock: number): void; hide(): void; refresh(clock: number): void; readonly at: { place: string; clock: number } | null } {
  const onward = onwardCard({ go: run => goOnward(run), elsewhere: () => goElsewhere(), again: () => d.restart() });
  let onwardAt: { place: string; clock: number } | null = null, onwardRows: ReturnType<typeof nextTrainsOut> = [], onwardNext = 0;
  function showOnward(place: string, name: string, time: string, line: string, clock: number): void {
    onward.set(name, time, line); d.hud.mini.replaceChildren(onward.el); d.hud.el.classList.add('arrived');
    onwardAt = { place, clock }; onwardNext = 0; refreshOnward(clock);
    // (where the traveller is now, for the next journey; the journey's own save is done with)
    arrivedAt(place, clock, pg.route.date, NET.places[place]?.region ?? ''); drop(SAVE_KEY);
  }
  function hideOnward(): void { onwardAt = null; onwardRows = []; d.hud.el.classList.remove('arrived'); if (d.hud.mini.firstChild === onward.el) d.hud.mini.replaceChildren(); }
  /** The next trains out, again every 15 s as the clock moves on (not every frame). */
  function refreshOnward(clock: number): void {
    if (!onwardAt) return; const now = performance.now(); if (now < onwardNext) return; onwardNext = now + 15000;   // cosmetic: when to look again
    const at = onwardAt.place; onwardRows = NET.places[at] ? nextTrainsOut(at, clock, 6, pg.route.date) : [];
    onward.rows(onwardRows.map(r => ({ key: r.run, dep: d.localAt(r.dep, at), headsign: r.headsign, platform: r.platform })));
  }
  /** On from here: the traveller kept where they are, and the page loads the journey asked for behind the loading d.screen. */
  function leaveFor(to: string, search: string): void {
    if (!onwardAt) return; arrivedAt(onwardAt.place, pg.snap.clock, pg.route.date, NET.places[onwardAt.place]?.region ?? '');
    pg.prefs.from = onwardAt.place; pg.prefs.to = to; d.keepPrefs();
    d.screen.show(`${NET.places[onwardAt.place]?.name ?? onwardAt.place} → ${NET.places[to]?.name ?? to}`, NET.regions[NET.places[onwardAt.place]?.region ?? '']?.name); d.screen.progress('files', 0);
    setTimeout(() => { location.search = search; }, 350);   // cosmetic: lets it fade in first
  }
  /** That very train, leaving at its own time. */
  function goOnward(run: string): void { const r = onwardRows.find(x => x.run === run); if (r) leaveFor(r.to, r.search); }
  /** The picker from here: the start screen with this station as From. */
  function goElsewhere(): void {
    if (!onwardAt) return; const at = onwardAt.place, to = onwardRows[0]?.to ?? destinationsFrom(at)[0];
    if (!to) { notice('No trains on from here in the network yet.', 5000); return; }
    leaveFor(to, new URLSearchParams({ from: at, to }).toString());
  }
  return { show: showOnward, hide: hideOnward, refresh: refreshOnward, get at() { return onwardAt; } };
}
