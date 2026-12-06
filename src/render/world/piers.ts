// Piers, by rule, wherever OpenStreetMap maps one (man_made=pier: the squares' K p lines, a pier mapped as its centre line
// with its width, and K q rings, one mapped as its outline; tools/line/coast.mjs): a deck level at the highest ground
// along it (the promenade it leaves from, so it runs out level over the beach and the sea), a balustrade round its edge,
// and iron piles under it on a grid every PILE m wherever it stands more than a little over the ground. The pier's own
// buildings are the map's, lifted onto its deck by the buildings layer (deckAt). One merged mesh with the square's other
// bridges (src/render/buildings.ts), drawn with the buildings' material: no draw call of its own.
import * as THREE from 'three';
import type { Builder } from './builder.ts';
import { mapColor } from '../palette.ts';

/** A pier as the square gives it: `p` its centre line (x, z pairs) and width, `q` its outline. */
export interface PierLine { kind: string; w: number; pts: Float32Array | number[] }

const PILE = 6, DECK = 0.6, RAIL = 1.0, MAX_PILES = 600;
let colours: { deck: THREE.Color; iron: THREE.Color; rail: THREE.Color } | null = null;
const col = () => colours ??= { deck: mapColor('pier-deck', '#7a6650'), iron: mapColor('pier-iron', '#4a5054'), rail: mapColor('pier-rail', '#d9d3c4') };

/** A pier's outline as x, z pairs: its own ring, or its centre line widened to its width (each side, then back). */
export function pierRing(p: PierLine): number[] {
  const P = p.pts, n = P.length / 2;
  if (p.kind === 'q') { const out: number[] = []; const closed = n > 3 && P[0] === P[(n - 1) * 2] && P[1] === P[(n - 1) * 2 + 1]; for (let k = 0; k < (closed ? n - 1 : n); k++) out.push(P[k * 2]!, P[k * 2 + 1]!); return out; }
  if (n < 2) return [];
  const half = Math.max(1.5, p.w / 2), left: number[] = [], right: number[] = [];
  for (let k = 0; k < n; k++) {
    const a = Math.max(0, k - 1), c = Math.min(n - 1, k + 1), dx = P[c * 2]! - P[a * 2]!, dz = P[c * 2 + 1]! - P[a * 2 + 1]!, L = Math.hypot(dx, dz) || 1;
    const nx = -dz / L, nz = dx / L;
    left.push(P[k * 2]! + nx * half, P[k * 2 + 1]! + nz * half); right.push(P[k * 2]! - nx * half, P[k * 2 + 1]! - nz * half);
  }
  const out = [...left]; for (let k = n - 1; k >= 0; k--) out.push(right[k * 2]!, right[k * 2 + 1]!);
  return out;
}

/** Whether (x, z) is inside a ring. */
export function inRing(r: number[], x: number, z: number): boolean {
  let inside = false;
  for (let a = 0, b = r.length - 2; a < r.length; b = a, a += 2) if ((r[a + 1]! > z) !== (r[b + 1]! > z) && x < (r[b]! - r[a]!) * (z - r[a + 1]!) / (r[b + 1]! - r[a + 1]!) + r[a]!) inside = !inside;
  return inside;
}

/** The deck's level: the highest ground along the pier's outline (sampled every few metres), a little over it. */
export function deckLevel(ring: number[], heightAt: (x: number, z: number) => number): number {
  let top = -Infinity;
  for (let k = 0; k < ring.length; k += 2) {
    const q = (k + 2) % ring.length, ex = ring[q]! - ring[k]!, ez = ring[q + 1]! - ring[k + 1]!, m = Math.max(1, Math.ceil(Math.hypot(ex, ez) / 8));
    for (let j = 0; j < m; j++) { const y = heightAt(ring[k]! + ex * j / m, ring[k + 1]! + ez * j / m); if (Number.isFinite(y)) top = Math.max(top, y); }
  }
  return top + 0.3;
}

/** One pier into `b`: its deck, the balustrade round it, the piles under it. Returns the triangles added. */
export function drawPier(b: Builder, ring: number[], deck: number, heightAt: (x: number, z: number) => number): number {
  if (ring.length < 6 || !Number.isFinite(deck)) return 0;
  const before = b.triangles, C = col();
  // the deck: its fascia round the edge, the boards on top, the iron under
  b.prism(ring, deck - DECK, deck, C.iron, C.deck, 0, deck - DECK, 0, undefined, deck, C.iron);
  // the balustrade: a low pale rail round the edge (its inner face too)
  b.prism(ring, deck, deck + RAIL, C.rail, null);
  b.prism(ring, deck, deck + RAIL, C.rail, null, 0, deck, -1);
  // the piles: a grid inside the outline, each from below the ground up to the deck where it stands over it
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let k = 0; k < ring.length; k += 2) { x0 = Math.min(x0, ring[k]!); x1 = Math.max(x1, ring[k]!); z0 = Math.min(z0, ring[k + 1]!); z1 = Math.max(z1, ring[k + 1]!); }
  let piles = 0;
  for (let x = x0 + PILE / 2; x < x1 && piles < MAX_PILES; x += PILE) for (let z = z0 + PILE / 2; z < z1 && piles < MAX_PILES; z += PILE) {
    if (!inRing(ring, x, z)) continue;
    const g = heightAt(x, z); if (!Number.isFinite(g) || deck - DECK - g < 1.2) continue;
    b.box(x, z, g - 1.5, deck - DECK + 0.02, 0.4, 0.4, 0, C.iron, null); piles++;
  }
  return b.triangles - before;
}
