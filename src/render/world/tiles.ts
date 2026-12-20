// A world square's text, read back (written by src/world/build/format.ts; tools/osm-to-world.mjs's header
// comment describes every line). Plain data: nothing here draws.

/** The squares' size (the tool's). */
export const SQUARE = 1000;

const ALPHA: number[] = []; for (let k = 35; k <= 125; k++) if (k !== 92) ALPHA.push(k);
const INDEX = new Int16Array(128).fill(-1); ALPHA.forEach((c, i) => { INDEX[c] = i; });
const num = (s: string, p: number, digits: number) => { let v = 0; for (let k = 0; k < digits; k++) v = v * 90 + INDEX[s.charCodeAt(p + k)]!; return v; };

/** What a building is, for how it's drawn: t a terrace, s a pair of semis, h a detached house, a flats, m a mill or
 * warehouse of several storeys, i a shed, r a shop, c offices, o a tower, w a church, x a station, p a public building,
 * g a garage, v a roof on posts (building=roof or canopy: a slab `lift` up, columns under it), y anything else (kindOf in
 * the tool). */
export type Kind = 't' | 's' | 'h' | 'a' | 'm' | 'i' | 'r' | 'c' | 'o' | 'w' | 'x' | 'p' | 'g' | 'v' | 'y';
/** A roof: f flat, p pitched (gabled), h hipped, y a point (a pyramid, a spire). */
export type Roof = 'f' | 'p' | 'h' | 'y';

/** A building as surveyed (metres, real): a rectangle (w along yaw, d across) or an outline; walls h high, from `lift`
 * above the ground (a part that starts higher up); its roof `rise` high where the data gives it (else 0, the drawing's
 * own rule, riseOf); `front` the side its door's on: 1 towards +across ((-sin yaw, cos yaw)), -1 the other, 0 unknown. */
export interface Piece {
  x: number; z: number; w: number; d: number; yaw: number; h: number; roof: Roof; wall: string; top: string; flags: number;
  kind: Kind; lift: number; rise: number; front: -1 | 0 | 1; ring: Float32Array | null;
}
/** Ground cover: an area's class and outline, or a street's width and line (x, z pairs, real). */
/** A cover area or street line; `ow` on a one-way street (an M line), its points running with the traffic. */
export interface Cover { cls: string; w: number; pts: Float32Array; ow?: 1 }
/** A hedge along a field's edge: its height and line (x, z pairs, real). */
export interface Hedge { h: number; pts: Float32Array }
/** A mapped boundary (OSM's fences and walls, tools/line/bounds.mjs) or one by rule (src/render/world/bounds.ts): its
 *  kind (BoundKind), height and line. */
export interface Bound { kind: string; h: number; pts: Float32Array }
/** A road on a bridge (tools/line/junctions.mjs's Q lines): its width, OSM's layer, and its whole line (x, z pairs, real;
 *  it may reach beyond the square: the square its middle is in carries it). */
export interface Bridged { w: number; layer: number; pts: Float32Array }
/** Another bridge (J lines): r a railway's (not the line ridden), w an aqueduct; its width, layer and whole line. */
export interface OtherBridge { kind: string; w: number; layer: number; pts: Float32Array }
/** A waterway mapped as a line (W lines): r river, c canal, s stream, d drain or ditch; its width and line. */
export interface Waterway { kind: string; w: number; pts: Float32Array }
export interface Gate { kind: string; x: number; z: number; yaw: number }
/** A railway tunnel's mouth: where its line goes into the ground, the way out of it (a unit vector), and the bores'
 *  offsets across it (lo..hi, m to the right of the way out: two bores side by side are one headwall). */
export interface Portal { x: number; z: number; dx: number; dz: number; lo: number; hi: number }
export interface WorldSquare {
  head: Record<string, unknown>; pieces: Piece[];
  trees: Float32Array;      // x, z, height, spread each
  chimneys: Float32Array;   // x, z, height, foot's half width each
  cover: Cover[]; hedges: Hedge[];
  /** The mapped fences and walls (B lines), where the square has them. */
  bounds?: Bound[];
  /** The roads on bridges and the waterways mapped as lines (format v3), where the square has them. */
  bridges?: Bridged[]; waterways?: Waterway[]; others?: OtherBridge[];
  /** The gates and stiles on its boundaries (G lines, tools/line/bounds.mjs): g a gate, w a swing gate, k a kissing gate,
   *  s a stile, x a path crossing one with nothing mapped; where each stands and its boundary's direction (radians). */
  gates?: Gate[];
  /** The coast's lines (tools/line/coast.mjs): w a sea wall or dyke, b a breakwater or groyne, c a cliff. */
  coast?: Waterway[];
  /** Level crossings by rule (a skeleton line's map streets where they cross the track at its level, src/render/tier0/
   *  scenery.ts): the point on the track, the road's direction and width. */
  crossings?: { x: number; z: number; rx: number; rz: number; w: number }[];
  /** The traffic lights on its streets (an S line: OSM's highway=traffic_signals and crossing=traffic_signals nodes on
   *  them, tools/line/streets.mjs): x, z each. */
  signals?: Float32Array;
  /** The mouths of the map's railway tunnels (tier 0's squares, src/render/tier0/osm.ts): headwalls by rule
   *  (src/render/world/portals.ts). */
  portals?: Portal[];
}

/** A square's header, buildings, trees, chimneys, cover and hedges from its text. */
export function decodeWorld(key: string, text: string): WorldSquare {
  const [i, j] = key.split('_').map(Number) as [number, number], X = i * SQUARE - 500, Z = j * SQUARE - 500;
  const lines = text.split('\n'), head = JSON.parse(lines[0]!) as Record<string, unknown>, pieces: Piece[] = [];
  let trees = new Float32Array(0), chimneys = new Float32Array(0), signals: Float32Array | null = null; const cover: Cover[] = [], hedges: Hedge[] = [], bounds: Bound[] = [], bridges: Bridged[] = [], waterways: Waterway[] = [], others: OtherBridge[] = [], coast: Waterway[] = [], gates: Gate[] = [];
  // an area's or street's points from p: the first in full, then steps of whole metres ('~' and in full for a long one)
  const points = (l: string, p: number, n: number): Float32Array => {
    const out = new Float32Array(n * 2); let qx = 0, qz = 0;
    for (let q = 0; q < n; q++) {
      if (q === 0 || l[p] === '~') { if (q) p++; const x = num(l, p, 2) / 4, z = num(l, p + 2, 2) / 4; qx = Math.round(x); qz = Math.round(z); out[q * 2] = X + x; out[q * 2 + 1] = Z + z; p += 4; }
      else { qx += INDEX[l.charCodeAt(p)]! - 44; qz += INDEX[l.charCodeAt(p + 1)]! - 44; out[q * 2] = X + qx; out[q * 2 + 1] = Z + qz; p += 2; }
    }
    return out;
  };
  const front = (flags: number): Piece['front'] => flags & 16 ? 1 : flags & 32 ? -1 : 0;
  const rect = (l: string, o: number, lift: number, rise: number): Piece => {
    const flags = INDEX[l.charCodeAt(o + 15)]!;
    return { x: X + num(l, o, 2) / 4, z: Z + num(l, o + 2, 2) / 4, w: num(l, o + 4, 2) / 10, d: num(l, o + 6, 2) / 10, yaw: num(l, o + 8, 2) / 8100 * Math.PI, h: num(l, o + 10, 2) / 10,
      roof: l[o + 12] as Roof, wall: l[o + 13]!, top: l[o + 14]!, flags, kind: l[o + 16] as Kind, lift, rise, front: front(flags), ring: null };
  };
  for (let k = 1; k < lines.length; k++) {
    const l = lines[k]!; if (!l) continue;
    if (l[0] === 'R') for (let o = 1; o + 17 <= l.length; o += 17) pieces.push(rect(l, o, 0, 0));
    else if (l[0] === 'U') for (let o = 1; o + 21 <= l.length; o += 21) pieces.push(rect(l, o, num(l, o + 17, 2) / 10, num(l, o + 19, 2) / 10));
    else if (l[0] === 'P') {
      const n = INDEX[l.charCodeAt(10)]!, ring = new Float32Array(n * 2);
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (let q = 0; q < n; q++) {
        const x = X + num(l, 11 + q * 4, 2) / 4, z = Z + num(l, 13 + q * 4, 2) / 4; ring[q * 2] = x; ring[q * 2 + 1] = z;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
      }
      pieces.push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0, yaw: 0, h: num(l, 1, 2) / 10, lift: num(l, 3, 2) / 10, rise: 0, roof: 'f', wall: l[6]!, top: l[7]!,
        flags: INDEX[l.charCodeAt(8)]!, kind: l[9] as Kind, front: 0, ring });
    } else if (l[0] === 'A') cover.push({ cls: l[1]!, w: 0, pts: points(l, 4, num(l, 2, 2)) });
    else if (l[0] === 'L') cover.push({ cls: 'r', w: num(l, 1, 1) / 2, pts: points(l, 4, num(l, 2, 2)) });
    else if (l[0] === 'M') cover.push({ cls: 'r', w: num(l, 1, 1) / 2, pts: points(l, 4, num(l, 2, 2)), ow: 1 });
    else if (l[0] === 'S') { const n = (l.length - 1) / 4; signals = new Float32Array(n * 2); for (let q = 0; q < n; q++) { signals[q * 2] = X + num(l, 1 + q * 4, 2) / 4; signals[q * 2 + 1] = Z + num(l, 3 + q * 4, 2) / 4; } }
    else if (l[0] === 'H') hedges.push({ h: num(l, 1, 1) / 10, pts: points(l, 4, num(l, 2, 2)) });
    else if (l[0] === 'Q') bridges.push({ w: num(l, 1, 1) / 2, layer: num(l, 2, 1) - 10, pts: points(l, 5, num(l, 3, 2)) });
    else if (l[0] === 'J') others.push({ kind: l[1]!, w: num(l, 2, 1) / 2, layer: num(l, 3, 1) - 10, pts: points(l, 6, num(l, 4, 2)) });
    else if (l[0] === 'W') waterways.push({ kind: l[1]!, w: num(l, 2, 1) / 2, pts: points(l, 5, num(l, 3, 2)) });
    else if (l[0] === 'K') coast.push({ kind: l[1]!, w: num(l, 2, 1) / 2, pts: points(l, 5, num(l, 3, 2)) });
    else if (l[0] === 'G') { const p = points(l, 3, 1); gates.push({ kind: l[1]!, yaw: num(l, 2, 1) / 90 * Math.PI, x: p[0]!, z: p[1]! }); }
    else if (l[0] === 'B') bounds.push({ kind: l[1]!, h: num(l, 2, 1) / 10, pts: points(l, 5, num(l, 3, 2)) });
    else if (l[0] === 'C') {
      const n = (l.length - 1) / 7; chimneys = new Float32Array(n * 4);
      for (let q = 0; q < n; q++) { const p = 1 + q * 7; chimneys[q * 4] = X + num(l, p, 2) / 4; chimneys[q * 4 + 1] = Z + num(l, p + 2, 2) / 4; chimneys[q * 4 + 2] = num(l, p + 4, 2) / 10; chimneys[q * 4 + 3] = num(l, p + 6, 1) / 10; }
    } else if (l[0] === 'T') {
      const n = (l.length - 1) / 5; trees = new Float32Array(n * 4);
      for (let q = 0; q < n; q++) { const p = 1 + q * 5, xz = num(l, p, 3); trees[q * 4] = X + 480 + Math.floor(xz / 832) * 1.25; trees[q * 4 + 1] = Z + 480 + (xz % 832) * 1.25; trees[q * 4 + 2] = num(l, p + 3, 1) / 2; trees[q * 4 + 3] = num(l, p + 4, 1) / 5; }
    }
  }
  return { head, pieces, trees, chimneys, cover, hedges, bounds, bridges, waterways, others, coast, ...(gates.length ? { gates } : {}), ...(signals ? { signals } : {}) };
}

/** A roof's rise over its walls: as the data gives it, else by kind (a church's steep, a 1930s hip a little steeper than
 * a Victorian slate roof, a spire's cap from its width). */
export function riseOf(p: Piece): number {
  if (p.roof === 'f') return 0;
  if (p.rise > 0) return p.rise;
  if (p.roof === 'y') return Math.min(p.w, p.d) * 0.6;
  if (p.kind === 'w') return Math.min(9, p.d * 0.55);
  if (p.kind === 's') return Math.min(5.5, p.d * 0.42);
  return Math.min(5, p.d * 0.35);
}

/** The corners of a piece's footprint (or its outline): for a rectangle, (-w/2, -d/2), (w/2, -d/2), (w/2, d/2), (-w/2,
 * d/2) along and across. */
/** m: the most a building's walls are set in (corners): far enough apart for the depth buffer near, not to be seen. */
const WALL_IN = 0.03;
export function corners(p: Piece): number[] {
  // each building's walls a few millimetres in, by where it stands (WALL_IN): two buildings mapped with a wall in the
  // same place (a part over its building, a block against its neighbour) fought over every pixel of it, the winner by
  // the camera's last millimetre, so Piccadilly's concourse glass showed a blue wall one run and a maroon one the next
  // (19 December); now one is always in front
  const e = WALL_IN * (0.2 + 0.8 * (((Math.imul(Math.round(p.x * 10), 73856093) ^ Math.imul(Math.round(p.z * 10), 19349663)) >>> 0) % 1000) / 1000);
  if (p.ring) {
    const r = p.ring, n = r.length / 2; let cx = 0, cz = 0; for (let k = 0; k < n; k++) { cx += r[k * 2]!; cz += r[k * 2 + 1]!; } cx /= n; cz /= n;
    return Array.from(r, (v, k) => { const c = k % 2 ? cz : cx, o = k % 2 ? r[k - 1]! - cx : r[k + 1]! - cz, d = v - c, L = Math.hypot(d, o) || 1; return v - d / L * e; });
  }
  const ux = Math.cos(p.yaw), uz = Math.sin(p.yaw), a = Math.max(0.1, p.w / 2 - e), b = Math.max(0.1, p.d / 2 - e);
  return [p.x - ux * a + uz * b, p.z - uz * a - ux * b, p.x + ux * a + uz * b, p.z + uz * a - ux * b, p.x + ux * a - uz * b, p.z + uz * a + ux * b, p.x - ux * a - uz * b, p.z - uz * a + ux * b];
}
