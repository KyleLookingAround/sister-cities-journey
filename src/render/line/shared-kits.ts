// One set of meshes for the line's structures and churches across every line in the scene (docs/DESIGN.md, the budget):
// each leg or section built hands its pieces in, by block (SHARED_BLOCK m square) and material, and every block's
// pieces of one material, from all the lines drawn near it, are one mesh: a draw call a material a block, however many
// lines share the block (the other ways' lines into Piccadilly, a long line's sections). A section dropped takes its
// pieces out and its blocks are merged again; nothing changes in the frame loop. Each mesh keeps its kind's distance
// limit (src/render/view/cull.ts), from the bounds of what the block holds.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { farLimit } from '../view/cull.ts';

/** m: the side of a block (two of the line's chunks). */
export const SHARED_BLOCK = 2500;

interface Slot { mat: THREE.Material; name: string; far: number; shadow: boolean; parts: Map<object, THREE.BufferGeometry[]>; mesh: THREE.Mesh | null; dirty: boolean }

export class SharedKits {
  readonly group = new THREE.Group();
  private slots = new Map<string, Slot>();
  private dirty = false;
  constructor() { this.group.name = 'shared-kits'; }

  /** A piece's geometry (in the world's frame) for the block at (x, z), from its owner (the leg's or section's group). */
  add(owner: object, x: number, z: number, geo: THREE.BufferGeometry, mat: THREE.Material, name: string, far: number, shadow = false): void {
    const key = `${Math.floor(x / SHARED_BLOCK)},${Math.floor(z / SHARED_BLOCK)}|${name}|${mat.uuid}`;
    let s = this.slots.get(key); if (!s) { s = { mat, name, far, shadow, parts: new Map(), mesh: null, dirty: true }; this.slots.set(key, s); }
    let l = s.parts.get(owner); if (!l) { l = []; s.parts.set(owner, l); }
    l.push(geo); s.dirty = true; this.dirty = true;
  }
  /** Take out every piece an owner under `root` handed in (a section dropped). */
  drop(root: THREE.Object3D): void {
    const under = (o: object) => { for (let p = o as THREE.Object3D | null; p; p = p.parent) if (p === root) return true; return false; };
    for (const s of this.slots.values()) for (const [o, l] of s.parts) if (under(o)) { for (const g of l) g.dispose(); s.parts.delete(o); s.dirty = true; this.dirty = true; }
  }
  /** What an owner under `root` handed in: vertices by piece name (for the checks: a section rebuilt hands in the same). */
  piecesOf(root: THREE.Object3D): Record<string, number> {
    const under = (o: object) => { for (let p = o as THREE.Object3D | null; p; p = p.parent) if (p === root) return true; return false; };
    const out: Record<string, number> = {};
    for (const s of this.slots.values()) for (const [o, l] of s.parts) if (under(o)) for (const g of l) out[s.name] = (out[s.name] ?? 0) + (g.getAttribute('position')?.count ?? 0);
    return out;
  }
  /** Merge the blocks changed since the last call; true when any changed (rescan the culler). */
  flush(): boolean {
    if (!this.dirty) return false; this.dirty = false;
    for (const [key, s] of this.slots) {
      if (!s.dirty) continue; s.dirty = false;
      if (s.mesh) { this.group.remove(s.mesh); s.mesh.geometry.dispose(); s.mesh = null; }
      const geos = [...s.parts.values()].flat();
      if (!geos.length) { this.slots.delete(key); continue; }
      const geo = geos.length === 1 ? geos[0]!.clone() : mergeGeometries(geos);
      if (!geo) continue;
      geo.computeBoundingSphere();
      const m = new THREE.Mesh(geo, s.mat); m.name = s.name; m.matrixAutoUpdate = false; m.updateMatrix();
      m.castShadow = false; m.receiveShadow = s.shadow;
      this.group.add(s.far ? farLimit(m, s.far) : m); s.mesh = m;
    }
    return true;
  }
}

/** The route's store (by its legs, which a long line's sections share): a new one each time the line is built. */
const stores = new WeakMap<object, SharedKits>();
export function newSharedKits(legs: object): SharedKits { const s = new SharedKits(); stores.set(legs, s); return s; }
export function sharedKitsOf(legs: object): SharedKits { return stores.get(legs) ?? newSharedKits(legs); }
