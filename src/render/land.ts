// The land's colours by region and season (docs/ART.md, Ground; the rule in src/sim/land.ts): the grass's colour where the
// camera is, eased by src/render/regionlook.ts into GROUND (the terrain's shader, src/render/terrain.ts, retints every
// green it draws towards it), and what each field is painted as (src/render/buildings.ts drawCover): its fill, and the
// pattern across it (drills, furrows, tramlines, a vineyard's rows, an orchard's trees). Colours from the tokens. Nothing
// here changes the journey.
import * as THREE from 'three';
import { mapColor } from './palette.ts';
import { climateAt } from '../sim/climate.ts';
import { toLatLon } from '../sim/geo.ts';
import { landAt, pickField, type FieldKind, type Land, type LandStyle } from '../sim/land.ts';
import type { LatLon } from '../sim/types.ts';

/** The ground's colours as uniforms, shared by the terrain's material (src/render/terrain.ts): the grass every green is
 *  retinted towards, its lusher and drier patches, the bare soil showing through, the colour of the far arable plots
 *  and their share. src/render/regionlook.ts eases them as the train moves. */
export const GROUND = {
  uGrass: { value: new THREE.Color() }, uGrassLush: { value: new THREE.Color() }, uGrassDry: { value: new THREE.Color() },
  uSoil: { value: new THREE.Color() }, uPlot: { value: new THREE.Color() }, uArable: { value: 0.3 },
  /** The share of the land in vines, and their leaves' colour: far plots drawn as rows of vines on pale soil. */
  uVines: { value: 0 }, uVineLeaf: { value: new THREE.Color() },
  /** How far the greens are pulled to the region's: 0 none, 1 their hue and saturation entirely. */
  uRetint: { value: 0.8 },
  /** The crags' and cliffs' rock: the region's stone (pack `build.stone.rock`), grey-brown by default. */
  uRock: { value: new THREE.Color() },
};
let groundReady = false;
/** Fill GROUND with the Atlantic November (before any region's), once. */
export function groundDefaults(): void {
  if (groundReady) return; groundReady = true;
  const c = groundColours(null);
  GROUND.uGrass.value.copy(c.grass); GROUND.uGrassLush.value.copy(c.lush); GROUND.uGrassDry.value.copy(c.dry);
  GROUND.uSoil.value.copy(c.soil); GROUND.uPlot.value.copy(c.plot); GROUND.uArable.value = c.arable;
  GROUND.uVines.value = c.vines; GROUND.uVineLeaf.value.copy(c.vineLeaf);
  GROUND.uRock.value.copy(rockColour());
}
/** The region's rock (a pack's `build.stone.rock` token), else the grey-brown crag colour everywhere else has. */
export const rockColour = (name?: string): THREE.Color => (name ? mapColor(name, '#77705f') : mapColor('cover-rock', '#77705f'));

const tok = (n: string, f: string) => mapColor(n, f);
const GRASS: Record<Land['grass'], () => THREE.Color> = {
  atlantic: () => tok('grass-atlantic', '#5d7646'), continental: () => tok('grass-continental', '#67783f'),
  mediterranean: () => tok('grass-mediterranean', '#77784a'), alpine: () => tok('grass-alpine', '#5f7f43'),
};
export interface GroundColours { grass: THREE.Color; lush: THREE.Color; dry: THREE.Color; soil: THREE.Color; plot: THREE.Color; arable: number; vines: number; vineLeaf: THREE.Color }

/** The grass, its patches, the soil and the far plots for a land (null: an Atlantic November). */
export function groundColours(land: Land | null): GroundColours {
  const grass = GRASS[land?.grass ?? 'atlantic']().clone();
  if (land) {
    grass.lerp(tok('grass-fresh', '#79963f'), land.fresh * 0.45);
    grass.lerp(tok('grass-dry', '#a59368'), land.dry * 0.8);
    grass.lerp(tok('grass-dormant', '#8a8461'), land.dormant * 0.88);
  }
  const lush = grass.clone().multiplyScalar(0.84).lerp(tok('grass-fresh', '#79963f'), 0.12);
  const dry = grass.clone().lerp(tok('grass-dry', '#a59368'), 0.35);
  const soil = soilOf(land).lerp(tok('soil-dry', '#a48d6c'), land ? Math.min(1, land.dry * 1.3) : 0);
  // the far plots: the season's arable crops averaged, by their shares (vines apart: drawn as rows)
  const plot = new THREE.Color(0, 0, 0); let arable = 0;
  const f = land?.fields;
  if (f) for (const k of ['plough', 'cereal', 'ripe', 'stubble', 'rape', 'maize'] as FieldKind[]) {
    const w = f[k]; if (!w) continue; arable += w; plot.add(fieldFill(k, land!, grass).clone().multiplyScalar(w));
  }
  if (arable > 0) plot.multiplyScalar(1 / arable); else plot.copy(soil);
  return { grass, lush, dry, soil, plot, arable: f ? arable : 0.25, vines: f?.vines ?? 0, vineLeaf: land ? vineLeaf(land).lerp(tok('soil-dry', '#a48d6c'), 1 - Math.max(0.35, land.vineLeaf)) : tok('field-vine-bare', '#6e5a48').clone() };
}

/** The soil: the region's own (Land soil, pack `build.stone.soil`) or the brown everywhere else has. */
const soilOf = (land: Land | null): THREE.Color => (land?.soil ? tok(land.soil, '#6b5a44') : tok('soil', '#6b5a44')).clone();
/** A field kind's colour in a land, given its grass. */
export function fieldFill(kind: FieldKind, land: Land, grass: THREE.Color): THREE.Color {
  switch (kind) {
    case 'pasture': return grass.clone().lerp(tok('field-pale', '#8a9459'), 0.25);
    case 'ley': return grass.clone().lerp(tok('field-lush', '#5f8240'), 0.45);
    case 'meadow': return grass.clone().lerp(tok('field-meadow', '#7f8a4e'), 0.5);
    // (young winter cereal thin rows over its soil until spring: land.cerealCover)
    case 'cereal': return soilOf(land).lerp(tok('field-cereal', '#6c8a3a').clone().lerp(tok('field-corn', '#b4a159'), land.dry * 0.4), 0.25 + 0.75 * land.cerealCover);
    case 'ripe': return tok('field-corn', '#b4a159').clone();
    case 'stubble': return tok('field-stubble', '#a39a63').clone();
    case 'plough': return soilOf(land).lerp(tok('soil-dry', '#a48d6c'), Math.min(1, land.dry * 1.3));
    case 'rape': return tok('field-rape', '#c9b83a').clone();
    case 'maize': return tok('field-maize', '#5a7034').clone().lerp(tok('field-corn', '#b4a159'), Math.max(0, land.dry - 0.3));
    case 'vines': return tok('soil-dry', '#a48d6c').clone().lerp(vineLeaf(land), 0.35 * land.vineLeaf);
    case 'orchard': return grass.clone();
  }
}
/** The vines' leaves: bare wood, green, then gold and red. */
function vineLeaf(land: Land): THREE.Color {
  if (land.vineLeaf < 0.05) return tok('field-vine-bare', '#6e5a48').clone();
  return tok('field-vine', '#4c6a2c').clone().lerp(tok('field-vine-turn', '#a5702e'), land.vineTurn);
}

/** How a field is painted: its fill, and its pattern's lines (pitch m apart, width as a share of it, colour). */
export interface FieldPaint { fill: string; pitch: number; width: number; ink: string; dots?: { every: number; r: number; ink: string }; tramlines?: boolean; headland: boolean }
const css = (c: THREE.Color, a = 1) => (a >= 1 ? '#' + c.getHexString() : `rgba(${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)},${a})`);
/** The paint for a field picked by its own hash u (0 to 1) and v (0 to 1, its drills' spacing), or of the kind the map
 *  gives (a vineyard, an orchard, a meadow). */
export function fieldPaint(land: Land, grass: THREE.Color, u: number, v: number, mapped?: FieldKind): FieldPaint {
  const kind = mapped ?? pickField(land, u), fill = fieldFill(kind, land, grass);
  switch (kind) {
    case 'plough': return { fill: css(fill), pitch: 1.2 + v * 0.8, width: 0.4, ink: 'rgba(30,22,14,0.22)', headland: true };
    // (thin young rows: the soil between them shows darker until the crop closes over)
    case 'cereal': return { fill: css(fill), pitch: 2 + v * 2, width: 0.35, ink: `rgba(40,30,15,${(0.14 + 0.16 * (1 - land.cerealCover)).toFixed(2)})`, tramlines: true, headland: true };
    case 'ripe': return { fill: css(fill), pitch: 3 + v * 3, width: 0.3, ink: 'rgba(255,240,200,0.12)', tramlines: true, headland: true };
    case 'stubble': return { fill: css(fill), pitch: 4 + v * 3, width: 0.45, ink: 'rgba(90,75,40,0.16)', headland: true };
    case 'rape': return { fill: css(fill), pitch: 3 + v * 3, width: 0.3, ink: 'rgba(80,90,20,0.18)', tramlines: true, headland: true };
    case 'maize': return { fill: css(fill), pitch: 0.75, width: 0.45, ink: 'rgba(20,30,10,0.25)', headland: true };
    case 'vines': return { fill: css(fill), pitch: 2.4, width: 0.42, ink: css(vineLeaf(land), 0.55 + 0.4 * land.vineLeaf), headland: false };
    case 'orchard': return { fill: css(fill), pitch: 9, width: 0.3, ink: 'rgba(255,255,230,0.05)', dots: { every: 5.5, r: 1.9, ink: css(land.vineLeaf > 0.3 && land.vineTurn < 0.8 ? tok('field-orchard', '#3d5631') : tok('field-vine-bare', '#6e5a48'), 0.85) }, headland: false };
    case 'ley': return { fill: css(fill), pitch: 5 + v * 7, width: 0.5, ink: 'rgba(255,255,230,0.07)', headland: true };
    case 'meadow': return { fill: css(fill), pitch: 8 + v * 6, width: 0.5, ink: 'rgba(255,250,210,0.05)', headland: false };
    default: return { fill: css(fill), pitch: 9 + v * 6, width: 0.5, ink: 'rgba(40,50,25,0.06)', headland: false };
  }
}

/** A region's land style with its soil (pack `build.stone.soil`). */
const landStyle = (st?: { land?: LandStyle; stone?: { soil?: string } }): LandStyle => (st?.stone?.soil ? { ...st.land, soil: st.stone.soil } : st?.land ?? {});
/** The land at a point in the route's frame, by 5 km square: the climate there in the route's month, its region's style. */
export function landLookup(origin: LatLon, date: string, styleAt?: (x: number, z: number) => { land?: LandStyle; stone?: { soil?: string } }): (x: number, z: number, y?: number) => Land {
  const month = Number(date.slice(5, 7)) || 11, cache = new Map<string, Land>();
  return (x, z, y) => {
    const k = `${Math.floor(x / 5000)}_${Math.floor(z / 5000)}_${y === undefined ? '' : Math.round(y / 250)}`;
    let l = cache.get(k);
    if (!l) { const p = toLatLon(x, z, origin); l = landAt(month, p.lat, climateAt(p.lat, p.lon, month, y), landStyle(styleAt?.(x, z))); cache.set(k, l); }
    return l;
  };
}
