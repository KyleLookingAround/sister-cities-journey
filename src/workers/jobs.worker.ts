// A background worker: runs the named jobs (src/workers/jobs.ts) the pool sends it (src/workers/pool.ts), and posts
// each result back with its typed arrays' buffers transferred, not copied.
import { JOBS, type JobName } from './jobs.ts';
import { buffersOf } from './transfer.ts';

interface Ask { id: number; job: JobName; input: unknown }

self.onmessage = (e: MessageEvent<Ask>) => {
  const { id, job, input } = e.data;
  try {
    const out = (JOBS[job] as (a: unknown) => unknown)(input);
    (self as unknown as Worker).postMessage({ id, out }, buffersOf(out));
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: String((err as Error)?.message ?? err) });
  }
};
