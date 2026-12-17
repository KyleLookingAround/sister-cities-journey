// Local culture on the walls, by rule (docs/decisions/ADR-2026-11-29-packs-and-tags.md): the culture packs'
// posters, graffiti, murals, painted phrases, club colours and shop signs (src/sim/packs.ts decides what goes where,
// seeded by where it stands), drawn here as flat quads on a canvas atlas (no images from anywhere: every letter and
// motif is painted on the canvas). Surfaces, each with its pack density:
//   cutting   the inner faces of a cutting's retaining walls, every 8 m slot
//   bridge    an overbridge's fascia over the line, both faces
//   hoarding  poster boards at the back of each platform, every 12 m where the platform's back isn't another track
//   subway    a station's subway walls (src/render/line/underpass.ts's plain stretches)
//   terrace / wall / shop   the world's buildings within reach of the line as their squares load (WorldDecals): the
//             backs of terraces and the sides of mills and sheds facing the line, and a fascia over unnamed shops
// Each is merged per 500 m chunk (or per square), one material, hidden beyond FAR_BY (Low keeps about half the slots). The atlas draws each decal once,
// when first wanted, and is uploaded once, when the line is built (then sealed): the buildings' decals are painted
// ahead from samples along the line, and a square loaded later reuses what's painted, so a phone never re-uploads
// it mid-journey. Nothing here allocates per frame or changes the journey.
import * as THREE from 'three';
import type { PlaceDef } from '../../sim/types.ts';
import { toLatLon, toXZ } from '../../sim/geo.ts';
import { Track } from '../../sim/route.ts';
import { decalFor, shopFor, unit, weekOf, type Context, type Decal, type LatLon, type Packs, type Spot } from '../../sim/packs.ts';
import { Builder, type LineCtx } from '../line/linekit.ts';
import { bridgeFrame } from '../line/landmarks.ts';
import { subwayWalls } from '../line/underpass.ts';
import { hallsOf } from '../line/tunnels.ts';
import { farLimit } from '../view/cull.ts';
import { mapColor } from '../palette.ts';
import { NIGHT } from '../scene.ts';
import { family } from './fonts.ts';
import { drawMotif, useMotifs } from './motifs.ts';
import { paintPoster, posterVariant } from './posters.ts';
import { paintGraffiti } from './graffiti.ts';
import { paintMural } from './murals.ts';
import type { WorldSquare, Piece } from '../world/tiles.ts';
import { SQUARE } from '../world/tiles.ts';

/** What the page gives the view to dress a place: the packs, and a point's context (its packs, the map round it,
 *  the date and the weather; `extra` the surface's own tags). */
export interface Decor {
  packs: Packs;
  at(p: LatLon, o?: { place?: string; extra?: string[] }): Context;
  quality: 'high' | 'low';
  /** The map's spots round the route (src/data/packs/spots/): the named pubs, chippies and venues by the line put their
   *  own names on the shopfront nearest them. */
  spots?: readonly Spot[];
}

/** m beyond which a chunk's decals aren't drawn, and the share of the packs' slots kept, by quality: Low is thinner
 *  and nearer (the owner: the extras must never cost a phone its frame rate). */
const FAR_BY = { high: 340, low: 160 }, KEEP_BY = { high: 1, low: 0.8 };
/** On the line's own walls (a cutting's, a bridge's, a viaduct's piers) paint is drawn bigger than the packs' size, as
 *  real pieces on rail walls run 5 to 15 m: a piece by this much, a throw-up, a mural and a phrase less. */
const railScale = (d: Decal) => (d.kind === 'graffiti' ? d.style === 'piece' ? 2.6 : d.style === 'throwup' ? 1.6 : d.style === 'tag' ? 1.3 : 1 : d.kind === 'mural' ? 1.8 : d.kind === 'phrase' ? 1.5 : 1);
const onRail = (d: Decal): Decal => { const k = railScale(d); return k === 1 ? d : { ...d, size: [d.size[0] * k, d.size[1] * k] }; };
/** Whether Low keeps this slot (a stable draw by its key). */
const kept = (decor: Decor, key: string) => KEEP_BY[decor.quality] >= 1 || unit(key + ':low') < KEEP_BY[decor.quality];
const PLATFORM_TOP = 0.915; // m over the rail (stations.ts)
/** The atlas's pixels per metre of each kind of decal (legible posters, broad paint). */
const PX: Record<string, number> = { poster: 150, notice: 150, billboard: 48, awning: 60, neon: 110, basket: 90, column: 70, graffiti: 84, phrase: 84, mural: 64, shop: 110 };

type XZ = { x: number; z: number };
type Rect = [number, number, number, number];

// ---- the atlas ----
/** A canvas the decals are painted on once each, shelf-packed; its texture shared by every decal mesh. */
export class DecalAtlas {
  readonly canvas: HTMLCanvasElement; readonly tex: THREE.CanvasTexture; readonly material: THREE.MeshLambertMaterial;
  private g: CanvasRenderingContext2D;
  private size: number; private scale: number; private farScale: number;
  private shelves: { y: number; h: number; x: number }[] = [];
  private cells = new Map<string, Rect | null>();
  private dirty = false; private sealed = false; private paperArea = 0;
  /** Where in the atlas the frames' solid colour is (u, v). */
  frameUv: [number, number] = [0, 0];
  constructor(quality: 'high' | 'low') {
    // a phone's (Low's) atlas is smaller and spends its pixels where they're seen up close: the posters, signs and
    // neon on platforms and shopfronts nearly as sharp as High's, the paint on far walls coarser (NEAR_KINDS)
    this.size = quality === 'high' ? 2048 : 1536; this.scale = quality === 'high' ? 1 : 0.85; this.farScale = quality === 'high' ? 1 : 0.45;
    this.canvas = document.createElement('canvas'); this.canvas.width = this.canvas.height = this.size;
    this.g = this.canvas.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(this.canvas); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 4;
    // lit by the sun like the wall under it, a little of its own light so it reads in a subway or at dusk
    this.material = new THREE.MeshLambertMaterial({ map: this.tex, alphaTest: 0.35, emissive: new THREE.Color(0xffffff), emissiveMap: this.tex, emissiveIntensity: 0.12, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    this.material.name = 'decals';
    // a decal whose u is GLOW over the atlas's is lit after dark (its own light up by the night): the map is read at the
    // u less GLOW, so a lit sign needs no other material or draw
    this.material.onBeforeCompile = sh => {
      sh.uniforms.uNight = NIGHT;
      sh.fragmentShader = 'uniform float uNight;\n' + sh.fragmentShader
        .replace('#include <map_fragment>', 'float dLit = step(3.5, vMapUv.x), dGlow = step(1.5, vMapUv.x) - dLit; vec2 dUv = vec2(vMapUv.x - dGlow * 2.0 - dLit * 4.0, vMapUv.y);\nvec4 sampledDiffuseColor = texture2D(map, dUv);\ndiffuseColor *= sampledDiffuseColor;')
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance *= texture2D(emissiveMap, dUv).rgb * (1.0 + dGlow * uNight * 11.0 + dLit * 6.0);');
    };
    this.material.customProgramCacheKey = () => 'decals-glow';
    // a solid cell in the boards' frame colour, so their frames and legs draw in the decals' own mesh (no draw of their own)
    {
      const at = this.place(12, 12)!, c = mapColor('hoarding-frame', '#2a2e33');
      this.g.fillStyle = `#${c.getHexString(THREE.SRGBColorSpace)}`; this.g.fillRect(at[0], at[1], 12, 12);
      const S = this.size; this.frameUv = [(at[0] + 6) / S, 1 - (at[1] + 6) / S]; this.dirty = true;
    }
    // (the checks and tools/atlas.mjs look at what's painted)
    (globalThis as { __decalAtlas?: DecalAtlas }).__decalAtlas = this;
  }
  /** The decal's uv rectangle (u0, v0 bottom-left, u1, v1), painting it the first time; null when the atlas is full,
   *  or sealed and it isn't painted. */
  rect(d: Decal, variant = 0): Rect | null {
    const key = cellKey(d, variant);
    const hit = this.cells.get(key); if (hit !== undefined) return hit;
    if (this.sealed) return null;
    const sc = NEAR_KINDS.includes(d.kind) ? this.scale : this.farScale, ppm = (PX[d.kind] ?? 80) * sc;
    let w = Math.round(d.size[0] * ppm), h = Math.round(d.size[1] * ppm);
    const k = Math.min(1, 512 * sc / w, 384 * sc / h); w = Math.max(8, Math.round(w * k)); h = Math.max(8, Math.round(h * k));
    // posters may take only their share, so the walls' paint and the shops' signs always find room
    const paper = PAPER.includes(d.kind);
    if (paper && this.paperArea + (w + 4) * (h + 4) > PAPER_SHARE * this.size * this.size) return null;
    const at = this.place(w + 4, h + 4);
    if (!at) { this.cells.set(key, null); return null; }
    if (paper) this.paperArea += (w + 4) * (h + 4);
    const [x, y] = at, g = this.g;
    g.save(); g.beginPath(); g.rect(x + 2, y + 2, w, h); g.clip(); g.translate(x + 2, y + 2);
    try { paint(g, d, w, h, variant); } catch { /* a drawing that fails leaves the cell clear */ }
    g.restore();
    const S = this.size, r: Rect = [(x + 2.5) / S, 1 - (y + 2 + h - 0.5) / S, (x + 2 + w - 0.5) / S, 1 - (y + 2.5) / S];
    this.cells.set(key, r); this.dirty = true;
    for (const k of [`${d.kind}|${d.kind === 'graffiti' ? d.style : ''}`, `${d.kind}|`]) { let l = this.byKind.get(k); if (!l) { l = []; this.byKind.set(k, l); } if (l.length < 40) l.push({ d, r }); }
    return r;
  }
  /** A decal's rect, or once the atlas is sealed and it isn't painted, one of the same kind (and form) that is: the
   *  one painted nearest where it stands (x, z), by the key among the nearest few, so a section of a long line built
   *  after the seal, or once the atlas is full, wears the paint of its own place, not of whichever section was built
   *  first. Returns the decal drawn with its rect. */
  rectOr(d: Decal, variant: number, key: string, x = NaN, z = NaN): { d: Decal; r: Rect } | null {
    const r = this.rect(d, variant), form = `${d.kind}|${d.kind === 'graffiti' ? d.style : ''}`;
    if (r) { if (Number.isFinite(x)) { let l = this.byPlace.get(form); if (!l) { l = []; this.byPlace.set(form, l); } l.push({ d, r, x, z }); } return { d, r }; }
    // (sealed, or full: either way a painted one of its kind, from the places nearest)
    const here = Number.isFinite(x) ? (this.byPlace.get(form) ?? (d.kind === 'graffiti' ? [...this.byPlace.entries()].filter(([k]) => k.startsWith('graffiti|')).flatMap(([, l]) => l) : [])) : [];
    if (here.length) {
      const near = here.map(p => ({ p, d2: (p.x - x) ** 2 + (p.z - z) ** 2 })).sort((a, b) => a.d2 - b.d2).slice(0, 3);
      const p = near[Math.floor(unit(key + ':alt') * near.length)]!.p; return { d: p.d, r: p.r };
    }
    const list = this.byKind.get(form) ?? this.byKind.get(`${d.kind}|`); if (!list?.length) return null;
    const p = list[Math.floor(unit(key + ':alt') * list.length)]!; return { d: p.d, r: p.r };
  }
  /** What's painted where it stands, by kind (and graffiti's form): rectOr's choice once the atlas is sealed. */
  private byPlace = new Map<string, { d: Decal; r: Rect; x: number; z: number }[]>();
  private byKind = new Map<string, { d: Decal; r: Rect }[]>();
  /** How much of the atlas is used, 0 to 1 (by its shelves' height). */
  fill(): number { const l = this.shelves[this.shelves.length - 1]; return l ? (l.y + l.h) / this.size : 0; }
  /** Whether the decal is painted (or can be, before the seal). */
  has(d: Decal, variant = 0): boolean {
    if (!this.sealed) return true;
    return !!this.cells.get(cellKey(d, variant));
  }
  private place(w: number, h: number): [number, number] | null {
    for (const s of this.shelves) if (h <= s.h && s.x + w <= this.size) { const x = s.x; s.x += w; return [x, s.y]; }
    const last = this.shelves[this.shelves.length - 1], y = last ? last.y + last.h : 0;
    if (y + h > this.size || w > this.size) return null;
    this.shelves.push({ y, h, x: w }); return [0, y];
  }
  /** Upload what's painted and paint no more: the line's built (a re-upload mid-journey stalls a phone). */
  seal(): void { if (this.dirty) this.tex.needsUpdate = true; this.dirty = false; this.sealed = true; }
}

/** A decal's cell in the atlas: everything its painting depends on. */
const cellKey = (d: Decal, variant: number) => `${d.kind}|${d.style}|${d.lines.join('/')}|${d.palette.join(',')}|${d.motif}|${d.size.join('x')}|${d.design ? `${d.design.genre}:${d.design.style}` : ''}|${d.hand ?? ''}|${d.parts ? d.parts.map(x => x.id + x.lines.join('/')).join('+') : ''}|${variant}`;
/** How much likelier a building's face is to carry paint by its distance from the line: three times within 35 m,
 *  twice within 60 m (decalFor keeps it under 0.85). */
const nearBoost = (d: number) => (d < 35 ? 3 : d < 60 ? 2 : 1);
/** The map's tags whose named places sign their shopfront. */
const NAMED = ['pub', 'chippy', 'venue'];
/** The kinds seen up close (on platforms, in subways, on shopfronts), painted sharper on Low. */
const NEAR_KINDS = ['poster', 'notice', 'shop', 'neon'];
/** The kinds printed on paper, and the share of the atlas they may fill. */
const PAPER = ['poster', 'notice', 'billboard'], PAPER_SHARE = 0.45;
/** A quad on a wall: its bottom middle at c, along the wall (unit), w by h, facing n, the atlas rect. */
function wallQuad(b: Builder, c: { x: number; y: number; z: number }, along: XZ, w: number, h: number, n: XZ, r: Rect, glow: boolean | 'always' = false): void {
  const hw = w / 2, ax = along.x * hw, az = along.z * hw, g = glow === 'always' ? GLOW * 2 : glow ? GLOW : 0;
  // seen from the front (looking along -n) the viewer's right is (n.z, -n.x): run the texture's u that way
  const s = (along.x * n.z - along.z * n.x) > 0 ? 1 : -1;
  const L = { x: c.x - ax * s, z: c.z - az * s }, Rr = { x: c.x + ax * s, z: c.z + az * s };
  b.faceN([{ x: L.x, y: c.y, z: L.z }, { x: Rr.x, y: c.y, z: Rr.z }, { x: Rr.x, y: c.y + h, z: Rr.z }, { x: L.x, y: c.y + h, z: L.z }], [n.x, 0, n.z], [[r[0] + g, r[1]], [r[2] + g, r[1]], [r[2] + g, r[3]], [r[0] + g, r[3]]]);
}
/** A quad sloping out from a wall (an awning): its top edge's middle at c on the wall, w along it, reaching `depth` out
 *  along n and dropping `drop`; the texture's top on the wall. */
function slopeQuad(b: Builder, c: { x: number; y: number; z: number }, along: XZ, w: number, depth: number, drop: number, n: XZ, r: Rect): void {
  const hw = w / 2, ax = along.x * hw, az = along.z * hw, s = (along.x * n.z - along.z * n.x) > 0 ? 1 : -1;
  const L = Math.hypot(depth, drop) || 1, nn: [number, number, number] = [n.x * drop / L, depth / L, n.z * drop / L];
  const ox = n.x * depth, oz = n.z * depth;
  b.faceN([{ x: c.x - ax * s + ox, y: c.y - drop, z: c.z - az * s + oz }, { x: c.x + ax * s + ox, y: c.y - drop, z: c.z + az * s + oz }, { x: c.x + ax * s, y: c.y, z: c.z + az * s }, { x: c.x - ax * s, y: c.y, z: c.z - az * s }], nn,
    [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]]);
}
/** m beyond which a shelter's posters aren't drawn. */
const ADSHEL_FAR = 45;
/** Adshel posters on a bus leg's shelters (src/render/traffic/bus.ts records each stop's frame on its group's userData.stops:
 *  x, z, its angle along the road, its foot's height and which side): a lit poster on each shelter's end panel facing the
 *  traffic, the packs' station posters (backlit, glowing at night), one mesh on the stops' group. */
export function shelterAdverts(stops: THREE.Group, decor: Decor, atlas: DecalAtlas, origin: LatLon): void {
  const frames = (stops.userData.stops ?? []) as { x: number; z: number; ang: number; y: number; side: number }[];
  if (!frames.length) return;
  const b = new Builder();
  for (const o of frames) {
    const cs = Math.cos(o.ang), sn = Math.sin(o.ang), at = (lx: number, lz: number) => ({ x: o.x + lx * cs + lz * o.side * sn, z: o.z - lx * sn + lz * o.side * cs });
    const c = at(-4.06, 0.55), key = `adshel:${Math.round(c.x)}:${Math.round(c.z)}`;
    const d = decalFor(decor.packs, decor.at(toLatLon(c.x, c.z, origin), { extra: ['station'] }), 'hoarding', key); if (!d || d.kind === 'notice') continue;
    const got = atlas.rectOr(d, variantOf(d, c.x, c.z, false, key), key, c.x, c.z); if (!got) continue;
    const [w, h] = fit(got.d, 0.82, 1.3);
    wallQuad(b, { x: c.x, y: o.y + 0.7, z: c.z }, { x: o.side * sn, z: o.side * cs }, w, h, { x: -cs, z: sn }, got.r, true);
  }
  // hidden beyond ADSHEL_FAR: a station's or a stop's posters only cost a draw near it
  const m = b.mesh(atlas.material, 'adshels'); if (m) { m.renderOrder = 1; farLimit(m, ADSHEL_FAR); stops.add(m); }
}
/** Whether another building of the square (3 m tall or more) stands on the sight line from a face to the line's nearest
 *  point: a big wall beyond REACH carries art only where it's seen across open ground (a park, a yard, the throat). */
function hidden(pieces: Piece[], self: Piece, face: XZ, lx: number, lz: number): boolean {
  const vx = lx - face.x, vz = lz - face.z, L2 = vx * vx + vz * vz || 1;
  for (const q of pieces) {
    if (q === self || q.lift > 0.5 || q.h < 3) continue;
    const t = ((q.x - face.x) * vx + (q.z - face.z) * vz) / L2; if (t < 0.04 || t > 0.97) continue;
    const ex = face.x + vx * t - q.x, ez = face.z + vz * t - q.z, r = q.ring ? ringRadius(q) : Math.max(q.w, q.d) / 2;
    if (ex * ex + ez * ez < r * r) return true;
  }
  return false;
}
/** How far an outline building reaches from its middle (most of the way to its farthest corner), measured once. */
const RING_R = new WeakMap<Piece, number>();
function ringRadius(q: Piece): number {
  let r = RING_R.get(q); if (r !== undefined) return r;
  r = 0; const g = q.ring!; for (let i = 0; i + 1 < g.length; i += 2) r = Math.max(r, Math.hypot(g[i]! - q.x, g[i + 1]! - q.z));
  RING_R.set(q, r * 0.8); return r * 0.8;
}
/** Append a builder's geometry to another's, every vertex's uv set to one point (a solid cell of the atlas). */
function mergeInto(dst: Builder, src: Builder, uv: [number, number]): void {
  const base = dst.count;
  for (const v of src.pos) dst.pos.push(v);
  for (const v of src.nor) dst.nor.push(v);
  for (let i = 0; i < src.count; i++) dst.uv.push(uv[0], uv[1]);
  for (const i of src.idx) dst.idx.push(i + base);
}
/** Two upright panes crossed at their middle (c their foot), each drawn both ways: a basket or a bush seen from anywhere. */
function crossQuad(b: Builder, c: { x: number; y: number; z: number }, along: XZ, w: number, h: number, r: Rect): void {
  const across = { x: -along.z, z: along.x };
  for (const [a, n] of [[along, across], [across, along]] as const) for (const k of [-1, 1]) wallQuad(b, c, a, w, h, { x: n.x * k, z: n.z * k }, r);
}
/** A Litfaßsäule (an advertising column, Germany's and Austria's): a cylinder of `seg` sides, its posters' band wrapped
 *  round it (the decal's cell, its dark cap and foot painted in), r round and h tall, its foot at c. */
function column(b: Builder, c: { x: number; y: number; z: number }, r: number, h: number, rect: Rect, seg = 12): void {
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2, am = (a0 + a1) / 2;
    const u0 = rect[0] + (rect[2] - rect[0]) * (i / seg), u1 = rect[0] + (rect[2] - rect[0]) * ((i + 1) / seg);
    b.faceN([{ x: c.x + Math.cos(a0) * r, y: c.y, z: c.z + Math.sin(a0) * r }, { x: c.x + Math.cos(a1) * r, y: c.y, z: c.z + Math.sin(a1) * r }, { x: c.x + Math.cos(a1) * r, y: c.y + h, z: c.z + Math.sin(a1) * r }, { x: c.x + Math.cos(a0) * r, y: c.y + h, z: c.z + Math.sin(a0) * r }],
      [Math.cos(am), 0, Math.sin(am)], [[u0, rect[1]], [u1, rect[1]], [u1, rect[3]], [u0, rect[3]]]);
  }
  // a little dome on top, in the cap's colour (the cell's top row)
  const v = rect[3] - 0.001, u = (rect[0] + rect[2]) / 2;
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    b.face([{ x: c.x + Math.cos(a0) * r * 1.08, y: c.y + h, z: c.z + Math.sin(a0) * r * 1.08 }, { x: c.x, y: c.y + h + r * 0.5, z: c.z }, { x: c.x + Math.cos(a1) * r * 1.08, y: c.y + h, z: c.z + Math.sin(a1) * r * 1.08 }], [[u, v], [u, v], [u, v]]);
  }
}
/** What's added to a decal's u to mark it lit after dark (shop signs, neon, billboards), twice it for lit always (a metro
 *  hall's backlit frames): the material reads it back. */
const GLOW = 2;
/** Fit a decal into w by h m, keeping its shape; never larger than its own size. */
function fit(d: Decal, maxW: number, maxH: number): [number, number] {
  const k = Math.min(1, maxW / d.size[0], maxH / d.size[1]); return [d.size[0] * k, d.size[1] * k];
}

// ---- along the line ----
/** The decals along one rail leg: the cuttings' walls, the overbridges' faces, the stations' hoardings and subways. */
export function buildDecals(ctx: LineCtx, decor: Decor, atlas: DecalAtlas): THREE.Group {
  const g = new THREE.Group(); g.name = 'decals'; useMotifs(decor.packs);
  const chunks = new Map<THREE.Group, Builder>();
  const at = (x: number, z: number): Builder => { const k = ctx.chunk(x, z); let b = chunks.get(k); if (!b) { b = new Builder(); chunks.set(k, b); } return b; };
  const o = ctx.route.origin;
  // contexts cached by 50 m cell and surface: the packs and the map change slowly along the line
  const ctxs = new Map<string, Context>();
  const ctxAt = (x: number, z: number, use: string, place?: string): Context => {
    const key = `${Math.round(x / 50)},${Math.round(z / 50)},${use},${place ?? ''}`; let c = ctxs.get(key);
    if (!c) { c = decor.at(toLatLon(x, z, o), { ...(place ? { place } : {}), extra: [use] }); ctxs.set(key, c); }
    return c;
  };
  const slot = (x: number, z: number) => `${Math.round(x * 2) / 2},${Math.round(z * 2) / 2}`;
  const week = weekOf(ctx.route.date);
  const plats = Object.values(ctx.route.places).flatMap(p => (p.platforms ?? []).map(q => (q.outline ?? []).map(([lat, lon]) => ctx.xz(lat, lon)))).filter(q => q.length > 2);
  const onPlatform = (x: number, z: number) => plats.some(q => inPoly({ x, z }, q));

  // cuttings: the walls' inner faces, 3.4 m beyond the outermost track (landmarks.ts), every 8 m slot each side
  for (const f of ctx.leg.features.filter(x => x.kind === 'cutting')) {
    const step = 8, free = [-Infinity, -Infinity];
    for (let s = f.from; s < f.to - step; s += step) {
      const p = ctx.mainPath.at(s + step / 2), [l, r] = ctx.formation(s + step / 2), rail = ctx.railY(p.x, p.z), W = { x: -p.dz, z: p.dx };
      ([[l - 3.4, -1], [r + 3.4, 1]] as const).forEach(([o0, dir], i) => {
        if (s < free[i]!) return;
        let off: number = o0; while (onPlatform(p.x + W.x * off, p.z + W.z * off) && Math.abs(off) < 40) off += dir * 0.5;
        if (off !== o0) return;   // behind a platform: the hoardings' job
        const x = p.x + W.x * (off - dir * 0.24), z = p.z + W.z * (off - dir * 0.24);
        const key = `wall:${slot(x, z)}`; if (!kept(decor, key)) return;
        const d = decalFor(decor.packs, ctxAt(x, z, 'cutting'), 'cutting', key); if (!d) return;
        const got = atlas.rectOr(d, variantOf(d, x, z), key, x, z); if (!got) return;
        const [w, h] = fit(onRail(got.d), 12, 2.4), rect = got.r;
        const y = rail - 0.1 + Math.max(0, 2.5 - h) * unit(`y:${slot(x, z)}`) * 0.6;
        wallQuad(at(x, z), { x, y, z }, { x: p.dx, z: p.dz }, w, h, { x: -W.x * dir, z: -W.z * dir }, rect);
        free[i] = s + w + 1;
      });
    }
  }

  // overbridges: the fascia over the opening on both faces (the band between the soffit and the parapet, or over an
  // arch's crown), and the abutments' faces beside the opening
  for (const f of ctx.leg.features.filter(x => x.kind === 'overbridge')) {
    const B = bridgeFrame(ctx, f), crown = B.isArch ? B.rail + 4.5 : B.soffit;
    for (const e of [-1, 1]) {
      const face = { x: B.C.x + B.T.x * e * (B.deckW / 2 + 0.03), z: B.C.z + B.T.z * e * (B.deckW / 2 + 0.03) }, n = { x: B.T.x * e, z: B.T.z * e };
      const band = B.top - crown - 0.25;
      if (band > 0.5) {
        const d = kept(decor, `bridge:${slot(face.x, face.z)}`) ? decalFor(decor.packs, ctxAt(face.x, face.z, 'bridge'), 'bridge', `bridge:${slot(face.x, face.z)}`) : null;
        const got = d ? atlas.rectOr(d, 0, `bridge:${slot(face.x, face.z)}`, face.x, face.z) : null;
        if (got) { const [w, h] = fit(onRail(got.d), B.inner * 0.9, band), rect = got.r; if (rect) wallQuad(at(face.x, face.z), { x: face.x, y: crown + 0.1 + (band - h) / 2, z: face.z }, B.R, w, h, n, rect); }
      }
      // beside the opening: what's left of the face either side, if there's room for a tag
      const side = (B.across - B.inner) / 2;
      if (side > 1.2) for (const k of [-1, 1]) {
        const c = { x: face.x + B.R.x * k * (B.inner / 2 + side / 2), z: face.z + B.R.z * k * (B.inner / 2 + side / 2) };
        if (!kept(decor, `abut:${slot(c.x, c.z)}`)) continue;
        const d = decalFor(decor.packs, ctxAt(c.x, c.z, 'bridge'), 'bridge', `abut:${slot(c.x, c.z)}`); if (!d || d.kind === 'mural') continue;
        const got = atlas.rectOr(d, variantOf(d, c.x, c.z), `abut:${slot(c.x, c.z)}`, c.x, c.z); if (!got || got.d.kind === 'mural') continue;
        const [w, h] = fit(onRail(got.d), side - 0.4, 2.6), rect = got.r; if (rect) wallQuad(at(c.x, c.z), { x: c.x, y: B.rail + 0.4, z: c.z }, B.R, w, h, n, rect);
      }
    }
  }

  // viaducts: the piers' outer faces at the foot of each arch, both sides (seen from the streets and lines under them
  // and as a train curves on to one), every pier with its slot
  for (const f of ctx.leg.features.filter(x => x.kind === 'viaduct')) {
    const len = f.to - f.from; if (len < 30) continue;
    const n = typeof f.detail?.arches === 'number' ? f.detail.arches : Math.max(1, Math.round(len / 10.5)), span = len / n;
    for (let i = 1; i < n; i++) {
      const sp = f.from + i * span, p = ctx.mainPath.at(sp), [l, r] = ctx.formation(sp), W = { x: -p.dz, z: p.dx };
      const pier = Math.max(1.6, span * 0.16);
      for (const [o0, dir] of [[l - 2.45, -1], [r + 2.45, 1]] as const) {
        const x = p.x + W.x * o0, z = p.z + W.z * o0, g0 = ctx.ground.heightAt(x, z), deck = ctx.railY(p.x, p.z) - 0.65;
        if (deck - g0 < 5) continue;
        const key = `pier:${slot(x, z)}`; if (!kept(decor, key)) continue;
        const d = decalFor(decor.packs, ctxAt(x, z, 'bridge'), 'bridge', key); if (!d || d.kind === 'mural') continue;
        // a pier's face is narrow: the paint wraps on to the spandrel's foot either side, so allow the pier and a bit
        const got = atlas.rectOr(d, variantOf(d, x, z), key, x, z); if (!got || got.d.kind === 'mural') continue;
        const [w, h] = fit(onRail(got.d), pier + span * 0.35, Math.min(3, deck - g0 - 3)), rect = got.r;
        wallQuad(at(x, z), { x: x + W.x * dir * 0.03, y: g0 + 0.3, z: z + W.z * dir * 0.03 }, { x: p.dx, z: p.dz }, w, h, { x: W.x * dir, z: W.z * dir }, rect);
      }
    }
  }

  // a metro's underground halls: a 4 by 3 m poster in a frame on both walls between each pair of name plates (as on the
  // Paris Métro's curved walls), from the packs' big boards
  for (const [h0, h1] of hallsOf(ctx.leg)) {
    let lo = 0, hi = 0; for (let s = h0; s <= h1; s += 10) { const [a, b] = ctx.formation(s); lo = Math.min(lo, Math.max(-6, a)); hi = Math.max(hi, Math.min(6, b)); }
    const L = lo - 6.0, R = hi + 6.0;
    for (let s = h0 + 14; s <= h1 - 10; s += 16) {
      const p = ctx.mainPath.at(s), rx = -p.dz, rz = p.dx, y = ctx.railY(p.x, p.z);
      for (const [o, dir] of [[L + 0.06, 1], [R - 0.06, -1]] as const) {
        const x = p.x + rx * o, z = p.z + rz * o, key = `hall:${slot(x, z)}:${week}`;
        const d = decalFor(decor.packs, ctxAt(x, z, 'station'), 'big', key); if (!d) continue;
        const got = atlas.rectOr(d, variantOf(d, x, z, false, key), key, x, z); if (!got) continue;
        const [w, h] = fit(got.d, 4, 2.6);
        wallQuad(at(x, z), { x, y: y + 1.35, z }, { x: p.dx, z: p.dz }, w, h, { x: rx * dir, z: rz * dir }, got.r, 'always');
      }
    }
  }

  // the stations: hoardings at the back of each platform, the subways' walls
  for (const [id, pl] of Object.entries(ctx.route.places)) {
    if (!pl.platforms?.length || decorated(ctx, id)) continue;
    const pts = pl.platforms.flatMap(p => p.outline ?? []).map(([lat, lon]) => ctx.xz(lat, lon));
    if (!pts.length || !pts.some(q => ctx.index.nearest(q.x, q.z, 40))) continue;
    markDecorated(ctx, id);
    hoardings(ctx, id, pl, decor, atlas, at, ctxAt, week);
    for (const wl of subwayWalls(ctx, pl, 1.4)) {
      if (!kept(decor, `subway:${slot(wl.x, wl.z)}`)) continue;
      const d = decalFor(decor.packs, ctxAt(wl.x, wl.z, 'subway', id), 'subway', `subway:${slot(wl.x, wl.z)}:${d0(wl.x)}:${week}`); if (!d) continue;
      const got = atlas.rectOr(d, variantOf(d, wl.x, wl.z), `subway:${slot(wl.x, wl.z)}`, wl.x, wl.z); if (!got) continue;
      const [w, h] = fit(got.d, 1.6, 1.5), rect = got.r;
      wallQuad(at(wl.x, wl.z), { x: wl.x + wl.nx * 0.02, y: wl.y + 0.45 + (1.5 - h) / 2, z: wl.z + wl.nz * 0.02 }, { x: wl.ux, z: wl.uz }, w, h, { x: wl.nx, z: wl.nz }, rect);
    }
  }

  for (const [chunk, b] of chunks) { const m = b.mesh(atlas.material, 'decals'); if (m) { farLimit(m, FAR_BY[decor.quality]); m.renderOrder = 1; chunk.add(m); } }
  return g;
}
const d0 = (x: number) => Math.round(x);
/** Graffiti tags and throw-ups come in a few hands, so the same name isn't painted identically everywhere; a poster's
 *  variant is its age and, where it's fly-posted or on a hoarding (`layered`), the bills beneath it (art/posters.ts). */
const variantOf = (d: Decal, x: number, z: number, layered = false, key = '') => (d.kind === 'graffiti' && (d.style === 'tag' || d.style === 'throwup' || d.style === 'piece') ? Math.floor(unit(`v:${Math.round(x)}:${Math.round(z)}`) * 3)
  : d.kind === 'poster' || d.kind === 'notice' || d.kind === 'billboard' ? posterVariant(key || `p:${Math.round(x)}:${Math.round(z)}`, layered && d.kind === 'poster') : 0);
/** The variants a decal may have been painted in. */
const VARIANTS = [0, 1, 2, 3, 4, 5];

/** The stations already decorated for a route (each by the first leg that draws it, as stations.ts does). */
const done = new WeakMap<object, Set<string>>();
const decorated = (ctx: LineCtx, id: string) => done.get(ctx.route)?.has(id) ?? false;
const markDecorated = (ctx: LineCtx, id: string) => { let s = done.get(ctx.route); if (!s) { s = new Set(); done.set(ctx.route, s); } s.add(id); };

/** Poster boards on the platforms: along each long edge of a platform's outline with no track beyond it (its back,
 *  not a face where trains stop), every 12 m where it's at least 3 m deep; and down the middle of an island at least
 *  6 m wide, every 24 m, back to back, each facing its track (not inside the station's buildings). A framed board on
 *  two legs, the poster facing across the platform to the track. The posters change weekly. */
function hoardings(ctx: LineCtx, id: string, pl: PlaceDef, decor: Decor, atlas: DecalAtlas, at: (x: number, z: number) => Builder,
  ctxAt: (x: number, z: number, use: string, place?: string) => Context, week: number): void {
  const polys = (pl.platforms ?? []).map(q => (q.outline ?? []).map(([lat, lon]) => ctx.xz(lat, lon))).filter(q => q.length > 2);
  const frame = new Builder(), posted: { d: Decal; v: number }[] = [];
  // the station's buildings on its platforms: no board inside one
  const blocks = (pl.structures ?? []).filter(st => st.kind === 'building' || st.kind === 'signalbox').map(st => st.outline.map(([lat, lon]) => ctx.xz(lat, lon))).filter(o => o.length > 2);
  for (const poly of polys) {
    // round the outline in 12 m steps (a curved platform's outline is many short edges), skipping the corners
    const n0 = poly.length, cum = [0];
    for (let e = 0; e < n0; e++) { const a = poly[e]!, b = poly[(e + 1) % n0]!; cum.push(cum[e]! + Math.hypot(b.x - a.x, b.z - a.z)); }
    const per = cum[n0]!;
    const along = (t: number) => {
      t = ((t % per) + per) % per; let e = 0; while (e < n0 - 1 && cum[e + 1]! < t) e++;
      const a = poly[e]!, b = poly[(e + 1) % n0]!, L = Math.max(1e-6, cum[e + 1]! - cum[e]!), f = (t - cum[e]!) / L;
      return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, ux: (b.x - a.x) / L, uz: (b.z - a.z) / L };
    };
    for (let t = 6; t < per; t += 12) {
      const q = along(t), q0 = along(t - 3), q1 = along(t + 3);
      if (q0.ux * q1.ux + q0.uz * q1.uz < 0.95) continue;   // a corner
      const ux = q.ux, uz = q.uz, px = q.x, pz = q.z;
      let nx = -uz, nz = ux; if (!inPoly({ x: px + nx * 0.6, z: pz + nz * 0.6 }, poly)) { nx = -nx; nz = -nz; }
      {
        // only along the platform (not its ends): the edge runs with the nearest track
        const nt = ctx.index.nearest(px, pz, 40); if (!nt || Math.abs(nt.dx * ux + nt.dz * uz) < 0.9) continue;
        // a track just beyond this edge: a face, where trains stop. On an island at least 6 m wide, a board down its
        // middle faces it (back to back with the other face's); else the back of the platform takes a board
        let inset = 0.45;
        if (ctx.index.nearest(px - nx * 1.6, pz - nz * 1.6, 2.2)) {
          let wdt = 0; while (wdt < 20 && inPoly({ x: px + nx * (wdt + 0.25), z: pz + nz * (wdt + 0.25) }, poly)) wdt += 0.25;
          if (wdt < 6 || t % 24 > 12) continue;
          inset = wdt / 2 - 0.04; nx = -nx; nz = -nz;
          const cx = px - nx * inset, cz = pz - nz * inset;
          if (!blocks.some(o => inPoly({ x: cx, z: cz }, o))) placeBoard(cx, cz, nx, nz, ux, uz);
          continue;
        }
        // a back takes a board only with no track in sight beyond it: a track further off than a face's (a platform drawn
        // narrower than its track's reach) would see the board's back
        if (ctx.index.nearest(px - nx * 1.6, pz - nz * 1.6, 10)) continue;
        if (!inPoly({ x: px + nx * 3, z: pz + nz * 3 }, poly)) continue;
        // every third board along a straight back is a 48-sheet (6 by 3 m), as on a real platform's back wall
        const qa = along(t - 3.6), qb = along(t + 3.6);
        if (t % 36 < 12 && qa.ux * qb.ux + qa.uz * qb.uz > 0.985 && placeBig(px + nx * inset, pz + nz * inset, nx, nz, ux, uz)) continue;
        placeBoard(px + nx * inset, pz + nz * inset, nx, nz, ux, uz);
      }
    }
  }
  // the station's buildings' walls where they face a platform: posters fixed to the wall every 5 m, a thin frame round
  for (const o of blocks) for (let e = 0; e < o.length; e++) {
    const a = o[e]!, b = o[(e + 1) % o.length]!, L = Math.hypot(b.x - a.x, b.z - a.z); if (L < 3) continue;
    const ux = (b.x - a.x) / L, uz = (b.z - a.z) / L, mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
    let nx = -uz, nz = ux; if (inPoly({ x: mx + nx * 0.3, z: mz + nz * 0.3 }, o)) { nx = -nx; nz = -nz; }
    for (let t = 2.5; t < L - 1.5; t += 5) {
      const px = a.x + ux * t, pz = a.z + uz * t;
      if (!polys.some(q => inPoly({ x: px + nx * 0.8, z: pz + nz * 0.8 }, q))) continue;
      placeBoard(px + nx * 0.06, pz + nz * 0.06, nx, nz, ux, uz, true);
      // a hanging basket from a bracket between every other pair of posters (the packs' basket density: Britain's stations)
      if (Math.round(t / 5) % 2 === 1) basket(px + ux * 2.5 + nx * 0.4, pz + uz * 2.5 + nz * 0.4, ux, uz, 2.55);
    }
  }
  /** A board at (x, z) facing (nx, nz), along (ux, uz): its poster from the packs, its frame on two legs (or fixed to a
   *  wall). */
  function placeBoard(x: number, z: number, nx: number, nz: number, ux: number, uz: number, onWall = false): void {
    // the platform's top over the nearest track's rail (the rail level is the line's, not the ground's off it)
    const near = ctx.index.nearest(x, z, 40); if (!near) return;
    const tp = ctx.tracks[near.t]!.path.at(near.s), top = ctx.railY(tp.x, tp.z) + PLATFORM_TOP;
    if (!kept(decor, `hoard:${id}:${Math.round(x)}:${Math.round(z)}`)) return;
    // a campaign runs along a few boards: boards within the same 30 m share their poster (and its age), as real ones do
    const gk = `hoard:${id}:${Math.round(x / 30)}:${Math.round(z / 30)}:${week}`;
    let d = decalFor(decor.packs, ctxAt(x, z, 'station', id), 'hoarding', gk), v = d ? variantOf(d, x, z, !onWall, gk) : 0;
    let rect = d ? atlas.rect(d, v) : null;
    // the atlas's paper share spent: a poster already up at this station
    if (d && !rect && posted.length) { const p = posted[Math.floor(unit(gk + ':again') * posted.length)]!; d = p.d; v = p.v; rect = atlas.rect(d, v); }
    // (none up here yet: any painted poster, so a board is never left out)
    if (d && !rect) { const got = atlas.rectOr(d, v, gk, x, z); if (got) { d = got.d; rect = got.r; } }
    if (!d || !rect) return;
    if (PAPER.includes(d.kind)) posted.push({ d, v });
    const [w, h] = fit(d, 1.2, 1.7);
    const n = { x: nx, z: nz }, y = top + (onWall ? 0.9 : 0.75);
    // the frame: a dark board a little bigger than the poster, on two legs
    frame.box(x - n.x * 0.04, y + h / 2, z - n.z * 0.04, ux, uz, w + 0.12, h + 0.12, 0.05);
    if (!onWall) for (const k of [-1, 1]) frame.box(x - n.x * 0.04 + ux * k * (w / 2 - 0.05), top + 0.38, z - n.z * 0.04 + uz * k * (w / 2 - 0.05), ux, uz, 0.06, 0.76, 0.06);
    wallQuad(at(x, z), { x: x + n.x * 0.005, y, z: z + n.z * 0.005 }, { x: ux, z: uz }, w, h, n, rect);
  }
  /** A hanging basket at (x, z), its foot `up` over the platform: the packs' basket for the season, two crossed panes. */
  function basket(x: number, z: number, ux: number, uz: number, up: number): void {
    const near = ctx.index.nearest(x, z, 40); if (!near) return;
    const tp = ctx.tracks[near.t]!.path.at(near.s), top = ctx.railY(tp.x, tp.z) + PLATFORM_TOP;
    const key = `basket:${id}:${Math.round(x)}:${Math.round(z)}`;
    const d = decalFor(decor.packs, ctxAt(x, z, 'station', id), 'basket', key); if (!d) return;
    const rect = atlas.rect(d); if (!rect) return;
    crossQuad(at(x, z), { x, y: top + up, z }, { x: ux, z: uz }, 0.75, 0.9, rect);
  }
  /** A 48-sheet board: the packs' billboard for a station (`big` in their uses), 6 by 3 m on two posts. */
  function placeBig(x: number, z: number, nx: number, nz: number, ux: number, uz: number): boolean {
    const near = ctx.index.nearest(x, z, 40); if (!near) return false;
    const tp = ctx.tracks[near.t]!.path.at(near.s), top = ctx.railY(tp.x, tp.z) + PLATFORM_TOP;
    const gk = `big:${id}:${Math.round(x / 40)}:${Math.round(z / 40)}:${week}`;
    const d = decalFor(decor.packs, ctxAt(x, z, 'station', id), 'big', gk); if (!d) return false;
    const rect = atlas.rect(d, variantOf(d, x, z, false, gk)); if (!rect) return false;
    const [w, h] = fit(d, 6, 3), n = { x: nx, z: nz }, y = top + 0.8;
    frame.box(x - n.x * 0.05, y + h / 2, z - n.z * 0.05, ux, uz, w + 0.2, h + 0.2, 0.08);
    for (const k of [-1, 1]) frame.box(x - n.x * 0.06 + ux * k * (w / 2 - 0.4), top + 0.4, z - n.z * 0.06 + uz * k * (w / 2 - 0.4), ux, uz, 0.12, 0.8, 0.12);
    wallQuad(at(x, z), { x: x + n.x * 0.01, y, z: z + n.z * 0.01 }, { x: ux, z: uz }, w, h, n, rect, true);
    return true;
  }
  // the frames into the decals' mesh of the station's chunk, every vertex on the atlas's solid frame cell
  if (frame.count && polys[0]?.[0]) { const c = polys[0][0]; mergeInto(at(c.x, c.z), frame, atlas.frameUv); }
}

// ---- the world's buildings by the line ----
/** Paint on the buildings by the line as the world's squares load (src/render/world.ts calls add and drop): each
 *  building within REACH of the line with a wall facing it gets a slot by its kind (a terrace's back, a mill's or a
 *  shed's side; a shop's front gets a fascia sign from the packs, where the map has no name for it). */
export class WorldDecals {
  readonly group = new THREE.Group();
  private squares = new Map<string, THREE.Mesh>();
  /** Each loaded square's buildings, for the sight lines of the big walls beyond REACH (`hidden`). */
  private pieces = new Map<string, Piece[]>();
  private tracks: Track[];
  // (a big wall, a gable end or a mill's side, carries a mural or a billboard further out: they read from the seat at 150 m)
  private static REACH = 80; private static BIG_REACH = 150;
  /** What's painted ahead for the buildings, by use, at samples along the line: what a square loaded after the atlas
   *  is sealed draws from (the nearest sample's). */
  private painted: { x: number; z: number; use: string; d: Decal }[] = [];
  /** The named places' signs painted ahead, where they stand. */
  private named: { x: number; z: number; d: Decal }[] = [];
  constructor(private route: import('../../sim/types.ts').RouteDef, private decor: Decor, private atlas: DecalAtlas, private ground: { heightAt(x: number, z: number): number }) {
    this.group.name = 'world-decals'; useMotifs(decor.packs);
    this.tracks = route.legs.filter(l => l.kind === 'rail').map(l => new Track((l as { track: [number, number][] }).track, route.origin));
  }
  /** Paint ahead, before the line's own decals (so they can't crowd the buildings out) and before the atlas is sealed:
   *  every 400 m along the line a few of each use's decals and a shop sign, up to about half the atlas. */
  prepaint(): void {
    const o = this.route.origin;
    // the named pubs, chippies and venues within reach of the line, nearest first, their signs painted ahead
    const named = (this.decor.spots ?? []).filter(sp => sp.name && NAMED.includes(sp.tag)).map(sp => { const q = toXZ(sp.lat, sp.lon, o); return { sp, x: q.x, z: q.z, near: this.nearLine(q.x, q.z) }; })
      .filter(n => n.near).sort((a, b) => a.near!.d - b.near!.d).slice(0, 28);
    for (const n of named) { const d = namedSign(n.sp.tag, n.sp.name!); if (this.atlas.rect(d)) this.named.push({ x: n.x, z: n.z, d }); }
    for (const t of this.tracks) for (let s = 0; s < t.length; s += 400) {
      const p = t.at(s);
      for (const use of ['shop', 'awning', 'neon', 'basket', 'column', 'cutting', 'bridge', 'terrace', 'gable', 'wall', 'hoarding']) {
        // (at most about half the atlas: the line's stations and walls paint after)
        if (this.atlas.fill() > 0.5) return;
        const ctx = this.decor.at(toLatLon(p.x, p.z, o), { extra: [use] });
        for (let k = 0, n = 0; k < 16 && n < (['shop', 'awning', 'neon', 'basket', 'column', 'gable'].includes(use) ? 1 : 3); k++) {
          const d = this.decalOf(use, ctx, `pre:${Math.round(p.x)},${Math.round(p.z)}:${k}`, 5, true); if (!d) continue;
          if (this.atlas.rect(d, d.kind === 'graffiti' ? k % 3 : PAPER.includes(d.kind) ? k % 6 : 0)) { this.painted.push({ x: p.x, z: p.z, use, d }); n++; }
        }
      }
    }
  }
  /** A building's decal for a use: a shop's sign from the packs (on `always`, whatever the density), else the packs'. */
  private decalOf(use: string, ctx: Context, k: string, faceW: number, always = false, near = 1): Decal | null {
    if (use === 'shop') {
      if (!always && unit(k + ':on') > 0.8) return null;
      const s = shopFor(this.decor.packs, ctx, k); if (!s) return null;
      return { kind: 'shop', style: s.style, lines: [s.name], palette: s.palette, motif: s.font, size: [Math.max(2.5, Math.min(faceW - 0.4, 5.5)), 0.75], id: 'shop:' + s.name, lang: ctx.lang };
    }
    if (use === 'column') { if (!always) return this.columnOf(ctx, k); for (let i = 0; i < 8; i++) { const d = this.columnOf(ctx, `${k}:${i}`); if (d) return d; } return null; }
    if (always) { for (let i = 0; i < 8; i++) { const d = decalFor(this.decor.packs, ctx, use, `${k}:${i}`); if (d) return d; } return null; }
    return decalFor(this.decor.packs, ctx, use, k, near);
  }
  /** A painted decal for a use near (x, z), by the key (when the packs' own choice isn't painted). */
  private paintedNear(use: string, x: number, z: number, k: string): Decal | null {
    let best = Infinity; for (const p of this.painted) if (p.use === use) best = Math.min(best, Math.hypot(p.x - x, p.z - z));
    const near = this.painted.filter(p => p.use === use && Math.hypot(p.x - x, p.z - z) < best + 1);
    return near.length ? near[Math.floor(unit(k + ':pick') * near.length)]!.d : null;
  }
  /** The nearest point of the line: its offset (m, negative left), chainage and direction there; null beyond reach. */
  private nearLine(x: number, z: number, reach = WorldDecals.REACH): { dx: number; dz: number; d: number; px: number; pz: number } | null {
    let best: { dx: number; dz: number; d: number; px: number; pz: number } | null = null;
    for (const t of this.tracks) {
      const n = t.nearest(x, z, reach); const d = Math.abs(n.offset); if (d > reach || (best && d >= best.d)) continue;
      const p = t.at(n.s); best = { dx: p.dx, dz: p.dz, d, px: p.x, pz: p.z };
    }
    return best;
  }
  add(key: string, sq: WorldSquare): void {
    if (this.squares.has(key)) return;
    const [i, j] = key.split('_').map(Number) as [number, number];
    this.pieces.set(key, sq.pieces);
    // (the buildings that can stand between a big wall and the line: this square's and its loaded neighbours')
    const round: Piece[][] = []; for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) { const ps = this.pieces.get(`${i + a}_${j + c}`); if (ps) round.push(ps); }
    // a square wholly out of reach: nothing to do
    const cx = (i + 0.5) * SQUARE - 500, cz = (j + 0.5) * SQUARE - 500;
    const out = SQUARE * 0.75 + WorldDecals.BIG_REACH; if (!this.tracks.some(t => Math.abs(t.nearest(cx, cz, out).offset) < out)) return;
    const b = new Builder(), o = this.route.origin, farArt: number[][] = [];
    // each named place's sign goes on the shop nearest it in this square (within 25 m)
    const signOf = new Map<Piece, Decal>();
    for (const n of this.named) {
      let best: Piece | null = null, bd = 25;
      for (const pc of sq.pieces) if (pc.kind === 'r' && !pc.ring) { const dd = Math.hypot(pc.x - n.x, pc.z - n.z); if (dd < bd && !signOf.has(pc)) { bd = dd; best = pc; } }
      if (best) signOf.set(best, n.d);
    }
    let columned = false;
    for (const pc of sq.pieces) {
      if (pc.lift > 0.5) continue;
      // the backs of houses (terraces, semis, detached), the walls of sheds, mills, garages, flats, offices and the rest, a shop's front
      const use = pc.kind === 't' || pc.kind === 's' || pc.kind === 'h' ? 'terrace' : 'migyaocx'.includes(pc.kind) ? 'wall' : pc.kind === 'r' ? 'shop' : null;
      if (!use) continue;
      const near = this.nearLine(pc.x, pc.z, use === 'shop' ? WorldDecals.REACH : WorldDecals.BIG_REACH); if (!near) continue;
      const far = near.d > WorldDecals.REACH; if (far && pc.h < 4.5) continue;
      const face = pc.ring ? facingRing(pc.ring, near.px, near.pz) : facing(pc, near.px - pc.x, near.pz - pc.z, use === 'shop'); if (!face || (far && (face.w < 6 || round.some(ps => hidden(ps, pc, face, near.px, near.pz))))) continue;
      const ctx = this.decor.at(toLatLon(face.x, face.z, o), { extra: [use] });
      const k = `bld:${Math.round(face.x)},${Math.round(face.z)}`; if (!kept(this.decor, k)) continue;
      // the nearer the line, the likelier a face carries something (NEAR_BOOST), so the walls in view from the seat do
      // (a big wall beyond REACH is a `gable` slot: the packs' murals and billboards, what reads from that far)
      const slot = far ? 'gable' : use;
      let d = signOf.get(pc) ?? this.decalOf(slot, ctx, k, face.w, false, nearBoost(near.d));
      if (!d) continue;
      let variant = variantOf(d, face.x, face.z, use === 'wall', k);
      // once the atlas is sealed, what's painted: the packs' choice if it is, else one painted for this use near
      if (!this.atlas.has(d, variant)) {
        const alt = this.paintedNear(slot, face.x, face.z, k); if (!alt) continue;
        const v = VARIANTS.find(i => this.atlas.has(alt, i)); if (v === undefined) continue;
        d = alt; variant = v;
      }
      // beyond REACH only what reads from that far
      if (far && d.kind !== 'mural' && d.kind !== 'billboard') continue;
      const ground = this.ground.heightAt(face.x, face.z);
      // a billboard only on a wall broad and tall enough for it, its foot well off the ground
      const bill = d.kind === 'billboard'; if (bill && (face.w < 5 || pc.h < 4.2)) continue;
      const maxH = use === 'shop' ? 0.75 : bill ? Math.min(3, pc.h - 1.6) : d.kind === 'mural' ? Math.min(7, pc.h - 0.8) : Math.min(3, pc.h - 0.8);
      // a mural fills a gable end facing the line; paint on a wall is a rail wall's size
      const big: Decal = use === 'shop' || bill ? d : d.kind === 'mural' ? { ...d, size: [d.size[0] * 2.4, d.size[1] * 2.4] } : onRail(d);
      const [w, h] = use === 'shop' ? [Math.min(d.size[0], face.w - 0.4), d.size[1]] : fit(big, face.w - 0.8, maxH); if (w < 0.6 || h < 0.3) continue;
      const rect = this.atlas.rect(d, variant); if (!rect) continue;
      const slide = use === 'shop' ? 0 : (unit(k + ':x') - 0.5) * Math.max(0, face.w - w - 0.8);
      const y = use === 'shop' ? ground + Math.min(pc.h - 0.9, 3.1) : bill ? ground + Math.min(pc.h - h - 0.3, 2.2) : ground + 0.35 + Math.max(0, Math.min(maxH, 2.6) - h) * unit(k + ':y') * 0.5;
      wallQuad(b, { x: face.x + face.ax * slide + face.nx * 0.03, y, z: face.z + face.az * slide + face.nz * 0.03 }, { x: face.ax, z: face.az }, w, h, { x: face.nx, z: face.nz }, rect, use === 'shop' || bill);
      if (far) farArt.push([face.x, y + h / 2, face.z, near.px, near.pz]);
      if (use === 'shop') this.shopfront(b, ctx, k, face, ground, y, w, d.style === 'pub');
      if (use === 'shop' && !columned) columned = this.litfass(b, ctx, k, face, ground);
    }
    const m = b.mesh(this.atlas.material, 'world-decals'); if (!m) return;
    // (the big walls' art beyond REACH, for the shots: where, and the line's nearest point it's seen from)
    m.userData.farArt = farArt;
    farLimit(m, FAR_BY[this.decor.quality]); m.renderOrder = 1; this.group.add(m); this.squares.set(key, m);
  }
  /** A shop's front below its sign: a striped awning sloping out over its window (the packs' awning density), and in a
   *  town centre's shops now and then a neon sign in the window, lit after dark. */
  private shopfront(b: Builder, ctx: Context, k: string, face: { x: number; z: number; ax: number; az: number; nx: number; nz: number; w: number }, ground: number, signY: number, signW: number, pub = false): void {
    const along = { x: face.ax, z: face.az }, n = { x: face.nx, z: face.nz };
    // a pub's hanging baskets either side of its sign (the packs' basket density and season)
    if (pub) {
      const bk = this.painted1('basket', decalFor(this.decor.packs, ctx, 'basket', k + ':basket'), face.x, face.z, k), r = bk && this.atlas.rect(bk.d, bk.v);
      if (r) for (const e of [-1, 1]) { const off = e * (signW / 2 + 0.4); crossQuad(b, { x: face.x + face.ax * off + n.x * 0.45, y: signY - 0.5, z: face.z + face.az * off + n.z * 0.45 }, along, 0.7, 0.85, r); }
    }
    const aw = this.painted1('awning', decalFor(this.decor.packs, ctx, 'awning', k + ':awn'), face.x, face.z, k);
    if (aw) {
      const w = Math.min(signW, face.w - 0.4), rect = this.atlas.rect(aw.d, aw.v);
      if (rect && signY - ground > 2.6) slopeQuad(b, { x: face.x + n.x * 0.04, y: signY - 0.04, z: face.z + n.z * 0.04 }, along, w, 1.15, 0.62, n, rect);
    }
    const town = ['shopping', 'pub', 'chippy', 'venue', 'student'].some(t => ctx.tags.has(t));
    if (!town && unit(k + ':neon-out') > 0.25) return;
    const ne = this.painted1('neon', decalFor(this.decor.packs, ctx, 'neon', k + ':neon'), face.x, face.z, k);
    if (!ne) return;
    const [w, h] = fit(ne.d, 1.3, 0.6), rect = this.atlas.rect(ne.d, ne.v); if (!rect) return;
    const side = (unit(k + ':nside') < 0.5 ? -1 : 1) * Math.max(0, face.w / 2 - w / 2 - 0.5) * 0.6;
    wallQuad(b, { x: face.x + face.ax * side + n.x * 0.05, y: ground + 1.25, z: face.z + face.az * side + n.z * 0.05 }, along, w, h, n, rect, true);
  }
  /** A Litfaßsäule on the pavement in front of a shop, where the packs have them (`column` density, a square's first
   *  shop by its hash): three of the place's posters round it. Whether one was placed. */
  private litfass(b: Builder, ctx: Context, k: string, face: { x: number; z: number; nx: number; nz: number }, ground: number): boolean {
    const d = this.painted1('column', this.columnOf(ctx, k), face.x, face.z, k); if (!d) return false;
    const rect = this.atlas.rect(d.d, d.v); if (!rect) return false;
    const x = face.x + face.nx * 3.2, z = face.z + face.nz * 3.2;
    column(b, { x, y: this.ground.heightAt(x, z) - 0.05, z }, 0.62, 3.0, rect);
    return true;
  }
  /** A column's decal: three posters from the packs' wall posters round it, or null where the packs have none here. */
  private columnOf(ctx: Context, k: string): Decal | null {
    const c = decalFor(this.decor.packs, ctx, 'column', k + ':col'); if (!c) return null;
    const parts: Decal[] = [];
    for (let i = 0; i < 12 && parts.length < 3; i++) { const p = decalFor(this.decor.packs, ctx, 'hoarding', `${k}:colp:${i}`); if (p && p.kind === 'poster') parts.push(p); }
    return parts.length ? { ...c, kind: 'column', parts, size: [3.9, 3.0], id: 'column' } : null;
  }
  /** A decal for a use and its variant, if it's painted (or can be); once the atlas is sealed, one painted for the use near. */
  private painted1(use: string, d: Decal | null, x: number, z: number, k: string): { d: Decal; v: number } | null {
    if (!d) return null;
    if (this.atlas.has(d, 0)) return { d, v: 0 };
    const alt = this.paintedNear(use, x, z, k); return alt && this.atlas.has(alt, 0) ? { d: alt, v: 0 } : null;
  }
  drop(key: string): void { this.pieces.delete(key); const m = this.squares.get(key); if (!m) return; m.geometry.dispose(); m.removeFromParent(); this.squares.delete(key); }
  private lastLook = 0;
  /** Hide each square's decals beyond FAR_BY (looked at every 250 ms). */
  update(cam: THREE.Vector3): void {
    const now = performance.now(); if (now - this.lastLook < 250) return;   // cosmetic: when to look
    this.lastLook = now;
    for (const m of this.squares.values()) {
      const b = m.geometry.boundingSphere ?? (m.geometry.computeBoundingSphere(), m.geometry.boundingSphere!);
      m.visible = cam.distanceTo(b.center) - b.radius < FAR_BY[this.decor.quality];
    }
  }
}

/** The face of a rectangular building towards (vx, vz) (from its middle): the face's middle, its direction along and
 *  its outward normal, its width; only a face that looks at the line squarely enough (a shop: its front only). */
function facing(p: Piece, vx: number, vz: number, front: boolean): { x: number; z: number; ax: number; az: number; nx: number; nz: number; w: number } | null {
  const c = Math.cos(p.yaw), s = Math.sin(p.yaw), L = Math.hypot(vx, vz) || 1, ux = vx / L, uz = vz / L;
  // the four faces: along (c, s) w long, across (-s, c) d deep
  const faces = [
    { nx: -s, nz: c, half: p.d / 2, w: p.w, ax: c, az: s, f: 1 }, { nx: s, nz: -c, half: p.d / 2, w: p.w, ax: c, az: s, f: -1 },
    { nx: c, nz: s, half: p.w / 2, w: p.d, ax: -s, az: c, f: 0 }, { nx: -c, nz: -s, half: p.w / 2, w: p.d, ax: -s, az: c, f: 0 },
  ];
  let best = null, bd = 0.55;
  for (const f of faces) {
    if (front && (f.f === 0 || f.f !== p.front)) continue;
    const dot = f.nx * ux + f.nz * uz; if (dot > bd && f.w > 2.2) { bd = dot; best = f; }
  }
  if (!best) return null;
  return { x: p.x + best.nx * best.half, z: p.z + best.nz * best.half, ax: best.ax, az: best.az, nx: best.nx, nz: best.nz, w: best.w };
}

/** The edge of a building's outline (x, z pairs) that looks at the point (px, pz) most squarely and is at least 2.2 m
 *  long, the longest such: its middle, its direction, its outward normal and its length; null if none faces it. */
function facingRing(r: Float32Array, px: number, pz: number): { x: number; z: number; ax: number; az: number; nx: number; nz: number; w: number } | null {
  const n = r.length / 2; if (n < 3) return null;
  const poly: XZ[] = []; for (let i = 0; i < n; i++) poly.push({ x: r[i * 2]!, z: r[i * 2 + 1]! });
  let best: { x: number; z: number; ax: number; az: number; nx: number; nz: number; w: number } | null = null, score = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, x0 = r[i * 2]!, z0 = r[i * 2 + 1]!, x1 = r[j * 2]!, z1 = r[j * 2 + 1]!, L = Math.hypot(x1 - x0, z1 - z0); if (L < 2.2) continue;
    const ax = (x1 - x0) / L, az = (z1 - z0) / L, mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
    // the outward side: the one whose point just off the edge isn't inside the outline
    const o = inPoly({ x: mx - az * 0.3, z: mz + ax * 0.3 }, poly) ? -1 : 1, nx = -az * o, nz = ax * o;
    const vx = px - mx, vz = pz - mz, vl = Math.hypot(vx, vz) || 1, dot = (nx * vx + nz * vz) / vl;
    if (dot > 0.55 && dot * L > score) { score = dot * L; best = { x: mx, z: mz, ax, az, nx, nz, w: L }; }
  }
  return best;
}
function inPoly(p: XZ, poly: XZ[]): boolean { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i]!, b = poly[j]!; if ((a.z > p.z) !== (b.z > p.z) && p.x < (b.x - a.x) * (p.z - a.z) / (b.z - a.z) + a.x) c = !c; } return c; }

// ---- painting ----
type G = CanvasRenderingContext2D;
const FALLBACK = ['#141414', '#f2f2f2', '#e2553a', '#2a3b8f'];
const col = (d: Decal, i: number) => d.palette[i] ?? d.palette[i % Math.max(1, d.palette.length)] ?? FALLBACK[i % 4]!;
/** A stable value in [0, 1) for this decal's drawing (its strokes' wobble, its drips). */
const wob = (d: Decal, v: number, i: number) => unit(`${d.id}:${d.lines.join()}:${v}:${i}`);

/** Set a font so the text fits w px wide, at most h px tall. */
function fitFont(g: G, text: string, w: number, h: number, style: string, family = SANS): number {
  let px = Math.max(6, Math.floor(h));
  g.font = `${style} ${px}px ${family}`; const m = g.measureText(text).width;
  if (m > w) { px = Math.max(6, Math.floor(px * w / m)); g.font = `${style} ${px}px ${family}`; }
  return px;
}
const SANS = family('sans'), SERIF = family('serif');

function paint(g: G, d: Decal, w: number, h: number, v: number): void {
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineCap = 'round';
  if (d.kind === 'poster' || d.kind === 'notice') return paintPoster(g, d, w, h, v);
  if (d.kind === 'billboard') return billboard(g, d, w, h, v);
  if (d.kind === 'shop') return shop(g, d, w, h);
  if (d.kind === 'awning') return awning(g, d, w, h);
  if (d.kind === 'neon') return neon(g, d, w, h);
  if (d.kind === 'basket') return basketArt(g, d, w, h);
  if (d.kind === 'column') return columnArt(g, d, w, h);
  if (d.kind === 'mural') return paintMural(g, d, w, h);
  if (d.style === 'club') return club(g, d, w, h);
  if (d.kind === 'phrase') return phrase(g, d, w, h, v);
  return paintGraffiti(g, d, w, h, v);
}
/** A roadside billboard: the advert in its panels' seams, inside a dark frame with a lit strip along the top. */
function billboard(g: G, d: Decal, w: number, h: number, v: number): void {
  const f = Math.max(2, Math.round(h * 0.05));
  g.fillStyle = '#23272b'; g.fillRect(0, 0, w, h);
  g.save(); g.translate(f, f); paintPoster(g, d, w - 2 * f, h - 2 * f, v % 3); g.restore();
  g.fillStyle = 'rgba(0,0,0,0.12)'; for (let k = 1; k < 4; k++) g.fillRect(f + k * (w - 2 * f) / 4, f, 1, h - 2 * f);
  g.fillStyle = '#3a3f45'; g.fillRect(0, 0, w, f * 0.8);
}

function phrase(g: G, d: Decal, w: number, h: number, v: number): void {
  const t = d.lines[0] ?? '', ink = col(d, 0);
  g.save(); g.translate(w / 2, h / 2); g.rotate((wob(d, v, 1) - 0.5) * 0.05);
  const left = d.motif ? h * 0.9 : 0;
  const px = fitFont(g, t, (w - left) * 0.94, h * 0.78, 'bold'); g.font = `bold ${px}px ${SANS}`;
  g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillText(t, left / 2 + px * 0.04, px * 0.05);   // a shadow, as painted on brick
  g.fillStyle = ink; g.fillText(t, left / 2, 0);
  // roller marks: the paint thinner in streaks
  g.globalCompositeOperation = 'destination-out'; g.globalAlpha = 0.25;
  for (let k = 0; k < 6; k++) g.fillRect(-w / 2, -px / 2 + px * wob(d, v, k + 3), w, Math.max(1, px * 0.04));
  g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  g.restore();
  if (d.motif) drawMotif(g, d.motif, h * 0.05, h * 0.05, h * 0.9, h * 0.9, [ink, '#141414', 'rgba(0,0,0,0)']);
}

function club(g: G, d: Decal, w: number, h: number): void {
  const cs = d.palette.length ? d.palette : FALLBACK, n = 5;
  // bars of the club's colours, its name across them
  for (let i = 0; i < n; i++) { g.fillStyle = cs[i % Math.min(2, cs.length)]!; g.fillRect(i * w / n, 0, w / n + 1, h); }
  const t = d.lines[0] ?? '', px = fitFont(g, t, w * 0.86, h * 0.62, 'bold'); g.font = `900 ${px}px ${SANS}`;
  g.strokeStyle = cs[2] ?? cs[0]!; g.lineWidth = px * 0.16; g.strokeText(t, w / 2, h / 2);
  g.fillStyle = cs[1] ?? '#ffffff'; g.fillText(t, w / 2, h / 2);
}

/** Text over up to `lines` lines, centred at x, starting at y. */
function wrap(g: G, t: string, x: number, y: number, w: number, px: number, lines: number): void {
  const words = t.split(' '), out: string[] = []; let cur = '';
  for (const wd of words) { const tryL = cur ? cur + ' ' + wd : wd; if (g.measureText(tryL).width > w && cur) { out.push(cur); cur = wd; } else cur = tryL; }
  if (cur) out.push(cur);
  out.slice(0, lines).forEach((l, i) => g.fillText(l, x, y + i * px * 1.05));
}

function shop(g: G, d: Decal, w: number, h: number): void {
  const bg = col(d, 0), ink = col(d, 1), t = d.lines[0] ?? '';
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.strokeStyle = ink; g.globalAlpha = 0.6; g.lineWidth = Math.max(1, h * 0.05); g.strokeRect(h * 0.08, h * 0.08, w - h * 0.16, h - h * 0.16); g.globalAlpha = 1;
  // the typeface by its role (a pub's gilded fat face, a chippy's heavy grotesque), else the device's serif or sans
  const role = d.motif ?? 'sans', fam = role === 'serif' ? SERIF : family(role), file = ['display', 'grotesk', 'didone', 'script', 'hand'].includes(role);
  const px = fitFont(g, t, w * 0.9, h * 0.62, file ? '' : 'bold', fam); g.font = `${file ? '' : 'bold '}${px}px ${fam}`;
  if (d.style === 'pub') { g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillText(t, w / 2 + px * 0.04, h / 2 + px * 0.08); }
  g.fillStyle = ink; g.fillText(t, w / 2, h / 2 + px * 0.04);
}
/** A named place's sign on its shopfront: a pub's in a dark paint with gilt fat-face letters, a chippy's bright, a
 *  venue's black and white; its colours by a hash of its name. */
export function namedSign(tag: string, name: string): Decal {
  const PUB = [['#1f3d2b', '#e2c46b'], ['#5a1e22', '#e2c46b'], ['#1d2a44', '#e8dcc0'], ['#2b2b2b', '#e2c46b']], CHIP = [['#1f5fa8', '#ffffff'], ['#f2d23c', '#c8102e'], ['#c8102e', '#ffffff']], VEN = [['#111111', '#ffffff'], ['#3b1f5a', '#ffd23f']];
  const set = tag === 'pub' ? PUB : tag === 'chippy' ? CHIP : VEN, pal = set[Math.floor(unit('sign:' + name) * set.length)]!;
  const role = tag === 'pub' ? 'didone' : tag === 'chippy' ? 'grotesk' : 'display';
  return { kind: 'shop', style: tag, lines: [name], palette: pal, motif: role, size: [Math.min(6, Math.max(3, name.length * 0.24)), 0.75], id: `sign:${name}`, lang: '' };
}

/** A striped awning seen from below and in front: stripes across, shaded towards the wall, its valance scalloped. */
function awning(g: G, d: Decal, w: number, h: number): void {
  const a = col(d, 0), b = col(d, 1), n = Math.max(4, Math.round(w / (h * 0.32))), val = h * 0.2;
  for (let i = 0; i < n; i++) { g.fillStyle = i % 2 ? b : a; g.fillRect(i * w / n, 0, w / n + 1, h - val); }
  const sh = g.createLinearGradient(0, 0, 0, h - val); sh.addColorStop(0, 'rgba(0,0,0,0.28)'); sh.addColorStop(1, 'rgba(255,255,255,0.08)'); g.fillStyle = sh; g.fillRect(0, 0, w, h - val);
  // the valance: a scallop each stripe, in the stripes' colours
  for (let i = 0; i < n; i++) { g.fillStyle = i % 2 ? b : a; g.beginPath(); g.moveTo(i * w / n, h - val - 1); g.lineTo((i + 1) * w / n, h - val - 1); g.lineTo((i + 1) * w / n, h - val * 0.6); g.quadraticCurveTo((i + 0.5) * w / n, h + val * 0.15, i * w / n, h - val * 0.6); g.fill(); }
  const t = d.lines[0]; if (t) { g.fillStyle = col(d, 2); const px = fitFont(g, t, w * 0.6, val * 0.7, 'bold'); g.font = `bold ${px}px ${SANS}`; g.fillText(t, w / 2, h - val * 0.55); }
}
/** A neon sign in a shop's window: its tubes bright in their colour over a soft glow, on a dark backing board. */
function neon(g: G, d: Decal, w: number, h: number): void {
  const tube = col(d, 0), t = d.lines[0] ?? '', script = d.style === 'script';
  g.fillStyle = 'rgba(10,10,14,0.85)'; const r = h * 0.15; g.beginPath(); g.moveTo(r, 0); g.lineTo(w - r, 0); g.quadraticCurveTo(w, 0, w, r); g.lineTo(w, h - r); g.quadraticCurveTo(w, h, w - r, h); g.lineTo(r, h); g.quadraticCurveTo(0, h, 0, h - r); g.lineTo(0, r); g.quadraticCurveTo(0, 0, r, 0); g.fill();
  const left = d.motif ? h * 0.9 : 0;
  if (d.motif) drawMotif(g, d.motif, h * 0.08, h * 0.08, h * 0.84, h * 0.84, [tube, tube, tube], tube);
  if (t) {
    const role = script ? 'script' : 'sans', px = Math.max(6, Math.floor(Math.min(h * 0.6, (w - left) * 0.85 / Math.max(1, t.length * 0.55))));
    g.font = `${script ? '' : 'bold '}${px}px ${family(role)}`; const m = g.measureText(t).width, k = Math.min(1, (w - left) * 0.86 / m); g.font = `${script ? '' : 'bold '}${Math.floor(px * k)}px ${family(role)}`;
    g.save(); g.shadowColor = tube; g.shadowBlur = h * 0.18; g.strokeStyle = tube; g.lineWidth = Math.max(1.5, h * 0.06); g.strokeText(t, left + (w - left) / 2, h / 2); g.restore();
    g.strokeStyle = '#ffffff'; g.globalAlpha = 0.85; g.lineWidth = Math.max(0.8, h * 0.022); g.strokeText(t, left + (w - left) / 2, h / 2); g.globalAlpha = 1;
  }
}

/** A hanging basket: its bracket and chains, a ball of trailing green, the season's flowers through it. */
function basketArt(g: G, d: Decal, w: number, h: number): void {
  const fa = col(d, 0), fb = col(d, 1), leaf = d.palette[2] ?? '#3f7a3a', r = (i: number) => unit(`${d.id}:${d.palette.join()}:${i}`);
  g.strokeStyle = '#2a2a2a'; g.lineWidth = Math.max(1, w * 0.02);
  g.beginPath(); g.moveTo(w * 0.5, 0); g.lineTo(w * 0.5, h * 0.12); g.moveTo(w * 0.5, h * 0.12); g.lineTo(w * 0.2, h * 0.42); g.moveTo(w * 0.5, h * 0.12); g.lineTo(w * 0.8, h * 0.42); g.stroke();
  g.fillStyle = '#3a2e24'; g.beginPath(); g.arc(w * 0.5, h * 0.42, w * 0.3, 0, Math.PI); g.fill();
  for (let k = 0; k < 40; k++) { const a = r(k) * Math.PI, rr = w * (0.18 + r(k + 50) * 0.22); g.fillStyle = k % 3 ? leaf : '#2f5e2c'; g.beginPath(); g.arc(w * 0.5 + Math.cos(a) * rr * 1.1, h * 0.42 + Math.sin(a) * rr - h * 0.04, w * 0.07, 0, Math.PI * 2); g.fill(); }
  g.strokeStyle = leaf; g.lineWidth = Math.max(1, w * 0.025); for (let k = 0; k < 6; k++) { const x = w * (0.22 + r(k + 100) * 0.56); g.beginPath(); g.moveTo(x, h * 0.6); g.quadraticCurveTo(x + (r(k + 110) - 0.5) * w * 0.2, h * 0.8, x, h * (0.85 + r(k + 120) * 0.14)); g.stroke(); }
  for (let k = 0; k < 26; k++) { const a = r(k + 200) * Math.PI * 1.1 - 0.05, rr = w * (0.12 + r(k + 250) * 0.3); g.fillStyle = k % 2 ? fa : fb; g.beginPath(); g.arc(w * 0.5 + Math.cos(a) * rr * 1.15, h * 0.4 + Math.sin(a) * rr * 0.9, w * 0.04, 0, Math.PI * 2); g.fill(); }
}
/** A Litfaßsäule's band: its dark green cap and foot, three posters round it, a cornice line. */
function columnArt(g: G, d: Decal, w: number, h: number): void {
  const cap = h * 0.08, foot = h * 0.12, green = '#24402f';
  g.fillStyle = green; g.fillRect(0, 0, w, cap); g.fillRect(0, h - foot, w, foot);
  g.fillStyle = '#e8e2d0'; g.fillRect(0, cap, w, h - cap - foot);
  const parts = d.parts ?? [], n = Math.max(1, parts.length), pw = w / n;
  parts.forEach((p, i) => { g.save(); g.translate(i * pw + pw * 0.04, cap + h * 0.02); paintPoster(g, p, pw * 0.92, h - cap - foot - h * 0.04, i % 3); g.restore(); });
  g.fillStyle = 'rgba(255,255,255,0.15)'; g.fillRect(0, cap - 2, w, 2);
}

/** Newspapers' front pages, folded, side by side on one sheet (one texture, one draw for every paper in a car): each
 *  its masthead, a headline, columns of grey type and a photo. Each page is 256 by 352 px, 1/n of the sheet's width. */
export function paperSheet(papers: { masthead: string; headline: string; palette: string[] }[]): THREE.CanvasTexture {
  const n = Math.max(1, papers.length), c = document.createElement('canvas'); c.width = 256 * n; c.height = 352; const g = c.getContext('2d')!;
  papers.forEach(({ masthead, headline, palette }, i) => {
    g.save(); g.translate(256 * i, 0);
    g.fillStyle = '#f1eee6'; g.fillRect(0, 0, 256, 352);
    g.fillStyle = palette[0] ?? '#141414'; g.fillRect(0, 0, 256, 54);
    g.fillStyle = palette[1] ?? '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    let px = fitFont(g, masthead, 236, 34, 'bold'); g.font = `bold ${px}px ${SERIF}`; g.fillText(masthead, 128, 28);
    g.fillStyle = '#141414'; px = fitFont(g, headline, 236, 30, 'bold'); g.font = `bold ${Math.max(px, 15)}px ${SANS}`; wrap(g, headline, 128, 78, 236, Math.max(px, 15), 3);
    g.fillStyle = '#9a9890'; g.fillRect(12, 130, 112, 84);
    g.fillStyle = '#b5b2a9';
    for (let r = 0; r < 12; r++) g.fillRect(134, 132 + r * 7, 110, 3);
    for (let colN = 0; colN < 3; colN++) for (let r = 0; r < 16; r++) g.fillRect(12 + colN * 80, 226 + r * 7, 70 - (r === 15 ? 30 : 0), 3);
    g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(0, 175, 256, 2);   // the fold
    g.restore();
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
