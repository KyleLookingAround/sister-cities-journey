// OpenStreetMap round skeleton lines at runtime (tier 0, docs/DESIGN.md): OpenFreeMap's vector tiles (OpenMapTiles
// schema, ODbL data, no key, CORS open; docs/DATA.md), zoom 14 (about 1.5 km a tile in Britain), read by
// src/render/tier0/mvt.ts and made into what a kilometre square needs (RealSquare): every building's outline (its height
// from OSM's height or levels, OpenMapTiles' render_height, else the style pack's storeys by its size), the streets by
// class, water, woods, parks, fields, yards and graveyards. src/render/tier0/scenery.ts lays the rule-made fields,
// hedges and trees round them; with no tiles (offline, slow, ?osm=0) the rule-made towns stand instead.
// Fair use (OpenFreeMap's terms): only the tiles under the squares the train nears (src/render/world.ts asks as it
// goes, never ahead of the ride), fetched through the one shared set (src/render/tier0/ofm.ts: four at a time, each
// once for the ride, shared with the ground's water).
import { toXZ } from '../../sim/geo.ts';
import type { LatLon } from '../../sim/types.ts';
import type { BuildStyle } from '../../sim/packs.ts';
import type { Cover, Kind, Piece, Portal, Roof } from '../world/tiles.ts';
import { readTile, type MvtLayer } from './mvt.ts';
import { OFM_Z, ofmTile } from './ofm.ts';
import { describeBuilding, NO_SURVEY } from '../../world/build/describe.ts';
import { buildingPieces } from '../../world/build/square.ts';
import type { Described } from '../../world/build/pieces.ts';
import { coverOrder, OMT_LANDCOVER as LANDCOVER, OMT_LANDUSE as LANDUSE, STREET_OMT as STREET } from '../../world/build/rules.ts';

export const OSM_CREDIT = 'Buildings, streets and land round skeleton lines: OpenFreeMap, © OpenMapTiles, data © OpenStreetMap contributors (ODbL).';
// KEEP: tiles kept decoded (their bytes are kept for the ride by src/render/tier0/ofm.ts); AGAIN_MS: just past ofm.ts's
// AGAIN, so a square's second ask for a tile that failed goes out again
const Z = OFM_Z, KEEP = 24, AGAIN_MS = 10500;
const LAYERS = ['building', 'water', 'waterway', 'landcover', 'landuse', 'park', 'transportation'];
// (the subclass first, where it says what a field holds: src/render/land.ts)
// beaches, sand and shingle as the built lines' coast draws them (n), bare rock as rock
// (landuse=railway left out, as the built squares leave it (tools/osm-to-world.mjs): its strip along a line is the
// lineside's ground, not a paved yard; the track's bed and ballast are the line's own)
const RIVER: Record<string, number> = { river: 14, canal: 9, stream: 3, drain: 2, ditch: 1.5 };

/** What a square has from the map: its buildings and cover, and how to ask whether a point is mapped (a cover area or
 *  near a building), for the rule-made fields not to lie over the map's. */
/** A square from the map: its buildings, cover and streets, its roads on bridges (each piece with its middle in the square,
 *  src/render/world/bridges.ts draws them), whether a point is mapped, and how many buildings. */
export interface RealSquare { pieces: Piece[]; cover: Cover[]; bridges: { w: number; layer: number; pts: Float32Array }[]; mapped(x: number, z: number): boolean; buildings: number;
  /** The mouths of the map's railway tunnels in it (mouths): where to draw a headwall (src/render/world/portals.ts). */
  portals: Portal[] }
/** A tunnel this short (m, both its ends in the tile) has no headwalls: a covered way or a road over the line (as the
 *  line's own, src/render/line/tunnels.ts's BORE_MIN). */
const BORE_MIN = 80;
/** m: an open railway's end this near a tunnel's is where the line goes in; tunnels' mouths this near are one portal
 *  (a double-track line's two bores, or the same mouth from two tiles' buffers). */
const MEETS = 3, TWIN = 9;

/** The mouths among a square's railway lines (x, z pairs, whether each end is in its tile proper rather than cut at
 *  the tile's buffer): a tunnel's end where an open railway's line ends (not a join inside the hill), facing out. */
export function mouths(tunnels: { pts: number[]; ends: [boolean, boolean] }[], open: number[][]): Portal[] {
  const ends: [number, number][] = [];
  for (const l of open) if (l.length >= 4) ends.push([l[0]!, l[1]!], [l[l.length - 2]!, l[l.length - 1]!]);
  const out: Portal[] = [];
  for (const t of tunnels) {
    const p = t.pts, n = p.length / 2; if (n < 2) continue;
    let L = 0; for (let k = 1; k < n; k++) L += Math.hypot(p[k * 2]! - p[k * 2 - 2]!, p[k * 2 + 1]! - p[k * 2 - 1]!);
    // (whole in the tile and short: a road over the tracks the map calls a tunnel, a station's throat under a street)
    if (t.ends[0] && t.ends[1] && L < BORE_MIN) continue;
    const at = [0, n - 1].map((i, e) => {
      if (!t.ends[e]) return null;
      const x = p[i * 2]!, z = p[i * 2 + 1]!; if (!ends.some(([ex, ez]) => Math.hypot(ex - x, ez - z) < MEETS)) return null;
      const j = e === 0 ? 1 : n - 2, dx = x - p[j * 2]!, dz = z - p[j * 2 + 1]!, d = Math.hypot(dx, dz) || 1;
      return { x, z, dx: dx / d, dz: dz / d, lo: 0, hi: 0 };
    });
    for (const m of at) {
      if (!m) continue;
      // (beside another mouth facing the same way: the one headwall, wide enough for both)
      const twin = out.find(o => Math.hypot(o.x - m.x, o.z - m.z) < TWIN && o.dx * m.dx + o.dz * m.dz > 0.8);
      if (!twin) { out.push(m); continue; }
      const u = (m.x - twin.x) * -twin.dz + (m.z - twin.z) * twin.dx;
      twin.lo = Math.max(-6, Math.min(twin.lo, u)); twin.hi = Math.min(6, Math.max(twin.hi, u));
    }
  }
  return out;
}

const tileX = (lon: number) => (lon + 180) / 360 * 2 ** Z;
const tileY = (lat: number) => { const r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** Z; };
const lonOf = (x: number) => x / 2 ** Z * 360 - 180;
const latOf = (y: number) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** Z))) * 180 / Math.PI;
const ringArea = (r: number[]) => { let a = 0; for (let k = 0; k + 3 < r.length; k += 2) a += r[k]! * r[k + 3]! - r[k + 2]! * r[k + 1]!; return a / 2; };

/** The map's tiles for a journey: a square at a time (square), from the tiles under it. */
export class OsmSource {
  private tiles = new Map<string, Promise<MvtLayer[] | null>>();
  /** How many tiles were fetched, and failed (for the checks). */
  readonly counts = { tiles: 0, failed: 0, squares: 0 };
  constructor(private origin: LatLon, private styleAt: (x: number, z: number) => BuildStyle, private square0 = 1000) {}

  /** A tile's layers, decoded once while it's being used (the bytes are kept for the ride by src/render/tier0/ofm.ts). */
  private tile(x: number, y: number): Promise<MvtLayer[] | null> {
    const key = `${x}/${y}`; let p = this.tiles.get(key);
    if (!p) {
      // (a failed tile isn't kept, so the next ask tries again: src/render/tier0/ofm.ts)
      const miss = (): null => { this.counts.failed++; if (this.tiles.get(key) === p) this.tiles.delete(key); return null; };
      p = ofmTile(x, y).then(b => (b ? (this.counts.tiles++, readTile(b, LAYERS)) : miss())).catch(miss);
      this.tiles.set(key, p);
      if (this.tiles.size > KEEP) this.tiles.delete(this.tiles.keys().next().value!);
    }
    return p;
  }

  /** The tiles under a square (its corners' lat and lon: the frame is near enough flat over a kilometre). */
  private under(i: number, j: number): [number, number][] {
    const S = this.square0, X0 = i * S, Z0 = j * S, o = this.origin;
    const kLon = 111320 * Math.cos(o.lat * Math.PI / 180), lon0 = o.lon + X0 / kLon, lon1 = o.lon + (X0 + S) / kLon, lat0 = o.lat - (Z0 + S) / 111320, lat1 = o.lat - Z0 / 111320;
    const want: [number, number][] = [];
    for (let x = Math.floor(tileX(lon0)); x <= Math.floor(tileX(lon1)); x++) for (let y = Math.floor(tileY(lat1)); y <= Math.floor(tileY(lat0)); y++) want.push([x, y]);
    return want;
  }

  /** Ask for a square's tiles ahead of making it (while the heights under it are still coming), so they're in by then. */
  prefetch(key: string): void {
    const [i, j] = key.split('_').map(Number) as [number, number];
    for (const [x, y] of this.under(i, j)) void this.tile(x, y);
  }

  /** A square's buildings and cover from the map, or null if its tiles can't be had in time. */
  async square(key: string): Promise<RealSquare | null> {
    const [i, j] = key.split('_').map(Number) as [number, number], S = this.square0, X0 = i * S, Z0 = j * S, o = this.origin;
    const want = this.under(i, j);
    // each tile waits its turn (AT_ONCE at a time), then has WAIT ms; a square with any tile missing is rule-made
    // (a tile that failed is asked once more after the shared wait, src/render/tier0/ofm.ts's AGAIN, before the square
    // is made by rule without it)
    let got = await Promise.all(want.map(([x, y]) => this.tile(x, y)));
    if (got.some(t => !t)) { await new Promise(r => setTimeout(r, AGAIN_MS)); got = await Promise.all(want.map(([x, y]) => this.tile(x, y))); }   // cosmetic: when to ask again
    if (got.some(t => !t)) return null;
    this.counts.squares++;
    const pieces: Piece[] = [], described: Described[] = [], cover: (Cover & { a: number })[] = [], centres: number[] = [], bridges: RealSquare['bridges'] = [];
    const tunnels: { pts: number[]; ends: [boolean, boolean] }[] = [], openRail: number[][] = [];
    const inSq = (x: number, z: number) => x >= X0 && x < X0 + S && z >= Z0 && z < Z0 + S;
    const style = this.styleAt(X0 + S / 2, Z0 + S / 2);
    got.forEach((layers, n) => {
      const [tx, ty] = want[n]!;
      for (const layer of layers!) {
        const E = layer.extent, xz = (px: number, py: number) => toXZ(latOf(ty + py / E), lonOf(tx + px / E), o);
        const ring = (r: number[]): number[] => { const out: number[] = []; for (let k = 0; k + 1 < r.length - 2; k += 2) { const q = xz(r[k]!, r[k + 1]!); out.push(q.x, q.z); } return out; };
        for (const f of layer.features) {
          if (layer.name === 'building') {
            if (f.type !== 3 || f.tags.hide_3d) continue;
            for (const r of f.geom) {
              if (ringArea(r) <= 0) continue;   // a courtyard (a hole)
              // the tile's own buildings: its centre in the tile proper (not the buffer the next tile repeats)
              let cx = 0, cy = 0, m = 0; for (let k = 0; k + 3 < r.length; k += 2) { cx += r[k]!; cy += r[k + 1]!; m++; }
              cx /= m; cy /= m; if (cx < 0 || cy < 0 || cx >= E || cy >= E) continue;
              const pts = ring(r), c = xz(cx, cy); if (pts.length < 6 || !inSq(c.x, c.z)) continue;
              const d = describeOnPage(pts, Number(f.tags.render_height ?? 0), Number(f.tags.render_min_height ?? 0), style, Math.floor(c.x * 7 + c.z * 13));
              if (d) described.push(d);
            }
          } else if (f.type === 3) {
            const t = f.tags, cls = String(t.class ?? ''), sub = String(t.subclass ?? '');
            const c = layer.name === 'water' ? (t.brunnel === 'tunnel' ? null : 'a') : layer.name === 'landcover' ? LANDCOVER[sub] ?? LANDCOVER[cls] ?? null
              : layer.name === 'landuse' ? LANDUSE[cls] ?? null : layer.name === 'park' ? 'p' : null;
            if (!c) continue;
            for (const r of f.geom) {
              if (ringArea(r) <= 0) continue;
              // (clipped 20 m past the square, as the hosted squares are: an outline cut at the square's own edge was painted
              // there as a shore or a field's edge, a grid of faint lines over the Venetian lagoon)
              const pts = clip(ring(r), X0 - EDGE, Z0 - EDGE, S + 2 * EDGE); if (pts.length < 6) continue;
              const a = Math.abs(ringArea(pts)); if (a > 40) cover.push({ cls: c, w: 0, pts: Float32Array.from(pts), a });
            }
          } else if (f.type === 2 && (layer.name === 'transportation' || layer.name === 'waterway')) {
            const t = f.tags, cls = String(t.class ?? '');
            // a railway (not drawn: the line draws its own), for its tunnels' mouths (mouths), each end marked whether
            // it's in the tile proper or where the tile's buffer cut it
            if (layer.name === 'transportation' && cls === 'rail') {
              const inTile = (px: number, py: number) => px > 0 && py > 0 && px < E && py < E;
              for (const l of f.geom) {
                const pts: number[] = []; for (let k = 0; k + 1 < l.length; k += 2) { const q = xz(l[k]!, l[k + 1]!); pts.push(q.x, q.z); }
                if (t.brunnel === 'tunnel') tunnels.push({ pts, ends: [inTile(l[0]!, l[1]!), inTile(l[l.length - 2]!, l[l.length - 1]!)] });
                else openRail.push(pts);
              }
              continue;
            }
            if (t.brunnel === 'tunnel') continue;
            const w = layer.name === 'transportation' ? STREET[cls] : RIVER[cls]; if (!w) continue;
            if (t.brunnel === 'bridge') {
              // a road on a bridge: drawn as a deck by rule (the square its middle is in), not painted on the ground
              if (layer.name !== 'transportation') continue;
              for (const l of f.geom) {
                const pts: number[] = []; for (let k = 0; k + 1 < l.length; k += 2) { const q = xz(l[k]!, l[k + 1]!); pts.push(q.x, q.z); }
                const n = pts.length / 2; if (n < 2) continue;
                const mx = (pts[0]! + pts[pts.length - 2]!) / 2, mz = (pts[1]! + pts[pts.length - 1]!) / 2;
                if (!inSq(mx, mz) || Math.hypot(pts[pts.length - 2]! - pts[0]!, pts[pts.length - 1]! - pts[1]!) < 6) continue;
                if (!bridges.some(b => Math.hypot(b.pts[0]! - pts[0]!, b.pts[1]! - pts[1]!) < 1.5)) bridges.push({ w, layer: Number(t.layer ?? 1) || 1, pts: Float32Array.from(pts) });
              }
              continue;
            }
            for (const l of f.geom) {
              const pts: number[] = []; for (let k = 0; k + 1 < l.length; k += 2) { const q = xz(l[k]!, l[k + 1]!); pts.push(q.x, q.z); }
              // a one-way street (OpenMapTiles' oneway: 1 with its points, -1 against them): its points turned to run the
              // way the traffic does, and marked (ow), for the road traffic (src/render/roads.ts)
              const ow = layer.name === 'transportation' && (Number(t.oneway) === 1 || Number(t.oneway) === -1);
              if (ow && Number(t.oneway) === -1) for (let a = 0, b = pts.length - 2; a < b; a += 2, b -= 2) { const x = pts[a]!, z = pts[a + 1]!; pts[a] = pts[b]!; pts[a + 1] = pts[b + 1]!; pts[b] = x; pts[b + 1] = z; }
              for (const piece of clipLine(pts, X0, Z0, S)) {
                if (layer.name === 'transportation') {
                  cover.push({ cls: 'r', w, pts: Float32Array.from(piece), a: 0, ...(ow ? { ow: 1 as const } : {}) });
                  // a car park's aisle (OpenMapTiles has no car park areas): again as its own line, P, which road traffic
                  // lines with bays both sides (src/render/traffic.ts); the r line above is what's painted
                  if (cls === 'service' && t.service === 'parking_aisle') cover.push({ cls: 'P', w, pts: Float32Array.from(piece), a: 0 });
                }
                else {
                  // a river or stream as one strip of water along its line (its bank painted round it once, not round
                  // each stretch: stretch by stretch read as a row of ponds)
                  const ring = strip(piece, w); let L = 0; for (let k = 2; k < piece.length; k += 2) L += Math.hypot(piece[k]! - piece[k - 2]!, piece[k + 1]! - piece[k - 1]!);
                  if (ring) cover.push({ cls: 'a', w: 0, pts: ring, a: L * w });
                }
              }
            }
          }
        }
      }
    });
    // the passes over the square's buildings, as the hosted squares' (src/world/build/square.ts: wings, one standing on
    // another, the rows' kinds and their fronts towards the streets; the map's tiles have no nodes, so no row is joined)
    const streets = cover.filter(c => c.cls === 'r').map(c => { const pts: [number, number][] = []; for (let k = 0; k + 1 < c.pts.length; k += 2) pts.push([c.pts[k]!, c.pts[k + 1]!]); return { w: c.w, pts }; });
    for (const d of buildingPieces(described, [], streets, style).pieces) { const p = pieceOf(d); pieces.push(p); centres.push(p.x, p.z); }
    // big areas first, so a park's pond draws over the park, water over the wetland across it; streets last
    cover.sort(coverOrder);
    const areas = cover.filter(c => c.cls !== 'r' && c.cls !== 'f');
    // the buildings' centres on a 50 m grid, to ask what's near
    const grid = new Map<number, number[]>();
    for (let k = 0; k < centres.length; k += 2) { const g = Math.floor(centres[k]! / 50) * 100003 + Math.floor(centres[k + 1]! / 50); const l = grid.get(g); if (l) l.push(k); else grid.set(g, [k]); }
    const mapped = (x: number, z: number): boolean => {
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const k of grid.get((Math.floor(x / 50) + a) * 100003 + Math.floor(z / 50) + b) ?? []) if (Math.hypot(centres[k]! - x, centres[k + 1]! - z) < 70) return true;
      return areas.some(c => inRing(x, z, c.pts));
    };
    const portals = mouths(tunnels, openRail).filter(m => inSq(m.x, m.z));
    return { pieces, cover: cover.map(({ a: _a, ...c }) => c), bridges, mapped, buildings: pieces.length, portals };
  }
}

/** A building from its outline (x, z pairs) on the page (tier 0's map squares, Overture's, the device's squares):
 *  described by the one rule the hosted squares are built by (src/world/build/describe.ts, with no survey), from its tags
 *  where it has them (Overture's class as OpenStreetMap's building type) and else its size and shape, its walls from
 *  the map's height (h, and its base `lift`) else the style pack's storeys; a rectangle where it fills four fifths of one,
 *  its outline otherwise, as the squares' lines are written. */
export function building(pts: number[], h: number, lift: number, style: BuildStyle, seed: number, tags: Record<string, string | undefined> = {}): Piece | null {
  const d = describeOnPage(pts, h, lift, style, seed, tags); return d ? pieceOf(d) : null;
}
/** A building from its outline described by the shared rule (building's first half; the passes go between). */
export function describeOnPage(pts: number[], h: number, lift: number, style: BuildStyle, seed: number, tags: Record<string, string | undefined> = {}): Described | null {
  const ring: [number, number][] = []; for (let k = 0; k + 1 < pts.length; k += 2) ring.push([pts[k]!, pts[k + 1]!]);
  if (Math.abs(ringArea([...pts, pts[0]!, pts[1]!])) < 12) return null;
  // (a height the map gives: OpenMapTiles' 5 m on the ground is its default, not a height; a base above the ground a part's)
  const given = h > 0 && !(h === 5 && lift === 0);
  const t = { ...tags, building: tags.building ?? 'yes', ...(given && !tags.height ? { height: String(h) } : {}), ...(lift > 0 ? { min_height: String(lift) } : {}) };
  // the one rule the hosted squares are built by (src/world/build/describe.ts), with no survey
  return describeBuilding({ id: seed, ring, nodes: [], tags: t, ...(lift > 0 ? { part: true } : {}) }, style, NO_SURVEY);
}
/** A described building as the page draws it: a rectangle where it fills four fifths of one (as the squares' R lines
 *  are written, src/world/build/format.ts), else its outline, flat-roofed; its front towards the street from the passes'
 *  flags (16 the rectangle's +d side, 32 its -d side, as decodeWorld reads them). */
export function pieceOf(d: Described): Piece {
  const base = { h: d.h, wall: d.wall, top: d.top, flags: d.flags, kind: d.kind as Kind, lift: d.lift, rise: d.rise, front: (d.flags & 16 ? 1 : d.flags & 32 ? -1 : 0) as Piece['front'] };
  if (d.fill >= 0.8) return { x: d.rect.x, z: d.rect.z, w: d.rect.w, d: d.rect.d, yaw: d.rect.yaw, roof: d.roof as Roof, ...base, ring: null };
  const pts = d.ring.flat();
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (let k = 0; k < pts.length; k += 2) { x0 = Math.min(x0, pts[k]!); x1 = Math.max(x1, pts[k]!); z0 = Math.min(z0, pts[k + 1]!); z1 = Math.max(z1, pts[k + 1]!); }
  return { x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0, yaw: 0, roof: 'f', ...base, rise: 0, front: 0, ring: Float32Array.from(pts) };
}

/** A ring of x, z pairs clipped to a square (Sutherland-Hodgman). */
/** m past a square's edge its map areas are clipped to (the square's own painting stops at its edge). */
const EDGE = 20;
export function clip(pts: number[], X0: number, Z0: number, S: number): number[] {
  for (const [axis, val, keep] of [[0, X0, 1], [0, X0 + S, -1], [1, Z0, 1], [1, Z0 + S, -1]] as const) {
    const out: number[] = [];
    for (let k = 0; k < pts.length; k += 2) {
      const a = [pts[k]!, pts[k + 1]!], b = [pts[(k + 2) % pts.length]!, pts[(k + 3) % pts.length]!], ina = (a[axis]! - val) * keep >= 0, inb = (b[axis]! - val) * keep >= 0;
      if (ina) out.push(a[0]!, a[1]!);
      if (ina !== inb) { const t = (val - a[axis]!) / (b[axis]! - a[axis]!); out.push(a[0]! + (b[0]! - a[0]!) * t, a[1]! + (b[1]! - a[1]!) * t); }
    }
    pts = out; if (pts.length < 6) return [];
  }
  return pts;
}
/** A line of x, z pairs clipped to a square: the pieces inside it. */
/** A line of x, z pairs as a strip w m wide: its two sides, offset at each point along the mean of the stretches'
 *  normals (mitred, the mitre kept to twice the half width at a sharp bend), as one ring; null under two points. */
function strip(pts: number[], w: number): Float32Array | null {
  const n = pts.length / 2; if (n < 2) return null;
  const left: number[] = [], right: number[] = [];
  for (let i = 0; i < n; i++) {
    let nx = 0, nz = 0;
    for (const [a, b] of [[i - 1, i], [i, i + 1]] as const) {
      if (a < 0 || b >= n) continue;
      const dx = pts[b * 2]! - pts[a * 2]!, dz = pts[b * 2 + 1]! - pts[a * 2 + 1]!, L = Math.hypot(dx, dz) || 1;
      nx += -dz / L; nz += dx / L;
    }
    const L = Math.hypot(nx, nz) || 1; nx /= L; nz /= L;
    // the mitre: the half width over the cosine of half the bend (at most twice it)
    let m = w / 2;
    if (i > 0 && i < n - 1) { const dx = pts[(i + 1) * 2]! - pts[i * 2]!, dz = pts[(i + 1) * 2 + 1]! - pts[i * 2 + 1]!, Ls = Math.hypot(dx, dz) || 1; m = Math.min(w, w / 2 / Math.max(0.5, Math.abs(nx * -dz / Ls + nz * dx / Ls))); }
    const x = pts[i * 2]!, z = pts[i * 2 + 1]!;
    left.push(x + nx * m, z + nz * m); right.push(x - nx * m, z - nz * m);
  }
  const ring = [...left]; for (let i = n - 1; i >= 0; i--) ring.push(right[i * 2]!, right[i * 2 + 1]!);
  return Float32Array.from(ring);
}
export function clipLine(pts: number[], X0: number, Z0: number, S: number): number[][] {
  const out: number[][] = []; let cur: number[] = [];
  for (let k = 0; k + 3 < pts.length; k += 2) {
    const ax = pts[k]!, az = pts[k + 1]!, dx = pts[k + 2]! - ax, dz = pts[k + 3]! - az; let t0 = 0, t1 = 1, ok = true;
    for (const [p, q] of [[-dx, ax - X0], [dx, X0 + S - ax], [-dz, az - Z0], [dz, Z0 + S - az]] as const) {
      if (p === 0) { if (q < 0) ok = false; continue; }
      const r = q / p; if (p < 0) { if (r > t1) ok = false; else if (r > t0) t0 = r; } else { if (r < t0) ok = false; else if (r < t1) t1 = r; }
    }
    if (!ok || t1 <= t0) { if (cur.length >= 4) out.push(cur); cur = []; continue; }
    const sx = ax + dx * t0, sz = az + dz * t0, ex = ax + dx * t1, ez = az + dz * t1;
    if (!cur.length || t0 > 0) { if (cur.length >= 4) out.push(cur); cur = [sx, sz]; }
    cur.push(ex, ez);
    if (t1 < 1) { out.push(cur); cur = []; }
  }
  if (cur.length >= 4) out.push(cur);
  return out;
}
/** Whether (x, z) is inside a ring of x, z pairs. */
function inRing(x: number, z: number, r: Float32Array): boolean {
  let inside = false;
  for (let a = 0, b = r.length - 2; a < r.length; b = a, a += 2) { const ax = r[b]!, az = r[b + 1]!, bx = r[a]!, bz = r[a + 1]!; if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) inside = !inside; }
  return inside;
}
