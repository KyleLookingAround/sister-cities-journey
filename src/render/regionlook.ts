// Colour by region, by rule from the style and culture packs (docs/DESIGN.md, Colour in the streets): as the train
// moves, the façades take the region's doors, window frames, shutters and (in summer) window boxes of flowers
// (src/render/world/facade.ts's FACADE_LOOK, shared uniforms: no new draws), the ground its grass, soil and crops by
// region and season (src/render/land.ts's GROUND), and the light a gentle grade (warmer in the Languedoc, cooler in the
// north). Looked up by 5 km square a couple of times a second at most, eased so a border crossing doesn't snap. Also the crowd's share of bright clothes for a journey (crowdBright). Nothing here changes the
// journey.
import * as THREE from 'three';
import type { BuildStyle } from '../sim/packs.ts';
import { FACADE_LOOK, facadeDefaults } from './world/facade.ts';
import { GROUND, groundColours, groundDefaults, rockColour, type GroundColours } from './land.ts';
import type { Land } from '../sim/land.ts';

type StyleAt = (x: number, z: number) => BuildStyle;
type GradeAt = (x: number, z: number) => { warmth: number; colour: number; haze?: number; sun?: number; shadow?: number };
type LandAt = (x: number, z: number, y?: number) => Land;
interface Target { doors: THREE.Color[]; frame: THREE.Color; shutters: THREE.Color[]; share: number; boxes: number; flowers: THREE.Color[]; warmth: number; haze: number; sun: number; shadow: number; ground: GroundColours; rock: THREE.Color }

/** How much of a region's warm or cool grade the light takes in a month: all of it in midsummer, half in midwinter (a
 *  Languedoc January is clear and pale, not golden; the low sun already warms it). */
const seasonWarmth = (month: number) => 0.75 - 0.25 * Math.cos(((month - 1) / 12) * Math.PI * 2);
/** The window boxes' season: full from May to September, a few evergreen ones in winter. */
const boxSeason = (month: number) => (month >= 5 && month <= 9 ? 1 : month === 4 || month === 10 ? 0.5 : 0.15);

export class RegionLook {
  private cache = new Map<string, Target>();
  private target: Target | null = null;
  private last = -1e9; private key = '';
  private def = facadeDefaults();
  constructor(private styleAt: StyleAt, private gradeAt: GradeAt, private month: number, private look: { warmth: number; haze: number; sun: number; shadow: number }, private landAt?: LandAt) { groundDefaults(); }
  private targetAt(x: number, z: number, y?: number): Target {
    const k = `${Math.floor(x / 5000)}_${Math.floor(z / 5000)}_${y === undefined ? '' : Math.round(y / 250)}`; let t = this.cache.get(k);
    if (!t) {
      const land = this.landAt ? this.landAt(x, z, y) : null;
      const st = this.styleAt(x, z), c = st.colour ?? {}, d = this.def, col = (h: string | undefined, f: THREE.Color) => (h ? new THREE.Color(h) : f.clone());
      t = {
        doors: [0, 1, 2, 3].map(i => col(c.doors?.[i], d.doors[i]!)), frame: col(c.frame, d.frame),
        shutters: [0, 1].map(i => col(c.shutterColours?.[i], d.shutters[i]!)), share: c.shutters ?? 0,
        boxes: (c.boxes ?? 0) * boxSeason(this.month), flowers: [0, 1].map(i => col(c.flowers?.[i], d.flowers[i]!)), warmth: this.gradeAt(x, z).warmth * seasonWarmth(this.month),
        ground: groundColours(land), rock: rockColour(st.stone?.rock), haze: 1, sun: this.gradeAt(x, z).sun ?? 1, shadow: this.gradeAt(x, z).shadow ?? 1,
      };
      // the air: the region's, hazier in a hot dry summer, clearer in a cold spell
      t.haze = (this.gradeAt(x, z).haze ?? 1) * (1 + 0.3 * (land?.dry ?? 0)) * (1 - 0.12 * (land?.dormant ?? 0));
      this.cache.set(k, t);
    }
    return t;
  }
  /** Look again where the camera is (at most twice a second; its height, `y`, for the land's climate), and ease the
 *  colours towards it. */
  update(x: number, z: number, now: number, dt: number, y?: number): void {
    if (now - this.last > 500) { this.last = now; const k = `${Math.floor(x / 5000)}_${Math.floor(z / 5000)}_${y === undefined ? '' : Math.round(y / 250)}`; if (k !== this.key || !this.target) { this.key = k; this.target = this.targetAt(x, z, y); } }
    const t = this.target; if (!t) return;
    const a = this.first ? 1 : Math.min(1, dt * 0.8), L = FACADE_LOOK; this.first = false;
    L.uDoorA.value.lerp(t.doors[0]!, a); L.uDoorB.value.lerp(t.doors[1]!, a); L.uDoorC.value.lerp(t.doors[2]!, a); L.uDoorD.value.lerp(t.doors[3]!, a);
    L.uFrame.value.lerp(t.frame, a); L.uShutterA.value.lerp(t.shutters[0]!, a); L.uShutterB.value.lerp(t.shutters[1]!, a);
    L.uFlowerA.value.lerp(t.flowers[0]!, a); L.uFlowerB.value.lerp(t.flowers[1]!, a);
    L.uShutters.value += (t.share - L.uShutters.value) * a; L.uBoxes.value += (t.boxes - L.uBoxes.value) * a;
    this.look.warmth += (t.warmth - this.look.warmth) * a; this.look.haze += (t.haze - this.look.haze) * a;
    this.look.sun += (t.sun - this.look.sun) * a; this.look.shadow += (t.shadow - this.look.shadow) * a;
    // the ground: the region's and the season's grass, soil and far plots (src/render/land.ts)
    const G = GROUND, g = t.ground;
    G.uGrass.value.lerp(g.grass, a); G.uGrassLush.value.lerp(g.lush, a); G.uGrassDry.value.lerp(g.dry, a);
    G.uSoil.value.lerp(g.soil, a); G.uPlot.value.lerp(g.plot, a); G.uArable.value += (g.arable - G.uArable.value) * a;
    G.uVines.value += (g.vines - G.uVines.value) * a; G.uVineLeaf.value.lerp(g.vineLeaf, a);
    G.uRock.value.lerp(t.rock, a);
  }
  private first = true;
}

/** The share of a journey's crowd in bright coats and jackets: more in summer and in the rain (waterproofs), fewer in a
 *  city's winter, times the region's `grade.colour`. */
export function crowdBright(month: number, wet: boolean, colour: number): number {
  const season = month === 12 || month <= 2 ? 0.16 : month <= 5 ? 0.3 : month <= 8 ? 0.45 : 0.24;
  return Math.max(0, Math.min(0.7, (season + (wet ? 0.1 : 0)) * colour));
}
