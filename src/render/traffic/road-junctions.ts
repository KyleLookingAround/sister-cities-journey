// Where the road traffic's streets meet (docs/DESIGN.md, Road traffic: junctions), by rule from the streets' lines: the
// places two or more of them cross or one ends on another (not where a street only goes on as the next piece of the
// same road), what controls each, and the stop lines that puts in each lane coming to it.
//   - signals: where the map has traffic lights (a square's S points, within 15 m of the junction), or, where the
//     junction's own square carries none of the map's (a skeleton line's map tiles, squares built before they did), by rule where two main roads (a secondary road
//     up to a trunk road, 12 to 16 m; not a motorway) cross. Two stages a cycle, the main road's axis first and longer; 3 s all red between.
//     Lights the map has away from any junction are a pedestrian crossing's: red for the street a short while a cycle.
//     And every junction a tram line runs through has lights (the tram's own, by rule), mapped or not, as has every
//     junction by a set of the street's lights a tram line's leg carries (where its trams wait).
//   - give way: anywhere else, a street gives way to every street at the junction ranked above it (the wider, then the
//     longer), unless it goes on straight into it (or it's a motorway); it moves off only once the road it gives way to
//     is clear.
//   - where a lane starts at a junction (a street that ends there, the traffic coming out of it, or one starting too
//     near it for a stop line between), its vehicles come out
//     only on their stage or when the road is clear, waiting unseen short of it.
// Pure: what each stop does at a moment is a function of the clock and the streets (the cycle's length and offset a
// hash of the place), so the same moment looks the same every time.

/** A street as the junctions see it: its line, chainage, width and one-way (its rank: the wider, then the longer, then
 *  by its number, so two alike still have one give way). */
export interface JWay { id: number; pts: Float32Array; cum: Float32Array; L: number; w: number; ow: boolean; minX: number; maxX: number; minZ: number; maxZ: number }
/** A set of lights: its cycle (s), offset (s), the main stage's share, and whether it's a pedestrian crossing's. */
export interface Sig { period: number; offset: number; split: number; ped: boolean; x: number; z: number; holds?: Hold[] }
/** A stretch of the clock a stage is held at red while the passenger's tram stands at the lights on it (its journey's
 *  waits, src/sim/journey.ts), the other stage green through it. */
export interface Hold { from: number; to: number; stage: number }
/** A stop line in a lane: where (u, m along the lane from its start), the lights it obeys and on which stage (0 the
 *  main road's), or the streets it gives way to (each with where along it the junction is); `entry` where it's the
 *  lane's start (those waiting there aren't drawn). */
export interface JStop { u: number; sig: Sig | null; stage: number; yields: { way: JWay; s: number }[]; entry: boolean; x: number; z: number }

const hash = (a: number, b: number) => { let h = (a * 374761393 + b * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
/** s of all red between the stages. */
export const ALL_RED = 3;

/** Whether a stage has green at τ (s of the day). */
export function green(sig: Sig, stage: number, t: number): boolean {
  if (sig.holds) for (const h of sig.holds) if (t >= h.from && t < h.to) return stage !== h.stage;
  return cycleGreen(sig, stage, t);
}
/** Whether a stage has green at τ by the cycle alone. */
function cycleGreen(sig: Sig, stage: number, t: number): boolean {
  const p = (((t + sig.offset) % sig.period) + sig.period) % sig.period;
  if (sig.ped) return stage === 0 ? p >= 18 : true;
  const a = sig.period * sig.split;
  return stage === 0 ? p < a - ALL_RED : p >= a && p < sig.period - ALL_RED;
}
/** The first moment at or after τ the stage has green. */
export function nextGreen(sig: Sig, stage: number, t: number): number {
  // (through the passenger's tram's holds: held red, on at its end; the other stage green at once)
  for (let k = 0; k < 6; k++) {
    const h = sig.holds?.find(o => t >= o.from && t < o.to);
    if (h) { if (stage !== h.stage) return t; t = h.to; continue; }
    const g = cycleNext(sig, stage, t), h2 = sig.holds?.find(o => g >= o.from && g < o.to);
    if (!h2 || stage !== h2.stage) return g;
    t = h2.to;
  }
  return t;
}
function cycleNext(sig: Sig, stage: number, t: number): number {
  if (cycleGreen(sig, stage, t)) return t;
  const p = (((t + sig.offset) % sig.period) + sig.period) % sig.period, start = t - p;
  const a = sig.period * sig.split, s = sig.ped ? 18 : stage === 0 ? 0 : a;
  return start + s + (start + s < t ? sig.period : 0);
}

const rank = (w: JWay) => w.w * 1e6 + Math.round(w.L) + (w.id % 997) / 1000;
/** The way's direction at chainage s (unit x, z). */
function dirAt(w: JWay, s: number): [number, number] {
  let i = 1; while (i < w.cum.length - 1 && w.cum[i]! < s) i++;
  const dx = w.pts[i * 2]! - w.pts[i * 2 - 2]!, dz = w.pts[i * 2 + 1]! - w.pts[i * 2 - 1]!, l = Math.hypot(dx, dz) || 1;
  return [dx / l, dz / l];
}
/** Whether two directions are along the same line (within 25°, either way). */
const along = (a: [number, number], b: [number, number]) => Math.abs(a[0] * b[0] + a[1] * b[1]) > 0.9;

/** Every stop line by the junctions of `ways` (and the lights in `signals`: x, z each; null where the squares carry
 *  none, so the lights are by rule; `byRule`, where a junction's own square doesn't carry the map's lights, when only
 *  some do): for each way, its lanes' stops (way 0 the way its points run, 1 back), nearest the
 *  lane's start first. */
export function junctionStops(ways: JWay[], signals: Float32Array | null, trams: Float32Array = new Float32Array(0), tramLights: Float32Array = new Float32Array(0), byRule: (x: number, z: number) => boolean = () => !signals): Map<JWay, [JStop[], JStop[]]> {
  // (a tram line's points, by 20 m square, for the lights at the junctions it runs through)
  const tgrid = new Map<number, number[]>();
  for (let k = 0; k < trams.length; k += 2) { const c = Math.floor(trams[k]! / 20) * 100003 + Math.floor(trams[k + 1]! / 20); (tgrid.get(c) ?? tgrid.set(c, []).get(c)!).push(trams[k]!, trams[k + 1]!); }
  const onTram = (x: number, z: number) => { for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) { const l = tgrid.get((Math.floor(x / 20) + dx) * 100003 + Math.floor(z / 20) + dz); if (l) for (let q = 0; q < l.length; q += 2) if (Math.hypot(l[q]! - x, l[q + 1]! - z) < 8) return true; } return false; };
  const CELL = 50, grid = new Map<number, number[]>(), cell = (x: number, z: number) => Math.floor(x / CELL) * 100003 + Math.floor(z / CELL);
  // each segment into the cells its box covers
  for (let a = 0; a < ways.length; a++) {
    const w = ways[a]!;
    for (let i = 1; i < w.cum.length; i++) {
      const x0 = Math.min(w.pts[i * 2 - 2]!, w.pts[i * 2]!) - 3, x1 = Math.max(w.pts[i * 2 - 2]!, w.pts[i * 2]!) + 3, z0 = Math.min(w.pts[i * 2 - 1]!, w.pts[i * 2 + 1]!) - 3, z1 = Math.max(w.pts[i * 2 - 1]!, w.pts[i * 2 + 1]!) + 3;
      for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) {
        const k = cx * 100003 + cz; let l = grid.get(k); if (!l) { l = []; grid.set(k, l); } l.push(a, i);
      }
    }
  }
  void cell;
  // where two ways touch: their segments crossing, or one's end within 2.5 m of the other's line
  interface Touch { a: number; sa: number; b: number; sb: number; x: number; z: number }
  const touches: Touch[] = [], seen = new Set<string>();
  const nearest = (w: JWay, x: number, z: number): [number, number] => {
    let best = Infinity, bs = 0;
    for (let i = 1; i < w.cum.length; i++) {
      const ax = w.pts[i * 2 - 2]!, az = w.pts[i * 2 - 1]!, ex = w.pts[i * 2]! - ax, ez = w.pts[i * 2 + 1]! - az, L2 = ex * ex + ez * ez || 1, u = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / L2)), d = Math.hypot(ax + ex * u - x, az + ez * u - z);
      if (d < best) { best = d; bs = w.cum[i - 1]! + u * Math.sqrt(L2); }
    }
    return [best, bs];
  };
  for (const l of grid.values()) for (let p = 0; p < l.length; p += 2) for (let q = p + 2; q < l.length; q += 2) {
    const a = l[p]!, b = l[q]!; if (a === b) continue;
    const A = ways[a]!, B = ways[b]!, i = l[p + 1]!, j = l[q + 1]!, key = a < b ? `${a},${i},${b},${j}` : `${b},${j},${a},${i}`;
    if (seen.has(key)) continue; seen.add(key);
    const ax = A.pts[i * 2 - 2]!, az = A.pts[i * 2 - 1]!, ex = A.pts[i * 2]! - ax, ez = A.pts[i * 2 + 1]! - az;
    const bx = B.pts[j * 2 - 2]!, bz = B.pts[j * 2 - 1]!, fx = B.pts[j * 2]! - bx, fz = B.pts[j * 2 + 1]! - bz;
    const den = ex * fz - ez * fx;
    if (Math.abs(den) > 1e-6) {
      const u = ((bx - ax) * fz - (bz - az) * fx) / den, v = ((bx - ax) * ez - (bz - az) * ex) / den;
      if (u >= 0 && u <= 1 && v >= 0 && v <= 1) { const la = Math.hypot(ex, ez), lb = Math.hypot(fx, fz); touches.push({ a, sa: A.cum[i - 1]! + u * la, b, sb: B.cum[j - 1]! + v * lb, x: ax + ex * u, z: az + ez * u }); continue; }
    }
  }
  // the ends that stop short of (or just over) another's line: a T junction mapped a little off
  for (let a = 0; a < ways.length; a++) {
    const A = ways[a]!;
    for (const end of [0, 1]) {
      const n = A.cum.length - 1, x = A.pts[end ? n * 2 : 0]!, z = A.pts[end ? n * 2 + 1 : 1]!, l = grid.get(Math.floor(x / CELL) * 100003 + Math.floor(z / CELL)) ?? [];
      const done = new Set<number>();
      for (let p = 0; p < l.length; p += 2) {
        const b = l[p]!; if (b === a || done.has(b)) continue; done.add(b);
        const B = ways[b]!, [d, sb] = nearest(B, x, z); if (d > 2.5) continue;
        touches.push({ a, sa: end ? A.L : 0, b, sb, x, z });
      }
    }
  }
  // the touches gathered into places (within 8 m of each other)
  interface Node { x: number; z: number; n: number; at: Map<number, number> }
  const nodes: Node[] = [], ngrid = new Map<number, Node[]>();
  for (const t of touches) {
    const k = Math.floor(t.x / 16) * 100003 + Math.floor(t.z / 16); let node: Node | undefined;
    for (let dx = -1; dx <= 1 && !node; dx++) for (let dz = -1; dz <= 1 && !node; dz++) node = ngrid.get(k + dx * 100003 + dz)?.find(o => Math.hypot(o.x - t.x, o.z - t.z) < 8);
    if (!node) { node = { x: t.x, z: t.z, n: 0, at: new Map() }; nodes.push(node); (ngrid.get(k) ?? ngrid.set(k, []).get(k)!).push(node); }
    if (!node.at.has(t.a)) node.at.set(t.a, t.sa); if (!node.at.has(t.b)) node.at.set(t.b, t.sb);
  }
  const out = new Map<JWay, [JStop[], JStop[]]>();
  const lanes = (w: JWay) => { let l = out.get(w); if (!l) { l = [[], []]; out.set(w, l); } return l; };
  const sigs = signals ?? new Float32Array(0), used = new Uint8Array(sigs.length / 2), tramUsed = new Uint8Array(tramLights.length / 2);
  for (const node of nodes) {
    // each way there, where along it and its direction; a place where every way runs along the same line is the same
    // road going on (or two pieces of it overlapping), not a junction
    const at = [...node.at].map(([a, s]) => ({ w: ways[a]!, s, d: dirAt(ways[a]!, s) }));
    const top = at.reduce((p, q) => (rank(q.w) > rank(p.w) ? q : p));
    if (at.every(o => along(o.d, top.d))) continue;
    // (and two ways meeting end to end, nothing else there, are a road going on round a bend)
    if (at.length === 2 && at.every(o => o.s < 3 || o.s > o.w.L - 3)) continue;
    // its lights: the map's within 15 m, else by rule where its square carries none of the map's and two main roads cross
    let sig: Sig | null = null;
    for (let k = 0; k < used.length; k++) if (Math.hypot(sigs[k * 2]! - node.x, sigs[k * 2 + 1]! - node.z) < 15) { used[k] = 1; sig ??= lights(node.x, node.z, false); }
    const main = (o: { w: JWay }) => o.w.w >= 11.5 && o.w.w < 20;
    if (byRule(node.x, node.z) && at.filter(main).some(o => at.some(p => main(p) && !along(o.d, p.d)))) sig = lights(node.x, node.z, false);
    // and wherever a tram line runs through it (a tram in the street has its own lights at every junction it crosses)
    if (!sig && tgrid.size && onTram(node.x, node.z)) sig = lights(node.x, node.z, false);
    // and where a tram line's leg has its lights (the street's lights its trams wait at, within 15 m)
    for (let k = 0; k < tramLights.length; k += 2) if (Math.hypot(tramLights[k]! - node.x, tramLights[k + 1]! - node.z) < 15) { tramUsed[k / 2] = 1; sig ??= lights(node.x, node.z, false); }
    // how far back from the place the stop lines are: clear of the widest road across
    for (const o of at) {
      const across = Math.max(6, ...at.filter(p => !along(p.d, o.d)).map(p => p.w.w)) / 2 + 1.5;
      const stage = along(o.d, top.d) ? 0 : 1;
      // (a motorway gives way to nothing: where two meet, one merges into the other)
      const yields = sig || o.w.w >= 20 ? [] : at.filter(p => p.w !== o.w && !along(p.d, o.d) && rank(p.w) > rank(o.w)).map(p => ({ way: p.w, s: p.s }));
      if (!sig && !yields.length) continue;
      const L = o.w.L, l = lanes(o.w);
      // the lanes coming to it (way 0 where the place is ahead along the points, 1 where behind) and those starting at
      // it (a way that ends there: the lane going away from that end)
      for (const way of o.w.ow ? [0] : [0, 1]) {
        const u = way ? L - o.s : o.s;
        if (u - across > 5) l[way]!.push({ u: u - across, sig, stage, yields, entry: false, x: node.x, z: node.z });
        else if (u < across + 5) l[way]!.push({ u: -1, sig, stage, yields, entry: true, x: node.x, z: node.z });
      }
    }
  }
  // the map's lights away from any junction: a pedestrian crossing on the street they stand by; and a tram line's
  // lights away from any the streets make (a crossing over a street the traffic doesn't use, a pedestrian street): the
  // street the tram runs along stopped by them, on its stage
  for (let k = 0; k < used.length + tramUsed.length; k++) {
    const tram = k >= used.length, q = tram ? k - used.length : k;
    if (tram ? tramUsed[q] : used[q]) continue;
    const x = tram ? tramLights[q * 2]! : sigs[q * 2]!, z = tram ? tramLights[q * 2 + 1]! : sigs[q * 2 + 1]!; let best: JWay | null = null, bd = Infinity, bs = 0;
    for (const w of ways) { if (x < w.minX - 15 || x > w.maxX + 15 || z < w.minZ - 15 || z > w.maxZ + 15) continue; const [d, s] = nearest(w, x, z); if (d < Math.max(8, w.w) && d < bd) { bd = d; best = w; bs = s; } }
    if (!best) continue;
    const sig = lights(x, z, !tram), l = lanes(best);
    for (const way of best.ow ? [0] : [0, 1]) { const u = (way ? best.L - bs : bs) - 3; if (u > 5) l[way]!.push({ u, sig, stage: 0, yields: [], entry: false, x, z }); }
  }
  for (const l of out.values()) for (const lane of l) lane.sort((p, q) => p.u - q.u);
  return out;
}

/** A set of lights at (x, z), its cycle by a hash of the place: 64 to 96 s, the main road's stage 55 to 65 % of it; a
 *  pedestrian crossing's 90 to 120 s. */
function lights(x: number, z: number, ped: boolean): Sig {
  const h = hash(Math.round(x), Math.round(z)), period = ped ? 90 + Math.floor(h * 4) * 10 : 64 + Math.floor(h * 5) * 8;
  return { period, offset: hash(Math.round(z), Math.round(x)) * period, split: 0.55 + hash(Math.round(x) + 7, Math.round(z)) * 0.1, ped, x, z };
}
