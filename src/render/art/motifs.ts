// The motif library (docs/DESIGN.md, Local culture): the packs' `motif` items, small vector drawings (SVG path data in
// a box, each path filled or stroked with a palette index or a colour), gathered from every pack by id and painted to
// the decal atlas's canvas with Path2D. A new region adds motifs as data (its bee, its rake, its vine), not code. A
// name with no motif in the packs draws a star.
import type { MotifPath, PackItem, Packs } from '../../sim/packs.ts';

type G = CanvasRenderingContext2D;
interface Motif { box: [number, number]; paths: { p: Path2D | null; m: MotifPath }[] }
const LIB = new Map<string, Motif>();

/** Gather the packs' motifs (once; a deeper pack's id replaces a broader one's, by the packs' paths' order). */
export function useMotifs(packs: Packs): void {
  if (LIB.size) return;
  for (const path of Object.keys(packs).sort((a, b) => a.split('/').length - b.split('/').length)) {
    for (const it of packs[path]!.items) if (it.kind === 'motif' && it.id && it.paths?.length) LIB.set(it.id, compile(it));
  }
}
function compile(it: PackItem): Motif {
  return { box: it.box ?? [100, 100], paths: (it.paths ?? []).map(m => ({ m, p: typeof Path2D !== 'undefined' ? new Path2D(m.d) : null })) };
}
/** Whether the library has a motif by this name. */
export const hasMotif = (name: string | null | undefined) => !!name && LIB.has(name);
/** Every motif's name (for a style that picks at random among them). */
export const motifNames = () => [...LIB.keys()];

/** Paint a motif into the box (x, y, w, h), keeping its shape, centred; colours [main, second, background]. */
export function drawMotif(g: G, name: string, x: number, y: number, w: number, h: number, c: readonly string[], mono?: string): void {
  const m = LIB.get(name) ?? LIB.get('star');
  if (!m) { g.fillStyle = c[0] ?? '#141414'; g.fillRect(x + w * 0.3, y + h * 0.3, w * 0.4, h * 0.4); return; }
  const k = Math.min(w / m.box[0], h / m.box[1]);
  g.save();
  g.translate(x + (w - m.box[0] * k) / 2, y + (h - m.box[1] * k) / 2); g.scale(k, k);
  g.lineJoin = 'round'; g.lineCap = 'round';
  const colour = (v: number | string) => (mono ?? (typeof v === 'number' ? c[v] ?? c[0] ?? '#141414' : v));
  for (const { p, m: mp } of m.paths) {
    if (!p) continue;
    g.globalAlpha = mp.alpha ?? 1;
    if (mp.fill !== undefined) { g.fillStyle = colour(mp.fill); g.fill(p, mp.rule ?? 'nonzero'); }
    if (mp.stroke !== undefined) { g.strokeStyle = colour(mp.stroke); g.lineWidth = mp.w ?? 2; g.stroke(p); }
  }
  g.restore();
}
/** A motif as a silhouette in one colour (a stencil, a paste-up's print, a sign's cut-out). */
export function drawSilhouette(g: G, name: string, x: number, y: number, w: number, h: number, ink: string): void {
  drawMotif(g, name, x, y, w, h, [ink, ink, ink], ink);
}
