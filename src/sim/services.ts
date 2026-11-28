// The services a rail leg offers, read the same way whether the leg names one service (service, calls, passes and
// announcements on the leg) or several (a `services` list, each with its own calls and whatever else it overrides:
// passes, announcements, speeds, track). Read defensively: the route format is growing, and a field that isn't there
// falls back to the leg's. Stations a service runs through without stopping are its passes: the leg's own, and any
// other service's calls it doesn't make.
import type { AnnouncementDef, CallDef, RailLegDef, ServiceDef } from './types.ts';

export interface ServiceRun {
  id: string; service: ServiceDef; calls: CallDef[]; passes: { place: string; at: number }[];
  announcements: AnnouncementDef[]; speeds: [number, number][]; track: [number, number][];
}

type Loose = Partial<ServiceDef> & { id?: string; service?: Partial<ServiceDef>; calls?: CallDef[]; passes?: { place: string; at: number }[];
  announcements?: AnnouncementDef[]; speeds?: [number, number][]; track?: [number, number][] };

export function servicesOf(leg: RailLegDef): ServiceRun[] {
  const list = (leg as unknown as { services?: Loose[] }).services;
  const items: Loose[] = Array.isArray(list) && list.length ? list : [{ service: leg.service, calls: leg.calls, passes: leg.passes, announcements: leg.announcements }];
  const base: ServiceDef = leg.service ?? { operator: 'Northern', headsign: '', unit: '', cars: 3, lang: 'en-GB' };
  const runs = items.map((it, i): ServiceRun => {
    const svc: ServiceDef = { ...base, ...(it.service ?? {}), ...pick(it) };
    const calls = Array.isArray(it.calls) && it.calls.length >= 2 ? it.calls : leg.calls;
    return { id: it.id ?? `${svc.operator}-${i}`.toLowerCase().replace(/\s+/g, '-'), service: svc, calls, passes: Array.isArray(it.passes) ? [...it.passes] : [...(leg.passes ?? [])],
      announcements: Array.isArray(it.announcements) ? it.announcements : list ? [] : leg.announcements ?? [], speeds: Array.isArray(it.speeds) && it.speeds.length ? it.speeds : leg.speeds,
      track: Array.isArray(it.track) && it.track.length >= 2 ? it.track : leg.track };
  });
  // a service passes the stations the others call at, between its own ends
  for (const r of runs) {
    const a = r.calls[0]!.at, b = r.calls[r.calls.length - 1]!.at, mine = new Set(r.calls.map(c => c.place)), have = new Set(r.passes.map(p => p.place));
    for (const o of runs) for (const c of o.calls) if (!mine.has(c.place) && !have.has(c.place) && c.at > a && c.at < b) { r.passes.push({ place: c.place, at: c.at }); have.add(c.place); }
    r.passes.sort((x, y) => x.at - y.at);
  }
  return runs;
}

/** The service fields given straight on a list item rather than under `service`. */
function pick(it: Loose): Partial<ServiceDef> {
  const out: Partial<ServiceDef> = {};
  if (typeof it.operator === 'string') out.operator = it.operator;
  if (typeof it.headsign === 'string') out.headsign = it.headsign;
  if (typeof it.unit === 'string') out.unit = it.unit;
  if (typeof it.cars === 'number') out.cars = it.cars;
  if (typeof it.lang === 'string') out.lang = it.lang;
  return out;
}
