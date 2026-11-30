// Tram and metro stops by rule (docs/DESIGN.md, Trams and metros): every place a tram or metro leg calls at gets a
// platform for that leg beside its track, unless one of the place's own platforms already stands at the stop (a
// station's rail platforms are the train's, not the tram's). Pure: a route goes in, a route comes out, the same every
// time; each platform says it's by rule in its note.
//   dressStops(route)   on the side the data gives (the relation's platform across the track, tools/line/transit.mjs;
//                       the left where it doesn't say), long enough for the unit and a little more (a tram's 40 m, a
//                       metro's 100 m) centred on where it stops; a tram's with a glass shelter, a bench, a ticket machine
//                       and lamps, a metro's lit under the ground (and its machines on the concourse above, not drawn)
import { Track } from './route.ts';
import { toLatLon, toXZ } from './geo.ts';
import { EDGE, LOW_FLOOR, PLATFORM, lowFloor } from './units.ts';
import type { MetroStyle, PlaceDef, PlatformDef, RailLegDef, RouteDef } from './types.ts';

/** A stop's platform by rule: its length and width (m) by mode. */
export const STOP = { tram: { length: 40, width: 3.0 }, metro: { length: 100, width: 4.0 }, bus: { length: 16, width: 2.6 }, ferry: { length: 40, width: 6 }, suspended: { length: 32, width: 3.0 } } as const;
/** A ferry's pier stands clear of its beam (src/sim/units.ts, ferryUnit): its edge this far from the course. */
export const PIER_EDGE = 5.3;
/** Under a bus (an icon's line, docs/DESIGN.md, Trams and metros) the road is this far above its line's rail level, so
 *  its stop, a platform by rule at the network's platform height (PLATFORM), is a kerb 0.15 m above the road. */
export const ROAD = 0.765;
const STEP = 5;

/** The route with a platform by rule at every tram and metro stop that has none at the stop. */
export function dressStops(route: RouteDef): RouteDef {
  const legs = route.legs.filter((l): l is RailLegDef => l.kind === 'rail' && !!l.mode && l.track.length > 1);
  if (!legs.length) return route;
  const places: Record<string, PlaceDef> = { ...route.places }, o = route.origin;
  for (const leg of legs) {
    const track = new Track(leg.track, o), size = STOP[leg.mode!];
    for (const st of leg.stations ?? []) {
      const pl = places[st.place]; if (!pl) continue;
      const p = track.at(st.at);
      // one of the place's platforms already beside this track at the stop
      const near = (pl.platforms ?? []).some(q => (q.edge ?? q.outline ?? []).some(([la, lo]) => { const e = toXZ(la, lo, o); return Math.hypot(e.x - p.x, e.z - p.z) < size.length / 2 && Math.abs(track.nearest(e.x, e.z).offset) < EDGE + 1.5; }));
      if (near) continue;
      const side = st.side ?? 'left', sg = side === 'left' ? -1 : 1, edge0 = leg.mode === 'ferry' ? PIER_EDGE : EDGE;
      const s0 = Math.max(0, st.at - size.length / 2), s1 = Math.min(track.length, st.at + size.length / 2), n = Math.max(2, Math.ceil((s1 - s0) / STEP) + 1);
      const edge: [number, number][] = [], back: [number, number][] = [];
      for (let k = 0; k < n; k++) {
        const q = track.at(s0 + (s1 - s0) * k / (n - 1)), rx = -q.dz, rz = q.dx;
        const a = toLatLon(q.x + rx * sg * edge0, q.z + rz * sg * edge0, o), b = toLatLon(q.x + rx * sg * (edge0 + size.width), q.z + rz * sg * (edge0 + size.width), o);
        edge.push([+a.lat.toFixed(7), +a.lon.toFixed(7)]); back.push([+b.lat.toFixed(7), +b.lon.toFixed(7)]);
      }
      const metro = leg.mode === 'metro';
      const low = leg.mode === 'tram' && lowFloor(leg.service);
      const platform: PlatformDef = { id: `${leg.mode}:${leg.corridor ?? leg.id}`, side, edge, outline: [...edge, ...back.reverse()], lit: true, bench: true,
        ...(metro ? { covered: true } : leg.mode === 'ferry' ? {} : { shelter: true, ...(leg.mode === 'tram' ? { machine: true } : {}) }), ...(low ? { low: true } : {}),
        note: `By rule (src/sim/stops.ts): the ${leg.mode} stop's platform, ${size.length} m by ${size.width} m beside the track on the ${side}${st.side ? ' (the side OpenStreetMap\'s platform is on)' : ' (no side in the data)'}${low ? `, a low-floor tram's: a kerb ${(PLATFORM - LOW_FLOOR).toFixed(2)} m over its street with a white line` : ''}.` };
      places[st.place] = { ...pl, platforms: [...(pl.platforms ?? []), platform] };
    }
  }
  return { ...route, places };
}

/** The route with each metro leg's stations' look (MetroStyle) from the packs at its middle stop: `styleAt` is
 *  metroStyleAt over the page's packs (src/sim/packs.ts). A leg with no pack's style keeps the plain hall. */
export function dressHalls(route: RouteDef, styleAt: (lat: number, lon: number) => MetroStyle): RouteDef {
  if (!route.legs.some(l => l.kind === 'rail' && l.mode === 'metro')) return route;
  return { ...route, legs: route.legs.map(l => {
    if (l.kind !== 'rail' || l.mode !== 'metro' || !l.track.length) return l;
    const st = l.stations?.[Math.floor((l.stations.length - 1) / 2)], pl = st ? route.places[st.place] : undefined;
    const [lat, lon] = pl ? [pl.lat, pl.lon] : l.track[Math.floor(l.track.length / 2)]!;
    const hall = styleAt(lat, lon);
    return Object.keys(hall).length ? { ...l, hall } : l;
  }) };
}
