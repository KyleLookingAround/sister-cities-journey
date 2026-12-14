// The background workers' pool (docs/decisions/ADR-2026-12-13-architecture.md, Workers): one or two workers by the
// device's cores, each running the named, pure jobs of src/workers/jobs.ts, so decoding the world's tiles happens off
// the thread that draws. Until the start screen is up (window-seat-started), with no Worker, or if a worker fails, a
// job runs inline: the same function, the same result, so nothing about the journey depends on where it ran. The
// workers' chunk is a hashed asset (the service worker keeps it), fetched only once the start screen is up.
import { JOBS, type Jobs, type JobName } from './jobs.ts';

type In<K extends JobName> = Parameters<Jobs[K]>[0];
type Out<K extends JobName> = ReturnType<Jobs[K]>;
interface Waiting { ok(v: unknown): void; fail(e: Error): void }

let workers: Worker[] | null = null, broken = false, next = 0, ids = 0;
const waiting = new Map<number, Waiting>();
const counts = { worker: 0, inline: 0 };

/** The workers, made the first time they're wanted after the start screen is up. */
function pool(): Worker[] | null {
  if (workers || broken) return workers;
  if (!started || typeof Worker === 'undefined' || (globalThis as { __workers?: boolean }).__workers === false) return null;
  try {
    const n = Math.max(1, Math.min(2, (navigator.hardwareConcurrency || 2) - 1));
    workers = Array.from({ length: n }, () => {
      const wk = new Worker(new URL('./jobs.worker.ts', import.meta.url), { type: 'module' });
      wk.onmessage = (e: MessageEvent<{ id: number; out?: unknown; error?: string }>) => {
        const p = waiting.get(e.data.id); if (!p) return; waiting.delete(e.data.id);
        if (e.data.error !== undefined) p.fail(new Error(e.data.error)); else p.ok(e.data.out);
      };
      wk.onerror = () => { broken = true; workers = null; for (const [, p] of waiting) p.fail(new Error('the worker failed')); waiting.clear(); };
      return wk;
    });
  } catch { broken = true; workers = null; }
  return workers;
}

let started = false;
if (typeof addEventListener === 'function') addEventListener('window-seat-started', () => { started = true; }, { once: true });

/** Run a job: in a worker when there are any, else inline (a worker's failure falls back to inline too). */
export function runJob<K extends JobName>(job: K, input: In<K>): Promise<Out<K>> {
  const ws = pool();
  const inline = (): Promise<Out<K>> => { counts.inline++; return Promise.resolve((JOBS[job] as (a: In<K>) => Out<K>)(input)); };
  if (!ws) return inline();
  const id = ++ids, wk = ws[next++ % ws.length]!;
  counts.worker++;
  return new Promise<Out<K>>((ok, fail) => {
    waiting.set(id, { ok: v => ok(v as Out<K>), fail });
    wk.postMessage({ id, job, input });
  }).catch(() => { counts.worker--; return inline(); });
}

/** How many jobs ran in a worker and inline, and how many workers there are (for the checks). */
export const poolStats = (): { workers: number; worker: number; inline: number } => ({ workers: workers?.length ?? 0, ...counts });
