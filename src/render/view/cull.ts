// Distance culling, one rule for everything static that's too small to see far off: an object marked with farLimit
// (its userData.far, metres) is hidden once the camera is further than that from the nearest point of its bounds (its
// bounding sphere, in the world's frame), and shown again inside it. The renderer's frustum culling still applies on
// top. A Culler collects the marked objects under a root once (scan, again when its contents change) and checks them
// every LOOK ms or after the camera has moved MOVE m; nothing allocates per frame.
import * as THREE from 'three';

const LOOK = 150, MOVE = 15;

/** Mark an object (a mesh, or a group of them) to be hidden beyond `metres` from the camera. */
export function farLimit<T extends THREE.Object3D>(o: T, metres: number): T { o.userData.far = metres; return o; }

interface Item { o: THREE.Object3D; x: number; y: number; z: number; r: number; far: number }

export class Culler {
  private items: Item[] = [];
  private last = new THREE.Vector3(Infinity, 0, 0); private acc = LOOK;
  /** How many were hidden at the last look, for the stats. */
  hidden = 0;

  /** Collect the marked objects under `root` (their bounds as they stand now). */
  scan(root: THREE.Object3D): void {
    root.updateMatrixWorld(true);
    const box = new THREE.Box3(), sphere = new THREE.Sphere();
    root.traverse(o => {
      const far = o.userData.far as number | undefined; if (far === undefined) return;
      box.setFromObject(o); if (box.isEmpty()) return;
      box.getBoundingSphere(sphere);
      this.items.push({ o, x: sphere.center.x, y: sphere.center.y, z: sphere.center.z, r: sphere.radius, far });
    });
    this.acc = LOOK;
  }
  /** Forget the marked objects under `root` (a long leg's section dropped). */
  forget(root: THREE.Object3D): void {
    this.items = this.items.filter(it => { for (let o: THREE.Object3D | null = it.o; o; o = o.parent) if (o === root) return false; return true; });
  }
  /** Show or hide each by its distance from the camera; dt in seconds. */
  update(cam: THREE.Vector3, dt: number): void {
    this.acc += dt * 1000;
    if (this.acc < LOOK && cam.distanceToSquared(this.last) < MOVE * MOVE) return;
    this.acc = 0; this.last.copy(cam);
    let hidden = 0;
    for (const it of this.items) {
      const dx = it.x - cam.x, dy = it.y - cam.y, dz = it.z - cam.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz) - it.r;
      const show = d < it.far; it.o.visible = show; if (!show) hidden++;
    }
    this.hidden = hidden;
  }
}

/** How far off each kind of station and line detail is drawn, by its mesh's name: one table for every station, so the
 *  rule is the same everywhere. Small things (lettering, lines on the platform, benches, lamps, buffer stops) go first;
 *  platforms, fences and canopies' frames next; the subway only near; roofs, sheds and buildings (not listed) always. */
const FAR_BY_NAME: Record<string, number> = {};
for (const [m, names] of [
  [150, 'subway-floor stair-treads subway-walls subway-band subway-ceiling subway-lamps stair-nosings handrails'],
  [350, 'tactile yellow-line white-line gratings platform-signs running-in running-in-back departure-board station-clock benches lamps lamp-bases glass coping steel dark pales buffer-stops buffer-heads buffer-lamps'],
  [1200, 'platform-top platform-wall fence canopy-frame valance canopy-soffit facade-frames facade-glass station-fascia'],
] as const) for (const n of names.split(' ')) FAR_BY_NAME[n] = m;

/** Mark a mesh with its kind's distance from FAR_BY_NAME (by its name), if its kind has one. */
export function farByName<T extends THREE.Object3D>(o: T): T { const m = FAR_BY_NAME[o.name]; return m === undefined ? o : farLimit(o, m); }
