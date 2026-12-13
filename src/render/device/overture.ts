// What Overture Maps' open archives give a square round a skeleton line, read on the device near the train
// (src/data/sources/overture.json; docs/decisions/ADR-2026-12-06-world-on-device.md): its buildings (footprints,
// heights or floors, roof shapes) in place of OpenFreeMap's merged outlines, and from the base theme its walls, fences,
// hedges and gates, its mapped trees and tree rows, and its car parks, which the open map tiles don't carry. All of it
// by rule from the archives' tags (OpenStreetMap's own, for the barriers), the same for every place. Where Overture
// doesn't answer, the square is the open map's alone (null here).
import type { Bound, Cover, Gate, Hedge, Piece } from '../world/tiles.ts';
import type { BuildStyle } from '../../sim/packs.ts';
import { toXZ } from '../../sim/geo.ts';
import { readTile, type MvtLayer } from '../tier0/mvt.ts';
import { building, clip, clipLine } from '../tier0/osm.ts';
import { BOUND_H } from '../world/bounds.ts';
import { cachedRange, gunzip, RemoteArchive } from './pmtiles.ts';
import { ROOFS } from './square.ts';
import SRC from '../../data/sources/overture.json';

const url = (u: string) => u.replace('{release}', SRC.release);
export const OVERTURE_CREDIT = url(SRC.credit);
const get = cachedRange('overture-', `overture-${SRC.release}`);
const BUILDINGS = new RemoteArchive(url(SRC.buildings.url), get), BASE = new RemoteArchive(url(SRC.base.url), get);
/** What was read (for the checks): tiles, failures, squares made. */
export const overtureCounts = { tiles: 0, failed: 0, squares: 0 };

/** Overture's roof shapes as the pack's letters (src/render/device/square.ts, ROOFS). */
const ROOF: Record<string, string> = { flat: 'f', gabled: 'g', hipped: 'h', pyramidal: 'p', skillion: 's', dome: 'd', round: 'r', gambrel: 'm', mansard: 'n', onion: 'o', saltbox: 'b', half_hipped: 'a' };
/** A barrier's kind from OpenStreetMap's tags (as tools/line/barriers.mjs reads them for the built lines). */
export function barrierKind(t: Record<string, string>): string | null {
  const b = t.barrier, mat = t.material ?? '', ft = t.fence_type ?? '', wall = t.wall ?? '';
  if (b === 'hedge') return 'h';
  if (b === 'hedge_bank') return 'e';
  if (b === 'retaining_wall') return 'r';
  if (b === 'city_wall') return 's';
  if (b === 'wall') {
    if (wall === 'dry_stone' || /dry_?stone/.test(mat)) return 'd';
    if (wall === 'brick' || mat === 'brick') return 'b';
    if (['stone', 'flint', 'pebblestone', 'gabion', 'castle_wall'].includes(wall) || ['stone', 'sandstone', 'limestone', 'granite', 'flint'].includes(mat)) return 's';
    if (['concrete', 'plaster', 'render'].includes(mat) || wall === 'concrete' || wall === 'jersey_barrier') return 'n';
    return 'w';
  }
  if (b === 'fence') {
    if (/wire|barbed|electric|pole|string/.test(ft)) return 'f';
    if (/chain|mesh|metal$|security|netting|grid|welded/.test(ft) || (mat === 'metal' && !/bar|rail/.test(ft))) return 'c';
    if (/railing|bars|metal_bars/.test(ft)) return 'i';
    if (/split_rail|rail|paling|post_and_rail/.test(ft)) return 'l';
    if (/board|panel|wood|privacy|close|palisade|hurdle|slat/.test(ft) || mat === 'wood') return 'p';
    if (/picket|lattice/.test(ft)) return 'j';
    return 'g';
  }
  return null;
}
/** A gate's letter (WorldSquare.gates): g a gate, w a swing gate, k a kissing gate, s a stile. */
const GATE: Record<string, string> = { gate: 'g', lift_gate: 'g', swing_gate: 'w', kissing_gate: 'k', stile: 's' };
/** Fewer mapped hedges, walls and fences than this in a square and its field hedges are by rule as well. */
const MAPPED_BOUNDS = 4;
const TREE_ROW = 7;   // m between a tree row's trees

/** One square's share of Overture: its buildings (null where Overture has none there: the map's stay), its boundaries,
 *  gates, mapped trees (x, z, height, spread) and car parks, and whether its field hedges are still by rule. */
export interface OvertureSquare { pieces: Piece[] | null; bounds: Bound[]; hedges: Hedge[]; gates: Gate[]; trees: Float32Array; parking: Cover[]; ruleHedges: boolean }

const hash = (a: number, b: number, c: number) => { const s = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453; return s - Math.floor(s); };
const tileX = (lon: number, z: number) => (lon + 180) / 360 * 2 ** z;
const tileY = (lat: number, z: number) => { const r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z; };
const lonOf = (x: number, z: number) => x / 2 ** z * 360 - 180;
const latOf = (y: number, z: number) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))) * 180 / Math.PI;
const tagsOf = (t: Record<string, unknown>): Record<string, string> => { try { return JSON.parse(String(t.source_tags ?? '{}')) as Record<string, string>; } catch { return {}; } };

/** Overture for a journey: a square at a time, from the archives' tiles under it (each decoded once while in use). */
export class OvertureSource {
  private decoded = new Map<string, Promise<MvtLayer[] | null>>();
  constructor(private origin: { lat: number; lon: number }, private styleAt: (x: number, z: number) => BuildStyle, private track: (x: number, z: number) => number, private size = 1000) {}

  private tile(a: RemoteArchive, z: number, x: number, y: number, layers: string[]): Promise<MvtLayer[] | null> {
    const key = `${a.url}|${z}/${x}/${y}`; let p = this.decoded.get(key);
    if (!p) {
      p = a.tile(z, x, y).then(async b => { overtureCounts.tiles++; return b ? readTile(b[0] === 0x1f ? await gunzip(b) : b, layers) : []; });
      p.catch(() => { overtureCounts.failed++; this.decoded.delete(key); });
      this.decoded.set(key, p);
      if (this.decoded.size > 24) this.decoded.delete(this.decoded.keys().next().value!);
    }
    return p;
  }
  /** The tiles at zoom z under the square. */
  private under(z: number, X0: number, Z0: number): [number, number][] {
    const o = this.origin, S = this.size, kLon = 111320 * Math.cos(o.lat * Math.PI / 180);
    const lon0 = o.lon + X0 / kLon, lon1 = o.lon + (X0 + S) / kLon, lat0 = o.lat - (Z0 + S) / 111320, lat1 = o.lat - Z0 / 111320, out: [number, number][] = [];
    for (let x = Math.floor(tileX(lon0, z)); x <= Math.floor(tileX(lon1, z)); x++) for (let y = Math.floor(tileY(lat1, z)); y <= Math.floor(tileY(lat0, z)); y++) out.push([x, y]);
    return out;
  }

  /** Ask for a square's base tiles now (they don't hang on the map's answer, as its buildings do): square() then finds
   *  them on their way. */
  prefetch(key: string): void {
    const [i, j] = key.split('_').map(Number) as [number, number], z = SRC.base.z;
    for (const [x, y] of this.under(z, i * this.size, j * this.size)) this.tile(BASE, z, x, y, ['infrastructure', 'land']).catch(() => undefined);
  }
  /** A square's share, or null where Overture can't be read now (the open map's alone); without `base`, its buildings
   *  only (no boundaries, mapped trees or car parks, and its field hedges by rule); without `buildings`, none of its
   *  buildings (the map's stay). */
  async square(key: string, base = true, buildings = true): Promise<OvertureSquare | null> {
    const [i, j] = key.split('_').map(Number) as [number, number], S = this.size, X0 = i * S, Z0 = j * S, o = this.origin;
    const bz = SRC.buildings.z, gz = SRC.base.z, bt = buildings ? this.under(bz, X0, Z0) : [], gt = base ? this.under(gz, X0, Z0) : [];
    let bl: (MvtLayer[] | null)[], gl: (MvtLayer[] | null)[];
    try { [bl, gl] = await Promise.all([Promise.all(bt.map(([x, y]) => this.tile(BUILDINGS, bz, x, y, ['building']))), Promise.all(gt.map(([x, y]) => this.tile(BASE, gz, x, y, ['infrastructure', 'land'])))]); }
    catch { return null; }
    overtureCounts.squares++;
    const inSq = (x: number, z: number) => x >= X0 && x < X0 + S && z >= Z0 && z < Z0 + S, style = this.styleAt(X0 + S / 2, Z0 + S / 2);
    // the buildings: each in the tile its middle is in (not the buffer the next tile repeats) and the square its middle is in
    const pieces: Piece[] = [];
    bl.forEach((layers, n) => {
      const [tx, ty] = bt[n]!;
      for (const layer of layers ?? []) {
        const E = layer.extent, xz = (px: number, py: number) => toXZ(latOf(ty + py / E, bz), lonOf(tx + px / E, bz), o);
        for (const f of layer.features) {
          const t = f.tags; if (f.type !== 3 || t.is_underground === true || t.is_underground === 'true') continue;
          const r = f.geom[0]; if (!r || r.length < 8) continue;
          let cx = 0, cy = 0, m = 0; for (let k = 0; k + 3 < r.length; k += 2) { cx += r[k]!; cy += r[k + 1]!; m++; }
          cx /= m; cy /= m; if (cx < 0 || cy < 0 || cx >= E || cy >= E) continue;
          const c = xz(cx, cy); if (!inSq(c.x, c.z)) continue;
          const pts: number[] = []; for (let k = 0; k + 1 < r.length - 2; k += 2) { const q = xz(r[k]!, r[k + 1]!); pts.push(q.x, q.z); }
          const h = Number(t.height), fl = Number(t.num_floors), lift = Number(t.min_height) || 0;
          const p = building(pts, h > 0 ? h : fl > 0 ? fl * 3 + lift : 0, lift, style, Math.floor(c.x * 7 + c.z * 13)); if (!p) continue;
          const roof = ROOFS[ROOF[String(t.roof_shape ?? '')] ?? '']; if (roof && !p.ring) p.roof = roof;
          pieces.push(p);
        }
      }
    });
    // the base theme: boundaries and gates, trees, car parks
    const bounds: Bound[] = [], hedges: Hedge[] = [], gates: Gate[] = [], trees: number[] = [], parking: Cover[] = [], gatePts: [number, number, string][] = [];
    const seen = new Set<string>();
    gl.forEach((layers, n) => {
      const [tx, ty] = gt[n]!;
      for (const layer of layers ?? []) {
        const E = layer.extent, xz = (px: number, py: number) => toXZ(latOf(ty + py / E, gz), lonOf(tx + px / E, gz), o);
        const line = (l: number[]) => { const pts: number[] = []; for (let k = 0; k + 1 < l.length; k += 2) { const q = xz(l[k]!, l[k + 1]!); pts.push(q.x, q.z); } return pts; };
        for (const f of layer.features) {
          const t = f.tags, cls = String(t.class ?? ''), sub = String(t.subtype ?? ''), id = String(t.id ?? '');
          if (layer.name === 'infrastructure' && sub === 'barrier') {
            if (f.type === 2) {
              const st = tagsOf(t), kind = barrierKind({ ...st, barrier: st.barrier ?? cls }); if (!kind) continue;
              const h = Number(st.height) > 0 && Number(st.height) < 6 ? Number(st.height) : BOUND_H[kind] ?? 1.5;
              for (const l of f.geom) for (const piece of clipLine(line(l), X0, Z0, S)) {
                const k = `${kind}|${piece[0]!.toFixed(1)},${piece[1]!.toFixed(1)}`; if (seen.has(k)) continue; seen.add(k);   // (a line across two tiles comes in both)
                if (kind === 'h') hedges.push({ h, pts: Float32Array.from(piece) }); else bounds.push({ kind, h, pts: Float32Array.from(piece) });
              }
            } else if (f.type === 1 && GATE[cls]) for (const pt of f.geom) { const q = xz(pt[0]!, pt[1]!); if (inSq(q.x, q.z)) gatePts.push([q.x, q.z, GATE[cls]!]); }
          } else if (layer.name === 'infrastructure' && cls === 'parking' && f.type === 3) {
            if (id && seen.has(id)) continue; if (id) seen.add(id);
            for (const r of f.geom) { const pts = clip(line(r).slice(0, -2), X0, Z0, S); if (pts.length >= 6) parking.push({ cls: 'c', w: 0, pts: Float32Array.from(pts) }); }
          } else if (layer.name === 'land' && sub === 'tree') {
            const tree = (x: number, z: number) => {
              if (!inSq(x, z) || this.track(x, z) < 9) return;
              const st = cls === 'tree' ? tagsOf(t) : {}, h = Number(st.height);
              trees.push(x, z, h > 2 && h < 40 ? h : 7 + hash(x, z, 1) * 8, 3 + hash(x, z, 2) * 3);
            };
            if (cls === 'tree' && f.type === 1) for (const pt of f.geom) { const q = xz(pt[0]!, pt[1]!); const k = `t${q.x.toFixed(1)},${q.z.toFixed(1)}`; if (!seen.has(k)) { seen.add(k); tree(q.x, q.z); } }
            else if (cls === 'tree_row' && f.type === 2) for (const l of f.geom) for (const piece of clipLine(line(l), X0, Z0, S)) {
              const k = `r${piece[0]!.toFixed(1)},${piece[1]!.toFixed(1)}`; if (seen.has(k)) continue; seen.add(k);
              for (let q = 2; q < piece.length; q += 2) { const ax = piece[q - 2]!, az = piece[q - 1]!, L = Math.hypot(piece[q]! - ax, piece[q + 1]! - az); for (let s = 0; s < L; s += TREE_ROW) tree(ax + (piece[q]! - ax) * s / L, az + (piece[q + 1]! - az) * s / L); }
            }
          }
        }
      }
    });
    // each gate turned along the boundary it stands in (the nearest within 4 m); one standing in none is left out
    for (const [x, z, kind] of gatePts) {
      let best = 4, yaw = 0;
      for (const b of [...bounds, ...hedges]) for (let q = 2; q < b.pts.length; q += 2) {
        const ax = b.pts[q - 2]!, az = b.pts[q - 1]!, dx = b.pts[q]! - ax, dz = b.pts[q + 1]! - az, L = dx * dx + dz * dz; if (!L) continue;
        const u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L)), d = Math.hypot(x - ax - u * dx, z - az - u * dz);
        if (d < best) { best = d; yaw = Math.atan2(dz, dx); }
      }
      if (best < 4) gates.push({ kind, x, z, yaw });
    }
    return { pieces: pieces.length ? pieces : null, bounds, hedges, gates, trees: Float32Array.from(trees), parking, ruleHedges: !base || bounds.length + hedges.length < MAPPED_BOUNDS };
  }
}
