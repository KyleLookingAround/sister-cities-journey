// Lines of [lat, lon] points kept compact on the wire (docs/DESIGN.md, Loading; docs/streams/pipeline.md, data plan
// step 3): the build writes each run of four or more points whose every coordinate is exact at 1e-6 degrees as
// { $p: <encoded polyline at 1e-6> } (vite.config.ts, dataFiles), and the page expands it back on load
// (src/app/data.ts). Lossless: a point comes back as the same number (an integer over 1e6 is the nearest double, as
// the JSON's own digits are), so the sim on the page reads what the tests read from the files. A line with a finer
// coordinate is left as it is.

type Pt = [number, number];
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const exact = (x: number): boolean => Math.abs(x) <= 180 && Math.round(x * 1e6) / 1e6 === x;
const isLine = (v: unknown): v is Pt[] => Array.isArray(v) && v.length >= 4 && v.every(p => Array.isArray(p) && p.length === 2 && isNum(p[0]) && isNum(p[1]) && exact(p[0]) && exact(p[1]));

/** Points to an encoded polyline at 1e-6 degrees. */
export function encodeLine6(pts: readonly Pt[]): string {
  let out = '', pa = 0, po = 0;
  const put = (v: number) => { let x = v < 0 ? ~(v * 2) : v * 2; while (x >= 32) { out += String.fromCharCode((32 | (x & 31)) + 63); x = Math.floor(x / 32); } out += String.fromCharCode(x + 63); };
  for (const [a, b] of pts) { const la = Math.round(a * 1e6), lo = Math.round(b * 1e6); put(la - pa); put(lo - po); pa = la; po = lo; }
  return out;
}

/** An encoded polyline at 1e-6 degrees back to points. */
export function decodeLine6(s: string): Pt[] {
  const out: Pt[] = []; let i = 0, la = 0, lo = 0;
  const next = (): number => { let r = 0, m = 1, b: number; do { b = s.charCodeAt(i++) - 63; r += (b & 31) * m; m *= 32; } while (b >= 32); return r % 2 ? -(r + 1) / 2 : r / 2; };
  while (i < s.length) { la += next(); lo += next(); out.push([la / 1e6, lo / 1e6]); }
  return out;
}

/** A copy of a JSON value with its exact lines written compact. */
export function compactLines(o: unknown): unknown {
  if (isLine(o)) return { $p: encodeLine6(o) };
  if (Array.isArray(o)) return o.map(compactLines);
  if (o && typeof o === 'object') { const r: Record<string, unknown> = {}; for (const [k, v] of Object.entries(o)) r[k] = compactLines(v); return r; }
  return o;
}

/** A parsed JSON value with its compact lines expanded, in place (the value, for chaining). */
export function expandLines<T>(o: T): T {
  if (Array.isArray(o)) { for (let i = 0; i < o.length; i++) { const v = o[i]; if (v && typeof v === 'object') o[i] = expandOne(v); } }
  else if (o && typeof o === 'object') { const r = o as Record<string, unknown>; for (const k in r) { const v = r[k]; if (v && typeof v === 'object') r[k] = expandOne(v); } }
  return o;
}
const expandOne = (v: object): unknown => { const p = (v as { $p?: unknown }).$p; return typeof p === 'string' && Object.keys(v).length === 1 ? decodeLine6(p) : expandLines(v); };
