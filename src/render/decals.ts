// Local culture on the walls, by rule (docs/decisions/ADR-2026-11-29-packs-and-tags.md): the culture packs'
// posters, graffiti, murals, painted phrases, club colours and shop signs (src/sim/packs.ts decides what goes where,
// seeded by where it stands), drawn here as flat quads on a canvas atlas (no images from anywhere: every letter and
// motif is painted on the canvas). Surfaces, each with its pack density:
//   cutting   the inner faces of a cutting's retaining walls, every 8 m slot
//   bridge    an overbridge's fascia over the line, both faces
//   hoarding  poster boards at the back of each platform, every 12 m where the platform's back isn't another track
//   subway    a station's subway walls (src/render/underpass.ts's plain stretches)
//   terrace / wall / shop   the world's buildings within reach of the line as their squares load (WorldDecals): the
//             backs of terraces and the sides of mills and sheds facing the line, and a fascia over unnamed shops
// Each is merged per 500 m chunk (or per square), one material, hidden beyond FAR_BY (Low keeps about half the slots). The atlas draws each decal once,
// when first wanted, and is uploaded once, when the line is built (then sealed): the buildings' decals are painted
// ahead from samples along the line, and a square loaded later reuses what's painted, so a phone never re-uploads
// it mid-journey. Nothing here allocates per frame or changes the journey.
import * as THREE from 'three';
import type { PlaceDef } from '../sim/types.ts';
import { toLatLon } from '../sim/geo.ts';
import { Track } from '../sim/route.ts';
import { decalFor, shopFor, unit, weekOf, type Context, type Decal, type LatLon, type Packs } from '../sim/packs.ts';
import { Builder, type LineCtx } from './linekit.ts';
import { bridgeFrame } from './landmarks.ts';
import { subwayWalls } from './underpass.ts';
import { farLimit } from './cull.ts';
import { mapColor } from './palette.ts';
import type { WorldSquare, Piece } from './world/tiles.ts';
import { SQUARE } from './world/tiles.ts';

/** What the page gives the view to dress a place: the packs, and a point's context (its packs, the map round it,
 *  the date and the weather; `extra` the surface's own tags). */
export interface Decor {
  packs: Packs;
  at(p: LatLon, o?: { place?: string; extra?: string[] }): Context;
  quality: 'high' | 'low';
}

/** m beyond which a chunk's decals aren't drawn, and the share of the packs' slots kept, by quality: Low is thinner
 *  and nearer (the owner: the extras must never cost a phone its frame rate). */
const FAR_BY = { high: 420, low: 300 }, KEEP_BY = { high: 1, low: 0.55 };
/** Whether Low keeps this slot (a stable draw by its key). */
const kept = (decor: Decor, key: string) => KEEP_BY[decor.quality] >= 1 || unit(key + ':low') < KEEP_BY[decor.quality];
const PLATFORM_TOP = 0.915; // m over the rail (stations.ts)
/** The atlas's pixels per metre of each kind of decal (legible posters, broad paint). */
const PX: Record<string, number> = { poster: 150, notice: 150, graffiti: 84, phrase: 84, mural: 64, shop: 110 };

type XZ = { x: number; z: number };
type Rect = [number, number, number, number];

// ---- the atlas ----
/** A canvas the decals are painted on once each, shelf-packed; its texture shared by every decal mesh. */
export class DecalAtlas {
  readonly canvas: HTMLCanvasElement; readonly tex: THREE.CanvasTexture; readonly material: THREE.MeshLambertMaterial;
  private g: CanvasRenderingContext2D;
  private size: number; private scale: number;
  private shelves: { y: number; h: number; x: number }[] = [];
  private cells = new Map<string, Rect | null>();
  private dirty = false; private sealed = false;
  constructor(quality: 'high' | 'low') {
    this.size = quality === 'high' ? 2048 : 1024; this.scale = quality === 'high' ? 1 : 0.55;
    this.canvas = document.createElement('canvas'); this.canvas.width = this.canvas.height = this.size;
    this.g = this.canvas.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(this.canvas); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 4;
    // lit by the sun like the wall under it, a little of its own light so it reads in a subway or at dusk
    this.material = new THREE.MeshLambertMaterial({ map: this.tex, alphaTest: 0.35, emissive: new THREE.Color(0xffffff), emissiveMap: this.tex, emissiveIntensity: 0.12, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    this.material.name = 'decals';
  }
  /** The decal's uv rectangle (u0, v0 bottom-left, u1, v1), painting it the first time; null when the atlas is full,
   *  or sealed and it isn't painted. */
  rect(d: Decal, variant = 0): Rect | null {
    const key = `${d.kind}|${d.style}|${d.lines.join('/')}|${d.palette.join(',')}|${d.motif}|${d.size.join('x')}|${variant}`;
    const hit = this.cells.get(key); if (hit !== undefined) return hit;
    if (this.sealed) return null;
    const ppm = (PX[d.kind] ?? 80) * this.scale;
    let w = Math.round(d.size[0] * ppm), h = Math.round(d.size[1] * ppm);
    const k = Math.min(1, 512 * this.scale / w, 384 * this.scale / h); w = Math.max(8, Math.round(w * k)); h = Math.max(8, Math.round(h * k));
    const at = this.place(w + 4, h + 4);
    if (!at) { this.cells.set(key, null); return null; }
    const [x, y] = at, g = this.g;
    g.save(); g.beginPath(); g.rect(x + 2, y + 2, w, h); g.clip(); g.translate(x + 2, y + 2);
    try { paint(g, d, w, h, variant); } catch { /* a drawing that fails leaves the cell clear */ }
    g.restore();
    const S = this.size, r: Rect = [(x + 2.5) / S, 1 - (y + 2 + h - 0.5) / S, (x + 2 + w - 0.5) / S, 1 - (y + 2.5) / S];
    this.cells.set(key, r); this.dirty = true;
    return r;
  }
  /** How much of the atlas is used, 0 to 1 (by its shelves' height). */
  fill(): number { const l = this.shelves[this.shelves.length - 1]; return l ? (l.y + l.h) / this.size : 0; }
  /** Whether the decal is painted (or can be, before the seal). */
  has(d: Decal, variant = 0): boolean {
    if (!this.sealed) return true;
    return !!this.cells.get(`${d.kind}|${d.style}|${d.lines.join('/')}|${d.palette.join(',')}|${d.motif}|${d.size.join('x')}|${variant}`);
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

/** A quad on a wall: its bottom middle at c, along the wall (unit), w by h, facing n, the atlas rect. */
function wallQuad(b: Builder, c: { x: number; y: number; z: number }, along: XZ, w: number, h: number, n: XZ, r: Rect): void {
  const hw = w / 2, ax = along.x * hw, az = along.z * hw;
  // seen from the front (looking along -n) the viewer's right is (n.z, -n.x): run the texture's u that way
  const s = (along.x * n.z - along.z * n.x) > 0 ? 1 : -1;
  const L = { x: c.x - ax * s, z: c.z - az * s }, Rr = { x: c.x + ax * s, z: c.z + az * s };
  b.faceN([{ x: L.x, y: c.y, z: L.z }, { x: Rr.x, y: c.y, z: Rr.z }, { x: Rr.x, y: c.y + h, z: Rr.z }, { x: L.x, y: c.y + h, z: L.z }], [n.x, 0, n.z], [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]]);
}
/** Fit a decal into w by h m, keeping its shape; never larger than its own size. */
function fit(d: Decal, maxW: number, maxH: number): [number, number] {
  const k = Math.min(1, maxW / d.size[0], maxH / d.size[1]); return [d.size[0] * k, d.size[1] * k];
}

// ---- along the line ----
/** The decals along one rail leg: the cuttings' walls, the overbridges' faces, the stations' hoardings and subways. */
export function buildDecals(ctx: LineCtx, decor: Decor, atlas: DecalAtlas): THREE.Group {
  const g = new THREE.Group(); g.name = 'decals';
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
        const [w, h] = fit(d, 7.2, 2.4), rect = atlas.rect(d, variantOf(d, x, z)); if (!rect) return;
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
        if (d) { const [w, h] = fit(d, B.inner * 0.8, band), rect = atlas.rect(d); if (rect) wallQuad(at(face.x, face.z), { x: face.x, y: crown + 0.1 + (band - h) / 2, z: face.z }, B.R, w, h, n, rect); }
      }
      // beside the opening: what's left of the face either side, if there's room for a tag
      const side = (B.across - B.inner) / 2;
      if (side > 1.2) for (const k of [-1, 1]) {
        const c = { x: face.x + B.R.x * k * (B.inner / 2 + side / 2), z: face.z + B.R.z * k * (B.inner / 2 + side / 2) };
        if (!kept(decor, `abut:${slot(c.x, c.z)}`)) continue;
        const d = decalFor(decor.packs, ctxAt(c.x, c.z, 'bridge'), 'bridge', `abut:${slot(c.x, c.z)}`); if (!d || d.kind === 'mural') continue;
        const [w, h] = fit(d, side - 0.4, 1.6), rect = atlas.rect(d, variantOf(d, c.x, c.z)); if (rect) wallQuad(at(c.x, c.z), { x: c.x, y: B.rail + 0.6, z: c.z }, B.R, w, h, n, rect);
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
      const [w, h] = fit(d, 1.6, 1.5), rect = atlas.rect(d, variantOf(d, wl.x, wl.z)); if (!rect) continue;
      wallQuad(at(wl.x, wl.z), { x: wl.x + wl.nx * 0.02, y: wl.y + 0.45 + (1.5 - h) / 2, z: wl.z + wl.nz * 0.02 }, { x: wl.ux, z: wl.uz }, w, h, { x: wl.nx, z: wl.nz }, rect);
    }
  }

  for (const [chunk, b] of chunks) { const m = b.mesh(atlas.material, 'decals'); if (m) { farLimit(m, FAR_BY[decor.quality]); m.renderOrder = 1; chunk.add(m); } }
  return g;
}
const d0 = (x: number) => Math.round(x);
/** Graffiti tags and throw-ups come in a few hands, so the same name isn't painted identically everywhere. */
const variantOf = (d: Decal, x: number, z: number) => (d.kind === 'graffiti' && (d.style === 'tag' || d.style === 'throwup') ? Math.floor(unit(`v:${Math.round(x)}:${Math.round(z)}`) * 3) : 0);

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
  const frame = new Builder();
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
        if (!inPoly({ x: px + nx * 3, z: pz + nz * 3 }, poly)) continue;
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
    }
  }
  /** A board at (x, z) facing (nx, nz), along (ux, uz): its poster from the packs, its frame on two legs (or fixed to a
   *  wall). */
  function placeBoard(x: number, z: number, nx: number, nz: number, ux: number, uz: number, onWall = false): void {
    // the platform's top over the nearest track's rail (the rail level is the line's, not the ground's off it)
    const near = ctx.index.nearest(x, z, 40); if (!near) return;
    const tp = ctx.tracks[near.t]!.path.at(near.s), top = ctx.railY(tp.x, tp.z) + PLATFORM_TOP;
    if (!kept(decor, `hoard:${id}:${Math.round(x)}:${Math.round(z)}`)) return;
    const d = decalFor(decor.packs, ctxAt(x, z, 'station', id), 'hoarding', `hoard:${id}:${Math.round(x)}:${Math.round(z)}:${week}`); if (!d) return;
    const [w, h] = fit(d, 1.2, 1.7), rect = atlas.rect(d); if (!rect) return;
    const n = { x: nx, z: nz }, y = top + (onWall ? 0.9 : 0.75);
    // the frame: a dark board a little bigger than the poster, on two legs
    frame.box(x - n.x * 0.04, y + h / 2, z - n.z * 0.04, ux, uz, w + 0.12, h + 0.12, 0.05);
    if (!onWall) for (const k of [-1, 1]) frame.box(x - n.x * 0.04 + ux * k * (w / 2 - 0.05), top + 0.38, z - n.z * 0.04 + uz * k * (w / 2 - 0.05), ux, uz, 0.06, 0.76, 0.06);
    wallQuad(at(x, z), { x: x + n.x * 0.005, y, z: z + n.z * 0.005 }, { x: ux, z: uz }, w, h, n, rect);
  }
  const m = frame.mesh(new THREE.MeshLambertMaterial({ color: mapColor('hoarding-frame', '#2a2e33') }), 'hoarding-frames');
  if (m) { farLimit(m, FAR_BY[decor.quality]); const c = polys[0]![0]!; ctx.chunk(c.x, c.z).add(m); }
}

// ---- the world's buildings by the line ----
/** Paint on the buildings by the line as the world's squares load (src/render/world.ts calls add and drop): each
 *  building within REACH of the line with a wall facing it gets a slot by its kind (a terrace's back, a mill's or a
 *  shed's side; a shop's front gets a fascia sign from the packs, where the map has no name for it). */
export class WorldDecals {
  readonly group = new THREE.Group();
  private squares = new Map<string, THREE.Mesh>();
  private tracks: Track[];
  private static REACH = 55;
  /** What's painted ahead for the buildings, by use, at samples along the line: what a square loaded after the atlas
   *  is sealed draws from (the nearest sample's). */
  private painted: { x: number; z: number; use: string; d: Decal }[] = [];
  constructor(private route: import('../sim/types.ts').RouteDef, private decor: Decor, private atlas: DecalAtlas, private ground: { heightAt(x: number, z: number): number }) {
    this.group.name = 'world-decals';
    this.tracks = route.legs.filter(l => l.kind === 'rail').map(l => new Track((l as { track: [number, number][] }).track, route.origin));
  }
  /** Paint ahead, after the line's own decals and before the atlas is sealed: every 400 m along the line a few of each
   *  use's decals and a shop sign, while the atlas has room. */
  prepaint(): void {
    const o = this.route.origin;
    for (const t of this.tracks) for (let s = 0; s < t.length; s += 400) {
      const p = t.at(s);
      for (const use of ['terrace', 'wall', 'shop']) {
        if (this.atlas.fill() > 0.92) return;
        const ctx = this.decor.at(toLatLon(p.x, p.z, o), { extra: [use] });
        for (let k = 0, n = 0; k < 16 && n < (use === 'shop' ? 1 : 3); k++) {
          const d = this.decalOf(use, ctx, `pre:${Math.round(p.x)},${Math.round(p.z)}:${k}`, 5, true); if (!d) continue;
          if (this.atlas.rect(d, d.kind === 'graffiti' ? k % 3 : 0)) { this.painted.push({ x: p.x, z: p.z, use, d }); n++; }
        }
      }
    }
  }
  /** A building's decal for a use: a shop's sign from the packs (on `always`, whatever the density), else the packs'. */
  private decalOf(use: string, ctx: Context, k: string, faceW: number, always = false): Decal | null {
    if (use === 'shop') {
      if (!always && unit(k + ':on') > 0.8) return null;
      const s = shopFor(this.decor.packs, ctx, k); if (!s) return null;
      return { kind: 'shop', style: s.style, lines: [s.name], palette: s.palette, motif: s.font, size: [Math.max(2.5, Math.min(faceW - 0.4, 5.5)), 0.75], id: 'shop:' + s.name, lang: ctx.lang };
    }
    if (always) { for (let i = 0; i < 8; i++) { const d = decalFor(this.decor.packs, ctx, use, `${k}:${i}`); if (d) return d; } return null; }
    return decalFor(this.decor.packs, ctx, use, k);
  }
  /** A painted decal for a use near (x, z), by the key (when the packs' own choice isn't painted). */
  private paintedNear(use: string, x: number, z: number, k: string): Decal | null {
    let best = Infinity; for (const p of this.painted) if (p.use === use) best = Math.min(best, Math.hypot(p.x - x, p.z - z));
    const near = this.painted.filter(p => p.use === use && Math.hypot(p.x - x, p.z - z) < best + 1);
    return near.length ? near[Math.floor(unit(k + ':pick') * near.length)]!.d : null;
  }
  /** The nearest point of the line: its offset (m, negative left), chainage and direction there; null beyond reach. */
  private nearLine(x: number, z: number): { dx: number; dz: number; d: number; px: number; pz: number } | null {
    let best: { dx: number; dz: number; d: number; px: number; pz: number } | null = null;
    for (const t of this.tracks) {
      const n = t.nearest(x, z); const d = Math.abs(n.offset); if (d > WorldDecals.REACH || (best && d >= best.d)) continue;
      const p = t.at(n.s); best = { dx: p.dx, dz: p.dz, d, px: p.x, pz: p.z };
    }
    return best;
  }
  add(key: string, sq: WorldSquare): void {
    if (this.squares.has(key)) return;
    const [i, j] = key.split('_').map(Number) as [number, number];
    // a square wholly out of reach: nothing to do
    const cx = (i + 0.5) * SQUARE - 500, cz = (j + 0.5) * SQUARE - 500;
    if (!this.tracks.some(t => Math.abs(t.nearest(cx, cz).offset) < SQUARE * 0.75 + WorldDecals.REACH)) return;
    const b = new Builder(), o = this.route.origin;
    for (const pc of sq.pieces) {
      if (pc.ring || pc.lift > 0.5) continue;
      const use = pc.kind === 't' ? 'terrace' : pc.kind === 'm' || pc.kind === 'i' || pc.kind === 'g' || pc.kind === 'y' ? 'wall' : pc.kind === 'r' ? 'shop' : null;
      if (!use) continue;
      const near = this.nearLine(pc.x, pc.z); if (!near) continue;
      const face = facing(pc, near.px - pc.x, near.pz - pc.z, use === 'shop'); if (!face) continue;
      const ctx = this.decor.at(toLatLon(face.x, face.z, o), { extra: [use] });
      const k = `bld:${Math.round(face.x)},${Math.round(face.z)}`; if (!kept(this.decor, k)) continue;
      let d = this.decalOf(use, ctx, k, face.w);
      if (!d) continue;
      let variant = variantOf(d, face.x, face.z);
      // once the atlas is sealed, what's painted: the packs' choice if it is, else one painted for this use near
      if (!this.atlas.has(d, variant)) {
        const alt = this.paintedNear(use, face.x, face.z, k); if (!alt) continue;
        const v = [0, 1, 2].find(i => this.atlas.has(alt, i)); if (v === undefined) continue;
        d = alt; variant = v;
      }
      const ground = this.ground.heightAt(face.x, face.z);
      const maxH = use === 'shop' ? 0.75 : Math.min(3, pc.h - 0.8);
      const [w, h] = use === 'shop' ? [Math.min(d.size[0], face.w - 0.4), d.size[1]] : fit(d, face.w - 0.8, maxH); if (w < 0.6 || h < 0.3) continue;
      const rect = this.atlas.rect(d, variant); if (!rect) continue;
      const slide = use === 'shop' ? 0 : (unit(k + ':x') - 0.5) * Math.max(0, face.w - w - 0.8);
      const y = use === 'shop' ? ground + Math.min(pc.h - 0.9, 3.1) : ground + 0.35 + Math.max(0, Math.min(maxH, 2.6) - h) * unit(k + ':y') * 0.5;
      wallQuad(b, { x: face.x + face.ax * slide + face.nx * 0.03, y, z: face.z + face.az * slide + face.nz * 0.03 }, { x: face.ax, z: face.az }, w, h, { x: face.nx, z: face.nz }, rect);
    }
    const m = b.mesh(this.atlas.material, 'world-decals'); if (!m) return;
    farLimit(m, FAR_BY[this.decor.quality]); m.renderOrder = 1; this.group.add(m); this.squares.set(key, m);
  }
  drop(key: string): void { const m = this.squares.get(key); if (!m) return; m.geometry.dispose(); m.removeFromParent(); this.squares.delete(key); }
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
const SANS = '"Arial Narrow", "Helvetica Neue", Arial, sans-serif', SERIF = 'Georgia, "Times New Roman", serif', ROUND = '"Arial Rounded MT Bold", "Trebuchet MS", Verdana, sans-serif';

function paint(g: G, d: Decal, w: number, h: number, v: number): void {
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineCap = 'round';
  if (d.kind === 'poster' || d.kind === 'notice') return poster(g, d, w, h);
  if (d.kind === 'shop') return shop(g, d, w, h);
  if (d.kind === 'mural') return mural(g, d, w, h);
  if (d.style === 'club') return club(g, d, w, h);
  if (d.kind === 'phrase') return phrase(g, d, w, h, v);
  const t = d.lines[0] ?? '';
  if (d.style === 'throwup') return throwup(g, d, t, w, h, v);
  if (d.style === 'piece') return piece(g, d, t, w, h);
  if (d.style === 'stencil') return stencil(g, d, t, w, h);
  return tag(g, d, t, w, h, v);
}

function tag(g: G, d: Decal, t: string, w: number, h: number, v: number): void {
  const ink = col(d, 0);
  g.save(); g.translate(w / 2, h / 2); g.rotate((wob(d, v, 1) - 0.6) * 0.25); g.transform(1, 0, -0.25 - wob(d, v, 2) * 0.2, 1, 0, 0);
  const px = fitFont(g, t, w * 0.82, h * 0.7, `italic bold`); g.font = `italic bold ${px}px ${SANS}`;
  g.strokeStyle = ink; g.lineWidth = Math.max(2, px * 0.09);
  // letter by letter, each a little off its neighbour: a hand, not a font
  const total = g.measureText(t).width; let x = -total / 2;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i]!, cw = g.measureText(ch).width;
    g.save(); g.translate(x + cw / 2, (wob(d, v, 10 + i) - 0.5) * px * 0.25); g.rotate((wob(d, v, 30 + i) - 0.5) * 0.35);
    g.strokeText(ch, 0, 0); g.restore(); x += cw * 0.92;
  }
  // an underline swoosh and a drip or two
  g.beginPath(); g.moveTo(-total / 2, px * 0.5); g.quadraticCurveTo(0, px * (0.55 + wob(d, v, 3) * 0.3), total / 2 + px * 0.3, px * 0.35); g.stroke();
  g.lineWidth = Math.max(1, px * 0.04);
  for (let k = 0; k < 2; k++) { const dx = (wob(d, v, 40 + k) - 0.5) * total, len = px * (0.2 + wob(d, v, 50 + k) * 0.5); g.beginPath(); g.moveTo(dx, px * 0.3); g.lineTo(dx, px * 0.3 + len); g.stroke(); }
  g.restore();
}

function throwup(g: G, d: Decal, t: string, w: number, h: number, v: number): void {
  const fill = col(d, 0), line = col(d, 1);
  g.save(); g.translate(w / 2, h / 2); g.rotate((wob(d, v, 1) - 0.5) * 0.12);
  const px = fitFont(g, t, w * 0.74, h * 0.62, 'bold'); g.font = `bold ${px}px ${ROUND}`;
  // fat round letters: a broad outline, the fill swollen over it, then the letters' own shapes
  g.strokeStyle = line; g.lineWidth = px * 0.36; g.strokeText(t, 0, 0);
  g.strokeStyle = fill; g.lineWidth = px * 0.22; g.strokeText(t, 0, 0);
  g.fillStyle = fill; g.fillText(t, 0, 0);
  g.strokeStyle = line; g.lineWidth = Math.max(1, px * 0.035); g.globalAlpha = 0.5; g.strokeText(t, 0, 0); g.globalAlpha = 1;
  // a highlight dash on a few letters
  g.strokeStyle = '#ffffff'; g.lineWidth = Math.max(1, px * 0.04);
  for (let k = 0; k < 3; k++) { const x = (wob(d, v, 20 + k) - 0.5) * w * 0.6, y = -px * 0.25; g.beginPath(); g.moveTo(x, y); g.lineTo(x + px * 0.12, y - px * 0.04); g.stroke(); }
  g.restore();
}

function piece(g: G, d: Decal, t: string, w: number, h: number): void {
  const a = col(d, 0), b = col(d, 1), line = col(d, 2), hi = col(d, 3);
  // a cloud of colour behind
  g.fillStyle = b; g.globalAlpha = 0.55;
  for (let k = 0; k < 9; k++) { g.beginPath(); g.ellipse(w * (0.12 + 0.76 * wob(d, 0, k)), h * (0.3 + 0.4 * wob(d, 0, k + 20)), h * (0.22 + 0.2 * wob(d, 0, k + 40)), h * 0.24, 0, 0, Math.PI * 2); g.fill(); }
  g.globalAlpha = 1;
  g.save(); g.translate(w / 2, h / 2); g.transform(1, -0.06, -0.18, 1, 0, 0);
  const px = fitFont(g, t, w * 0.8, h * 0.7, 'bold'); g.font = `900 ${px}px ${SANS}`;
  g.fillStyle = line; g.fillText(t, px * 0.07, px * 0.08);              // the 3D drop
  g.strokeStyle = line; g.lineWidth = px * 0.14; g.strokeText(t, 0, 0);
  const grad = g.createLinearGradient(0, -px / 2, 0, px / 2); grad.addColorStop(0, a); grad.addColorStop(0.55, b); grad.addColorStop(1, a);
  g.fillStyle = grad; g.fillText(t, 0, 0);
  g.strokeStyle = hi; g.lineWidth = Math.max(1, px * 0.03); g.globalAlpha = 0.8; g.strokeText(t, -px * 0.02, -px * 0.03); g.globalAlpha = 1;
  g.restore();
  // stars
  g.fillStyle = hi; for (let k = 0; k < 3; k++) star(g, w * (0.08 + 0.84 * wob(d, 1, k)), h * (0.12 + 0.2 * wob(d, 1, k + 5)), h * 0.06, 4);
}

function stencil(g: G, d: Decal, t: string, w: number, h: number): void {
  const px = fitFont(g, t, w * 0.92, h * 0.6, 'bold'); g.font = `bold ${px}px ${SANS}`;
  g.fillStyle = col(d, 0); g.fillText(t, w / 2, h / 2);
  // the stencil's bridges: thin gaps through the letters
  g.globalCompositeOperation = 'destination-out'; g.fillRect(0, h / 2 - px * 0.04, w, Math.max(1, px * 0.07)); g.globalCompositeOperation = 'source-over';
  // overspray
  g.globalAlpha = 0.15; g.fillStyle = col(d, 0); for (let k = 0; k < 40; k++) g.fillRect(w * wob(d, 2, k), h * (0.25 + 0.5 * wob(d, 3, k)), 1.5, 1.5); g.globalAlpha = 1;
  if (d.motif) drawMotif(g, d.motif, w * 0.02, h * 0.05, h * 0.3, h * 0.3, [col(d, 0), '#141414', 'rgba(0,0,0,0)']);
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

function mural(g: G, d: Decal, w: number, h: number): void {
  const a = col(d, 0), b = col(d, 1), bg = col(d, 2);
  // a painted panel, its edge rough
  g.fillStyle = bg; g.beginPath();
  const r = Math.min(w, h) * 0.08; g.moveTo(r, 0); g.lineTo(w - r, 0); g.quadraticCurveTo(w, 0, w, r); g.lineTo(w, h - r); g.quadraticCurveTo(w, h, w - r, h); g.lineTo(r, h); g.quadraticCurveTo(0, h, 0, h - r); g.lineTo(0, r); g.quadraticCurveTo(0, 0, r, 0); g.fill();
  const grad = g.createLinearGradient(0, 0, w, h); grad.addColorStop(0, 'rgba(255,255,255,0.18)'); grad.addColorStop(1, 'rgba(0,0,0,0.18)'); g.fillStyle = grad; g.fill();
  const t = d.lines[0] ?? '';
  if (t) {
    drawMotif(g, d.motif ?? 'heart', w * 0.04, h * 0.08, Math.min(w * 0.45, h * 0.84), h * 0.84, [a, b, bg]);
    const px = fitFont(g, t, w * 0.48, h * 0.5, 'bold'); g.font = `900 ${px}px ${SANS}`;
    g.fillStyle = b; g.fillText(t, w * 0.73 + px * 0.04, h / 2 + px * 0.05); g.fillStyle = a; g.fillText(t, w * 0.73, h / 2);
  } else drawMotif(g, d.motif ?? 'heart', (w - h * 0.9) / 2, h * 0.05, h * 0.9, h * 0.9, [a, b, bg]);
}

function club(g: G, d: Decal, w: number, h: number): void {
  const cs = d.palette.length ? d.palette : FALLBACK, n = 5;
  // bars of the club's colours, its name across them
  for (let i = 0; i < n; i++) { g.fillStyle = cs[i % Math.min(2, cs.length)]!; g.fillRect(i * w / n, 0, w / n + 1, h); }
  const t = d.lines[0] ?? '', px = fitFont(g, t, w * 0.86, h * 0.62, 'bold'); g.font = `900 ${px}px ${SANS}`;
  g.strokeStyle = cs[2] ?? cs[0]!; g.lineWidth = px * 0.16; g.strokeText(t, w / 2, h / 2);
  g.fillStyle = cs[1] ?? '#ffffff'; g.fillText(t, w / 2, h / 2);
}

function poster(g: G, d: Decal, w: number, h: number): void {
  const paper = col(d, 0), main = col(d, 1), ink = col(d, 2), [title = '', ...rest] = d.lines;
  g.fillStyle = paper; g.fillRect(0, 0, w, h);
  const m = w * 0.07;
  if (d.kind === 'notice') {
    g.strokeStyle = main; g.lineWidth = w * 0.05; g.strokeRect(w * 0.04, w * 0.04, w * 0.92, h - w * 0.08);
    g.fillStyle = main; fitFont(g, title, w - 4 * m, h * 0.13, 'bold'); g.fillText(title, w / 2, h * 0.35);
    g.fillStyle = ink; rest.forEach((l, i) => { fitFont(g, l, w - 4 * m, h * 0.075, ''); g.fillText(l, w / 2, h * (0.55 + i * 0.1)); });
    return;
  }
  if (d.style === 'gig') {
    // a bold graphic: rings or stripes in the poster's colours
    g.save(); g.globalAlpha = 0.9;
    if (unit(title) < 0.5) { for (let k = 5; k > 0; k--) { g.fillStyle = k % 2 ? main : paper; g.beginPath(); g.arc(w / 2, h * 0.52, w * 0.09 * k, 0, Math.PI * 2); g.fill(); } }
    else { g.translate(w / 2, h * 0.52); g.rotate(-0.5); for (let k = -6; k <= 6; k++) { g.fillStyle = k % 2 ? main : ink; g.fillRect(k * w * 0.09, -w * 0.3, w * 0.045, w * 0.6); } }
    g.restore();
    g.fillStyle = main; const px = fitFont(g, title.toUpperCase(), w - 2 * m, h * 0.13, '900'); g.font = `900 ${px}px ${SANS}`;
    wrap(g, title.toUpperCase(), w / 2, h * 0.12, w - 2 * m, px, 2);
  } else {
    if (d.style === 'advert') { g.fillStyle = main; g.fillRect(0, 0, w, h * 0.3); g.fillStyle = paper; }
    else { g.strokeStyle = main; g.lineWidth = w * 0.025; g.strokeRect(m * 0.6, m * 0.6, w - m * 1.2, h - m * 1.2); g.fillStyle = main; }
    const px = fitFont(g, title, w - 2.4 * m, h * 0.12, 'bold'); g.font = `bold ${px}px ${d.style === 'event' ? SERIF : SANS}`;
    wrap(g, title, w / 2, h * 0.16, w - 2.4 * m, px, 2);
    if (d.style === 'event') { g.fillStyle = main; g.globalAlpha = 0.85; drawMotif(g, unit(title) < 0.5 ? 'star' : 'heart', w * 0.36, h * 0.36, w * 0.28, w * 0.28, [main, ink, paper]); g.globalAlpha = 1; }
  }
  g.fillStyle = ink;
  rest.forEach((l, i) => { const px = fitFont(g, l, w - 2.4 * m, h * 0.068, i === 0 ? 'bold' : ''); g.font = `${i === 0 ? 'bold ' : ''}${px}px ${SANS}`; g.fillText(l, w / 2, h * (0.74 + i * 0.085)); });
  // wear: a paler corner, a fold
  const grad = g.createLinearGradient(0, 0, w, h); grad.addColorStop(0, 'rgba(255,255,255,0.12)'); grad.addColorStop(1, 'rgba(0,0,0,0.12)'); g.fillStyle = grad; g.fillRect(0, 0, w, h);
  g.fillStyle = 'rgba(0,0,0,0.08)'; g.fillRect(0, h * 0.5, w, 1);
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
  const family = d.motif === 'serif' ? SERIF : SANS, px = fitFont(g, t, w * 0.9, h * 0.62, 'bold'); g.font = `bold ${px}px ${family}`;
  g.fillStyle = ink; g.fillText(t, w / 2, h / 2 + px * 0.04);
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

// ---- motifs, each in a box (x, y, w, h), colours [main, second, background] ----
function star(g: G, x: number, y: number, r: number, n = 5): void {
  g.beginPath();
  for (let i = 0; i < n * 2; i++) { const a = -Math.PI / 2 + i * Math.PI / n, rr = i % 2 ? r * 0.45 : r; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
  g.closePath(); g.fill();
}
function drawMotif(g: G, name: string, x: number, y: number, w: number, h: number, c: [string, string, string]): void {
  const [a, b] = c, cx = x + w / 2, cy = y + h / 2, s = Math.min(w, h);
  g.save(); g.lineJoin = 'round'; g.lineCap = 'round';
  switch (name) {
    case 'bee': {
      // wings, the striped body, the head and antennae
      g.fillStyle = 'rgba(255,255,255,0.85)'; g.strokeStyle = b; g.lineWidth = s * 0.025;
      for (const k of [-1, 1]) { g.beginPath(); g.ellipse(cx + k * s * 0.17, cy - s * 0.2, s * 0.16, s * 0.24, k * 0.5, 0, Math.PI * 2); g.fill(); g.stroke(); }
      g.fillStyle = a; g.beginPath(); g.ellipse(cx, cy + s * 0.08, s * 0.2, s * 0.3, 0, 0, Math.PI * 2); g.fill();
      g.save(); g.clip(); g.fillStyle = b; for (let i = 0; i < 3; i++) g.fillRect(cx - s * 0.25, cy - s * 0.06 + i * s * 0.14, s * 0.5, s * 0.06); g.restore();
      g.strokeStyle = b; g.stroke();
      g.fillStyle = b; g.beginPath(); g.arc(cx, cy - s * 0.27, s * 0.11, 0, Math.PI * 2); g.fill();
      g.beginPath(); for (const k of [-1, 1]) { g.moveTo(cx + k * s * 0.04, cy - s * 0.35); g.quadraticCurveTo(cx + k * s * 0.08, cy - s * 0.46, cx + k * s * 0.15, cy - s * 0.47); } g.stroke();
      break;
    }
    case 'hat': {
      // a top hat: crown, band, brim
      g.fillStyle = a; g.beginPath(); g.moveTo(cx - s * 0.2, cy + s * 0.22); g.lineTo(cx - s * 0.18, cy - s * 0.32); g.quadraticCurveTo(cx, cy - s * 0.38, cx + s * 0.18, cy - s * 0.32); g.lineTo(cx + s * 0.2, cy + s * 0.22); g.fill();
      g.fillStyle = b; g.fillRect(cx - s * 0.2, cy + s * 0.08, s * 0.4, s * 0.1);
      g.fillStyle = a; g.beginPath(); g.ellipse(cx, cy + s * 0.24, s * 0.38, s * 0.08, 0, 0, Math.PI * 2); g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = s * 0.02; g.beginPath(); g.moveTo(cx - s * 0.12, cy - s * 0.26); g.lineTo(cx - s * 0.13, cy + s * 0.04); g.stroke();
      break;
    }
    case 'arches': {
      // the viaduct: a deck on arches over the river
      g.fillStyle = a; g.fillRect(x, cy - s * 0.25, w, s * 0.5);
      g.fillStyle = c[2]; const n = 5, aw = w / n;
      for (let i = 0; i < n; i++) { g.beginPath(); g.moveTo(x + i * aw + aw * 0.15, cy + s * 0.25); g.lineTo(x + i * aw + aw * 0.15, cy); g.arc(x + i * aw + aw / 2, cy, aw * 0.35, Math.PI, 0); g.lineTo(x + i * aw + aw * 0.85, cy + s * 0.25); g.fill(); }
      g.strokeStyle = b; g.lineWidth = s * 0.03; for (let k = 0; k < 3; k++) { g.beginPath(); g.moveTo(x, cy + s * (0.32 + k * 0.07)); g.bezierCurveTo(x + w * 0.3, cy + s * (0.28 + k * 0.07), x + w * 0.6, cy + s * (0.36 + k * 0.07), x + w, cy + s * (0.31 + k * 0.07)); g.stroke(); }
      break;
    }
    case 'rose': {
      g.fillStyle = b; for (const k of [-1, 1]) { g.beginPath(); g.ellipse(cx + k * s * 0.22, cy + s * 0.22, s * 0.16, s * 0.07, k * 0.6, 0, Math.PI * 2); g.fill(); }
      for (let i = 0; i < 5; i++) { const ang = i * Math.PI * 2 / 5; g.fillStyle = a; g.beginPath(); g.arc(cx + Math.cos(ang) * s * 0.16, cy + Math.sin(ang) * s * 0.16, s * 0.15, 0, Math.PI * 2); g.fill(); }
      g.fillStyle = 'rgba(0,0,0,0.2)'; g.beginPath(); g.arc(cx, cy, s * 0.14, 0, Math.PI * 2); g.fill();
      g.fillStyle = a; g.beginPath(); g.arc(cx, cy, s * 0.1, 0, Math.PI * 2); g.fill();
      break;
    }
    case 'chimney': {
      g.fillStyle = a; g.beginPath(); g.moveTo(cx - s * 0.08, cy + s * 0.4); g.lineTo(cx - s * 0.05, cy - s * 0.38); g.lineTo(cx + s * 0.05, cy - s * 0.38); g.lineTo(cx + s * 0.08, cy + s * 0.4); g.fill();
      g.fillRect(cx - s * 0.42, cy + s * 0.05, s * 0.84, s * 0.35);
      g.fillStyle = b; for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) g.fillRect(cx - s * 0.36 + i * s * 0.2, cy + s * 0.11 + j * s * 0.13, s * 0.1, s * 0.07);
      g.globalAlpha = 0.7; for (let k = 0; k < 3; k++) { g.beginPath(); g.arc(cx + s * (0.06 + k * 0.1), cy - s * (0.42 + k * 0.03), s * (0.06 + k * 0.02), 0, Math.PI * 2); g.fill(); }
      break;
    }
    case 'rain': {
      g.fillStyle = b; for (const [dx, dy, r] of [[-0.18, 0, 0.16], [0.02, -0.08, 0.2], [0.2, 0.02, 0.14]] as const) { g.beginPath(); g.arc(cx + dx * s, cy - s * 0.15 + dy * s, r * s, 0, Math.PI * 2); g.fill(); }
      g.fillRect(cx - s * 0.33, cy - s * 0.15, s * 0.66, s * 0.15);
      g.strokeStyle = a; g.lineWidth = s * 0.04; for (let k = 0; k < 5; k++) { const dx = cx - s * 0.28 + k * s * 0.14; g.beginPath(); g.moveTo(dx, cy + s * 0.1); g.lineTo(dx - s * 0.05, cy + s * 0.3); g.stroke(); }
      break;
    }
    case 'heart': {
      g.fillStyle = a; g.beginPath(); g.moveTo(cx, cy + s * 0.35); g.bezierCurveTo(cx - s * 0.55, cy - s * 0.05, cx - s * 0.25, cy - s * 0.45, cx, cy - s * 0.15); g.bezierCurveTo(cx + s * 0.25, cy - s * 0.45, cx + s * 0.55, cy - s * 0.05, cx, cy + s * 0.35); g.fill();
      g.strokeStyle = b; g.lineWidth = s * 0.03; g.stroke();
      break;
    }
    case 'rake': {
      // the Franconian rake (Frankenrechen): a white three-tined rake on red, as plain shapes (the flag's colours, no arms)
      g.fillStyle = a; g.fillRect(x, y, w, h);
      g.fillStyle = b; const hw = s * 0.34, th = s * 0.3;
      g.fillRect(cx - hw, cy - s * 0.1, hw * 2, s * 0.09);
      for (let k = 0; k < 3; k++) { const tx = cx - hw + s * 0.02 + k * (hw - s * 0.02); g.fillRect(tx, cy - s * 0.1, s * 0.06, th); }
      g.fillRect(cx - s * 0.025, cy - s * 0.4, s * 0.05, s * 0.3);
      break;
    }
    case 'star': g.fillStyle = a; star(g, cx, cy, s * 0.42); g.strokeStyle = b; g.lineWidth = s * 0.03; g.stroke(); break;
    case 'flowers': {
      for (let k = 0; k < 3; k++) {
        const fx = x + w * (0.2 + 0.3 * k), fy = cy - s * 0.1 + (k % 2) * s * 0.12;
        g.strokeStyle = c[2]; g.lineWidth = s * 0.03; g.beginPath(); g.moveTo(fx, fy); g.lineTo(fx, y + h); g.stroke();
        g.fillStyle = a; for (let i = 0; i < 6; i++) { const ang = i * Math.PI / 3; g.beginPath(); g.arc(fx + Math.cos(ang) * s * 0.07, fy + Math.sin(ang) * s * 0.07, s * 0.06, 0, Math.PI * 2); g.fill(); }
        g.fillStyle = b; g.beginPath(); g.arc(fx, fy, s * 0.045, 0, Math.PI * 2); g.fill();
      }
      break;
    }
    case 'grapes': {
      g.fillStyle = b; g.beginPath(); g.ellipse(cx + s * 0.15, cy - s * 0.3, s * 0.18, s * 0.09, -0.4, 0, Math.PI * 2); g.fill();
      g.strokeStyle = b; g.lineWidth = s * 0.03; g.beginPath(); g.moveTo(cx, cy - s * 0.25); g.lineTo(cx, cy - s * 0.4); g.stroke();
      g.fillStyle = a; const rows = [4, 3, 2, 1];
      rows.forEach((n, r) => { for (let i = 0; i < n; i++) { g.beginPath(); g.arc(cx + (i - (n - 1) / 2) * s * 0.15, cy - s * 0.15 + r * s * 0.13, s * 0.075, 0, Math.PI * 2); g.fill(); } });
      g.fillStyle = 'rgba(255,255,255,0.3)'; rows.forEach((n, r) => { for (let i = 0; i < n; i++) { g.beginPath(); g.arc(cx + (i - (n - 1) / 2) * s * 0.15 - s * 0.025, cy - s * 0.17 + r * s * 0.13, s * 0.02, 0, Math.PI * 2); g.fill(); } });
      break;
    }
    case 'pretzel': {
      g.strokeStyle = a; g.lineWidth = s * 0.1;
      g.beginPath(); g.moveTo(cx - s * 0.18, cy + s * 0.3); g.bezierCurveTo(cx - s * 0.1, cy, cx + s * 0.45, cy - s * 0.1, cx + s * 0.3, cy - s * 0.3);
      g.bezierCurveTo(cx + s * 0.18, cy - s * 0.45, cx - s * 0.18, cy - s * 0.45, cx - s * 0.3, cy - s * 0.3);
      g.bezierCurveTo(cx - s * 0.45, cy - s * 0.1, cx + s * 0.1, cy, cx + s * 0.18, cy + s * 0.3); g.stroke();
      g.fillStyle = b; for (let k = 0; k < 8; k++) g.fillRect(cx + (unit('salt' + k) - 0.5) * s * 0.6, cy + (unit('salt2' + k) - 0.7) * s * 0.5, s * 0.025, s * 0.025);
      break;
    }
    case 'wave': {
      g.lineWidth = s * 0.06;
      for (let k = 0; k < 3; k++) { g.strokeStyle = k % 2 ? b : a; g.beginPath(); for (let i = 0; i <= 24; i++) { const px = x + w * i / 24, py = cy - s * 0.2 + k * s * 0.2 + Math.sin(i / 24 * Math.PI * 4 + k) * s * 0.06; if (i) g.lineTo(px, py); else g.moveTo(px, py); } g.stroke(); }
      break;
    }
    case 'boat': {
      g.fillStyle = c[2] === 'rgba(0,0,0,0)' ? b : b; g.fillRect(cx - s * 0.12, cy - s * 0.12, s * 0.28, s * 0.14);
      g.fillStyle = '#c0392b'; g.beginPath(); g.moveTo(cx - s * 0.4, cy + s * 0.02); g.lineTo(cx + s * 0.4, cy + s * 0.02); g.lineTo(cx + s * 0.3, cy + s * 0.16); g.lineTo(cx - s * 0.32, cy + s * 0.16); g.fill();
      g.strokeStyle = a; g.lineWidth = s * 0.04; for (let k = 0; k < 2; k++) { g.beginPath(); g.moveTo(x, cy + s * (0.24 + k * 0.1)); g.bezierCurveTo(x + w * 0.3, cy + s * (0.2 + k * 0.1), x + w * 0.6, cy + s * (0.28 + k * 0.1), x + w, cy + s * (0.23 + k * 0.1)); g.stroke(); }
      break;
    }
    case 'sun': {
      g.fillStyle = a; g.beginPath(); g.arc(cx, cy, s * 0.2, 0, Math.PI * 2); g.fill();
      g.strokeStyle = a; g.lineWidth = s * 0.04; for (let i = 0; i < 12; i++) { const ang = i * Math.PI / 6; g.beginPath(); g.moveTo(cx + Math.cos(ang) * s * 0.27, cy + Math.sin(ang) * s * 0.27); g.lineTo(cx + Math.cos(ang) * s * 0.42, cy + Math.sin(ang) * s * 0.42); g.stroke(); }
      break;
    }
    case 'mountain': {
      // two peaks, the higher snow-capped (an alpine pack's mural)
      g.fillStyle = b; g.beginPath(); g.moveTo(cx - s * 0.48, cy + s * 0.3); g.lineTo(cx + s * 0.18, cy - s * 0.1); g.lineTo(cx + s * 0.5, cy + s * 0.3); g.fill();
      g.fillStyle = b; g.beginPath(); g.moveTo(cx - s * 0.42, cy + s * 0.3); g.lineTo(cx - s * 0.1, cy - s * 0.38); g.lineTo(cx + s * 0.26, cy + s * 0.3); g.fill();
      g.fillStyle = a; g.beginPath(); g.moveTo(cx - s * 0.1, cy - s * 0.38); g.lineTo(cx - s * 0.2, cy - s * 0.17); g.lineTo(cx - s * 0.1, cy - s * 0.22); g.lineTo(cx, cy - s * 0.17); g.fill();
      break;
    }
    default: g.fillStyle = a; star(g, cx, cy, s * 0.4);
  }
  g.restore();
}
