// Where the train is through a journey, and when the day comes at it (the sun past civil twilight's edge): for the
// night's pace (src/sim/pace.ts) and a sleeper's morning (src/sim/journey.ts). Pure.
import { sunAt } from './sun.ts';
import { utcOffset } from './zones.ts';
import type { PlaceDef, RouteDef } from './types.ts';

/** What these read of a journey. */
export interface Ride { stops: { arr: number; dep: number; place: Pick<PlaceDef, 'lat' | 'lon'> }[]; start: number; tArrived: number; route: Pick<RouteDef, 'base' | 'date'> }

/** Where the train is near journey time t, as a place: between its calls in proportion to the time (enough for the
 *  sun, which moves a degree in four minutes or a hundred kilometres). */
export function whereAt(j: Ride, t: number): { lat: number; lon: number } {
  const st = j.stops;
  if (t <= st[0]!.dep) return st[0]!.place;
  for (let i = 1; i < st.length; i++) {
    const a = st[i - 1]!, b = st[i]!;
    if (t <= b.arr) { const u = Math.max(0, Math.min(1, (t - a.dep) / ((b.arr - a.dep) || 1))); return { lat: a.place.lat + (b.place.lat - a.place.lat) * u, lon: a.place.lon + (b.place.lon - a.place.lon) * u }; }
    if (t <= b.dep) return b.place;
  }
  return st[st.length - 1]!.place;
}

/** When the day comes at the train through a journey (the sun at it rising past `night` degrees, read every `sunEvery`
 *  seconds: PACE.night and PACE.sunEvery, src/sim/pace.ts), journey time; null where it's day from the start or night to the end. */
export function dawnOf(j: Ride, c: { night: number; sunEvery: number } = { night: -6, sunEvery: 60 }): number | null {
  const end = j.tArrived, off = utcOffset(j.route.base ?? 'GB', j.route.date), night = c.night * Math.PI / 180;
  let was: boolean | null = null;
  for (let t = 0; t <= end; t += c.sunEvery) {
    const p = whereAt(j, t), day = sunAt(j.route.date, j.start + t - off, p.lat, p.lon).elevation > night;
    if (was === false && day) return t;
    was = day;
  }
  return null;
}

