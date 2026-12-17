// Departure boards by country (src/data/countries/signs.json: boards, words, clocks; docs/DESIGN.md, Boards and clocks
// by country): what a station's board says, in its country's words and way of writing times, from the timetable the
// route carries. Pure: the view draws it (src/render/line/boards.ts), the same everywhere.
import SIGNS from '../data/countries/signs.json';
import { runsOf } from './services.ts';
import type { RouteDef } from './types.ts';

export interface BoardLook { look: 'led' | 'lcd' | 'flat'; bg: string; panel: string; ink: string; time: string; dim: string; late: string; head?: string; headInk?: string; words: string }
export interface BoardWords { title: string; time: string; dest: string; plat: string; info: string; onTime: string; late: string; cancelled: string; now: string }
export interface ClockLook { face: string; ink: string; case: string; marks: 'bars' | 'numerals'; second?: string; disc?: boolean; stop?: number }
interface StyleBits { departures?: string; clock?: string; time?: string }
const FILE = SIGNS as unknown as { styles: Record<string, StyleBits>; boards: Record<string, BoardLook>; words: Record<string, BoardWords>; clocks: Record<string, ClockLook> };

/** A station style's board: its look, its words, its clock and how it writes times (Britain's dot matrix by default). */
export interface BoardKit { id: string; look: BoardLook; words: BoardWords; clockId: string; clock: ClockLook; time: string }
export function boardKit(styleId: string): BoardKit {
  const st = FILE.styles[styleId] ?? FILE.styles['nr']!, id = st.departures ?? 'dotmatrix', look = FILE.boards[id] ?? FILE.boards['dotmatrix']!;
  const clockId = st.clock ?? 'uk';
  return { id, look, words: FILE.words[look.words] ?? FILE.words['en']!, clockId, clock: FILE.clocks[clockId] ?? FILE.clocks['uk']!, time: st.time ?? 'HH:MM' };
}

/** A clock time (s since midnight) as the country writes it: "09:21", or "09h21" (fmt 'HHhMM'). */
export function fmtTime(t: number, fmt = 'HH:MM'): string {
  const m = Math.floor((((t % 86400) + 86400) % 86400) / 60), hh = String(Math.floor(m / 60)).padStart(2, '0'), mm = String(m % 60).padStart(2, '0');
  return fmt === 'HHhMM' ? `${hh}h${mm}` : `${hh}:${mm}`;
}
/** How a train's running reads on the board: on time (often blank on the continent), late by so many minutes, cancelled. */
export function infoOf(w: BoardWords, late: number, cancelled = false, exp?: string): string {
  if (cancelled) return w.cancelled;
  const m = Math.round(late / 60);
  return m >= 2 ? w.late.replace('{m}', String(m)).replace('{t}', exp ?? '') : w.onTime;
}

export interface Departure { id: string; dep: number; dest: string; plat: string; operator: string }
const secs = (s: string): number => { const [h = '0', m = '0', x = '0'] = s.split(':'); return +h * 3600 + +m * 60 + +x; };

/** The trains leaving a place, from the route's rail legs (each run once, the altered copies left out), in time order. */
export function departuresAt(route: RouteDef, place: string): Departure[] {
  const out: Departure[] = [], seen = new Set<string>();
  for (const leg of route.legs) {
    if (leg.kind !== 'rail') continue;
    for (const r of runsOf(leg)) {
      if (r.alt || seen.has(r.id)) continue;
      const c = r.leg.calls.find(x => x.place === place && x.dep); if (!c?.dep) continue;
      seen.add(r.id);
      out.push({ id: r.id, dep: secs(c.dep), dest: r.leg.service.headsign, plat: c.platform ?? '', operator: r.leg.service.operator });
    }
  }
  return out.sort((a, b) => a.dep - b.dep || (a.id < b.id ? -1 : 1));
}
