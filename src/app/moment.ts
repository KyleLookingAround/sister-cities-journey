// A moment of a journey as an address: the link a report carries, so whoever reads it can reopen the page at exactly
// that point (the same journey, seed, train, time of day, weather and season, the time on the journey, where the
// passenger was looking, the quality). The page reads it once at the start (src/main.ts) and plays it without touching
// the journey or the settings saved on the device. The journey itself is the address's own from, to, way and date.

export interface Moment {
  seed: number;
  /** The train taken (its id on the day), the step of the trip and the seconds into it. */
  run: string; step: number; t: number;
  when?: string; weather?: string; season?: string;
  quality?: 'high' | 'low';
  /** Whether the journey began with the walk in through the station. */
  walk?: boolean;
  /** Where the passenger looked, in degrees. */
  yaw?: number; pitch?: number;
  /** The Outside camera: its angle round the train and its pitch (degrees), and its distance (m). */
  out?: [number, number, number];
  /** Held still on opening (the clock paused), as a report's link is. */
  hold?: boolean;
}

const num = (s: string | null): number | undefined => { if (s === null || s === '') return undefined; const n = Number(s); return Number.isFinite(n) ? n : undefined; };
const word = (s: string | null): string | undefined => (s && /^[A-Za-z0-9_.:+-]{1,64}$/.test(s) ? s : undefined);

/** The moment an address asks for, or null (it needs at least a seed and a time). */
export function readMoment(q: URLSearchParams): Moment | null {
  const seed = num(q.get('seed')), t = num(q.get('t'));
  if (seed === undefined || t === undefined || seed < 0 || t < 0) return null;
  const m: Moment = { seed: seed >>> 0, run: word(q.get('run')) ?? '', step: Math.max(0, Math.floor(num(q.get('step')) ?? 0)), t };
  const when = word(q.get('when')), weather = word(q.get('weather')), season = word(q.get('season')), quality = q.get('q');
  if (when) m.when = when;
  if (weather) m.weather = weather;
  if (season) m.season = season;
  if (quality === 'high' || quality === 'low') m.quality = quality;
  if (q.has('walk')) m.walk = q.get('walk') !== '0';
  const yaw = num(q.get('yaw')), pitch = num(q.get('pitch'));
  if (yaw !== undefined) { m.yaw = yaw; m.pitch = pitch ?? 0; }
  const out = (q.get('out') ?? '').split(',').map(Number);
  if (out.length === 3 && out.every(Number.isFinite)) m.out = [out[0]!, out[1]!, out[2]!];
  if (q.get('hold') === '1') m.hold = true;
  return m;
}

/** The address that reopens a moment: the page's own (its other choices kept: the tier, the map's layers) with the
 *  journey and the moment written over them. */
export function momentLink(href: string, journey: { from: string; to: string; way: string; date: string }, m: Moment): string {
  const u = new URL(href), q = u.searchParams, r = (n: number, k = 10) => String(Math.round(n * k) / k);
  for (const k of ['route', 'seed', 'run', 'step', 't', 'when', 'weather', 'season', 'q', 'walk', 'yaw', 'pitch', 'out', 'hold']) q.delete(k);
  q.set('from', journey.from); q.set('to', journey.to); q.set('way', journey.way); q.set('date', journey.date);
  q.set('seed', String(m.seed)); if (m.run) q.set('run', m.run);
  if (m.step) q.set('step', String(m.step));
  q.set('t', r(m.t));
  if (m.when) q.set('when', m.when);
  if (m.weather) q.set('weather', m.weather);
  if (m.season) q.set('season', m.season);
  if (m.quality) q.set('q', m.quality);
  if (m.walk !== undefined) q.set('walk', m.walk ? '1' : '0');
  if (m.yaw !== undefined) { q.set('yaw', r(m.yaw)); q.set('pitch', r(m.pitch ?? 0)); }
  if (m.out) q.set('out', m.out.map(x => r(x)).join(','));
  if (m.hold) q.set('hold', '1');
  u.hash = '';
  return u.toString();
}
