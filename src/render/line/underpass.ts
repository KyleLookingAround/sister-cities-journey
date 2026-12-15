// A station's ways below its platforms, from its walkable areas (each place's `walkable` in src/data/network/places/, from
// OpenStreetMap's footways): each subway corridor as a tiled tunnel (floor, walls with a coloured band, a ceiling with
// strip lights), each flight of stairs as steps with yellow nosings between walls, a handrail each side, and where a
// flight comes up through a platform an opening in the platform with railings round it (stairHoles gives the
// openings to the platform builder). Walls stay open wherever another way or floor at that height carries on, so the
// junctions and the stairs' feet open into the subway. Rules for any station whose walkable areas go below platform
// level; merged per material. Nothing here allocates per frame or changes the journey.
import * as THREE from 'three';
import type { PlaceDef, WalkAreaDef } from '../../sim/types.ts';
import { mapColor } from '../palette.ts';
import { Builder, matte, type LineCtx } from './linekit.ts';
import { farByName } from '../view/cull.ts';

type XZ = { x: number; z: number };
/** Platform top over the rail, m (as stations.ts draws it). */
const TOP = 0.915;
/** Clear height of a subway, the width of a subway and a flight, m. */
const HEAD = 2.6, SUB_W = 3.6, STAIR_W = 2.8, RISE = 0.17;

interface Way { a: XZ; b: XZ; la: number; lb: number; kind: WalkAreaDef['kind']; w: number; L: number; ux: number; uz: number; open: boolean }

/** The corridors below platform level (levels relative to the platform top), as ways with their ends and widths. */
function waysOf(ctx: LineCtx, pl: PlaceDef): Way[] {
  const out: Way[] = [];
  for (const a of pl.walkable?.areas ?? []) {
    if (!a.along || !Array.isArray(a.level)) continue;
    const [la, lb] = a.level; if (Math.min(la, lb) > -1) continue;   // below the platforms only (a footbridge is drawn as a structure)
    if (a.kind !== 'stairs' && a.kind !== 'subway' && a.kind !== 'ramp' && a.kind !== 'walkway') continue;
    const A = ctx.xz(a.along[0][0], a.along[0][1]), B = ctx.xz(a.along[1][0], a.along[1][1]), L = Math.hypot(B.x - A.x, B.z - A.z);
    if (L < 0.3) continue;
    out.push({ a: A, b: B, la, lb, kind: a.kind, w: a.kind === 'stairs' ? STAIR_W : SUB_W, L, ux: (B.x - A.x) / L, uz: (B.z - A.z) / L, open: !!a.open });
  }
  return out;
}

/** The openings each flight makes in the platforms it comes up through: rectangles (x, z), over the flight's top end
 *  where it has less than head height under the platform. */
export function stairHoles(ctx: LineCtx, pl: PlaceDef): XZ[][] {
  const out: XZ[][] = [];
  for (const w of waysOf(ctx, pl)) {
    if (w.kind !== 'stairs' && !(Math.max(w.la, w.lb) < -1 && Math.max(w.la, w.lb) > -HEAD)) continue;
    // along the flight (t from a to b), where the floor is within HEAD - 0.2 of the platform top
    const lvl = (t: number) => w.la + (w.lb - w.la) * t, open = (t: number) => lvl(t) + HEAD - 0.2 > 0;
    let t0 = -1, t1 = -1; for (let t = 0; t <= 1.0001; t += 0.02) if (open(t)) { if (t0 < 0) t0 = t; t1 = t; }
    if (t0 < 0) continue;
    const hw = w.w / 2 + 0.1, P = (t: number, s: number) => ({ x: w.a.x + w.ux * w.L * t - w.uz * s, z: w.a.z + w.uz * w.L * t + w.ux * s });
    out.push([P(t0, -hw), P(t1, -hw), P(t1, hw), P(t0, hw)]);
  }
  return out;
}

/** Every subway and flight drawn (its footprint and the heights of its floor and ceiling), to tell when the camera is
 *  inside one below the platforms: the world (terrain, buildings) is hidden then, as in a tunnel, so nothing outside
 *  shows through (up a flight it comes back as the eye nears the platform). Kept
 *  by key, so a station built again replaces its own. */
interface Shell { ax: number; az: number; ux: number; uz: number; L: number; hw: number; y0a: number; y0b: number; top: number }
const SHELLS = new Map<string, Shell[]>();
/** The shells drawn, for the checks: each way's middle and floor height. */
export const underpassShells = (): { x: number; z: number; y: number; L: number }[] => [...SHELLS.values()].flat().map(s => ({ x: s.ax + s.ux * s.L / 2, z: s.az + s.uz * s.L / 2, y: (s.y0a + s.y0b) / 2, L: s.L }));
/** Whether (x, y, z) is inside a drawn subway or flight, below its ceiling. */
export function insideUnderpass(x: number, y: number, z: number): boolean {
  for (const list of SHELLS.values()) for (const s of list) {
    const vx = x - s.ax, vz = z - s.az, t = vx * s.ux + vz * s.uz; if (t < -0.3 || t > s.L + 0.3) continue;
    if (Math.abs(vx * -s.uz + vz * s.ux) > s.hw + 0.3) continue;
    const f = s.y0a + (s.y0b - s.y0a) * Math.max(0, Math.min(1, t / s.L));
    if (y > f - 0.5 && y < Math.min(f + HEAD + 0.2, s.top - 0.2)) return true;
  }
  return false;
}

/** The camera layer drawn while inside a shell (src/main.ts): the subways' meshes are on it as well as the usual one. */
export const SHELL_LAYER = 1;

/** How far (x, z) is from the side walls of the subway or flight it stands in (the roomiest where ways meet), or null
 *  outside every shell: the walk keeps the camera clear of them (the checks: window.__view.subway()). */
export function underpassClearance(x: number, y: number, z: number): number | null {
  let best: number | null = null;
  for (const list of SHELLS.values()) for (const s of list) {
    const vx = x - s.ax, vz = z - s.az, t = vx * s.ux + vz * s.uz; if (t < -0.3 || t > s.L + 0.3) continue;
    const r = Math.abs(vx * -s.uz + vz * s.ux); if (r > s.hw + 0.3) continue;
    const f = s.y0a + (s.y0b - s.y0a) * Math.max(0, Math.min(1, t / s.L)); if (y < f - 0.5 || y > f + HEAD + 0.2) continue;
    best = Math.max(best ?? -Infinity, s.hw - r);
  }
  return best;
}

/** The station's subways and stairs, merged per material, in one group. */
export function buildUnderpass(ctx: LineCtx, pl: PlaceDef, holes: XZ[][]): THREE.Group | null {
  const ways = waysOf(ctx, pl); if (!ways.length) return null;
  const g = new THREE.Group(); g.name = 'underpass';
  const floor = new Builder(), wall = new Builder(), band = new Builder(), ceil = new Builder(), lamp = new Builder(), nose = new Builder(), rail = new Builder(), tread = new Builder();
  const yAt = (p: XZ, lv: number) => ctx.railY(p.x, p.z) + TOP + lv;
  const carries = carrierOf(ctx, pl, ways);
  // the shells, for insideUnderpass (a flight's top under a platform opening counts only below the platform)
  SHELLS.set(`${pl.name}|${ways[0]!.a.x.toFixed(0)},${ways[0]!.a.z.toFixed(0)}`, ways.filter(w => !w.open).map(w => ({ ax: w.a.x, az: w.a.z, ux: w.ux, uz: w.uz, L: w.L, hw: w.w / 2, y0a: yAt(w.a, w.la), y0b: yAt(w.b, w.lb), top: Math.min(yAt(w.a, 0), yAt(w.b, 0)) })));
  for (const w of ways) {
    const steps = w.kind === 'stairs' && Math.abs(w.lb - w.la) > 0.3, rx = -w.uz, rz = w.ux, hw = w.w / 2;
    const lv = (s: number) => w.la + (w.lb - w.la) * Math.max(0, Math.min(1, s / w.L));
    const P = (s: number, o: number) => ({ x: w.a.x + w.ux * s + rx * o, z: w.a.z + w.uz * s + rz * o });
    // the floor (steps on a flight)
    if (steps) {
      const n = Math.max(2, Math.round(Math.abs(w.lb - w.la) / RISE)), run = w.L / n;
      for (let i = 0; i < n; i++) {
        const s = (i + 0.5) * run, c = P(s, 0), top = yAt(c, w.la + (w.lb - w.la) * (i + 0.5) / n);
        tread.box(c.x, top - RISE, c.z, w.ux, w.uz, run + 0.02, RISE * 2, w.w);
        // the nosing: a yellow strip at the step's edge (the edge facing down the flight)
        const e = (w.la > w.lb ? s + run / 2 : s - run / 2), ec = P(e, 0);
        nose.box(ec.x, top + 0.004, ec.z, w.ux, w.uz, 0.06, 0.012, w.w - 0.1);
      }
    } else {
      const a0 = P(-0.2, -hw), a1 = P(-0.2, hw), b0 = P(w.L + 0.2, -hw), b1 = P(w.L + 0.2, hw);
      floor.faceN([{ x: a0.x, y: yAt(a0, w.la), z: a0.z }, { x: b0.x, y: yAt(b0, w.lb), z: b0.z }, { x: b1.x, y: yAt(b1, w.lb), z: b1.z }, { x: a1.x, y: yAt(a1, w.la), z: a1.z }], [0, 1, 0], [[0, 0], [w.L / 1.2, 0], [w.L / 1.2, w.w / 1.2], [0, w.w / 1.2]]);
    }
    // the walls, in 0.5 m pieces, each left out where the way carries on past it; up to the ceiling, or on a flight up
    // to the platform top where it comes up through an opening
    const under = (s: number) => { const p = P(s, 0); return holes.some(h => inPoly(p, h)); };
    // (a way open to the sky: its steps and handrails only, no walls or ceiling)
    if (w.open) {
      if (steps) for (const side of [-1, 1]) { const p0 = P(0, side * (hw - 0.08)), p1 = P(w.L, side * (hw - 0.08)); rail.beam({ x: p0.x, y: yAt(p0, w.la) + 0.95, z: p0.z }, { x: p1.x, y: yAt(p1, w.lb) + 0.95, z: p1.z }, 0.05, rx, rz); }
      continue;
    }
    for (const side of [-1, 1]) {
      const n = Math.max(1, Math.ceil(w.L / 0.5));
      for (let i = 0; i < n; i++) {
        const s0 = (i / n) * w.L, s1 = ((i + 1) / n) * w.L, sm = (s0 + s1) / 2, probe = P(sm, side * (hw + 0.35));
        // a flight's sides are walled all the way up (only its ends carry on), except where the wall itself would stand
        // inside another way's floor (a flight's foot opening sideways out of a subway)
        if (w.kind === 'stairs' ? carries(w, P(sm, side * (hw - 0.15)), lv(sm), true) : carries(w, probe, lv(sm))) continue;
        const p0 = P(s0, side * hw), p1 = P(s1, side * hw), f0 = yAt(p0, lv(s0)), f1 = yAt(p1, lv(s1));
        const t0 = under(s0) ? ctx.railY(p0.x, p0.z) + TOP : f0 + HEAD, t1 = under(s1) ? ctx.railY(p1.x, p1.z) + TOP : f1 + HEAD;
        const nrm: [number, number, number] = [-rx * side, 0, -rz * side];
        wall.faceN([{ x: p0.x, y: f0, z: p0.z }, { x: p1.x, y: f1, z: p1.z }, { x: p1.x, y: t1, z: p1.z }, { x: p0.x, y: t0, z: p0.z }], nrm, [[s0 / 0.6, 0], [s1 / 0.6, 0], [s1 / 0.6, (t1 - f1) / 0.3], [s0 / 0.6, (t0 - f0) / 0.3]]);
        // a band of coloured tiles at shoulder height, and the handrail on a flight
        band.faceN([{ x: p0.x - rx * side * 0.01, y: f0 + 1.3, z: p0.z - rz * side * 0.01 }, { x: p1.x - rx * side * 0.01, y: f1 + 1.3, z: p1.z - rz * side * 0.01 }, { x: p1.x - rx * side * 0.01, y: f1 + 1.6, z: p1.z - rz * side * 0.01 }, { x: p0.x - rx * side * 0.01, y: f0 + 1.6, z: p0.z - rz * side * 0.01 }], nrm);
        if (steps) rail.beam({ x: p0.x - rx * side * 0.08, y: f0 + 0.95, z: p0.z - rz * side * 0.08 }, { x: p1.x - rx * side * 0.08, y: f1 + 0.95, z: p1.z - rz * side * 0.08 }, 0.05, rx, rz);
      }
      // the ends, closed where nothing carries on
      for (const s of [0, w.L]) {
        const out = s === 0 ? -1 : 1, probe = P(s + out * 0.5, 0); if (carries(w, probe, lv(s)) || under(s)) continue;
        const p0 = P(s, -hw), p1 = P(s, hw), f = yAt(P(s, 0), lv(s));
        wall.faceN([{ x: p0.x, y: f, z: p0.z }, { x: p1.x, y: f, z: p1.z }, { x: p1.x, y: f + HEAD, z: p1.z }, { x: p0.x, y: f + HEAD, z: p0.z }], [-w.ux * out, 0, -w.uz * out], [[0, 0], [w.w / 0.6, 0], [w.w / 0.6, HEAD / 0.3], [0, HEAD / 0.3]]);
      }
    }
    // the ceiling (not over an opening), and strip lights down its middle every 4 m
    const nC = Math.max(1, Math.ceil(w.L / 1));
    for (let i = 0; i < nC; i++) {
      const s0 = (i / nC) * w.L, s1 = ((i + 1) / nC) * w.L; if (under((s0 + s1) / 2)) continue;
      const q = [P(s0, -hw), P(s1, -hw), P(s1, hw), P(s0, hw)], ls = [s0, s1, s1, s0];
      ceil.faceN(q.map((p, k) => ({ x: p.x, y: yAt(p, lv(ls[k]!)) + HEAD, z: p.z })), [0, -1, 0]);
    }
    for (let s = 1.5; s < w.L - 0.5; s += 4) { if (under(s)) continue; const c = P(s, 0); lamp.box(c.x, yAt(c, lv(s)) + HEAD - 0.04, c.z, w.ux, w.uz, 1.4, 0.06, 0.22); }
  }
  // each opening's edge: the platform's slab, faced down to below its soffit
  for (const h of holes) for (let i = 0; i < h.length; i++) {
    const p = h[i]!, q = h[(i + 1) % h.length]!, yp = ctx.railY(p.x, p.z) + TOP, yq = ctx.railY(q.x, q.z) + TOP;
    wall.face([{ x: p.x, y: yp - 0.45, z: p.z }, { x: q.x, y: yq - 0.45, z: q.z }, { x: q.x, y: yq, z: q.z }, { x: p.x, y: yp, z: p.z }]);
  }
  // railings round each opening on the platform, on its sides and its far end (the flight's foot side is where it
  // goes down; the top end, where people step on, stays open)
  for (const h of holes) {
    const [a, b, c, d] = h as [XZ, XZ, XZ, XZ];
    for (const [p, q] of [[a, b], [d, c], [b, c]] as [XZ, XZ][]) {
      const y = ctx.railY((p.x + q.x) / 2, (p.z + q.z) / 2) + TOP, L = Math.hypot(q.x - p.x, q.z - p.z); if (L < 0.2) continue;
      const ux = (q.x - p.x) / L, uz = (q.z - p.z) / L;
      rail.beam({ x: p.x, y: y + 1.05, z: p.z }, { x: q.x, y: y + 1.05, z: q.z }, 0.06, -uz, ux);
      rail.beam({ x: p.x, y: y + 0.55, z: p.z }, { x: q.x, y: y + 0.55, z: q.z }, 0.03, -uz, ux);
      for (let s = 0; s <= L + 0.01; s += Math.max(0.5, L / Math.ceil(L / 1.2))) rail.box(p.x + ux * s, y + 0.53, p.z + uz * s, ux, uz, 0.05, 1.06, 0.05);
    }
  }
  const add = (b: Builder, m: THREE.Material, name: string) => { const mesh = b.mesh(m, name); if (mesh) g.add(farByName(mesh)); };
  add(floor, matte('subway-floor', '#8d8a84', tileTex('subway-floor', '#8d8a84', 0.18), { emissive: mapColor('subway-floor', '#8d8a84'), emissiveIntensity: 0.2 }), 'subway-floor');
  add(tread, matte('subway-floor', '#8d8a84'), 'stair-treads');
  // lit by its own lamps, not the sky: the walls and ceiling glow a little in their own colour
  add(wall, matte('subway-wall', '#ebe7dc', tileTex('subway-wall', '#ebe7dc', 0.08), { side: THREE.DoubleSide, emissive: mapColor('subway-wall', '#ebe7dc'), emissiveIntensity: 0.25 }), 'subway-walls');
  add(band, matte('subway-band', '#2f6f8f', undefined, { side: THREE.DoubleSide }), 'subway-band');
  add(ceil, matte('subway-ceiling', '#dcdad3', undefined, { side: THREE.DoubleSide, emissive: mapColor('subway-ceiling', '#dcdad3'), emissiveIntensity: 0.45 }), 'subway-ceiling');
  add(lamp, matte('lamp', '#f7f3e3', undefined, { emissive: mapColor('lamp', '#f7f3e3'), emissiveIntensity: 0.9 }), 'subway-lamps');
  add(nose, matte('stair-nosing', '#e0c45a'), 'stair-nosings');
  add(rail, matte('handrail', '#9aa1a6'), 'handrails');
  return g;
}

/** Whether a way carries on past (x, z) at about level lv: another way's footprint or a floor at that height. */
function carrierOf(ctx: LineCtx, pl: PlaceDef, ways: Way[]): (self: Way, p: XZ, lv: number, waysOnly?: boolean) => boolean {
  // only what the station draws carries a way on: another way below the platforms, or a platform (a flight's top);
  // a floor nobody draws (the street a subway comes out on) gets a closed wall, so the world never shows through
  const floors = (pl.walkable?.areas ?? []).filter(a => !a.along && a.kind === 'platform').map(a => ({ poly: a.outline.map(([la, lo]) => ctx.xz(la, lo)), level: typeof a.level === 'number' ? a.level : 0 }));
  return (self, p, lv, waysOnly = false) => ways.some(o => {
    if (o === self) return false;
    const vx = p.x - o.a.x, vz = p.z - o.a.z, s = vx * o.ux + vz * o.uz, r = Math.abs(vx * -o.uz + vz * o.ux);
    if (s < -0.4 || s > o.L + 0.4 || r > o.w / 2 + 0.1) return false;
    const ol = o.la + (o.lb - o.la) * Math.max(0, Math.min(1, s / o.L)); return Math.abs(ol - lv) < 1.2;
  }) || (!waysOnly && floors.some(f => Math.abs(f.level - lv) < 0.6 && inPoly(p, f.poly)));
}

/** Plain stretches of subway wall at least `width` m long, for posters and paint (src/render/art/decals.ts): each one's
 *  middle, the floor's height there, the wall's direction along and its face's normal (into the subway). */
export function subwayWalls(ctx: LineCtx, pl: PlaceDef, width: number): { x: number; z: number; y: number; ux: number; uz: number; nx: number; nz: number }[] {
  const ways = waysOf(ctx, pl), holes = stairHoles(ctx, pl), carries = carrierOf(ctx, pl, ways), out: ReturnType<typeof subwayWalls> = [];
  for (const w of ways) {
    if (w.open || w.kind === 'stairs' || Math.abs(w.lb - w.la) > 0.4 || w.L < width + 1) continue;
    const rx = -w.uz, rz = w.ux, hw = w.w / 2;
    const P = (s: number, o: number) => ({ x: w.a.x + w.ux * s + rx * o, z: w.a.z + w.uz * s + rz * o });
    const lv = (s: number) => w.la + (w.lb - w.la) * Math.max(0, Math.min(1, s / w.L));
    for (const side of [-1, 1]) {
      let run = 0;
      for (let s = 0.5; s < w.L - 0.4; s += 0.5) {
        const plain = !carries(w, P(s, side * (hw + 0.35)), lv(s)) && !holes.some(h => inPoly(P(s, 0), h));
        run = plain ? run + 0.5 : 0;
        if (run >= width + 0.6) {
          const sm = s - run / 2, c = P(sm, side * (hw - 0.02));
          out.push({ x: c.x, z: c.z, y: ctx.railY(c.x, c.z) + TOP + lv(sm), ux: w.ux, uz: w.uz, nx: -rx * side, nz: -rz * side });
          run = -0.6;   // a gap before the next
        }
      }
    }
  }
  return out;
}

const tiles = new Map<string, THREE.CanvasTexture>();
/** Square tiles with grout lines, in the token's colour (one per token). */
function tileTex(token: string, fallback: string, grout: number): THREE.CanvasTexture {
  const hit = tiles.get(token); if (hit) return hit;
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d')!;
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, 64, 64);
  x.fillStyle = `rgba(0,0,0,${grout})`; x.fillRect(0, 0, 64, 2); x.fillRect(0, 0, 2, 64);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  void fallback; tiles.set(token, t); return t;
}

function inPoly(p: XZ, poly: XZ[]): boolean { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i]!, b = poly[j]!; if ((a.z > p.z) !== (b.z > p.z) && p.x < (b.x - a.x) * (p.z - a.z) / (b.z - a.z) + a.x) c = !c; } return c; }

/** A floor under the passenger's own walk in where it crosses ground no mapped area covers and well above the ground (`covered` false): a gap
 *  OSM leaves between a concourse and the platform ends, say, which the walk crosses on the level it's on. A slab
 *  2.6 m wide along the walk, its top at `floorY` (the walk's own level there), 0.4 m deep, in the concourse's paving;
 *  nothing where an area is mapped (drawn by its own rule). One mesh, or null where the walk never leaves the areas. */
export function walkDeck(points: { x: number; z: number; dy: number }[], covered: (x: number, z: number, y: number) => boolean, floorY: (dy: number) => number): THREE.Mesh | null {
  const b = new Builder();
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!, c = points[i + 1]!, L = Math.hypot(c.x - a.x, c.z - a.z); if (L < 0.05) continue;
    const ux = (c.x - a.x) / L, uz = (c.z - a.z) / L, n = Math.ceil(L);
    for (let k = 0; k < n; k++) {
      const s = (k + 0.5) * L / n, x = a.x + ux * s, z = a.z + uz * s, y = floorY(a.dy + (c.dy - a.dy) * s / L);
      if (covered(x, z, y)) continue;
      // (a metre's piece, a little long so the pieces meet round a bend)
      b.box(x, y - 0.2, z, ux, uz, L / n + 0.3, 0.4, 2.6);
    }
  }
  const m = b.mesh(matte('concourse-floor', '#cfccc4'), 'walk-deck'); if (m) m.receiveShadow = true;
  return m;
}
