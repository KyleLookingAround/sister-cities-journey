// Retaining walls where two of the line's formations stack (Formation.wallsIn, src/render/terrain.ts: a spiral's, a
// loop's, a stacked approach's): each stretch's face from the lower formation's floor up to the upper formation's edge,
// battered back (WALL_BATTER), with a coping along its top, in the region's bridge masonry (the pack's
// build.bridges.rail: stone or brick, else concrete). Merged into the square's bridges (src/render/buildings.ts,
// bridgeMesh): no draw call of its own. By rule from the line's levels, not surveyed (20 December: the Albula's Toua
// spiral by Albula Viaduct III stood in a 20 m sheer trench of bare rock).
import * as THREE from 'three';
import type { Builder } from './builder.ts';
import type { BridgeKind } from './bridges.ts';
import { mapColor } from '../palette.ts';
import { HEAD_FALLBACK } from '../line/tunnels.ts';
import { WALL_BATTER } from '../terrain.ts';

/** m the coping stands proud of the face and over its top, and its depth back. */
const PROUD = 0.15, CAP = 0.3, BACK = 0.8;
const colours = new Map<string, THREE.Color>();
const col = (name: string, fb: string) => { let c = colours.get(name); if (!c) { c = mapColor(name, fb); colours.set(name, c); } return c; };

/** One stretch of wall (wallsIn's 16 numbers: two ends of x, z, top, foot, nx, nz and two distances) into `b`. */
export function drawWall(b: Builder, p: Float64Array, kind: BridgeKind | undefined): void {
  const k = kind === 'stone' || kind === 'brick' ? kind : 'concrete', c = col(`bridge-${k}`, HEAD_FALLBACK[k]!), cap = col(`bridge-${k}`, HEAD_FALLBACK[k]!).clone().multiplyScalar(1.12);
  const end = (o: number) => ({ x: p[o]!, z: p[o + 1]!, top: p[o + 2]!, foot: p[o + 3]!, nx: p[o + 4]!, nz: p[o + 5]! });
  const A = end(0), B = end(8), nx = (A.nx + B.nx) / 2, nz = (A.nz + B.nz) / 2;
  const foot = (e: ReturnType<typeof end>) => (e.top - e.foot) * WALL_BATTER;
  // the face: its foot out towards the lower track by the batter, its top on the upper formation's edge
  const fa = b.v(A.x + A.nx * foot(A), A.foot, A.z + A.nz * foot(A), c), fb = b.v(B.x + B.nx * foot(B), B.foot, B.z + B.nz * foot(B), c);
  const ta = b.v(A.x, A.top, A.z, c), tb = b.v(B.x, B.top, B.z, c);
  b.quad(fa, fb, tb, ta, nx, WALL_BATTER, nz);
  // the coping: a lip proud of the face, and its top back into the upper formation
  const at = (e: ReturnType<typeof end>, out: number, y: number, cc: THREE.Color) => b.v(e.x + e.nx * out, y, e.z + e.nz * out, cc);
  const la = at(A, PROUD, A.top, cap), lb = at(B, PROUD, B.top, cap), ua = at(A, PROUD, A.top + CAP, cap), ub = at(B, PROUD, B.top + CAP, cap);
  b.quad(la, lb, ub, ua, nx, 0, nz);
  const ra = at(A, -BACK, A.top + CAP, cap), rb = at(B, -BACK, B.top + CAP, cap), ua2 = at(A, PROUD, A.top + CAP, cap), ub2 = at(B, PROUD, B.top + CAP, cap);
  b.quad(ua2, ub2, rb, ra, 0, 1, 0);
  const da = at(A, PROUD, A.top, cap), db = at(B, PROUD, B.top, cap);
  b.quad(da, db, lb, la, 0, -1, 0);
}
