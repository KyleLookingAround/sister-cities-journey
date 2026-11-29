// When the passenger travels: the route's own time (the morning) or another part of the same day. The route's times
// are a pattern repeated through the day, so travelling at another time moves every time in it (the passenger's start,
// and every call of every run) by whole hours, which keeps the minutes past the hour, and with them the other trains'
// timetable (src/sim/traffic.ts), as they are. The sun and the sky follow the clock (src/render/sky.ts). Pure.
import type { RouteDef, RailLegDef, CallDef } from './types.ts';

export type When = 'early' | 'morning' | 'midday' | 'dusk' | 'night';
/** The choices, with how many hours each is from the route's own time (a late-November day in Stockport: light from
 *  about 07:40, sunset about 15:55, dark by 16:40). */
export const WHENS: { id: When; name: string; hours: number }[] = [
  { id: 'early', name: 'Early', hours: -2 },
  { id: 'morning', name: 'Morning', hours: 0 },
  { id: 'midday', name: 'Midday', hours: 3 },
  { id: 'dusk', name: 'Dusk', hours: 7 },
  { id: 'night', name: 'Night', hours: 10 },
];

const shift = (hm: string | undefined, h: number): string | undefined => {
  if (!hm) return hm;
  const [a = 0, ...rest] = hm.split(':');
  return [String(((Number(a) + h) % 24 + 24) % 24).padStart(2, '0'), ...rest].join(':');
};
const shiftCalls = (calls: CallDef[] | undefined, h: number): CallDef[] | undefined =>
  calls?.map(c => { const o: CallDef = { ...c }; if (c.arr) o.arr = shift(c.arr, h)!; if (c.dep) o.dep = shift(c.dep, h)!; return o; });

/** The route as it runs at another time of day: every time in it moved by the choice's hours. */
export function routeAt(route: RouteDef, when: When): RouteDef {
  const h = WHENS.find(w => w.id === when)?.hours ?? 0;
  if (!h) return route;
  return {
    ...route, start: shift(route.start, h)!,
    legs: route.legs.map(l => {
      if (l.kind === 'bus') {
        const tt = { ...l.timetable }; if (tt.first) tt.first = shift(tt.first, h)!; if (tt.last) tt.last = shift(tt.last, h)!;
        return { ...l, timetable: tt };
      }
      if (l.kind !== 'rail') return l;
      const leg: RailLegDef = { ...l, calls: shiftCalls(l.calls, h)! };
      if (l.services) leg.services = l.services.map(s => (s.calls ? { ...s, calls: shiftCalls(s.calls, h)! } : s));
      return leg;
    }),
  };
}
