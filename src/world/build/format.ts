// A world square's text, written: one writer for every line the hosted squares carry, beside the reader
// (decodeWorld in src/render/world/tiles.ts, which describes the lines). The tools that build and rework the squares
// (tools/osm-to-world.mjs and its passes in tools/line/, through tsx) all write through it. Pure: no fs, no DOM.
//
// Numbers are base-90 digits (the printable characters from '#' to '}' but '\'). A line's points: the first every
// 0.25 m from the square's corner less 500 m, then each the step from the last in whole metres, one character each way
// while it's within 44 m ('~' and the point in full otherwise). A line carries at most 8,099 points.
import { simplifyRing, type P2 } from './geometry.ts';

/** The squares' size (m). */
export const SQ = 1000;
const MAX = 8099;
const ALPHA: string[] = []; for (let k = 35; k <= 125; k++) if (k !== 92) ALPHA.push(String.fromCharCode(k));
/** A whole number in `digits` base-90 characters, clamped to what they hold. */
export const num = (v: number, digits: number): string => {
  let n = Math.max(0, Math.min(90 ** digits - 1, Math.round(v))), s = '';
  for (let k = 0; k < digits; k++) { s = ALPHA[n % 90]! + s; n = Math.floor(n / 90); }
  return s;
};
/** One base-90 character for 0 to 89 (a piece's flags, a ring's length). */
export const digit = (n: number): string => ALPHA[n]!;

/** A line's points, in square (si, sj)'s frame. */
export function pointsCode(list: readonly P2[], si: number, sj: number): string {
  const TX = si * SQ - 500, TZ = sj * SQ - 500; let out = '', px = 0, pz = 0;
  list.forEach(([x, z], k) => {
    let qx = Math.round(x - TX), qz = Math.round(z - TZ);
    if (k && Math.abs(qx - px) <= 44 && Math.abs(qz - pz) <= 44) out += ALPHA[qx - px + 44]! + ALPHA[qz - pz + 44]!;
    else {
      // in full, and the steps after it from where it's read back (to the quarter metre)
      const fx = Math.round((x - TX) * 4), fz = Math.round((z - TZ) * 4); out += (k ? '~' : '') + num(fx, 2) + num(fz, 2);
      qx = Math.round(fx / 4); qz = Math.round(fz / 4);
    }
    px = qx; pz = qz;
  });
  return out;
}
/** A count and the points, at most 8,099. */
const line = (pts: readonly P2[], si: number, sj: number) => num(Math.min(pts.length, MAX), 2) + pointsCode(pts.slice(0, MAX), si, sj);
/** A point every 0.25 m from the square's corner less 500 m. */
const at = (x: number, z: number, si: number, sj: number) => num((x - si * SQ + 500) * 4, 2) + num((z - sj * SQ + 500) * 4, 2);

/** A building piece as the tools describe it: its rectangle (or its ring where it isn't nearly one, `fill` under 0.8),
 *  walls `h` high from `lift`, its roof's shape, rise and colours, flags and kind (src/render/world/tiles.ts, Piece). */
export interface PieceOut {
  rect: { x: number; z: number; w: number; d: number; yaw: number }; ring: P2[]; fill: number;
  h: number; lift: number; rise: number; roof: string; wall: string; top: string; flags: number; kind: string;
}
/** A square's buildings: the R line (plain rectangles), the U line (raised or with a roof's rise) and a P line for each
 *  outline. */
export function piecesText(pieces: readonly PieceOut[], si: number, sj: number): string {
  const xz = (x: number, z: number) => at(x, z, si, sj);
  const rect = (p: PieceOut) => xz(p.rect.x, p.rect.z) + num(p.rect.w * 10, 2) + num(p.rect.d * 10, 2) + num(p.rect.yaw / Math.PI * 8100, 2) + num(p.h * 10, 2) + p.roof + p.wall + p.top + digit(p.flags) + p.kind;
  const plain = (p: PieceOut) => p.fill >= 0.8 && !p.lift && !p.rise, raised = (p: PieceOut) => p.fill >= 0.8 && !plain(p);
  return ['R' + pieces.filter(plain).map(rect).join(''), 'U' + pieces.filter(raised).map(p => rect(p) + num(p.lift * 10, 2) + num(p.rise * 10, 2)).join(''), ...pieces.filter(p => p.fill < 0.8).map(p => {
    const ring = simplifyRing(p.ring, 0.4).slice(0, 89);
    return 'P' + num(p.h * 10, 2) + num(p.lift * 10, 2) + 'f' + p.wall + (p.top === 'f' || p.top === 'm' || p.top === 'g' ? p.top : 'f') + digit(p.flags) + p.kind + digit(ring.length) + ring.map(([x, z]) => xz(x, z)).join('');
  })].join('\n');
}
/** The T line: each tree's place every 1.25 m from 20 m before the square's corner (x and z in three characters
 *  together), its height every 0.5 m and its spread every 0.2 m. */
export const treeLine = (trees: readonly { x: number; z: number; h: number; r: number }[], si: number, sj: number): string =>
  'T' + trees.map(t => num(Math.round((t.x - si * SQ + 20) / 1.25) * 832 + Math.round((t.z - sj * SQ + 20) / 1.25), 3) + num(t.h * 2, 1) + num(t.r * 5, 1)).join('');
/** The C line: each chimney's place as a piece's, its height every 0.1 m and its foot's half width every 0.1 m. */
export const chimneyLine = (cs: readonly { x: number; z: number; h: number; r: number }[], si: number, sj: number): string =>
  'C' + cs.map(c => at(c.x, c.z, si, sj) + num(c.h * 10, 2) + num(c.r * 10, 1)).join('');
/** A cover area's A line: its class and ring. */
export const areaLine = (cls: string, ring: readonly P2[], si: number, sj: number): string => 'A' + cls + line(ring, si, sj);
/** A street's cover line: L both ways, M one-way (its points running with the traffic); its width every 0.5 m. */
export const streetLine = (r: { w: number; pts: readonly P2[]; ow?: number }, si: number, sj: number): string => (r.ow ? 'M' : 'L') + num(r.w * 2, 1) + line(r.pts, si, sj);
/** The S line: the traffic lights' places, as a piece's. */
export const signalLine = (pts: readonly P2[], si: number, sj: number): string => 'S' + pts.map(([x, z]) => at(x, z, si, sj)).join('');
/** A hedge's H line: its height every 0.1 m and its line. */
export const hedgeLine = (d: { h: number; pts: readonly P2[] }, si: number, sj: number): string => 'H' + num(d.h * 10, 1) + line(d.pts, si, sj);
/** A boundary's B line: its kind (BoundKind), height every 0.1 m and line. */
export const boundLine = (b: { kind: string; h: number; pts: readonly P2[] }, si: number, sj: number): string => 'B' + b.kind + num(b.h * 10, 1) + line(b.pts, si, sj);
/** A gate's G line: its kind, its boundary's direction every 2° (0 to 180) and its place. */
export const gateLine = (g: { kind: string; x: number; z: number; yaw: number }, si: number, sj: number): string =>
  'G' + g.kind + num((Math.round(((g.yaw % Math.PI) + Math.PI) % Math.PI / Math.PI * 90)) % 90, 1) + pointsCode([[g.x, g.z]], si, sj);
/** A bridged road's Q line: its width every 0.5 m, its layer (+10), and its whole line. */
export const bridgeLine = (b: { w: number; layer: number; pts: readonly P2[] }, si: number, sj: number): string => 'Q' + num(b.w * 2, 1) + num(b.layer + 10, 1) + line(b.pts, si, sj);
/** Another bridge's J line: its kind (r a railway, w an aqueduct), width every 0.5 m, layer (+10) and whole line. */
export const otherLine = (b: { kind: string; w: number; layer: number; pts: readonly P2[] }, si: number, sj: number): string => 'J' + b.kind + num(b.w * 2, 1) + num(b.layer + 10, 1) + line(b.pts, si, sj);
/** A waterway's W line: its kind, width every 0.5 m, and its line. */
export const waterwayLine = (w: { kind: string; w: number; pts: readonly P2[] }, si: number, sj: number): string => 'W' + w.kind + num(w.w * 2, 1) + line(w.pts, si, sj);
/** A coast line's K line: its kind (w a sea wall, b a breakwater or groyne, c a cliff), width every 0.5 m and line. */
export const coastLine = (c: { kind: string; w: number; pts: readonly P2[] }, si: number, sj: number): string => 'K' + c.kind + num(c.w * 2, 1) + line(c.pts, si, sj);
