// The station surfaces the weather lights after dark and darkens in the wet (src/render/weather.ts), handed over as
// they're built rather than looked for in the scene: the stations call markLit on each mesh they add, and the weather
// takes the new ones each frame (a length check, no walk of the scene).
import type { Material, Mesh } from 'three';

/** The mesh names whose surfaces are lit at night and darkened when wet; 'lamps' are the lamp heads. */
export const LIT = new Set(['platform-top', 'coping', 'tactile', 'yellow-line', 'white-line', 'canopy-soffit', 'gratings', 'canopy', 'lamps']);
/** Every lit mesh's material and kind (its name) handed over so far, in order; the weather reads from where it left off. */
export const litMeshes: { mat: Material; kind: string }[] = [];
/** Hand a mesh to the weather if it's one it lights. */
export function markLit(mesh: Mesh): void {
  if (!LIT.has(mesh.name) || Array.isArray(mesh.material)) return;
  litMeshes.push({ mat: mesh.material, kind: mesh.name });
}
