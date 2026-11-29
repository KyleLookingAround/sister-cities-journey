// Noticing things from your seat: the route's local secrets (the network's places and corridors, `secrets`) as spots in the frame,
// whether one is near the middle of the view, in a photograph's frame or heard in an announcement, and a Noticer that
// finds a secret once it has been looked at for about a second; and the words for a photograph: where you are (the
// station, the stretch of line, or between two stations), which way you're looking, and what's in the frame.
// Pure: the view hands in where the eyes are and which way they look, and gets back names. Nothing here is drawn and
// nothing changes the journey: finding a secret only puts it in the journal.
import { toXZ } from './geo.ts';
import type { FeatureDef, RailLegDef, RouteDef, SecretDef } from './types.ts';

/** A secret placed in the frame, in the run the passenger is riding. */
export interface Spot {
  id: string; name: string; text: string; note?: string;
  how: 'see' | 'hear' | 'ride';
  /** Where to look (game metres) and how high above the ground to aim; the farthest it can be noticed from. */
  x: number; z: number; height: number; range: number;
  /** Words that find it in an announcement. */
  hear: string;
  /** The stretch of the run's track (chainage) to be on, looking out, for a ride secret. */
  from: number; to: number;
}

/** Where the eyes are and which way they look: position (game metres, y above datum), a unit forward vector, the
 *  vertical field of view (degrees) and the screen's aspect; whether they're in the train, the train's chainage and
 *  the track's direction there (unit, x and z). */
export interface Eye {
  x: number; y: number; z: number; fx: number; fy: number; fz: number; fov: number; aspect: number;
  inTrain: boolean; s: number; dx: number; dz: number;
}

const RANGE = 1200, HEIGHT = 4;
/** How near the middle of the view counts as looking at it (fractions of the half-width and half-height). */
export const CENTRE_X = 0.36, CENTRE_Y = 0.5;
/** Real seconds of looking that notice it. */
export const DWELL = 1.0;

/** The route's secrets that can be found on this run (a leg's own, the places it calls at or passes, and the route's
 *  own), as spots: those with nothing to notice them by are left out. */
export function spotsFor(route: RouteDef, leg: RailLegDef): Spot[] {
  const places = new Set<string>([...leg.calls.map(c => c.place), ...(leg.passes ?? []).map(p => p.place)]);
  const out: Spot[] = [];
  for (const s of route.secrets ?? []) {
    if (s.leg && s.leg !== leg.id) continue;
    if (s.place && !places.has(s.place)) continue;
    const spot = spotOf(route, leg, s);
    if (spot) out.push(spot);
  }
  return out;
}

function spotOf(route: RouteDef, leg: RailLegDef, s: SecretDef): Spot | null {
  const base = { id: s.id, name: s.name, text: s.text, ...(s.note ? { note: s.note } : {}), x: 0, z: 0, height: s.height ?? HEIGHT, range: s.range ?? RANGE, hear: '', from: 0, to: 0 };
  if (s.hear) return { ...base, how: 'hear', hear: s.hear };
  if (s.see) { const p = toXZ(s.see.lat, s.see.lon, route.origin); return { ...base, how: 'see', x: p.x, z: p.z }; }
  if (s.feature) {
    const f = leg.features.find(f => f.id === s.feature);
    if (!f) return null;
    if (f.at && f.from === f.to) { const p = toXZ(f.at.lat, f.at.lon, route.origin); return { ...base, how: 'see', x: p.x, z: p.z }; }
    return { ...base, how: 'ride', from: f.from, to: f.to };
  }
  return null;
}

/** Where a point is on the screen: -1 to 1 across and up from the middle, or null behind the eyes. */
export function onScreen(eye: Eye, x: number, y: number, z: number, out = { nx: 0, ny: 0, d: 0 }): { nx: number; ny: number; d: number } | null {
  const ox = x - eye.x, oy = y - eye.y, oz = z - eye.z;
  const depth = ox * eye.fx + oy * eye.fy + oz * eye.fz;
  if (depth <= 0.5) return null;
  // right = forward x up, up' = right x forward (no roll)
  let rx = -eye.fz, rz = eye.fx; const rl = Math.hypot(rx, rz) || 1; rx /= rl; rz /= rl;
  const ux = -rz * eye.fy, uy = rz * eye.fx - rx * eye.fz, uz = rx * eye.fy;
  const tanV = Math.tan((eye.fov * Math.PI) / 360), tanH = tanV * eye.aspect;
  out.nx = (ox * rx + oz * rz) / depth / tanH;
  out.ny = (ox * ux + oy * uy + oz * uz) / depth / tanV;
  out.d = Math.hypot(ox, oz);
  return out;
}

/** Whether the eyes are looking out of a side window: in the train, level-ish, across the track rather than along it. */
export function lookingOut(eye: Eye): boolean {
  const h = Math.hypot(eye.fx, eye.fz); if (h < 0.5) return false;
  return eye.inTrain && Math.abs((eye.fx * eye.dx + eye.fz * eye.dz) / h) < 0.62;
}

/** How a spot sits in the view now: 'centre' (being looked at), 'frame' (in sight) or null. yAt gives the ground. */
export function spotInView(spot: Spot, eye: Eye, yAt: (x: number, z: number) => number, tmp = { nx: 0, ny: 0, d: 0 }): 'centre' | 'frame' | null {
  if (spot.how === 'ride') return eye.s >= spot.from && eye.s <= spot.to && lookingOut(eye) ? 'centre' : null;
  if (spot.how !== 'see') return null;
  const d = Math.hypot(spot.x - eye.x, spot.z - eye.z);
  if (d > spot.range) return null;
  const p = onScreen(eye, spot.x, yAt(spot.x, spot.z) + spot.height, spot.z, tmp);
  if (!p || Math.abs(p.nx) > 1 || Math.abs(p.ny) > 1) return null;
  return Math.abs(p.nx) < CENTRE_X && Math.abs(p.ny) < CENTRE_Y ? 'centre' : 'frame';
}

/** Finds secrets as the passenger notices them: looked at for DWELL real seconds, photographed, or heard. Keeps what's
 *  been found; tell it what was found before (from the journal) so it isn't found twice. */
export class Noticer {
  readonly spots: Spot[];
  readonly found = new Set<string>();
  private dwell = new Map<string, number>();
  private tmp = { nx: 0, ny: 0, d: 0 };
  constructor(spots: Spot[], already: Iterable<string> = []) { this.spots = spots; for (const id of already) this.found.add(id); }

  /** Look for dt real seconds: the spots newly found. */
  look(eye: Eye, dt: number, yAt: (x: number, z: number) => number): Spot[] {
    const out: Spot[] = [];
    for (const s of this.spots) {
      if (this.found.has(s.id) || s.how === 'hear') continue;
      const v = spotInView(s, eye, yAt, this.tmp);
      const w = v === 'centre' ? (this.dwell.get(s.id) ?? 0) + dt : 0;
      this.dwell.set(s.id, w);
      if (w >= DWELL) { this.found.add(s.id); out.push(s); }
    }
    return out;
  }
  /** The spots in a photograph's frame (and so found), nearest the middle first. */
  photograph(eye: Eye, yAt: (x: number, z: number) => number): Spot[] {
    const hit: { s: Spot; k: number }[] = [];
    for (const s of this.spots) {
      const v = spotInView(s, eye, yAt, this.tmp);
      if (v) hit.push({ s, k: s.how === 'ride' ? 0 : Math.abs(this.tmp.nx) + Math.abs(this.tmp.ny) });
    }
    hit.sort((a, b) => a.k - b.k);
    return hit.map(h => h.s);
  }
  /** An announcement heard (its words): the spots it finds. */
  hear(text: string): Spot[] {
    const out: Spot[] = [];
    for (const s of this.spots) if (s.how === 'hear' && !this.found.has(s.id) && s.hear && text.includes(s.hear)) { this.found.add(s.id); out.push(s); }
    return out;
  }
  /** Found now by other means (the photograph): the ones that are new. */
  take(spots: Spot[]): Spot[] { const out = spots.filter(s => !this.found.has(s.id)); for (const s of out) this.found.add(s.id); return out; }
}

// ---- the words for a photograph ----

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
/** The way a forward vector looks, as a compass point (x east, z south). */
export function facing(fx: number, fz: number): string {
  const b = (Math.atan2(fx, -fz) * 180) / Math.PI;
  return COMPASS[((Math.round(b / 45) % 8) + 8) % 8]!;
}

const SPAN_KINDS = new Set(['viaduct', 'cutting', 'embankment', 'tunnel', 'depot']);
const NEAR_STATION = 450, LANDMARK_RANGE = 2600;

export interface ViewWords { where: string; facing: string; inFrame: string[] }

/** Where you are and what's in the frame, for a caption: at a station (its name and platform), on a named stretch (a
 *  viaduct, a cutting, a depot), near or between stations; the compass way you're looking; and the landmarks and
 *  secrets in the frame, nearest the middle first. stop is the station stood at (or null), platform its platform. */
export function viewWords(route: RouteDef, leg: RailLegDef, eye: Eye, stop: { name: string; platform: string | null } | null,
  spotsSeen: Spot[], yAt: (x: number, z: number) => number): ViewWords {
  let where = '';
  if (stop) where = stop.platform ? `${stop.name}, platform ${stop.platform}` : stop.name;
  else {
    const span = leg.features.find(f => SPAN_KINDS.has(f.kind) && f.to > f.from && eye.s >= f.from && eye.s <= f.to);
    if (span) where = span.name;
    else {
      const stations = [...leg.calls.map(c => ({ place: c.place, at: c.at })), ...(leg.passes ?? [])].sort((a, b) => a.at - b.at);
      const name = (id: string) => route.places[id]?.name ?? id;
      const near = stations.reduce<{ place: string; at: number } | null>((b, st) => (!b || Math.abs(st.at - eye.s) < Math.abs(b.at - eye.s) ? st : b), null);
      if (near && Math.abs(near.at - eye.s) < NEAR_STATION) where = `${eye.s < near.at ? 'Nearing' : 'Leaving'} ${name(near.place)}`;
      else {
        const prev = [...stations].reverse().find(st => st.at <= eye.s), next = stations.find(st => st.at > eye.s);
        where = prev && next ? `Between ${name(prev.place)} and ${name(next.place)}` : next ? `Nearing ${name(next.place)}` : prev ? name(prev.place) : route.name;
      }
    }
  }
  // what's in the frame: the secrets seen, then the landmarks, by how near the middle
  const tmp = { nx: 0, ny: 0, d: 0 }, names: { n: string; k: number }[] = [];
  spotsSeen.forEach((s, i) => { if (s.how === 'see') names.push({ n: s.name, k: i * 0.01 }); });
  for (const f of leg.features as FeatureDef[]) {
    if (f.kind !== 'landmark' || !f.at) continue;
    const p = toXZ(f.at.lat, f.at.lon, route.origin);
    if (Math.hypot(p.x - eye.x, p.z - eye.z) > LANDMARK_RANGE) continue;
    if (spotsSeen.some(s => s.how === 'see' && Math.hypot(s.x - p.x, s.z - p.z) < 40)) continue;   // the secret names it
    const h = typeof f.detail?.height === 'number' ? f.detail.height * 0.6 : 10;
    const q = onScreen(eye, p.x, yAt(p.x, p.z) + h, p.z, tmp);
    if (q && Math.abs(q.nx) < 0.92 && Math.abs(q.ny) < 0.95) names.push({ n: f.name, k: 1 + Math.abs(q.nx) + Math.abs(q.ny) });
  }
  names.sort((a, b) => a.k - b.k);
  const inFrame: string[] = [];
  for (const { n } of names) if (!inFrame.some(m => m === n || m.includes(n) || n.includes(m))) inFrame.push(n);
  return { where, facing: facing(eye.fx, eye.fz), inFrame: inFrame.slice(0, 3) };
}
