// The buffers of every typed array in a job's result, to transfer rather than copy (src/workers/jobs.worker.ts): found
// by walking its plain objects and arrays once; each buffer listed once.
export function buffersOf(v: unknown, out: ArrayBuffer[] = [], seen = new Set<ArrayBuffer>()): ArrayBuffer[] {
  if (!v || typeof v !== 'object') return out;
  if (ArrayBuffer.isView(v)) { const b = v.buffer; if (b instanceof ArrayBuffer && !seen.has(b) && b.byteLength) { seen.add(b); out.push(b); } return out; }
  if (Array.isArray(v)) { for (const x of v) if (x && typeof x === 'object') buffersOf(x, out, seen); return out; }
  for (const k in v) { const x = (v as Record<string, unknown>)[k]; if (x && typeof x === 'object') buffersOf(x, out, seen); }
  return out;
}
