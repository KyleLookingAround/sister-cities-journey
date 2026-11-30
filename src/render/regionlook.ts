// Colour by region, by rule from the style and culture packs (docs/DESIGN.md, Colour in the streets): as the train
// moves, the façades take the region's doors, window frames, shutters and (in summer) window boxes of flowers
// (src/render/world/facade.ts's FACADE_LOOK, shared uniforms: no new draws), and the light a gentle grade (warmer in
// the Languedoc, cooler in the north). Looked up by 5 km square a couple of times a second at most, eased so a border
// crossing doesn't snap. Also the crowd's share of bright clothes for a journey (crowdBright). Nothing here changes the
// journey.
import * as THREE from 'three';
import type { BuildStyle } from '../sim/packs.ts';
import { FACADE_LOOK, facadeDefaults } from './world/facade.ts';

type StyleAt = (x: number, z: number) => BuildStyle;
type GradeAt = (x: number, z: number) => { warmth: number; colour: number };
interface Target { doors: THREE.Color[]; frame: THREE.Color; shutters: THREE.Color[]; share: number; boxes: number; flowers: THREE.Color[]; warmth: number }

/** The window boxes' season: full from May to September, a few evergreen ones in winter. */
const boxSeason = (month: number) => (month >= 5 && month <= 9 ? 1 : month === 4 || month === 10 ? 0.5 : 0.15);

export class RegionLook {
  private cache = new Map<string, Target>();
  private target: Target | null = null;
  private last = -1e9; private key = '';
  private def = facadeDefaults();
  constructor(private styleAt: StyleAt, private gradeAt: GradeAt, private month: number, private look: { warmth: number }) {}
  private targetAt(x: number, z: number): Target {
    const k = `${Math.floor(x / 5000)}_${Math.floor(z / 5000)}`; let t = this.cache.get(k);
    if (!t) {
      const c = this.styleAt(x, z).colour ?? {}, d = this.def, col = (h: string | undefined, f: THREE.Color) => (h ? new THREE.Color(h) : f.clone());
      t = {
        doors: [0, 1, 2, 3].map(i => col(c.doors?.[i], d.doors[i]!)), frame: col(c.frame, d.frame),
        shutters: [0, 1].map(i => col(c.shutterColours?.[i], d.shutters[i]!)), share: c.shutters ?? 0,
        boxes: (c.boxes ?? 0) * boxSeason(this.month), flowers: [0, 1].map(i => col(c.flowers?.[i], d.flowers[i]!)), warmth: this.gradeAt(x, z).warmth,
      };
      this.cache.set(k, t);
    }
    return t;
  }
  /** Look again where the camera is (at most twice a second), and ease the colours towards it. */
  update(x: number, z: number, now: number, dt: number): void {
    if (now - this.last > 500) { this.last = now; const k = `${Math.floor(x / 5000)}_${Math.floor(z / 5000)}`; if (k !== this.key || !this.target) { this.key = k; this.target = this.targetAt(x, z); } }
    const t = this.target; if (!t) return;
    const a = this.first ? 1 : Math.min(1, dt * 0.8), L = FACADE_LOOK; this.first = false;
    L.uDoorA.value.lerp(t.doors[0]!, a); L.uDoorB.value.lerp(t.doors[1]!, a); L.uDoorC.value.lerp(t.doors[2]!, a); L.uDoorD.value.lerp(t.doors[3]!, a);
    L.uFrame.value.lerp(t.frame, a); L.uShutterA.value.lerp(t.shutters[0]!, a); L.uShutterB.value.lerp(t.shutters[1]!, a);
    L.uFlowerA.value.lerp(t.flowers[0]!, a); L.uFlowerB.value.lerp(t.flowers[1]!, a);
    L.uShutters.value += (t.share - L.uShutters.value) * a; L.uBoxes.value += (t.boxes - L.uBoxes.value) * a;
    this.look.warmth += (t.warmth - this.look.warmth) * a;
  }
  private first = true;
}

/** The share of a journey's crowd in bright coats and jackets: more in summer and in the rain (waterproofs), fewer in a
 *  city's winter, times the region's `grade.colour`. */
export function crowdBright(month: number, wet: boolean, colour: number): number {
  const season = month === 12 || month <= 2 ? 0.16 : month <= 5 ? 0.3 : month <= 8 ? 0.45 : 0.24;
  return Math.max(0, Math.min(0.7, (season + (wet ? 0.1 : 0)) * colour));
}
