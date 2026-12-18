// What "Report a problem" (src/ui/report.ts) says about how the page was running: the last few errors the console saw
// and the frame rate over the last few seconds. Small and always on, so it's there when the panel is first opened;
// nothing here leaves the device until a report is sent, and nothing is kept between visits.

const KEEP = 5, CUT = 200, FRAMES = 256;
const errors: string[] = [];
const times = new Float64Array(FRAMES);
let frames = 0, watching = false;

function words(x: unknown): string {
  try {
    if (x instanceof Error) return `${x.name}: ${x.message}`;
    if (typeof x === 'string') return x;
    return JSON.stringify(x) ?? String(x);
  } catch { return String(x); }
}

/** Remember an error (the newest last, the oldest dropped). */
export function noteError(...parts: unknown[]): void {
  const s = parts.map(words).join(' ').replace(/\s+/g, ' ').slice(0, CUT);
  if (!s) return;
  errors.push(s); if (errors.length > KEEP) errors.shift();
}

/** Start listening: uncaught errors, refused promises and console.error (which still prints as before). */
export function watchErrors(): void {
  if (watching || typeof window === 'undefined') return;
  watching = true;
  addEventListener('error', e => noteError(e.message || 'error', e.filename ? `(${e.filename.split('/').pop()}:${e.lineno})` : ''));
  addEventListener('unhandledrejection', e => noteError('unhandled:', e.reason));
  const was = console.error.bind(console);
  console.error = (...a: unknown[]) => { noteError(...a); was(...a); };
}

/** One frame drawn at `now` (ms). No allocation: called from the loop. */
export function beat(now: number): void { times[frames++ % FRAMES] = now; }

/** Frames a second over the last `over` ms (at most the last 255 frames), or null before there are enough. */
export function fps(over = 4000): number | null {
  const n = Math.min(frames, FRAMES);
  if (n < 8) return null;
  const last = times[(frames - 1) % FRAMES]!;
  let first = last, count = 0;
  for (let k = 1; k < n; k++) { const t = times[(frames - 1 - k) % FRAMES]!; if (last - t > over) break; first = t; count++; }
  return count > 0 && last > first ? Math.round((count * 1000 / (last - first)) * 10) / 10 : null;
}

const gaps = new Float64Array(FRAMES), MIN_GAPS = 8;
/** The frames' times (ms between frames) over the last `over` ms, or the last MIN_GAPS frames when fewer came in that
 *  long (a very slow phone, a frame a second: it read as unknown, and the governor's slow spell began again each time,
 *  18 December), at most the last 255: their median and the worst 5%, or null before there are enough. Asked once a
 *  second (src/app/governor.ts); its one sort is of a view on a kept array. */
export function frameSpread(over = 4000): { median: number; p95: number } | null {
  const n = Math.min(frames, FRAMES);
  if (n < 9) return null;
  const last = times[(frames - 1) % FRAMES]!;
  let m = 0;
  for (let k = 1; k < n; k++) { const t = times[(frames - 1 - k) % FRAMES]!, u = times[(frames - k) % FRAMES]!; if (last - t > over && m >= MIN_GAPS) break; gaps[m++] = u - t; }
  if (m < MIN_GAPS) return null;
  const g = gaps.subarray(0, m).sort();
  return { median: g[Math.floor(m / 2)]!, p95: g[Math.min(m - 1, Math.floor(m * 0.95))]! };
}

export const lastErrors = (): string[] => [...errors];
