// A journey's facts, by rule, from the data the journey already holds (docs/DESIGN.md, Journey facts): the stops and
// the usual pattern's time, the distance, the sights in order with the side they're on (sideOf, from where they stand
// and the track, never written), tunnels and viaducts, the rail's highest point and its profile, the line's top speed,
// the operator and the train, the sunny side (by hour on midsummer's and midwinter's day, and at this departure), the
// places' notes and secrets, and, for a journey being ridden, its seeded weather. Each fact carries its source and a
// weight for how interesting it is. The journey and station pages (tools/pages/), their JSON, and the loading screen
// (src/ui/loading.ts) all read this one module, so they never disagree. Pure: no DOM, nothing random but by the seed.
import { Track, sideOf } from './route.ts';
import { toXZ } from './geo.ts';
import { sunAt } from './sun.ts';
import { utcOffset, countryName, clockKey, hoursWords } from './zones.ts';
/** A country's name in a sentence ("the United Kingdom", "France"). */
const countryWord = (cc: string): string => countryName(cc);
import { hash, matchFor, snippetsFor, type Context, type Packs } from './packs.ts';
import { waysOf } from './connections.ts';
import type { FeatureDef, LatLon, RailLegDef, RouteDef } from './types.ts';

/** What the facts need to know about a place: its name, where it is, its language tag, and its note and secrets. */
export interface FactPlace { name: string; lat: number; lon: number; lang?: string; region?: string; note?: string; secrets?: { name: string; text: string }[] }
export interface Sight { name: string; km: number; side: 'left' | 'right' | null; kind: 'landmark' | 'river'; minute: number; detail?: Record<string, number | string>; note?: string; /** Its Wikidata item, from its OpenStreetMap wikidata tag (in its note): src/data/wikidata.json's facts. */ qid?: string }
export interface Structure { name: string; kind: 'tunnel' | 'viaduct'; km: number; length: number; minute: number; detail?: Record<string, number | string> }
export interface SunCell { date: string; hour: number; side: 'left' | 'right' | 'both' | 'ahead' | 'down'; left?: number; right?: number }
/** A journey's facts as numbers and names (the pages' sentences and the loading screen's lines are made from them). */
export interface JourneySummary {
  from: string; to: string; fromName: string; toName: string; country: string; lang: string; /** The journey's day. */ date: string;
  stops: { id: string; name: string; km: number; minutes: number; platform: string | null }[];
  distanceKm: number; minutes: number; /** The minutes are an estimate from the line speeds: the timetable's are condensed (src/sim/condense.ts). */ minutesEstimated?: boolean; operator: string | null; unit: string | null; kind: string | null; topSpeedMph: number | null;
  sights: Sight[]; structures: Structure[];
  profile: { points: [number, number][]; source: string } | null; highest: [number, number] | null; lowest: [number, number] | null;
  sun: SunCell[]; sunAtStart: SunCell['side'] | null;
}
/** One thing worth knowing, for the loading screen: a short heading and a line, how interesting it is, and where it's from. */
export interface Fact { kind: 'side' | 'sight' | 'structure' | 'highest' | 'place' | 'length' | 'speed' | 'train' | 'sun' | 'weather' | 'culture' | 'border'; name: string; text: string; weight: number; source: string }

/** A place's country (ISO code) from its language tag (en-GB is GB): the network keeps no other. */
export const countryOfLang = (lang?: string): string => (lang ?? 'en-GB').split('-')[1] ?? 'GB';
const minutesOf = (hm?: string): number | null => { if (!hm) return null; const [h = 0, m = 0, s = 0] = hm.split(':').map(Number); return h * 60 + m + s / 60; };
const GENERIC_RIVER = /^an? (river|stream|burn|brook|canal|drain|ditch)$/i;
const CODE = /^([A-Z]{1,3} ?\d{0,3}|[IVXLC]+|\d+)$/;

/** A journey's summary from its route: the rail legs of the way ridden, one after another (a change's walk counts in the time only).
 *  `profileOf` gives a leg's rail level where the leg doesn't carry it (the pages read the terrain's). */
export function summarise(route: RouteDef, places: Record<string, FactPlace>, profileOf?: (leg: RailLegDef) => { points: [number, number][]; source: string } | null, wayId?: string): JourneySummary | null {
  // the way being ridden (the first offered unless one is named): its legs only, not the other ways' or the onward ones
  const ways = waysOf(route), way = ways.find(w => w.id === wayId) ?? ways[0], ids = new Set(way?.legs ?? []);
  const legs = route.legs.filter((l): l is RailLegDef => l.kind === 'rail' && l.track.length > 1 && ids.has(l.id));
  const first = legs[0], last = legs[legs.length - 1]; if (!first || !last) return null;
  const place = (id: string): FactPlace => places[id] ?? { name: id, lat: 0, lon: 0 };
  // a leg's own calls: from the one where the passenger boards to the one where they leave (the train may run on)
  const callsOf = (l: RailLegDef) => { const i = Math.max(0, l.calls.findIndex(c => c.place === l.from)), j = l.calls.findIndex((c, k) => k > i && c.place === l.to); return l.calls.slice(i, j < 0 ? undefined : j + 1); };
  const t0 = minutesOf(callsOf(first)[0]?.dep) ?? 0;
  const stops: JourneySummary['stops'] = [], sights: Sight[] = [], structures: Structure[] = [], prof: [number, number][] = [];
  let kmBase = 0, profileSource = '', top = 0, condensed = false, estimate = 0;
  for (const leg of legs) {
    const calls = callsOf(leg);
    const origin: LatLon = { lat: leg.track[0]![0], lon: leg.track[0]![1] }, track = new Track(leg.track, origin);
    const s0 = calls[0]?.at ?? 0, s1 = calls[calls.length - 1]?.at ?? track.length;
    const km = (s: number) => Math.round((kmBase + Math.max(0, s - s0) / 1000) * 10) / 10;
    // minutes after the first departure at a chainage, between the calls on either side
    const times = calls.map(c => [c.at, (minutesOf(c.arr ?? c.dep) ?? t0) - t0] as [number, number]);
    const minuteAt = (s: number): number => { for (let i = 1; i < times.length; i++) { const a = times[i - 1]!, b = times[i]!; if (s <= b[0]) return Math.round(a[1] + (b[1] - a[1]) * Math.max(0, Math.min(1, (s - a[0]) / Math.max(1, b[0] - a[0])))); } return Math.round(times[times.length - 1]?.[1] ?? 0); };
    for (const c of calls) { if (stops.length && stops[stops.length - 1]!.id === c.place) continue; stops.push({ id: c.place, name: place(c.place).name, km: km(c.at), minutes: Math.round((minutesOf(c.arr ?? c.dep) ?? t0) - t0), platform: c.platform ?? null }); }
    const raw: Structure[] = [];
    for (const f of leg.features as FeatureDef[]) {
      const mid = (f.from + f.to) / 2; if (mid < s0 || mid > s1 || !f.name) continue;
      if (f.kind === 'landmark' && CODE.test(f.name.trim())) continue;
      if (f.kind === 'landmark' && f.worth && f.at) { const q = toXZ(f.at.lat, f.at.lon, origin); const qid = /wikidata (Q\d+)/.exec((f as { note?: string }).note ?? '')?.[1]; sights.push({ name: f.name, km: km(mid), side: sideOf(track, q.x, q.z), kind: 'landmark', minute: minuteAt(mid), ...(f.detail ? { detail: f.detail } : {}), ...(qid ? { qid } : {}) }); }
      else if (f.kind === 'river' && !GENERIC_RIVER.test(f.name)) sights.push({ name: f.name, km: km(mid), side: null, kind: 'river', minute: minuteAt(mid) });
      else if (f.kind === 'tunnel' || f.kind === 'viaduct') {
        // (a short viaduct with no name of its own, "Viaduct over a road", is a bridge to the eye: under 40 m it's left out)
        if (f.kind === 'viaduct' && f.to - f.from < 40 && /^viaduct\b/i.test(f.name)) continue;
        raw.push({ name: f.name, kind: f.kind, km: km(Math.max(f.from, s0)), length: Math.round(f.to - f.from), minute: minuteAt(mid), ...(f.detail ? { detail: f.detail } : {}) });
      }
    }
    // the map splits a long viaduct or tunnel into several ways: pieces of one kind within 25 m are one, named by its longest named piece
    raw.sort((a, b) => a.km - b.km);
    for (const st of raw) {
      const prev = structures[structures.length - 1], end = (x: Structure) => x.km + x.length / 1000;
      if (prev && prev.kind === st.kind && st.km - end(prev) < 0.025) {
        if (st.length > prev.length && !new RegExp(`^${st.kind}$`, 'i').test(st.name)) { prev.name = st.name; if (st.detail) prev.detail = st.detail; }
        prev.length = Math.round((Math.max(end(prev), st.km + st.length / 1000) - prev.km) * 1000);
      } else structures.push({ ...st });
    }
    const p = leg.profile?.length ? { points: leg.profile, source: '' } : profileOf?.(leg) ?? null;
    if (p) { profileSource ||= p.source; for (const [s, h] of p.points) if (s >= s0 - 1 && s <= s1 + 1) prof.push([km(s), Math.round(h * 10) / 10]); }
    for (const [, mph] of leg.speeds) top = Math.max(top, mph);
    // a condensed leg's times play its dull stretches shorter (src/sim/condense.ts): the real run estimated instead, from the
    // line speeds (at nine tenths of each) and a minute a stop
    if (leg.condense) {
      condensed = true; let t = 0;
      for (let i = 0; i < leg.speeds.length; i++) { const [a, mph] = leg.speeds[i]!, b = leg.speeds[i + 1]?.[0] ?? track.length; const lo = Math.max(a, s0), hi = Math.min(b, s1); if (hi > lo) t += (hi - lo) / (Math.max(15, mph) * 0.44704 * 0.9) / 60; }
      estimate += t + Math.max(0, calls.length - 2);
    } else estimate += (stops[stops.length - 1]?.minutes ?? 0) - estimate;
    kmBase = km(s1);
  }
  sights.sort((a, b) => a.km - b.km);
  // the profile kept to about 160 points
  let profile: JourneySummary['profile'] = null, highest: [number, number] | null = null, lowest: [number, number] | null = null;
  if (prof.length > 2) {
    const every = Math.max(1, Math.round(prof.length / 160)), pts = prof.filter((_, i) => i % every === 0 || i === prof.length - 1);
    profile = { points: pts, source: profileSource };
    highest = pts.reduce((m, q) => (q[1] > m[1] ? q : m)); lowest = pts.reduce((m, q) => (q[1] < m[1] ? q : m));
  }
  const fc = callsOf(first), lc = callsOf(last), a = place(fc[0]!.place), b = place(lc[lc.length - 1]!.place), cc = countryOfLang(a.lang);
  // (the sun by the start's clock, the route's: its zone in a country on several)
  const sun = sunnySide(legs, route.date, route.base ?? clockKey(cc, a.region), a, b);
  const startClock = minutesOf(fc[0]?.dep);
  return {
    from: fc[0]!.place, to: lc[lc.length - 1]!.place, fromName: a.name, toName: b.name, country: cc, lang: a.lang ?? 'en-GB', date: route.date,
    stops: condensed ? stops.map(x => ({ ...x, minutes: Math.round(x.minutes * (Math.round(estimate) / Math.max(1, stops[stops.length - 1]!.minutes))) })) : stops,
    distanceKm: kmBase, minutes: condensed ? Math.round(estimate) : stops[stops.length - 1]?.minutes ?? 0, ...(condensed ? { minutesEstimated: true } : {}),
    operator: first.service.operator ?? null, unit: first.service.unit ?? null, kind: (first.service as { kind?: string }).kind ?? null, topSpeedMph: top || null,
    sights, structures, profile, highest, lowest, sun: sun.table,
    sunAtStart: startClock !== null ? sunSideAt(legs[0]!, route.date, route.base ?? clockKey(cc, a.region), a, startClock / 60) : null,
  };
}

/** Which side the sun is on over a leg at a local hour: the share of the run (by distance) with the sun on each side,
 *  more than 3° up and more than 30° off the line ahead or behind. */
function sunSideAt(leg: RailLegDef, date: string, cc: string, at: FactPlace, hour: number): SunCell['side'] {
  return sunCell(leg, date, cc, at, hour).side;
}
function sunCell(leg: RailLegDef, date: string, cc: string, at: FactPlace, hour: number): SunCell {
  const utc = hour * 3600 - utcOffset(cc, date), s = sunAt(date, utc, at.lat, at.lon);
  if (s.elevation < 3 * Math.PI / 180) return { date, hour, side: 'down' };
  const origin = { lat: leg.track[0]![0], lon: leg.track[0]![1] }, track = new Track(leg.track, origin);
  const sx = Math.sin(s.azimuth), sz = -Math.cos(s.azimuth), p = { x: 0, z: 0, dx: 0, dz: 0 }; let L = 0, R = 0;
  for (let c = 0; c < track.length; c += 50) {
    track.at(c, p); const along = sx * p.dx + sz * p.dz, right = sx * -p.dz + sz * p.dx;
    if (Math.abs(along) > Math.cos(30 * Math.PI / 180)) continue;
    if (right > 0) R += 50; else L += 50;
  }
  const t = L + R;
  return { date, hour, side: !t ? 'ahead' : R > 0.65 * t ? 'right' : L > 0.65 * t ? 'left' : 'both', left: Math.round(L / track.length * 100), right: Math.round(R / track.length * 100) };
}
function sunnySide(legs: RailLegDef[], _date: string, cc: string, a: FactPlace, b: FactPlace): { table: SunCell[] } {
  const mid: FactPlace = { name: '', lat: (a.lat + b.lat) / 2, lon: (a.lon + b.lon) / 2 }, leg = legs[0]!, table: SunCell[] = [];
  for (const date of ['2026-06-21', '2026-12-21']) for (const h of [8, 11, 14, 17, 20]) table.push(sunCell(leg, date, cc, mid, h));
  return { table };
}

const inMinutes = (m: number): string => (m <= 0 ? 'as you leave' : m === 1 ? 'a minute in' : `${m} minutes in`);
const DETAIL = (d?: Record<string, number | string>): string => {
  if (!d) return '';
  const bits: string[] = [];
  if (d.arches) bits.push(`${d.arches} arches`);
  if (typeof d.height === 'number' && d.height >= 8) bits.push(`${d.height} m high`);
  if (d.material) bits.push(String(d.material));
  if (d.built) bits.push(`built in ${d.built}`);
  return bits.join(', ');
};

/** The facts worth a line on the loading screen, each weighted, in English (the start screen's language), from the
 *  summary and the places' notes; `weather` is the ride's seeded weather in words where it's known. */
export function factsOf(sum: JourneySummary, places: Record<string, FactPlace>, weather?: string): Fact[] {
  const out: Fact[] = [];
  const stopsBetween = sum.stops.length - 2;
  out.push({ kind: 'length', name: `${sum.fromName} to ${sum.toName}`, text: `${sum.distanceKm.toLocaleString('en-GB')} km in about ${sum.minutes >= 90 ? `${Math.floor(sum.minutes / 60)} h ${sum.minutes % 60} min` : `${sum.minutes} minutes`}${stopsBetween > 0 ? `, calling at ${stopsBetween} station${stopsBetween === 1 ? '' : 's'}` : ', non-stop'}.`, weight: 2, source: 'the route\'s calls and track' });
  // the sides: the landmarks with something to say about them first, then the rest, five at most
  const marks = sum.sights.filter(x => x.kind === 'landmark' && x.side).sort((a, b) => Number(!!DETAIL(b.detail)) - Number(!!DETAIL(a.detail)) || a.km - b.km).slice(0, 5);
  for (const s of marks) {
    const d = DETAIL(s.detail);
    out.push({ kind: 'side', name: `Sit on the ${s.side}`, text: `for ${s.name}, ${inMinutes(s.minute)}${d ? `: ${d}` : ''}.`, weight: d ? 5 : 4, source: 'the landmark\'s position and the track (sideOf)' });
  }
  for (const st of [...sum.structures].sort((a, b) => b.length - a.length).slice(0, 3)) {
    if (/^(viaduct|tunnel|covered way)\b/i.test(st.name) && !st.detail?.arches) continue;
    const d = DETAIL(st.detail);
    out.push({ kind: 'structure', name: st.name, text: `${st.length.toLocaleString('en-GB')} m of ${st.kind}${d ? `, ${d}` : ''}, ${inMinutes(st.minute)}.`, weight: d ? 4.5 : 3, source: 'OpenStreetMap, along the track' });
  }
  if (sum.highest && sum.lowest && sum.highest[1] - sum.lowest[1] >= 15) out.push({ kind: 'highest', name: 'The highest point', text: `${Math.round(sum.highest[1])} m above sea level, ${sum.highest[0]} km from ${sum.fromName}.`, weight: 3, source: 'the rail\'s level from the terrain' });
  if (sum.topSpeedMph && sum.topSpeedMph >= 60) out.push({ kind: 'speed', name: 'Line speed', text: `Up to ${sum.topSpeedMph} mph (${Math.round(sum.topSpeedMph * 1.609)} km/h) on this line.`, weight: 1.5, source: 'the line\'s speeds' });
  if (sum.operator && sum.unit) out.push({ kind: 'train', name: 'Your train', text: `${sum.operator}, ${/^[AEIOU]/i.test(sum.unit) ? 'an' : 'a'} ${sum.unit}.`, weight: 1.2, source: 'the service pattern' });
  if (sum.sunAtStart === 'left' || sum.sunAtStart === 'right') out.push({ kind: 'sun', name: 'The sunny side', text: `The sun will mostly be on the ${sum.sunAtStart} as you go.`, weight: 2, source: 'the sun\'s position and the track' });
  if (weather) out.push({ kind: 'weather', name: 'On the line today', text: `${weather}.`, weight: 1.8, source: 'the ride\'s seeded weather' });
  for (const s of sum.stops) {
    const p = places[s.id]; if (!p) continue;
    for (const x of p.secrets ?? []) out.push({ kind: 'place', name: x.name, text: x.text, weight: 4, source: `${p.name}'s notes` });
  }
  // the shape of the journey, which every line has, however little else its data holds: the borders crossed (and the
  // clocks), the longest run without a stop, and which way it heads
  for (let i = 1; i < sum.stops.length; i++) {
    const a = places[sum.stops[i - 1]!.id], b = places[sum.stops[i]!.id]; if (!a || !b) continue;
    const ca = countryOfLang(a.lang), cb = countryOfLang(b.lang), ka = clockKey(ca, a.region), kb = clockKey(cb, b.region);
    if (ka === kb && ca === cb) continue;
    // (the clocks on the day, forward or back: across a border, or between zones inside one country, Chicago to Denver)
    const shift = (utcOffset(kb, sum.date) - utcOffset(ka, sum.date)) / 3600, clocks = shift ? `the clocks go ${shift > 0 ? 'forward' : 'back'} ${hoursWords(shift).replace(/^one hour$/, 'an hour')}` : '';
    if (ca === cb) { if (clocks) out.push({ kind: 'border', name: 'Other clocks', text: `Between ${a.name} and ${b.name} ${clocks}, from ${countryWord(ka)} to ${countryWord(kb)}.`, weight: 3, source: 'the stations\' time zones' }); continue; }
    out.push({ kind: 'border', name: 'A border', text: `Between ${a.name} and ${b.name} you cross from ${countryWord(ca)} into ${countryWord(cb)}${clocks ? `, and ${clocks}` : ''}.`, weight: 3.5, source: 'the stations\' countries' });
  }
  let gap = { km: 0, a: '', b: '' };
  for (let i = 1; i < sum.stops.length; i++) { const d = sum.stops[i]!.km - sum.stops[i - 1]!.km; if (d > gap.km) gap = { km: d, a: sum.stops[i - 1]!.name, b: sum.stops[i]!.name }; }
  if (sum.stops.length > 2 && gap.km >= 8) out.push({ kind: 'length', name: 'The longest run', text: `${Math.round(gap.km)} km without a stop, from ${gap.a} to ${gap.b}.`, weight: 2.2, source: 'the route\'s calls' });
  const pa = places[sum.from], pb = places[sum.to];
  if (pa && pb && sum.distanceKm >= 5) {
    const dy = pb.lat - pa.lat, dx = (pb.lon - pa.lon) * Math.cos(pa.lat * Math.PI / 180), deg = (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360;
    const dir = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(deg / 45) % 8]!;
    out.push({ kind: 'length', name: 'Which way', text: `${sum.toName} lies ${dir} of ${sum.fromName}, ${Math.round(Math.hypot(dx, dy) * 111)} km as the crow flies.`, weight: 1.4, source: 'the stations\' positions' });
  }
  return out;
}

/** The culture packs' part, matched by the places' tags (docs/decisions/ADR-2026-11-29-packs-and-tags.md): the day's
 *  football at the journey's end, and a line overheard where it starts, in the local phrasing with its gloss. By rule
 *  from the packs (their items are the game's own, not news), so they're for the loading screen, never the pages. */
export function cultureFacts(packs: Packs, ctxOf: (place: string) => Context | null, sum: JourneySummary): Fact[] {
  const out: Fact[] = [], end = ctxOf(sum.to), start = ctxOf(sum.from);
  const m = end && matchFor(packs, end);
  if (m?.club) out.push({ kind: 'culture', name: 'Match day', text: `${m.club} are at home today${m.ground ? ` at ${m.ground}` : ''}: kick-off ${m.kickoff}, so expect fans on the train.`, weight: 3, source: 'the culture packs, by rule' });
  for (const x of start ? snippetsFor(packs, start, `facts:${sum.from}`, 1) : []) out.push({ kind: 'culture', name: `Overheard in ${sum.fromName}`, text: `“${x.text}”${x.gloss ? ` (${x.gloss})` : ''}`, weight: 2.2, source: 'the culture packs, by rule' });
  return out;
}

/** The facts in the order the loading screen shows them: the most interesting first, each kind spread out, the seed
 *  breaking ties (the same journey and seed, the same order), every fact once before any repeats. */
export function factOrder(facts: Fact[], seed: number): Fact[] {
  const key = (f: Fact) => f.weight + (hash(`${seed}:${f.kind}:${f.name}:${f.text}`) % 1000) / 2500;
  const left = [...facts].sort((a, b) => key(b) - key(a)), out: Fact[] = [];
  // (no two of a kind in a row while another kind is left)
  while (left.length) {
    const prev = out[out.length - 1]?.kind, i = left.findIndex(f => f.kind !== prev);
    out.push(left.splice(i < 0 ? 0 : i, 1)[0]!);
  }
  return out;
}
