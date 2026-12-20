// What's left on the seats and said in the carriage, from the culture packs where the passenger's train starts (src/app/packs.ts):
// the newspapers on the table and the free seats, and the lines overheard.
import type { Journey } from '../sim/journey.ts';
import type { CrowdEntry } from '../sim/crowd.ts';
import { newspaperFor, snippetsFor, unit } from '../sim/packs.ts';
import { PACKS, contextFor } from '../app/packs.ts';
import { paperSheet } from '../render/art/decals.ts';
import type { Page } from './page.ts';

/** The packs' things in the carriage, for the page's train. */
export function carriageThings(pg: Page): { placePapers(): void; followPapers(T: number): void; heardOn(jj: Journey): { text: string; gloss?: string }[] } {
  /** The context of where a journey starts, from the packs (for what's left on its seats and said in its carriage). */
  const startCtx = (jj: Journey) => { const id = jj.leg.from, p = pg.route.places[id]; return contextFor(pg.route, p ? { lat: p.lat, lon: p.lon } : pg.route.origin, { place: id, weather: pg.weather }); };
  /** Newspapers left in the passenger's car: on the table at their seat if it has one, and on the free seats nearest
   *  theirs that nobody takes on the whole run; from the packs where the train starts, by the seed; one sheet, one draw. */
  function placePapers(): void {
    if (!pg.train) return;
    const used = new Set<string>([`${pg.j.car}:${pg.j.seat}`]), list: CrowdEntry[] = [];
    for (let t = 0; t <= pg.j.tArrived; t += 15) for (const e of pg.j.passengers.at(t, list)) if (e.seat >= 0 && e.car === pg.j.car) used.add(`${e.car}:${e.seat}`);
    const ctx = startCtx(pg.j), out: { seat: number; yaw: number; table?: boolean }[] = [], pages: { masthead: string; headline: string; palette: string[] }[] = [];
    const mine = newspaperFor(PACKS, ctx, `paper:${pg.seed}:table`);
    if (pg.j.seats[pg.j.seat]?.table && mine) { out.push({ seat: pg.j.seat, yaw: 0.25 + (unit(`paper-yaw:${pg.seed}`) - 0.5) * 0.6, table: true }); pages.push(mine); }
    const seats = pg.j.seats, me = seats[pg.j.seat]!, far = (i: number) => Math.hypot(seats[i]!.u - me.u, seats[i]!.v - me.v) + unit(`paper:${pg.seed}:${pg.j.car}:${i}`) * 4;
    const free = seats.map((_, i) => i).filter(i => !used.has(`${pg.j.car}:${i}`)).sort((x, y) => far(x) - far(y));
    for (const i of free.slice(0, 2)) {
      const paper = newspaperFor(PACKS, ctx, `paper:${pg.seed}:${pg.j.car}:${i}`); if (!paper) continue;
      out.push({ seat: i, yaw: (unit(`paper-yaw:${pg.seed}:${i}`) - 0.5) * 1.2 }); pages.push(paper);
    }
    if (out.length) pg.train.addPapers(pg.j.car, paperSheet(pages), out);
    taken = -1;
  }
  /** The paper on a free seat is picked up while the passenger sits there (Walk the train: the seat they're sitting in
   *  at T, src/sim/journey.ts seatedIn), and left behind when they go. Each frame; only does anything on a change. */
  let taken = -1;
  function followPapers(T: number): void {
    if (!pg.train) return;
    const sd = pg.j.seatedIn(T), s = sd && sd.car === pg.j.car ? sd.seat : -1, now = s === pg.j.seat ? -1 : s;
    if (now === taken) return;
    if (taken >= 0) pg.train.paperOnSeat(pg.j.car, taken, true);
    if (now >= 0) pg.train.paperOnSeat(pg.j.car, now, false);
    taken = now;
  }
  /** What's overheard in the carriage on a journey: a few lines in the local phrasing, by the seed. */
  const heardOn = (jj: Journey) => snippetsFor(PACKS, startCtx(jj), `heard:${pg.seed}:${jj.run.pattern}`, 6);
  return { placePapers, followPapers, heardOn };
}
