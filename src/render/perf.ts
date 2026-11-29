// What the last frame cost, by part of the scene, for the perf check and the review (window.__view.perf): every mesh
// that is drawn (visible all the way up, inside the camera's frustum unless it opts out of culling), grouped by its
// top-level group and its own name (or its nearest named parent's), with its draw calls and triangles; and the same for
// the sun's shadow pass when shadows are on. Ids after a colon are dropped from names, so every tile's buildings add
// up under one row. Not called in normal play.
import * as THREE from 'three';

export interface PerfRow { key: string; meshes: number; calls: number; triangles: number }
export interface PerfReport { calls: number; triangles: number; rows: PerfRow[]; shadow: { calls: number; triangles: number } }

const frustum = new THREE.Frustum(), m4 = new THREE.Matrix4(), sphere = new THREE.Sphere();

const label = (o: THREE.Object3D): string => (o.name || o.type).split(':')[0]!;

function trisOf(mesh: THREE.Mesh): number {
  const g = mesh.geometry, n = g.index ? g.index.count : g.attributes.position?.count ?? 0;
  const range = Math.min(n, g.drawRange.count === Infinity ? n : g.drawRange.count);
  const inst = (mesh as THREE.InstancedMesh).isInstancedMesh ? (mesh as THREE.InstancedMesh).count : 1;
  return Math.floor(range / 3) * inst;
}
function callsOf(mesh: THREE.Mesh): number {
  if (Array.isArray(mesh.material)) return mesh.geometry.groups.filter(gr => (mesh.material as THREE.Material[])[gr.materialIndex ?? 0]?.visible).length || 0;
  return mesh.material.visible ? 1 : 0;
}
function inView(o: THREE.Object3D): boolean {
  if (!o.frustumCulled) return true;
  const mesh = o as THREE.Mesh;
  if ((mesh as THREE.InstancedMesh).isInstancedMesh) {
    const im = mesh as THREE.InstancedMesh; if (im.boundingSphere === null) im.computeBoundingSphere();
    sphere.copy(im.boundingSphere!).applyMatrix4(o.matrixWorld); return frustum.intersectsSphere(sphere);
  }
  return frustum.intersectsObject(o);
}

/** Walk the scene as the renderer would and add up what it draws from `camera` (and `shadowCam` for casters). */
export function perfReport(scene: THREE.Scene, camera: THREE.Camera, shadowCam: THREE.Camera | null): PerfReport {
  const rows = new Map<string, PerfRow>(), shadow = { calls: 0, triangles: 0 };
  const casters: THREE.Mesh[] = [];
  camera.updateMatrixWorld();
  frustum.setFromProjectionMatrix(m4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  const walk = (o: THREE.Object3D, top: string, named: string): void => {
    if (!o.visible) return;
    const here = o.name ? label(o) : named;
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh || (o as THREE.Line).isLine || (o as THREE.Points).isPoints) {
      if (mesh.castShadow && mesh.isMesh) casters.push(mesh);
      if (inView(o)) {
        const key = `${top}/${o.name ? label(o) : named}`;
        const r = rows.get(key) ?? { key, meshes: 0, calls: 0, triangles: 0 };
        r.meshes++; r.calls += mesh.isMesh ? callsOf(mesh) : 1; r.triangles += mesh.isMesh ? trisOf(mesh) : 0;
        rows.set(key, r);
      }
    }
    for (const c of o.children) walk(c, top, here);
  };
  for (const c of scene.children) walk(c, label(c), label(c));
  if (shadowCam) {
    shadowCam.updateMatrixWorld();
    frustum.setFromProjectionMatrix(m4.multiplyMatrices(shadowCam.projectionMatrix, shadowCam.matrixWorldInverse));
    for (const m of casters) if (inView(m)) { shadow.calls += callsOf(m); shadow.triangles += trisOf(m); }
  }
  const list = [...rows.values()].sort((a, b) => b.calls - a.calls || b.triangles - a.triangles);
  return { calls: list.reduce((s, r) => s + r.calls, 0) + shadow.calls, triangles: list.reduce((s, r) => s + r.triangles, 0) + shadow.triangles, rows: list, shadow };
}
