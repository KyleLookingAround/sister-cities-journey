// Trees by kind, for every place (src/render/buildings.ts draws them): which species a tree is, by rule from where it
// stands and the region's style pack (`build.trees`: the lowland share of conifers, broadleaves that keep their leaves,
// and the mix of each), and each species' crown: how wide and deep for its height and spread, and which of the few
// shared crown meshes it's drawn with, so the variety costs no draw calls (each species is a scale and a colour of the
// same instanced crown). The crowns themselves: a clump of lobes for every broadleaf and Scots pine (not one ball), a
// spruce or larch in tiers (so snow lies on each tier, not in wedges down its facets).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** The species drawn: the broadleaves (oak, beech, ash, birch, willow, poplar, and holm oak or olive that stay green) and
 *  the conifers (Scots pine, spruce, larch). */
export const SPECIES = ['oak', 'beech', 'ash', 'birch', 'willow', 'poplar', 'holm', 'pine', 'spruce', 'larch'] as const;
export type Species = typeof SPECIES[number];
export const SP = Object.fromEntries(SPECIES.map((s, i) => [s, i])) as Record<Species, number>;

/** A species' crown: drawn as a cone in tiers (spruce, larch) or a clump of lobes (the rest); its depth `a` of the tree's
 *  height and `b` of its spread at most, its radius `c` of the spread; whether it keeps its leaves in winter, whether it
 *  turns and drops them (a larch does), and how high its crown sits (a pine's at the top of a long bare trunk). */
export interface Shape { cone: boolean; a: number; b: number; c: number; ever: boolean; drops: boolean; top?: boolean }
export const SHAPES: Shape[] = [
  /* oak */ { cone: false, a: 0.7, b: 1.6, c: 1.12, ever: false, drops: true },
  /* beech */ { cone: false, a: 0.8, b: 2.0, c: 1.0, ever: false, drops: true },
  /* ash */ { cone: false, a: 0.75, b: 2.1, c: 0.95, ever: false, drops: true },
  /* birch */ { cone: false, a: 0.75, b: 3.0, c: 0.6, ever: false, drops: true },
  /* willow */ { cone: false, a: 0.62, b: 1.4, c: 1.18, ever: false, drops: true },
  /* poplar */ { cone: false, a: 0.88, b: 6.0, c: 0.36, ever: false, drops: true },
  /* holm */ { cone: false, a: 0.7, b: 1.7, c: 1.05, ever: true, drops: false },
  /* pine */ { cone: false, a: 0.42, b: 1.8, c: 0.9, ever: true, drops: false, top: true },
  /* spruce */ { cone: true, a: 0.9, b: 3.6, c: 0.72, ever: true, drops: false },
  /* larch */ { cone: true, a: 0.82, b: 3.0, c: 0.8, ever: false, drops: true },
];
/** A crown's depth and radius for a tree `ht` tall and `r` across (its spread). */
export function crownOf(sp: number, ht: number, r: number): { ch: number; rr: number } {
  const s = SHAPES[sp] ?? SHAPES[0]!;
  return { ch: Math.min(ht * s.a, r * s.b), rr: r * s.c };
}

/** The region's mix (BuildStyle.trees). */
export interface TreeStyle { conifer: number; evergreen: number; broad: Record<string, number>; conifers: Record<string, number> }
/** Lowland Britain's, where no pack says (from memory: oak and ash most, birch on the poorer ground, beech; the
 *  plantations' spruce and pine, some larch). */
export const TREES_GB: TreeStyle = { conifer: 0.14, evergreen: 0, broad: { oak: 3, ash: 3, beech: 1.5, birch: 2, poplar: 0.3 }, conifers: { pine: 4, spruce: 4, larch: 2 } };

/** One of `w`'s keys by weight, for a value `r` in [0, 1). */
export function pickSpecies(w: Record<string, number>, r: number, fallback: Species): number {
  let sum = 0; for (const v of Object.values(w)) sum += v;
  let t = r * sum; for (const [k, v] of Object.entries(w)) { t -= v; if (t <= 0 && k in SP) return SP[k as Species]; }
  return SP[fallback];
}

const lobeHash = (k: number, s: number) => { const v = Math.sin(k * 12.9898 + s * 78.233) * 43758.5453; return v - Math.floor(v); };
/**
 * A broadleaf's crown in a unit sphere: a middle lobe and `n` round it, a little up and down, of the detail given (0 a
 * few faces each, far off; 1 on High near), its normals half out from the crown's middle and half from each lobe's, so
 * it lights as one crown with its clumps showing.
 */
export function lobedCrown(n: number, detail: number, seed: number, far = false): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [], centres: THREE.Vector3[] = [new THREE.Vector3(0, 0.08, 0)], radii = [0.66];
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2 + lobeHash(k, seed) * 0.9, out = 0.36 + lobeHash(k, seed + 1) * 0.12, y = -0.22 + lobeHash(k, seed + 2) * 0.5;
    centres.push(new THREE.Vector3(Math.cos(a) * out, y, Math.sin(a) * out)); radii.push(0.46 + lobeHash(k, seed + 3) * 0.14);
  }
  const P = new THREE.Vector3(), Nrm = new THREE.Vector3(), O = new THREE.Vector3();
  centres.forEach((c, i) => {
    const g = far ? new THREE.OctahedronGeometry(radii[i]!, 0) : new THREE.IcosahedronGeometry(radii[i]!, detail);
    g.translate(c.x, c.y, c.z);
    const p = g.attributes.position as THREE.BufferAttribute, nn = new Float32Array(p.count * 3);
    for (let v = 0; v < p.count; v++) {
      P.set(p.getX(v), p.getY(v), p.getZ(v)); O.copy(P).sub(c).normalize(); Nrm.copy(P).normalize().multiplyScalar(0.55).addScaledVector(O, 0.45).normalize();
      nn[v * 3] = Nrm.x; nn[v * 3 + 1] = Nrm.y; nn[v * 3 + 2] = Nrm.z;
    }
    g.setAttribute('normal', new THREE.BufferAttribute(nn, 3)); g.deleteAttribute('uv');
    parts.push(g.index ? g.toNonIndexed() : g);
  });
  const g = mergeGeometries(parts)!;
  // fitted back into the unit sphere the crowns are scaled from
  g.computeBoundingSphere(); const R = (g.boundingSphere?.radius ?? 1) + (g.boundingSphere?.center.length() ?? 0);
  g.scale(1 / R, 1 / R, 1 / R); g.computeBoundingSphere();
  return g;
}

/** A spruce's or larch's crown, y from -1 to 1 and radius 1 at its foot: three tiers, each narrower and higher, with
 *  smooth sides so snow lies round each tier rather than down alternate facets; `sides` round (fewer far off). */
export function tieredCone(sides: number, far = false): THREE.BufferGeometry {
  // far off the tiers can't be told apart: one cone of `sides` faces, as cheap as ever
  const tiers: [number, number, number][] = far ? [[1, -1, 1]] : [[1, -1, 0.1], [0.74, -0.42, 0.62], [0.47, 0.12, 1]];
  // open tiers (each hides the one above's underside), the lowest closed underneath: as many faces as the plain cone
  // they replaced (24 and 8 near, 5 far)
  const parts = tiers.map(([r, y0, y1], i) => { const g = new THREE.ConeGeometry(r, y1 - y0, sides, 1, far || i > 0); g.translate(0, (y0 + y1) / 2, 0); g.deleteAttribute('uv'); return g.toNonIndexed(); });
  const g = mergeGeometries(parts)!;
  // smooth: each side's normal out from the axis, tipped up by its slope (a flat-shaded cone's facets catch snow apart)
  const p = g.attributes.position as THREE.BufferAttribute, n = g.attributes.normal as THREE.BufferAttribute;
  for (let v = 0; v < p.count; v++) {
    const x = p.getX(v), z = p.getZ(v), L = Math.hypot(x, z);
    if (n.getY(v) < -0.9 || L < 1e-4) continue;   // a tier's underside, or its tip
    // tipped up less than the slope, so a snowfall whitens each tier's top and the boughs under it stay dark
    const ny = n.getY(v) * 0.55, k = Math.sqrt(Math.max(0, 1 - ny * ny)) / L; n.setXYZ(v, x * k, ny, z * k);
  }
  return g;
}

/** A Scots pine's crown in a unit box (y from -1 to 1): three rounded, flattened lobes stacked at different heights and
 *  set off to alternate sides, sky between them (two far off), lit half from the crown's middle and half from each
 *  lobe's like a broadleaf's, but turned more outward than up, so its flat tops don't take the low sun face-on and read
 *  brighter than the spruces round it. */
export function pineCrown(far: boolean): THREE.BufferGeometry {
  const lobes: [number, number, number, number][] = far ? [[0.1, -0.45, 0.05, 0.75], [-0.12, 0.45, -0.05, 0.62]] : [[0.12, -0.62, 0.06, 0.62], [-0.18, 0.02, -0.1, 0.7], [0.08, 0.66, 0.12, 0.5]];
  const parts: THREE.BufferGeometry[] = [], P = new THREE.Vector3(), O = new THREE.Vector3(), N = new THREE.Vector3();
  for (const [x, y, z, r] of lobes) {
    const g = far ? new THREE.OctahedronGeometry(1, 0) : new THREE.IcosahedronGeometry(1, 0);
    g.scale(r, r * 0.42, r); g.translate(x, y, z);
    const p = g.attributes.position as THREE.BufferAttribute, nn = new Float32Array(p.count * 3), c = new THREE.Vector3(x, y, z);
    for (let v = 0; v < p.count; v++) { P.set(p.getX(v), p.getY(v), p.getZ(v)); O.copy(P).sub(c).normalize(); N.copy(P).normalize().multiplyScalar(0.4).addScaledVector(O, 0.6); N.y *= 0.45; N.normalize(); nn[v * 3] = N.x; nn[v * 3 + 1] = N.y; nn[v * 3 + 2] = N.z; }
    g.setAttribute('normal', new THREE.BufferAttribute(nn, 3)); g.deleteAttribute('uv'); parts.push(g.index ? g.toNonIndexed() : g);
  }
  const g = mergeGeometries(parts)!; g.computeBoundingSphere(); return g;
}
