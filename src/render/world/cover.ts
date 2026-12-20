// The ground's cover (junctions'; from src/render/buildings.ts, 18 December, docs/decisions/ADR-2026-12-13-architecture.md):
// each world square's parks, fields, water, yards and streets painted into texture layers the terrain's material mixes
// in (coverPatch): every square a far layer (FAR_PX across, up to COVER_FAR at once, the farthest from the train giving
// its layer up), and the squares nearest the train a near one too (COVER_PX, COVER_NEAR of them). Painted on the page,
// or, once the start is shown and where OffscreenCanvas paints in 2D, in a background worker (src/workers/pool.ts;
// the painting itself is src/render/world/cover-paint.ts). What it needs from the squares (whether one is in, the land,
// the heights, the local style, the footprints and the hedges) comes from the buildings layer as a CoverSource.
import * as THREE from 'three';
import { mapColor } from '../palette.ts';
import { FILL, UNEXPOSE } from '../scene.ts';
import type { BuildStyle } from '../../sim/packs.ts';
import type { FieldKind } from '../../sim/land.ts';
import { fieldPaint, groundColours, type landLookup } from '../land.ts';
import { SQUARE, type Cover, type Hedge } from './tiles.ts';
import { offscreen2d, paintCover, type CoverPlan } from './cover-paint.ts';
import { hash } from './dress.ts';
import { runJob } from '../../workers/pool.ts';

/** What the cover reads from the squares (src/render/buildings.ts BuildingsLayer). */
export interface CoverSource {
  /** Whether a square is in the world now. */
  loaded(key: string): boolean;
  landAt: ReturnType<typeof landLookup>;
  heightAt(x: number, z: number): number;
  styleAt?: ((x: number, z: number) => BuildStyle) | undefined;
  /** Each square's building footprints (x, z rings), for the contact shade painted round them. */
  footprints: Map<string, number[][]>;
  hedgeLines: Map<string, Hedge[]>;
}

/** Britain's road markings, where no pack says (BuildStyle.roads). */
const ROADS_GB = { centre: [4, 8] as [number, number], edge: true };

/** The ground's cover, in the terrain's material: made where there's a document and a material to mix it into. */
export class GroundCover {
  private C: Cover2;
  private covers = new Map<string, Cover[]>();
  private disposed = false;
  /** Once the start is shown (the page sets it), the covers are painted in a background worker where OffscreenCanvas
   *  paints in 2D (else on the page, at once, as before); `painting` is how many are being painted there (the world's
   *  pending counts them). */
  offThread = false; painting = 0;
  private canOff = offscreen2d();
  /** Where the train was when the near cover was last chosen (a far layer is given up by the square farthest from it). */
  private coverAt: [number, number] = [0, 0];

  constructor(mat: THREE.MeshLambertMaterial, keys: string[], private src: CoverSource) { this.C = coverPatch(mat, [...keys].sort()); }

  /** Its textures freed. */
  dispose(): void { const C = this.C; C.nearTex.dispose(); C.farTex.dispose(); C.index.dispose(); this.disposed = true; }

  /** Paint a square's cover as it comes in: its far layer, and its near layer if it has one. */
  paint(key: string, list: Cover[]): void {
    const C = this.C; if (!C.has(key)) return;
    this.covers.set(key, list);
    // its far layer: its own, a free one, or the one of a square gone from the world (else the farthest from the train)
    let far = C.far.get(key);
    if (far === undefined) {
      far = C.farOwner.indexOf(null);
      if (far < 0) {
        const [x, z] = this.coverAt, cost = (k: string) => { const [i, j] = k.split('_').map(Number) as [number, number]; return (this.src.loaded(k) ? 0 : 1e9) + Math.hypot((i + 0.5) * SQUARE - x, (j + 0.5) * SQUARE - z); };
        let worst = 0, d = -1; C.farOwner.forEach((k, l) => { const c = k ? cost(k) : 0; if (c > d) { d = c; worst = l; } });
        const old = C.farOwner[worst]; if (old) { C.far.delete(old); C.mark(old, 'far', -1); }
        far = worst;
      }
      C.farOwner[far] = key; C.far.set(key, far);
    }
    // the far layer painted at its own size, its patterns judged at its own pixels (shrinking the near layer's fine
    // stripes to it made a moiré: a lattice of false lines across the far fields and water)
    const toFar = (small: Uint8ClampedArray) => {
      (C.farTex.image.data as Uint8Array).set(small, far * FAR_PX * FAR_PX * 4);
      // only this layer sent again (not the whole array)
      C.farTex.addLayerUpdate(far); C.farTex.needsUpdate = true; C.mark(key, 'far', far);
    };
    const near = C.nearOf.get(key);
    if (this.away()) {
      // (each painted in a worker; still this square's layer, and still this cover, when it comes back)
      this.offPaint(key, list, FAR_PX, px => { if (C.far.get(key) === far && this.covers.get(key) === list) toFar(px); });
      if (near !== undefined) this.offPaint(key, list, COVER_PX, px => { if (C.nearOf.get(key) === near && this.covers.get(key) === list) this.toNear(key, near, px); });
      return;
    }
    const small = this.drawCover(key, list, FAR_PX); if (!small) return;
    toFar(small.data);
    if (near !== undefined) { const big = this.drawCover(key, list); if (big) this.toNear(key, near, big.data); }
  }
  /** Whether to paint in a worker now. */
  private away(): boolean { return this.offThread && this.canOff; }
  /** A square's cover painted in a worker, then `done` with its pixels (a failure leaves the layer unpainted, as a
   *  canvas that couldn't paint did). */
  private offPaint(key: string, list: Cover[], px: number, done: (px: Uint8ClampedArray) => void): void {
    this.painting++;
    void runJob('paintCover', this.coverPlan(key, list, px)).then(p => { if (!this.disposed) done(p); }, e => console.warn('the cover could not be painted', e)).finally(() => { this.painting--; });
  }
  /** The squares nearest the train get a near layer, the farthest of those that have one giving it up; up to `budget`
   * painted a call. */
  near(x: number, z: number, budget = 3, until = Infinity): void {
    const C = this.C;
    this.coverAt = [x, z];
    const dist = (k: string) => { const [i, j] = k.split('_').map(Number) as [number, number]; return Math.hypot((i + 0.5) * SQUARE - x, (j + 0.5) * SQUARE - z); };
    const want = [...this.covers.keys()].filter(k => this.src.loaded(k)).map(k => [k, dist(k)] as const).filter(([, d]) => d < COVER_REACH).sort((a, b) => a[1] - b[1]).slice(0, COVER_NEAR).map(([k]) => k);
    const wanted = new Set(want);
    for (const key of want) {
      if (C.nearOf.has(key)) continue;
      let layer = C.owner.indexOf(null);
      if (layer < 0) {
        let worst = -1, d = -1;
        C.owner.forEach((k, l) => { if (k && !wanted.has(k)) { const dk = dist(k); if (dk > d) { d = dk; worst = l; } } });
        if (worst < 0) break;
        const old = C.owner[worst]!; C.nearOf.delete(old); C.mark(old, 'near', -1); layer = worst;
      }
      const list = this.covers.get(key)!;
      if (this.away()) {
        // (in a worker: the layer kept for it meanwhile; its far layer shows till it comes back)
        if (this.painting >= 4) break;
        const l = layer; C.owner[l] = key; C.nearOf.set(key, l);
        this.offPaint(key, list, COVER_PX, px => { if (C.nearOf.get(key) === l && C.owner[l] === key && this.covers.get(key) === list) this.toNear(key, l, px); });
        if (--budget <= 0) break;
        continue;
      }
      const big = this.drawCover(key, list); if (!big) break;
      C.owner[layer] = key; C.nearOf.set(key, layer); this.toNear(key, layer, big.data);
      // (up to `budget` a call, and after the first only while there's time this frame, `until`)
      if (--budget <= 0 || performance.now() > until) break;
    }
  }
  private toNear(key: string, layer: number, px: Uint8ClampedArray): void {
    const C = this.C;
    (C.nearTex.image.data as Uint8Array).set(px, layer * COVER_PX * COVER_PX * 4);
    C.nearTex.addLayerUpdate(layer); C.nearTex.needsUpdate = true; C.mark(key, 'near', layer);
  }
  /** A square's cover drawn at COVER_PX across (src/render/world/cover-paint.ts): each area, then each street. */
  private drawCover(key: string, list: Cover[], px = COVER_PX): ImageData | null {
    const C = this.C, g = (px === COVER_PX ? C.canvas : C.small).getContext('2d', { willReadFrequently: true }); if (!g) return null;
    paintCover(g, this.coverPlan(key, list, px));
    return g.getImageData(0, 0, px, px);
  }
  /** What a square's cover painting needs from the page: the land's and the local stone's colours, each field's paint, the
   *  country's road markings, the footprints and the hedges. */
  private coverPlan(key: string, list: Cover[], px: number): CoverPlan {
    const C = this.C, [i, j] = key.split('_').map(Number) as [number, number];
    // the land here (src/render/land.ts): the region's grass and what its fields hold this month
    // (at the square's own height: a valley 1,000 m up has its own climate, dormant after the frosts while the lowlands
    // are still green)
    const cx0 = (i + 0.5) * SQUARE, cz0 = (j + 0.5) * SQUARE;
    const land = this.src.landAt(cx0, cz0, this.src.heightAt(cx0, cz0)), grass = groundColours(land).grass;
    // the local stone (pack `build.stone`): Devon's red cliffs and red sand, where the region has its own
    const stone = this.src.styleAt?.(cx0, cz0).stone;
    const sandC = stone?.sand ? '#' + mapColor(stone.sand, C.colours.n!).getHexString() : C.colours.n!;
    const rockC = stone?.rock ? '#' + mapColor(stone.rock, C.colours.rock!).getHexString() : C.colours.rock!;
    // each field's paint by a rule (a hash of where it is): a map's vineyard, orchard or meadow that; any other by the
    // region's and the month's rule
    const paints = list.map(c => {
      const field = c.cls === 'f' || c.cls === 'e' || c.cls === 'V' || c.cls === 'O' || c.cls === 'M'; if (!field) return null;
      const h1 = hash(Math.round(c.pts[0]! * 3), Math.round(c.pts[1]! * 3)), h2 = hash(Math.round(c.pts[1]! * 7), Math.round(c.pts[0]! * 5));
      return fieldPaint(land, grass, h1, h2, MAPPED_FIELD[c.cls]);
    });
    const roads = this.src.styleAt?.((i + 0.5) * SQUARE, (j + 0.5) * SQUARE)?.roads ?? ROADS_GB;
    return { key, px, list, colours: C.colours, sandC, rockC, paints, roads, feet: this.src.footprints.get(key) ?? [], hedges: this.src.hedgeLines.get(key) ?? [] };
  }
}

/** The cover classes that are a field the map says the use of (src/render/land.ts). */
const MAPPED_FIELD: Record<string, FieldKind> = { V: 'vines', O: 'orchard', M: 'meadow' };
/** A near square's cover is painted this many pixels across (1 m each: sharp looking down off the viaduct), a far one's
 * FAR_PX (4 m each, mipmapped and filtered at a slant, so far fields and hedgerows stay crisp without shimmering). */
const COVER_PX = 1024, FAR_PX = 256;
/** How many squares have their cover at COVER_PX at once (the nearest, within COVER_REACH of the train). */
const COVER_NEAR = 6, COVER_REACH = 1600;
/** How many squares have a far layer at once, whatever the route's length: a layer is 256 KB (a third more mipmapped),
 * so a long route's every square (thousands from Plymouth to Inverness) was more than a GPU holds in one array and the
 * world wasn't built; and the index keeps a layer's number in a byte. A square gives its layer up when it has gone from
 * the world, else the farthest from the train. */
const COVER_FAR = 96;
interface Cover2 {
  nearTex: THREE.DataArrayTexture; farTex: THREE.DataArrayTexture; index: THREE.DataTexture; far: Map<string, number>; farOwner: (string | null)[]; has: (key: string) => boolean; nearOf: Map<string, number>; owner: (string | null)[];
  mark: (key: string, tier: 'near' | 'far', layer: number) => void; canvas: HTMLCanvasElement; small: HTMLCanvasElement; colours: Record<string, string>;
}
/** Give the terrain's material the ground's cover: two texture arrays (every square's far layer, and COVER_NEAR near
 * layers), and a small index texture saying which layers each square has (red the near layer, green the far, blue once
 * its far layer is painted, alpha while it has a near one); the cover's colour mixed into the ground's where it's painted. */
function coverPatch(mat: THREE.MeshLambertMaterial, keys: string[]): Cover2 {
  const n = keys.length, layers = (px: number, k: number) => {
    const t = new THREE.DataArrayTexture(new Uint8Array(px * px * 4 * k), px, px, k);
    // painted in sRGB, read back linear like every other colour
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t;
  };
  const nearTex = layers(COVER_PX, COVER_NEAR), farTex = layers(FAR_PX, Math.min(n, COVER_FAR));
  // (both mipmapped and filtered across a glancing angle: a near square's metre texels are far under a pixel at the
  // edge of its reach, and without them the fields' rows shimmer into false stripes as the train moves)
  farTex.generateMipmaps = true; farTex.minFilter = THREE.LinearMipmapLinearFilter; farTex.anisotropy = 4;
  nearTex.generateMipmaps = true; nearTex.minFilter = THREE.LinearMipmapLinearFilter; nearTex.anisotropy = 8;
  const ij = keys.map(k => k.split('_').map(Number) as [number, number]);
  const i0 = Math.min(...ij.map(p => p[0])), j0 = Math.min(...ij.map(p => p[1])), w = Math.max(...ij.map(p => p[0])) - i0 + 1, h = Math.max(...ij.map(p => p[1])) - j0 + 1;
  const idx = new Uint8Array(w * h * 4), far = new Map<string, number>(), cell = new Map<string, number>();
  ij.forEach(([i, j], k) => { cell.set(keys[k]!, ((j - j0) * w + (i - i0)) * 4); });
  const index = new THREE.DataTexture(idx, w, h); index.needsUpdate = true;
  const mark = (key: string, tier: 'near' | 'far', layer: number) => {
    const a = cell.get(key); if (a === undefined) return;
    if (tier === 'far') { idx[a + 1] = Math.max(0, layer); idx[a + 2] = layer < 0 ? 0 : 255; } else { idx[a] = Math.max(0, layer); idx[a + 3] = layer < 0 ? 0 : 255; }
    index.needsUpdate = true;
  };
  const key = (name: string, fallback: string) => ({ value: mapColor(name, fallback).clone().convertLinearToSRGB() });
  const uniforms = {
    uCover: { value: nearTex }, uCoverFar: { value: farTex }, uCoverIdx: { value: index }, uCoverGrid: { value: new THREE.Vector4(i0, j0, w, h) },
    uKeyWater: key('cover-water', '#3c5464'), uKeyYard: key('cover-yard', '#6d6b65'), uKeyCar: key('cover-car', '#5a5a57'), uKeyRoad: key('cover-street', '#4a4a48'), uKeyPave: key('cover-pave', '#7a7871'),
    uWater: { value: mapColor('cover-water', '#3c5464') }, uWaterSky: { value: mapColor('water-sky', '#7d93a8') }, uFillW: FILL, uUnexpose: UNEXPOSE, uShallow: { value: mapColor('water-shallow', '#5f7e78') },
  };
  const prev = mat.onBeforeCompile.bind(mat), prevKey = mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile = (shader, r) => {
    prev(shader, r);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = 'varying vec2 vCoverXZ;\n' + shader.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvCoverXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
    shader.fragmentShader = `varying vec2 vCoverXZ;
uniform highp sampler2DArray uCover; uniform highp sampler2DArray uCoverFar; uniform sampler2D uCoverIdx; uniform vec4 uCoverGrid;
float gShallow = 0.0;
uniform vec3 uWater; uniform vec3 uShallow; uniform vec3 uFillW; uniform float uUnexpose; uniform vec3 uKeyWater; uniform vec3 uKeyYard; uniform vec3 uKeyCar; uniform vec3 uKeyRoad; uniform vec3 uKeyPave; uniform vec3 uWaterSky;
float cKey(vec3 a, vec3 b) { return 1.0 - smoothstep(0.025, 0.07, distance(a, b)); }
float cHash(vec2 p) { vec3 p3 = fract(vec3(mod(p, 4096.0).xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float cNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(cHash(i), cHash(i + vec2(1.0, 0.0)), f.x), mix(cHash(i + vec2(0.0, 1.0)), cHash(i + vec2(1.0, 1.0)), f.x), f.y); }
` + shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
{
  vec2 sq = floor(vCoverXZ / ${SQUARE.toFixed(1)}) - uCoverGrid.xy;
  if (sq.x >= 0.0 && sq.y >= 0.0 && sq.x < uCoverGrid.z && sq.y < uCoverGrid.w) {
    vec4 at = texture2D(uCoverIdx, (sq + 0.5) / uCoverGrid.zw);
    if (at.b > 0.5) {
      vec2 uv = fract(vCoverXZ / ${SQUARE.toFixed(1)});
      // soft edges (docs/ART.md, Coherence): where the cover is read from wanders by a metre or so, so every edge it
      // paints (a verge into a road, a field's into the next, sand into the sea) is ragged as the real one is, not a
      // ruled line; eased out far off, where a texel is a pixel or less, and kept inside the square
      { float cfw = length(fwidth(vCoverXZ));
        vec2 wob = (vec2(cNoise(vCoverXZ / 3.3), cNoise(vCoverXZ / 3.1 + 7.7)) - 0.5) * 2.2 + (vec2(cNoise(vCoverXZ / 0.9 + 3.1), cNoise(vCoverXZ / 0.8 + 9.3)) - 0.5) * 0.7 * (1.0 - smoothstep(0.15, 0.4, cfw));
        uv = clamp(uv + wob * (1.0 - smoothstep(0.6, 1.6, cfw)) / ${SQUARE.toFixed(1)}, ${(0.5 / COVER_PX).toFixed(5)}, ${(1 - 0.5 / COVER_PX).toFixed(5)}); }
      vec4 cov = at.a > 0.5 ? texture(uCover, vec3(uv, floor(at.r * 255.0 + 0.5))) : texture(uCoverFar, vec3(uv, floor(at.g * 255.0 + 0.5)));
      // close up a texel is many pixels: sharpen the cover's edge against the grass there (a kerb, a field's edge)
      // instead of a metre-wide blur, eased back to the texture's own softness once a texel is under a pixel
      { float tw = length(fwidth(vCoverXZ)) * ${(COVER_PX / SQUARE).toFixed(3)}, k = clamp(tw * 0.5, 0.06, 0.5);
        cov.a = mix(smoothstep(0.5 - k, 0.5 + k, cov.a), cov.a, smoothstep(0.6, 1.2, tw)); }
      diffuseColor.rgb = mix(diffuseColor.rgb, cov.rgb, cov.a * 0.92); gCover = cov.a;
      // what the cover is, by its colour (soft at the edges, where the colours blend): each paved kind its own texture
      vec3 c = pow(cov.rgb, vec3(1.0 / 2.2));
      float wW = cKey(c, uKeyWater) * cov.a, wY = cKey(c, uKeyYard) * cov.a, wC = cKey(c, uKeyCar) * cov.a, wR = cKey(c, uKeyRoad) * cov.a, wP = cKey(c, uKeyPave) * cov.a;
      vec2 p = vCoverXZ; float fw = length(fwidth(p)), nearF = 1.0 - smoothstep(0.6, 3.0, fw);
      // yards: a patchwork of concrete and tarmac, and the joints between slabs
      vec2 sl = abs(fract(p / 4.0) - 0.5);
      float joint = smoothstep(0.44, 0.49, max(sl.x, sl.y)) * (1.0 - smoothstep(0.15, 0.5, fw));
      // (each noise eased out before a pixel covers a fifth of its cell: no lattice far off)
      diffuseColor.rgb *= 1.0 + wY * (cNoise(p / 9.0) - 0.5) * 0.35 * (1.0 - smoothstep(1.8, 4.5, fw)) - wY * joint * 0.12;
      // car parks and roads: tarmac, patched and stained
      diffuseColor.rgb *= 1.0 + (wC + wR) * (cNoise(p / 3.0) - 0.5) * 0.22 * (1.0 - smoothstep(0.6, 1.5, fw)) + wC * (cNoise(p / 11.0) - 0.5) * 0.2 * (1.0 - smoothstep(2.2, 5.5, fw));
      // paving: slabs a touch lighter and darker
      diffuseColor.rgb *= 1.0 + wP * (cNoise(p / 1.2) - 0.5) * 0.18 * (1.0 - smoothstep(0.24, 0.6, fw));
      // water: a dark body that takes little light (the sky in it, below, does the work)
      // (the shallows, painted a few levels greener than the key: paler and greener, the bed showing through)
      gShallow = clamp((c.g - uKeyWater.g) * 50.0, 0.0, 1.0) * wW;
      diffuseColor.rgb = mix(diffuseColor.rgb, mix(uWater * 0.42, uShallow, gShallow * 0.7), wW);
      gWater = wW; gPaved = clamp(wY + wC + wR + wP, 0.0, 1.0);
    }
  }
#ifdef USE_COLOR
  // the sea beyond the squares: the ground's own vertices in the water's colour (src/render/terrain.ts, from the base's
  // sea), water as the cover's is, where no square's cover is painted
  if (gCover < 0.01) {
    float wV = cKey(pow(max(vColor.rgb, vec3(0.0)), vec3(1.0 / 2.2)), uKeyWater);
    if (wV > 0.0) { diffuseColor.rgb = mix(diffuseColor.rgb, uWater * 0.42, wV); gWater = max(gWater, wV); }
  }
#endif
}`).replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
if (gWater > 0.01) {
  // the sky in the water (docs/ART.md, Water): Schlick's fresnel for water (2% looking straight down, nearly all at a
  // glance), so from high it's dark and from the bank it mirrors the horizon; the reflection is the sky as it is now
  // (the horizon's colour, which the fog follows through the day and the night, and the sky's fill overhead), broken
  // by ripples that tilt it towards the darker sky above and lighter horizon, faded with distance to a steady sheen
  vec3 up = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz), toEye = normalize(vViewPosition);
  float fwW = length(fwidth(vCoverXZ));
  // (gone before its finest ripples, 1.6 a metre, are under two pixels: no moiré far off)
  float ripple = mix(cNoise(vCoverXZ * vec2(0.35, 1.4)) * 0.6 + cNoise(vCoverXZ * vec2(1.6, 0.5)) * 0.4, 0.5, smoothstep(0.12, 0.35, fwW));
  float cosT = clamp(dot(up, toEye) + (ripple - 0.5) * 0.18, 0.0, 1.0);
  // (water isn't a mirror: its waves tilt it towards the higher, bluer sky and cap what it reflects even at a glance)
  float fres = min(0.6, 0.02 + 0.98 * pow(1.0 - cosT, 5.0));
#ifdef USE_FOG
  vec3 horizonC = fogColor;
#else
  vec3 horizonC = uWaterSky;
#endif
  // (the sky the reflected ray meets: the horizon's colour at a glance, the fill higher up; the horizon's colour is the
  // background's, which isn't exposed, so it's taken back out of the exposure: a river never outshines its sky)
  vec3 skyC = mix(horizonC * uUnexpose, uFillW * 0.4, smoothstep(0.0, 0.4, cosT + 0.1));
  // a slow swell: the reflection brighter and darker in long patches, eased out before a pixel covers a fifth of them
  float swell = mix(cNoise(vCoverXZ * vec2(0.012, 0.03)) * 0.6 + cNoise(vCoverXZ * vec2(0.05, 0.025) + 4.0) * 0.4, 0.5, smoothstep(4.0, 10.0, fwW));
  totalEmissiveRadiance += skyC * gWater * fres * 0.9 * (0.82 + 0.36 * swell) * (1.0 - 0.5 * gShallow);
}`);
  };
  mat.customProgramCacheKey = () => prevKey() + '|cover';
  mat.needsUpdate = true;
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = COVER_PX;
  const small = document.createElement('canvas'); small.width = small.height = FAR_PX;
  const hex = (c: THREE.Color) => '#' + c.getHexString();
  const colours: Record<string, string> = {
    p: hex(mapColor('cover-park', '#5b7e44')), h: hex(mapColor('cover-pitch', '#628b48')), f: hex(mapColor('cover-field', '#76884b')), w: hex(mapColor('cover-wood', '#36553a')), woodShade: hex(mapColor('cover-wood-shade', '#1f3324')), woodCrown: hex(mapColor('cover-wood-crown', '#4d6e3f')),
    s: hex(mapColor('cover-scrub', '#5c7142')), a: hex(mapColor('cover-water', '#3c5464')), y: hex(mapColor('cover-yard', '#827f77')), c: hex(mapColor('cover-car', '#6c6b67')),
    b: hex(mapColor('cover-bare', '#6b6c56')), e: hex(mapColor('cover-field', '#76884b')),
    V: hex(mapColor('soil-dry', '#a48d6c')), O: hex(mapColor('cover-park', '#5b7e44')), M: hex(mapColor('field-meadow', '#7f8a4e')), H: hex(mapColor('moor-heather', '#6a5650')),
    shore: hex(mapColor('cover-shore', '#5a5444')),
    shallow: (() => { const w = mapColor('cover-water', '#3c5464'), r = Math.round(w.clone().convertLinearToSRGB().r * 255) + 2, gg = Math.round(w.clone().convertLinearToSRGB().g * 255) + 5, b = Math.round(w.clone().convertLinearToSRGB().b * 255) + 2; return `rgb(${r},${gg},${b})`; })(),
    // (a lake's and a river's: the key only two levels greener, so their shallows are a hint, not the sea's pale band)
    shallowLake: (() => { const w = mapColor('cover-water', '#3c5464').clone().convertLinearToSRGB(); return `rgb(${Math.round(w.r * 255)},${Math.round(w.g * 255) + 2},${Math.round(w.b * 255)})`; })(),
    foam: hex(mapColor('foam', '#e6ecec')),
    hedgerow: hex(mapColor('hedgerow', '#34482c')), g: hex(mapColor('cover-allot', '#557940')), r: hex(mapColor('cover-street', '#555552')), v: hex(mapColor('cover-pave', '#8a877f')), k: hex(mapColor('cover-bank', '#3c4a33')), m: hex(mapColor('cover-marking', '#d8d6cc')),
    u: hex(mapColor('cover-water', '#3c5464')), n: hex(mapColor('cover-sand', '#c2b28a')), stone: hex(mapColor('cover-seawall', '#a39c8c')), rock: hex(mapColor('cover-rock', '#77705f')),
  };
  return { nearTex, farTex, index, far, farOwner: new Array<string | null>(Math.min(n, COVER_FAR)).fill(null), has: k => cell.has(k), nearOf: new Map(), owner: new Array<string | null>(COVER_NEAR).fill(null), mark, canvas, small, colours };
}

