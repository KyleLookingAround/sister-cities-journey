// The tunnels along the line, by rule from the leg's features (OpenStreetMap's tunnel=yes ways, as tools/build-line.mjs
// and tools/osm-to-route.mjs read them): a bore swept along the default run's track at the rail level through every
// tunnel, its lining dark, and a plain portal round each mouth where the hill (the terrain, left uncut over the tunnel:
// src/render/terrain.ts, Formation) meets it. Wide enough for the tracks beside the run within it (a double-track
// tunnel is one bore). Merged per chunk with the line's other always-drawn steel: one draw call for each chunk with a
// tunnel in it, nothing per frame. A tunnel under BORE_MIN long stays open, as before. The shape is a stand-in from memory (a horseshoe 5.2 m wide and 6 m high over one
// track, as on a metre-gauge or an old single-track main line), not surveyed. And how dark it is inside (TunnelDark):
// the scene's light, the fog and the world drop away in a tunnel, the carriage's lamps and the night windows take over;
// a seam's jump (src/sim/condense.ts) lands in the same bore further on.
import * as THREE from 'three';
import { darkSpans } from '../../sim/condense.ts';
import type { FeatureDef, MetroStyle, RailLegDef } from '../../sim/types.ts';
import { Builder, matte, type LineCtx } from './linekit.ts';
import { lineSpeed } from '../../sim/route.ts';
import { mapColor } from '../palette.ts';

/** Tunnels shorter than this (m) stay open: a covered way or a road over the line, whose ground the elevation models
 *  rarely show (shared with the formation, src/render/terrain.ts). */
export const BORE_MIN = 80;
/** The bore's half-width beside one track, its wall's height before the roof springs, the crown above the rail, and the
 *  sample step along it, m; the portal's face round the mouth (out from the lining, up over the crown). */
const HALF = 2.6, SPRING = 3.4, CROWN = 6.0, STEP = 6, FOOT = -0.8, PORTAL = 1.6, PORTAL_TOP = 2.2;
/** A mouth on a line drawn by rule (a skeleton line's: its ground is the coarse model, so a portal must say where the
 *  hill is): a headwall WING m wider than the bore each side, up to where the hill over the mouth is (sampled HILL_IN m
 *  in) but HEAD_MIN over the crown at least and HEAD_MAX at most, with a coping COPING high and deep along its top; in
 *  concrete where the line runs at MODERN m/s or faster (a high-speed line's tunnels are modern), else in the region's
 *  bridge masonry (the pack's build.bridges.rail: stone or brick), concrete where it has none. By rule from the map's
 *  tunnels, not surveyed (17 December: on tier 0 the old face, 1.6 m round the bore in the lining's dark, read as a
 *  speck or nothing at Galleria Fasciano and La Fornace on the Nightjet to Roma). */
const WING = 4.5, HILL_IN = 12, HEAD_MIN = 2.8, HEAD_MAX = 16, COPING = 0.45, MODERN = 200 / 3.6;
/** On a line drawn by rule, a mouth stands where its cutting's floor ends: the first point in from the map's mouth (up
 *  to FACE_IN m) where the ground over the track rises FLOOR m over the rail (18 December: the coarse ground's hill
 *  rises over tens of metres, so at Galleria La Fornace, the mouth where OSM has it, the headwall stood in the open
 *  cutting and the lining showed above the ground beyond it). */
const FACE_IN = 60, FLOOR = 1.5;
/** The headwalls' colours where the tokens aren't read (--map-bridge-*, src/ui/styles/tokens.css). */
const HEAD_FALLBACK: Record<string, string> = { stone: '#9a9384', brick: '#7e4636', concrete: '#a3a199' };
/** A headwall's face (as the line's mouths on a line drawn by rule and tier 0's map tunnels, src/render/world/portals.ts,
 *  draw it): (across, up) points from the track's centre and the triangles between them, round a bore over tracks lo..hi
 *  up to T over the rail, WING wider each side; its outline's points first (left foot, left top, right top, right foot),
 *  then the bore's (profile). With the half-width and top for its coping. */
export function headwallFace(lo: number, hi: number, T: number): { pts: [number, number][]; tris: number[]; L: number; R: number } {
  const prof = profile(lo, hi), m = prof.length, L = lo - HALF - WING, R = hi + HALF + WING;
  const pts: [number, number][] = [[L, FOOT], [L, T], [R, T], [R, FOOT], ...prof], tris: number[] = [], i = (j: number) => 4 + j;
  tris.push(0, i(0), i(1), 0, i(1), 1);
  for (let j = 1; j < m - 2; j++) tris.push(1, i(j), i(j + 1));
  tris.push(1, i(m - 2), 2);
  tris.push(i(m - 2), i(m - 1), 3, i(m - 2), 3, 2);
  return { pts, tris, L, R };
}
/** How high a headwall stands over the rail for the hill `hill` m over it HILL_IN m in (NaN: not known). */
export const headTop = (hill: number): number => Math.max(CROWN + HEAD_MIN, Math.min(HEAD_MAX, Number.isFinite(hill) ? hill + 0.5 : 0));
export { HILL_IN, COPING, CROWN, HEAD_FALLBACK };

/** The bore's cross-section as (across, up) from the track's centre: a horseshoe, wall to wall over the crown, for a
 *  bore spanning offsets lo..hi (left negative). */
function profile(lo: number, hi: number): [number, number][] {
  const out: [number, number][] = [[lo - HALF, FOOT], [lo - HALF, SPRING]];
  const c = (lo + hi) / 2, half = (hi - lo) / 2 + HALF, rise = CROWN - SPRING;
  for (let k = 1; k < 8; k++) { const a = Math.PI * (1 - k / 8); out.push([c + Math.cos(a) * half, SPRING + Math.sin(a) * rise]); }
  out.push([hi + HALF, SPRING], [hi + HALF, FOOT]);
  return out;
}

/** m into a tunnel before it's fully dark. */
const DARK_IN = 70;
/** A metro's underground station: its hall's length either side of where the train stops, its walls beyond the
 *  outermost tracks, its ceiling over the rail (m), and how dark it is there (the platform's lamps, not daylight). */
const HALL = 55, HALL_WALL = 6.0, HALL_CEIL = 4.8, HALL_DARK = 0.3, HALL_EASE = 12;
/** The stretches of a city line's track that are its underground stops' halls (around each stop's chainage): every
 *  stop of a metro, and a tram's stops under the ground (Piccadilly's undercroft); none for a train. */
export function hallsOf(leg: Pick<RailLegDef, 'mode' | 'stations' | 'calls' | 'features'>): [number, number][] {
  if (!leg.mode) return [];
  const bores = leg.features.filter(f => f.kind === 'tunnel' && f.to - f.from >= BORE_MIN);
  const at = (leg.stations ?? leg.calls).map(s => s.at).filter(a => leg.mode === 'metro' || bores.some(f => a > f.from && a < f.to));
  return at.map(a => [a - HALL, a + HALL] as [number, number]);
}

/** How dark it is along a train's track: 0 outside, rising to 1 within DARK_IN of a bore's mouth (bores nearly
 *  touching are one stretch of dark, as the condensing has it). The tunnels drawn are the ones that darken. */
export class TunnelDark {
  private spans: [number, number][];
  /** The lit halls of underground stations (hallsOf): dark only HALL_DARK there, easing in over HALL_EASE m. */
  private halls: [number, number][];
  constructor(features: FeatureDef[], halls: [number, number][] = []) { this.spans = darkSpans(features.filter(f => f.kind !== 'tunnel' || f.to - f.from >= BORE_MIN)); this.halls = halls; }
  dark(s: number): number {
    for (const [a, b] of this.spans) if (s > a && s < b) {
      let d = Math.min(1, Math.min(s - a, b - s) / DARK_IN);
      for (const [h0, h1] of this.halls) if (s > h0 - HALL_EASE && s < h1 + HALL_EASE) { const t = Math.min(1, Math.min(s - h0 + HALL_EASE, h1 + HALL_EASE - s) / HALL_EASE); d = Math.min(d, d + (HALL_DARK - d) * t); }
      return d;
    }
    return 0;
  }
  /** Whether chainage s is in an underground station's hall (inside a bore). */
  inHall(s: number): boolean { return this.halls.some(([a, b]) => s > a && s < b) && this.inside(s); }
  /** Whether chainage s is inside a bore. */
  inside(s: number): boolean { return this.spans.some(([a, b]) => s > a && s < b); }
}

export function buildTunnels(ctx: LineCtx): THREE.Group {
  const g = new THREE.Group(); g.name = 'tunnels';
  const bores = ctx.leg.features.filter(f => f.kind === 'tunnel' && f.to - f.from >= BORE_MIN);
  if (!bores.length) return g;
  const P = ctx.mainPath, perChunk = new Map<THREE.Group, Builder>(), hallParts = new Map<THREE.Group, HallParts>();
  const builderAt = (x: number, z: number): Builder => { const home = ctx.chunk(x, z); let b = perChunk.get(home); if (!b) { b = new Builder(); perChunk.set(home, b); } return b; };
  // the headwalls of a line drawn by rule, per chunk and material (HEAD_*)
  const ruled = ctx.route.tier === 0 || !!ctx.route.bare || ctx.leg.tier === 0;
  const heads = new Map<string, Builder>(), headAt = (x: number, z: number, mat: string): Builder => { const home = ctx.chunk(x, z); const k = `${home.uuid}|${mat}`; let b = heads.get(k); if (!b) { b = new Builder(); heads.set(k, b); homes.set(k, home); } return b; };
  const homes = new Map<string, THREE.Group>();
  let portals = 0;
  const hallAt = (x: number, z: number) => { const home = ctx.chunk(x, z); let h = hallParts.get(home); if (!h) { h = { wall: new Builder(), ceil: new Builder(), light: new Builder(), band: new Builder(), plates: new Map() }; hallParts.set(home, h); } return h; };
  // (each hall's station, for its name plates: the stop the leg calls at within it)
  const nameIn = (h0: number, h1: number): string => { const st = ctx.leg.stations?.find(x => x.at >= h0 - 1 && x.at <= h1 + 1); return (st && ctx.route.places[st.place]?.name) ?? ''; };
  // a metro's stations underground: each bore is cut round their halls, and the halls drawn between
  const halls = hallsOf(ctx.leg), pieces: { from: number; to: number; mouths: [boolean, boolean] }[] = [];
  for (const f of bores) {
    let a = Math.max(0, f.from), open0 = true; const end = Math.min(P.length, f.to);
    for (const [h0, h1] of halls.filter(([h0, h1]) => h1 > a && h0 < end).sort((x, y) => x[0] - y[0])) {
      if (h0 - a > 4) pieces.push({ from: a, to: h0, mouths: [open0, false] });
      hall(ctx, Math.max(a, h0), Math.min(end, h1), hallAt, nameIn(h0, h1));
      a = Math.min(end, h1); open0 = false;
    }
    if (end - a > 4) pieces.push({ from: a, to: end, mouths: [open0, true] });
  }
  /** A mouth's headwall (a line drawn by rule): its face round the bore's outline (prof) up to the hill, and a coping. */
  const headwall = (s: number, out: -1 | 1, lo: number, hi: number): void => {
    const p = P.at(s), rx = -p.dz, rz = p.dx, y = ctx.railY(p.x, p.z), nx = p.dx * out, nz = p.dz * out;
    const q = P.at(Math.max(0, Math.min(P.length, s - out * HILL_IN))), hill = ctx.ground.heightAt(q.x, q.z) - ctx.railY(q.x, q.z);
    const T = headTop(hill), face = headwallFace(lo, hi, T), L = face.L, R = face.R;
    const style = ctx.styleAt?.(p.x, p.z).bridges?.rail, kind = lineSpeed(ctx.leg, s) >= MODERN || (style !== 'stone' && style !== 'brick') ? 'concrete' : style;
    const b = headAt(p.x, p.z, kind);
    const at = (u: number, h: number): number => b.v(p.x + rx * u, y + h, p.z + rz * u, nx, 0, nz, u / 4, h / 4);
    const ids = face.pts.map(([u, h]) => at(u, h));
    for (let k = 0; k < face.tris.length; k += 3) b.tri(ids[face.tris[k]!]!, ids[face.tris[k + 1]!]!, ids[face.tris[k + 2]!]!);
    // the coping along its top, a little proud of the face (in the wall's own mesh: one draw a chunk)
    b.box(p.x + rx * (L + R) / 2 + nx * 0.2, y + T + COPING / 2, p.z + rz * (L + R) / 2 + nz * 0.2, rx, rz, R - L + 0.6, COPING, 1.0);
    portals++;
  };
  /** m in from a mouth at s (dir +1 into the bore from its start, -1 from its end) to where its cutting's floor ends. */
  const floorIn = (s: number, dir: 1 | -1, room: number): number => {
    let off = 0;
    for (let k = 0; k <= Math.min(FACE_IN, room); k += 2) { const q = P.at(s + dir * k); if (ctx.ground.heightAt(q.x, q.z) - ctx.railY(q.x, q.z) <= FLOOR) off = k; else break; }
    return off;
  };
  for (const f of pieces) {
    let s0 = f.from, s1 = f.to; if (s1 - s0 < BORE_MIN / 2 && f.mouths[0] && f.mouths[1]) continue;
    // (a line drawn by rule: each open mouth moved in to its cutting's end, FACE_IN)
    if (ruled) { const room = (s1 - s0) / 3; if (f.mouths[0]) s0 += floorIn(s0, 1, room); if (f.mouths[1]) s1 -= floorIn(s1, -1, room); }
    const n = Math.max(2, Math.ceil((s1 - s0) / STEP) + 1);
    // the tracks beside the run within the bore, from the formation's spread (every drawn track within 25 m), kept to 6 m
    let lo = 0, hi = 0; for (let k = 0; k < n; k++) { const [a, b] = ctx.formation(s0 + (s1 - s0) * k / (n - 1)); lo = Math.min(lo, Math.max(-6, a)); hi = Math.max(hi, Math.min(6, b)); }
    const prof = profile(lo, hi), m = prof.length;
    const mid = P.at((s0 + s1) / 2), b = builderAt(mid.x, mid.z);
    // the lining: rings every STEP, quads between, facing in
    const ring = (s: number): number => {
      const p = P.at(s), rx = -p.dz, rz = p.dx, y = ctx.railY(p.x, p.z), i0 = b.count;
      for (let j = 0; j < m; j++) {
        const [u, h] = prof[j]!, a = j === 0 || j === m - 1 ? 0 : Math.atan2(h - SPRING, u - (lo + hi) / 2);
        // the normal points into the bore: across from the walls, down from the roof
        const nu = j <= 1 ? 1 : j >= m - 2 ? -1 : -Math.cos(a), nh = j <= 1 || j >= m - 2 ? 0 : -Math.sin(a);
        b.v(p.x + rx * u, y + h, p.z + rz * u, rx * nu, nh, rz * nu, s / 4, j / (m - 1));
      }
      return i0;
    };
    let prev = ring(s0);
    for (let k = 1; k < n; k++) {
      const cur = ring(s0 + (s1 - s0) * k / (n - 1));
      for (let j = 0; j < m - 1; j++) b.quad(prev + j, prev + j + 1, cur + j + 1, cur + j);
      prev = cur;
    }
    // a portal at each mouth: a flat face round the bore's opening, out to PORTAL beside it and PORTAL_TOP over the crown
    for (const [s, out, open] of [[s0, -1, f.mouths[0]], [s1, 1, f.mouths[1]]] as const) {
      // (where the bore meets a station's hall the same face is its end wall)
      const p = P.at(s), rx = -p.dz, rz = p.dx, y = ctx.railY(p.x, p.z), nx = p.dx * out, nz = p.dz * out;
      if (ruled && open) { headwall(s, out, lo, hi); continue; }
      const L = lo - HALF - PORTAL, R = hi + HALF + PORTAL, T = CROWN + PORTAL_TOP;
      const at = (u: number, h: number): number => b.v(p.x + rx * u, y + h, p.z + rz * u, nx, 0, nz);
      const outer = [at(L, FOOT), at(L, T), at(R, T), at(R, FOOT)];
      const inner = prof.map(([u, h]) => at(u, h));
      // the face between the outer frame and the bore's outline: the left jamb, the head over the arch, the right jamb
      const first = inner[0]!, last = inner[m - 1]!;
      b.quad(outer[0]!, first, inner[1]!, outer[1]!);
      for (let j = 1; j < m - 2; j++) b.tri(outer[1]!, inner[j]!, inner[j + 1]!);
      b.tri(outer[1]!, inner[m - 2]!, outer[2]!);
      b.quad(inner[m - 2]!, last, outer[3]!, outer[2]!);
    }
  }
  const mat = matte('tunnel-lining', '#3b3631', undefined, { side: THREE.DoubleSide });
  const headMats: Record<string, THREE.Material> = {};
  for (const [k, b] of heads) {
    const kind = k.split('|')[1]!, m = headMats[kind] ??= matte(`bridge-${kind}`, HEAD_FALLBACK[kind] ?? '#a3a199', undefined, { side: THREE.DoubleSide });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
    geo.setIndex(b.idx); geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, m); mesh.name = 'tunnel-portal'; mesh.matrixAutoUpdate = false; mesh.updateMatrix();
    homes.get(k)!.add(mesh);
  }
  for (const [home, b] of perChunk) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
    geo.setIndex(b.idx); geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, mat); mesh.name = 'tunnel'; mesh.matrixAutoUpdate = false; mesh.updateMatrix();
    home.add(mesh);
  }
  // the halls in the network's style (ctx.leg.hall, from the packs: src/sim/stops.ts, dressHalls), else plain
  const st = ctx.leg.hall ?? {};
  const wallMat = matte(st.wall ?? 'metro-wall', '#d6d2c6', st.tiles ? wallTex(st.tiles) : undefined), ceilMat = matte(st.ceiling ?? 'metro-ceiling', '#8f9396'), lightMat = matte('metro-light', '#fff6dc', undefined, { emissive: mapColor('metro-light', '#fff6dc') });
  const bandMat = matte(st.band ?? 'metro-ceiling', '#8f9396');
  for (const [home, h] of hallParts) {
    for (const [b, m, name] of [[h.wall, wallMat, 'station-hall'], [h.ceil, ceilMat, 'station-hall'], [h.light, lightMat, 'station-lights'], [h.band, bandMat, 'station-hall']] as const) { const mesh = b.mesh(m, name); if (mesh) home.add(mesh); }
    for (const [n, b] of h.plates) { const mesh = b.mesh(new THREE.MeshLambertMaterial({ map: plateTex(n, st), emissive: 0xffffff, emissiveMap: plateTex(n, st), emissiveIntensity: 0.25 }), 'station-name-plates'); if (mesh) home.add(mesh); }
  }
  g.userData.portals = portals;   // (how many headwalls, for the checks)
  return g;
}

/** A hall's parts in a chunk: its walls, ceiling, lamps and frieze, and its name plates by station. */
interface HallParts { wall: Builder; ceil: Builder; light: Builder; band: Builder; plates: Map<string, Builder> }
/** The name plates: their middle above the rail level, size and spacing, m. */
const PLATE_Y = 2.6, PLATE_W = 5.0, PLATE_H = 1.0, PLATE_EVERY = 14;
const texCache = new Map<string, THREE.CanvasTexture>();
const rgb = (c: THREE.Color, k = 1) => `rgb(${Math.min(255, c.r * 255 * k) | 0},${Math.min(255, c.g * 255 * k) | 0},${Math.min(255, c.b * 255 * k) | 0})`;
/** The walls' finish, a metre square repeating, in white to be tinted by the wall's token: 'bevel' tiles 0.15 by 0.075 m
 *  with their edges catching the light (Paris's), square 'flat' tiles of 0.15 m, or enamel 'panel's 1 m by 0.5 m. */
function wallTex(kind: NonNullable<MetroStyle['tiles']>): THREE.CanvasTexture {
  let t = texCache.get(kind); if (t) return t;
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d')!;
  const [cols, rows] = kind === 'bevel' ? [6, 13] : kind === 'flat' ? [6, 6] : [1, 2], w = 256 / cols, h = 256 / rows, grout = 2;
  g.fillStyle = '#d4d4d0'; g.fillRect(0, 0, 256, 256);
  for (let r = 0; r < rows; r++) for (let i = -1; i <= cols; i++) {
    const x = i * w + (kind === 'bevel' && r % 2 ? w / 2 : 0), y = r * h;
    if (kind === 'bevel') {
      const gr = g.createLinearGradient(x, y, x, y + h); gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.25, '#f2f2f0'); gr.addColorStop(0.8, '#e6e6e3'); gr.addColorStop(1, '#c9c9c5');
      g.fillStyle = gr;
    } else g.fillStyle = kind === 'flat' ? '#f4f4f1' : '#ededea';
    g.fillRect(x + grout / 2, y + grout / 2, w - grout, h - grout);
  }
  t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; texCache.set(kind, t);
  return t;
}
/** A station's name plate: its name in the style's lettering on the plate's colour, a white rule inside the edge where
 *  the style has one (Paris's enamel). */
function plateTex(name: string, st: MetroStyle): THREE.CanvasTexture {
  const key = `${name}|${st.plate ?? ''}|${st.plateText ?? ''}|${st.frame ? 1 : 0}|${st.caps ? 1 : 0}`;
  let t = texCache.get(key); if (t) return t;
  const c = document.createElement('canvas'); c.width = 512; c.height = 100; const g = c.getContext('2d')!;
  g.fillStyle = rgb(mapColor(st.plate ?? 'metro-plate', '#24356b')); g.fillRect(0, 0, 512, 100);
  const ink = rgb(mapColor(st.plateText ?? 'metro-plate-text', '#ffffff'));
  if (st.frame) { g.strokeStyle = ink; g.lineWidth = 4; g.strokeRect(9, 9, 494, 82); }
  const text = st.caps ? name.toUpperCase() : name;
  let size = 56; g.font = `600 ${size}px system-ui, sans-serif`;
  while (g.measureText(text).width > 460 && size > 20) { size -= 2; g.font = `600 ${size}px system-ui, sans-serif`; }
  g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 256, 52);
  t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; texCache.set(key, t);
  return t;
}

/** An underground station's hall from chainage s0 to s1: walls HALL_WALL m beyond the outermost tracks (room for a
 *  platform either side), a ceiling HALL_CEIL m over the rail with two strips of lamps along it over the platforms' edges,
 *  and end walls round the bores' mouths. A stand-in from memory of a metro station's box, not surveyed. */
function hall(ctx: LineCtx, s0: number, s1: number, at: (x: number, z: number) => HallParts, name = ''): void {
  const P = ctx.mainPath, STEPH = 10;
  let lo = 0, hi = 0; for (let s = s0; s <= s1; s += STEPH) { const [a, b] = ctx.formation(s); lo = Math.min(lo, Math.max(-6, a)); hi = Math.max(hi, Math.min(6, b)); }
  const L = lo - HALL_WALL, R = hi + HALL_WALL, W = R - L;
  for (let s = s0; s < s1; s += STEPH) {
    const len = Math.min(STEPH, s1 - s), p = P.at(s + len / 2), rx = -p.dz, rz = p.dx, y = ctx.railY(p.x, p.z), h = at(p.x, p.z);
    for (const o of [L - 0.15, R + 0.15]) h.wall.box(p.x + rx * o, y + HALL_CEIL / 2 - 0.5, p.z + rz * o, p.dx, p.dz, len + 0.05, HALL_CEIL + 1, 0.3);
    h.ceil.box(p.x + rx * (L + R) / 2, y + HALL_CEIL + 0.1, p.z + rz * (L + R) / 2, p.dx, p.dz, len + 0.05, 0.2, W + 0.6);
    for (const o of [lo - 2.6, hi + 2.6]) h.light.box(p.x + rx * o, y + HALL_CEIL - 0.06, p.z + rz * o, p.dx, p.dz, len * 0.8, 0.08, 0.35);
    // a frieze along each wall over the name plates, where the style has one
    if (ctx.leg.hall?.band) for (const o of [L + 0.02, R - 0.02]) h.band.box(p.x + rx * o, y + PLATE_Y + 0.75, p.z + rz * o, p.dx, p.dz, len + 0.05, 0.22, 0.04);
  }
  // the station's name on enamel plates along both walls, facing the track, every PLATE_EVERY m, read the right way round
  if (name) for (let s = s0 + 6; s <= s1 - 6; s += PLATE_EVERY) {
    const p = P.at(s), rx = -p.dz, rz = p.dx, y = ctx.railY(p.x, p.z) + PLATE_Y, pb = at(p.x, p.z).plates;
    let b = pb.get(name); if (!b) { b = new Builder(); pb.set(name, b); }
    for (const [o, dir] of [[L + 0.04, 1], [R - 0.04, -1]] as const) {
      // along the track's way on the left wall, against it on the right, so the name reads left to right from the train
      const ux = p.dx * dir * PLATE_W / 2, uz = p.dz * dir * PLATE_W / 2, cx = p.x + rx * o, cz = p.z + rz * o;
      b.faceN([{ x: cx - ux, y: y - PLATE_H / 2, z: cz - uz }, { x: cx + ux, y: y - PLATE_H / 2, z: cz + uz }, { x: cx + ux, y: y + PLATE_H / 2, z: cz + uz }, { x: cx - ux, y: y + PLATE_H / 2, z: cz - uz }], [rx * dir, 0, rz * dir], [[0, 0], [1, 0], [1, 1], [0, 1]]);
    }
  }
  // the end walls: from each side wall in to the bore's opening (whose face the bore's mouth draws), and over it
  for (const s of [s0, s1]) {
    const p = P.at(s), rx = -p.dz, rz = p.dx, y = ctx.railY(p.x, p.z), h = at(p.x, p.z), bl = lo - HALF - PORTAL, br = hi + HALF + PORTAL;
    if (bl > L) h.wall.box(p.x + rx * (L + bl) / 2, y + HALL_CEIL / 2 - 0.5, p.z + rz * (L + bl) / 2, rx, rz, bl - L, HALL_CEIL + 1, 0.3);
    if (br < R) h.wall.box(p.x + rx * (R + br) / 2, y + HALL_CEIL / 2 - 0.5, p.z + rz * (R + br) / 2, rx, rz, R - br, HALL_CEIL + 1, 0.3);
  }
}
