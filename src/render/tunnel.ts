// The inside of a tunnel, by rule for every tunnel a leg's features name (docs/DESIGN.md, Shorter journeys): a
// horseshoe bore round the passenger's train's own track, concrete with a walkway and a strip of lamps, from portal to
// portal, with a headwall at each mouth, and how dark it is where the passenger's car is (the scene's light, the fog
// and the world drop away inside; the carriage's lamps and the night windows take over). Only the bore within REACH of
// the train is built, rebuilt into the same buffers as it moves on, so a fifty-kilometre tunnel costs what a short one
// does: one draw call, nothing per frame. A seam's jump (src/sim/condense.ts) lands in the same bore further on.
import * as THREE from 'three';
import { darkSpans } from '../sim/condense.ts';
import type { Track } from '../sim/route.ts';
import type { FeatureDef } from '../sim/types.ts';
import type { Ground } from './line.ts';
import { mapColor } from './palette.ts';

const REACH = 900;            // m of bore built either side of the train
const REBUILD = 300;          // m the train moves before the bore is built again round it
const STEP = 6;               // m between rings
const DARK_IN = 70;           // m into a tunnel before it's fully dark
const LAMP_EVERY = 24;        // m between lamps
// the bore's section: [across (+ right of travel), up from rail level], a horseshoe on a flat floor, and where its
// walkway and lamps are (from memory of single-track bores; no one tunnel)
const SECTION: [number, number][] = [[-2.9, -0.4], [-3.0, 1.0], [-2.95, 2.2], [-2.6, 3.4], [-1.9, 4.4], [-1.0, 5.0], [0, 5.2], [1.0, 5.0], [1.9, 4.4], [2.6, 3.4], [2.95, 2.2], [3.0, 1.0], [2.9, -0.4]];
const LAMP_AT = 3, MAX_RINGS = Math.ceil((2 * REACH) / STEP) + 4;

export class Tunnels {
  readonly mesh: THREE.Mesh;
  private spans: [number, number][];
  private built = -1e9;
  private pos: Float32Array; private col: Float32Array; private idx: Uint32Array;
  private geo: THREE.BufferGeometry;
  private wall = new THREE.Color(); private lamp = new THREE.Color(); private floor = new THREE.Color(); private head = new THREE.Color();

  constructor(features: FeatureDef[], private track: Track, private ground: Ground) {
    this.spans = darkSpans(features).filter(([a, b]) => b - a > 30);
    this.wall.copy(mapColor('tunnel-wall', '#4b4a47')); this.lamp.copy(mapColor('tunnel-lamp', '#fff2d0')); this.floor.copy(mapColor('tunnel-floor', '#2a2927')); this.head.copy(mapColor('tunnel-head', '#6d6a63'));
    // rings of the section, two vertices a corner (flat-shaded colours), plus two headwalls
    const nv = MAX_RINGS * SECTION.length * 2 + 2 * 2 * (SECTION.length + 4), ni = MAX_RINGS * (SECTION.length - 1) * 6 + 2 * 6 * (SECTION.length + 4);
    this.pos = new Float32Array(nv * 3); this.col = new Float32Array(nv * 3); this.idx = new Uint32Array(ni);
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setIndex(new THREE.BufferAttribute(this.idx, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setDrawRange(0, 0);
    const mat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: true });
    this.mesh = new THREE.Mesh(this.geo, mat); this.mesh.name = 'tunnel'; this.mesh.frustumCulled = false; this.mesh.visible = false;
  }

  /** How dark it is at chainage s (0 outside, 1 well inside a tunnel). */
  dark(s: number): number {
    for (const [a, b] of this.spans) if (s > a && s < b) { const d = Math.min(s - a, b - s); return Math.min(1, d / DARK_IN); }
    return 0;
  }

  /** Every frame: the bore round the train's middle at chainage s, built again once it has moved on REBUILD m. */
  update(s: number): void {
    const near = this.spans.filter(([a, b]) => b > s - REACH && a < s + REACH);
    this.mesh.visible = near.length > 0;
    if (!near.length || Math.abs(s - this.built) < REBUILD) return;
    this.built = s;
    let v = 0, n = 0;
    const p = { x: 0, z: 0, dx: 0, dz: 0 };
    const put = (x: number, y: number, z: number, c: THREE.Color) => { this.pos[v * 3] = x; this.pos[v * 3 + 1] = y; this.pos[v * 3 + 2] = z; this.col[v * 3] = c.r; this.col[v * 3 + 1] = c.g; this.col[v * 3 + 2] = c.b; return v++; };
    for (const [a, b] of near) {
      const s0 = Math.max(a, s - REACH), s1 = Math.min(b, s + REACH), rings = Math.min(MAX_RINGS - 1, Math.ceil((s1 - s0) / STEP));
      let prev = -1;
      for (let r = 0; r <= rings; r++) {
        const at = s0 + ((s1 - s0) * r) / rings; this.track.at(at, p);
        const y = this.ground.railLevel(p.x, p.z), rx = -p.dz, rz = p.dx, lampy = Math.floor(at / LAMP_EVERY) % 2 === 0;
        const first = v;
        for (let k = 0; k < SECTION.length; k++) {
          const [u, h] = SECTION[k]!, c = k === 0 || k === SECTION.length - 1 ? this.floor : lampy && k === LAMP_AT ? this.lamp : this.wall;
          put(p.x + rx * u, y + h, p.z + rz * u, c); put(p.x + rx * u, y + h, p.z + rz * u, c);
        }
        if (prev >= 0) for (let k = 0; k + 1 < SECTION.length; k++) {
          const a0 = prev + k * 2 + 1, a1 = prev + (k + 1) * 2, b0 = first + k * 2 + 1, b1 = first + (k + 1) * 2;
          this.idx[n++] = a0; this.idx[n++] = b0; this.idx[n++] = a1; this.idx[n++] = a1; this.idx[n++] = b0; this.idx[n++] = b1;
        }
        prev = first;
        // a headwall at a mouth: the section out to a rectangle
        if ((r === 0 && s0 === a) || (r === rings && s1 === b)) {
          const ring = SECTION.length, base = v;
          for (let k = 0; k < ring; k++) { const [u, h] = SECTION[k]!; put(p.x + rx * u, y + h, p.z + rz * u, this.head); }
          for (let k = 0; k < ring; k++) { const [u, h] = SECTION[k]!, side = k <= 1 || k >= ring - 2, ou = Math.max(-7, Math.min(7, u * 7 / 3)); put(p.x + rx * ou, y + (side ? h : 8.5), p.z + rz * ou, this.head); }
          for (let k = 0; k + 1 < ring; k++) { const i0 = base + k, i1 = base + k + 1, o0 = base + ring + k, o1 = base + ring + k + 1; this.idx[n++] = i0; this.idx[n++] = o0; this.idx[n++] = i1; this.idx[n++] = i1; this.idx[n++] = o0; this.idx[n++] = o1; }
        }
        if (v + SECTION.length * 4 + 8 >= this.pos.length / 3 || n + SECTION.length * 12 + 12 >= this.idx.length) break;
      }
    }
    this.geo.setDrawRange(0, n);
    (this.geo.attributes['position'] as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes['color'] as THREE.BufferAttribute).needsUpdate = true;
    this.geo.index!.needsUpdate = true;
  }
}
