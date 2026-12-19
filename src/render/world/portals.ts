// The mouths of the map's railway tunnels round a skeleton line (tier 0's squares, src/render/tier0/osm.ts's mouths):
// any railway's, not only the ridden line's, whose own mouths the line draws (src/render/line/tunnels.ts). Each is the
// headwall the line's mouths have on a line drawn by rule (the same face round the same bore, headwallFace, up to the
// hill over it, with its coping), in the region's bridge masonry (the pack's build.bridges.rail: stone or brick, else
// concrete), and a short dark stub of bore behind it, so the coarse ground (which has no cutting for it) doesn't show
// through the arch. Merged into the square's bridges (src/render/buildings.ts, bridgeMesh): no draw call of its own.
// By rule from the map's tunnels, not surveyed (19 December: the neighbouring bore at Galleria La Fornace opened into
// the hill with nothing round it).
import * as THREE from 'three';
import type { Builder } from './builder.ts';
import type { Portal } from './tiles.ts';
import type { BridgeKind } from './bridges.ts';
import { mapColor } from '../palette.ts';
import { COPING, HEAD_FALLBACK, HILL_IN, headTop, headwallFace } from '../line/tunnels.ts';

/** m of dark bore drawn in behind the face; m out from the mouth where the ground is the open line's (its foot). */
const STUB = 8, OUT = 6;
/** A mouth has a headwall only where the ground over its bore rises RISE m or more within RISE_IN m in (sampled every
 *  RISE_STEP): on level ground the map's "tunnel" is a station's tracks under its buildings or a road's deck (twelve
 *  side by side at Paddington), or a city's ramp the coarse ground can't show, and a headwall there stood alone. */
const RISE = 4, RISE_IN = 40, RISE_STEP = 8;
const colours = new Map<string, THREE.Color>();
const col = (name: string, fb: string) => { let c = colours.get(name); if (!c) { c = mapColor(name, fb); colours.set(name, c); } return c; };

/** One mouth's headwall into `b`, standing on the ground OUT m out from it, as high as the hill HILL_IN m in, where
 *  the hill rises over it (RISE). Returns the triangles added. */
export function drawPortal(b: Builder, p: Portal, heightAt: (x: number, z: number) => number, kind: BridgeKind | undefined): number {
  const n0 = b.idx.length, rx = -p.dz, rz = p.dx, y = heightAt(p.x + p.dx * OUT, p.z + p.dz * OUT);
  if (!Number.isFinite(y)) return 0;
  let rise = -Infinity; for (let d = RISE_STEP; d <= RISE_IN; d += RISE_STEP) rise = Math.max(rise, heightAt(p.x - p.dx * d, p.z - p.dz * d) - y);
  if (!(rise >= RISE)) return 0;
  const T = headTop(heightAt(p.x - p.dx * HILL_IN, p.z - p.dz * HILL_IN) - y), face = headwallFace(p.lo, p.hi, T);
  const k = kind === 'stone' || kind === 'brick' ? kind : 'concrete', wall = col(`bridge-${k}`, HEAD_FALLBACK[k]!), dark = col('tunnel-lining', '#3b3631');
  const at = (u: number, h: number, back: number, c: THREE.Color) => b.v(p.x + rx * u - p.dx * back, y + h, p.z + rz * u - p.dz * back, c);
  // the face, out towards the open line, and its back (a wall's thickness in: a coarse hill may not cover it)
  for (const [back, sx] of [[0, 1], [0.8, -1]] as const) {
    const ids = face.pts.map(([u, h]) => at(u, h, back, wall));
    for (let j = 0; j < face.tris.length; j += 3) b.tri(ids[face.tris[j]!]!, ids[face.tris[j + 1]!]!, ids[face.tris[j + 2]!]!, p.dx * sx, 0, p.dz * sx);
  }
  // the coping along its top, a little proud of the face
  const { L, R } = face, cx = p.x + rx * (L + R) / 2 - p.dx * 0.2, cz = p.z + rz * (L + R) / 2 - p.dz * 0.2;
  const hw = (R - L + 0.6) / 2, hd = 0.7, cs = [cx - rx * hw - p.dx * hd, cz - rz * hw - p.dz * hd, cx + rx * hw - p.dx * hd, cz + rz * hw - p.dz * hd, cx + rx * hw + p.dx * hd, cz + rz * hw + p.dz * hd, cx - rx * hw + p.dx * hd, cz - rz * hw + p.dz * hd];
  b.prism(cs, y + T, y + T + COPING, wall, wall);
  // the bore STUB m in behind it, its lining facing in, closed at its far end
  const bore = face.pts.slice(4), m = bore.length;
  const near = bore.map(([u, h]) => at(u, h, 0, dark)), far = bore.map(([u, h]) => at(u, h, STUB, dark)), mu = (p.lo + p.hi) / 2;
  for (let j = 0; j < m - 1; j++) {
    const [u, h] = bore[j]!, [u2, h2] = bore[j + 1]!, iu = mu - (u + u2) / 2, ih = 3 - (h + h2) / 2;
    b.quad(near[j]!, near[j + 1]!, far[j + 1]!, far[j]!, rx * iu, ih, rz * iu);
  }
  for (let j = 1; j < m - 1; j++) b.tri(far[0]!, far[j]!, far[j + 1]!, p.dx, 0, p.dz);
  return (b.idx.length - n0) / 3;
}
