// A big station's concourse as a place to walk through (Piccadilly's, from the route's ConcourseDef, from
// OpenStreetMap): the floor of the station building at platform level in pale stone tiles, its ceiling, the glazed
// walls on its street sides with their mullions and the ticket barriers across its platform side; the shops and cafes
// OSM places on that level as units with their names on the fascia (one canvas atlas for all); the travelators and
// escalators along OSM's conveying ways (a dark belt between glass balustrades); the walkways above platform level
// along the station's paths (the bridge to platforms 13 and 14) as a glazed deck; hanging signs for 13 and 14 along the
// way; and the departure boards in the station's country's look (src/render/line/boards.ts), redrawn when the departures change (a missed connection
// shows "Departed"). Built once the ground under it is in; merged by material; nothing allocates per frame.
import * as THREE from 'three';
import type { ConcourseDef, PlaceDef, RouteDef } from '../../sim/types.ts';
import { toXZ } from '../../sim/geo.ts';
import { Track } from '../../sim/route.ts';
import { PLATFORM } from '../../sim/units.ts';
import { mapColor } from '../palette.ts';
import { selfLit } from '../materials.ts';
import type { Ground } from '../traffic/train.ts';
import { drawBoard } from './boards.ts';
import { signStyle } from './signs.ts';
import { boardKit, type BoardKit } from '../../sim/boards.ts';

type C = THREE.Color;
type XZ = { x: number; z: number };
const col = (n: string, fb: string) => mapColor(n, fb);

class Mesh {
  P: number[] = []; N: number[] = []; Cl: number[] = []; U: number[] = [];
  tri(a: number[], b: number[], c: number[], n: number[], cl: C, ua = [0, 0], ub = [1, 0], uc = [1, 1]): void {
    for (const [p, u] of [[a, ua], [b, ub], [c, uc]] as [number[], number[]][]) { this.P.push(p[0]!, p[1]!, p[2]!); this.N.push(n[0]!, n[1]!, n[2]!); this.Cl.push(cl.r, cl.g, cl.b); this.U.push(u[0]!, u[1]!); }
  }
  /** A quad facing n: wound to face it whatever order its corners come in, so a double-sided face shows its lit side
   *  where n says (the roof of the way to 13/14 was wound facing down, and read black from above). */
  quad(a: number[], b: number[], c: number[], d: number[], n: number[], cl: C, uv: number[][] = [[0, 0], [1, 0], [1, 1], [0, 1]]): void {
    const e1 = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!], e2 = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!];
    const fx = e1[1]! * e2[2]! - e1[2]! * e2[1]!, fy = e1[2]! * e2[0]! - e1[0]! * e2[2]!, fz = e1[0]! * e2[1]! - e1[1]! * e2[0]!;
    if (fx * n[0]! + fy * n[1]! + fz * n[2]! < 0) { this.tri(a, c, b, n, cl, uv[0], uv[2], uv[1]); this.tri(a, d, c, n, cl, uv[0], uv[3], uv[2]); return; }
    this.tri(a, b, c, n, cl, uv[0], uv[1], uv[2]); this.tri(a, c, d, n, cl, uv[0], uv[2], uv[3]);
  }
  /** An upright box along a segment a->b (in plan), from y0 to y1, w across. */
  beam(a: XZ, b: XZ, y0: number, y1: number, w: number, cl: C): void {
    const L = Math.hypot(b.x - a.x, b.z - a.z) || 1, nx = -(b.z - a.z) / L * w / 2, nz = (b.x - a.x) / L * w / 2;
    const p = [[a.x + nx, a.z + nz], [b.x + nx, b.z + nz], [b.x - nx, b.z - nz], [a.x - nx, a.z - nz]];
    for (let i = 0; i < 4; i++) { const q = p[i]!, r = p[(i + 1) % 4]!, ex = r[0]! - q[0]!, ez = r[1]! - q[1]!, l = Math.hypot(ex, ez) || 1; this.quad([q[0]!, y0, q[1]!], [r[0]!, y0, r[1]!], [r[0]!, y1, r[1]!], [q[0]!, y1, q[1]!], [ez / l, 0, -ex / l], cl); }
    this.quad([p[0]![0]!, y1, p[0]![1]!], [p[1]![0]!, y1, p[1]![1]!], [p[2]![0]!, y1, p[2]![1]!], [p[3]![0]!, y1, p[3]![1]!], [0, 1, 0], cl);
    this.quad([p[3]![0]!, y0, p[3]![1]!], [p[2]![0]!, y0, p[2]![1]!], [p[1]![0]!, y0, p[1]![1]!], [p[0]![0]!, y0, p[0]![1]!], [0, -1, 0], cl);
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.Cl, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.U, 2));
    return g;
  }
}

function tileTex(): THREE.Texture {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128; const x = cv.getContext('2d')!;
  x.fillStyle = '#' + col('concourse-floor', '#c9c4ba').getHexString(); x.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 60; i++) { x.fillStyle = `rgba(0,0,0,${0.02 + (i % 5) * 0.006})`; x.fillRect((i * 37) % 128, (i * 59) % 128, 6, 3); }   // cosmetic speckle
  x.strokeStyle = '#' + col('concourse-joint', '#a9a49a').getHexString(); x.lineWidth = 2; x.strokeRect(1, 1, 126, 126);
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

/** One board's lines: time, destination, platform, expected. */
export interface BoardRow { time: string; dest: string; plat: string; exp: string; late?: boolean }

/** A departure board's canvas in the station's country's look (src/render/line/boards.ts), redrawn on set(). */
export class BoardFace {
  readonly tex: THREE.CanvasTexture; private cv: HTMLCanvasElement; private key = '';
  constructor(private kit: BoardKit = boardKit('nr'), w = 1024, h = 512) { this.cv = document.createElement('canvas'); this.cv.width = w; this.cv.height = h; this.tex = new THREE.CanvasTexture(this.cv); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 4; this.set('Departures', [], ''); }
  set(title: string, rows: BoardRow[], foot: string): void {
    const key = title + JSON.stringify(rows) + foot; if (key === this.key) return; this.key = key;
    drawBoard(this.cv.getContext('2d')!, this.cv.width, this.cv.height, this.kit, title === 'Departures' ? this.kit.words.title : title,
      rows.map(r => ({ time: r.time, dest: r.dest, plat: r.plat, info: r.exp, ...(r.late ? { late: true } : {}) })), foot);
    this.tex.needsUpdate = true;
  }
}

export interface Concourse { group: THREE.Group; board: BoardFace; dispose(): void }

/** The level of a station's platforms for the journey: platform height over the rail where its first rail leg calling at
 *  the place stands (its first such call), or null where none does. */
function stationLevel(route: RouteDef, placeId: string, ground: Ground): number | null {
  for (const leg of route.legs) {
    // (a leg measured in another frame isn't where the building is: the route's own frame only)
    if (leg.kind !== 'rail' || leg.track.length < 2 || (leg.frame && (leg.frame.origin.lat !== route.origin.lat || leg.frame.origin.lon !== route.origin.lon))) continue;
    const call = leg.calls.find(c => c.place === placeId); if (!call) continue;
    const at = new Track(leg.track, route.origin).at(call.at);
    const y = ground.railLevel(at.x, at.z); if (Number.isFinite(y)) return y + PLATFORM;
  }
  return null;
}

export function buildConcourse(route: RouteDef, placeId: string, ground: Ground): Concourse | null {
  const place: PlaceDef | undefined = route.places[placeId], c: ConcourseDef | undefined = place?.concourse;
  if (!place || !c || c.outline.length < 3) return null;
  const o = route.origin, xz = (lat: number, lon: number) => toXZ(lat, lon, o);
  const ring = c.outline.map(([la, lo]) => xz(la, lo));
  const cx = ring.reduce((a, p) => a + p.x, 0) / ring.length, cz = ring.reduce((a, p) => a + p.z, 0) / ring.length;
  // the floor at the level of the station's platforms the journey's own train uses: the rail level where its leg calls
  // there, as the walk in stands on (src/page/walk-in.ts), not whichever line's rail is nearest the building's middle
  // (Piccadilly's took Leeds' through the shed roof, 7 m up, once that line's tiles were drawn round the walk); the
  // middle's only where no leg calls here
  const y0 = stationLevel(route, placeId, ground) ?? ground.railLevel(cx, cz) + PLATFORM;
  const g0 = Math.min(...ring.map(p => ground.heightAt(p.x, p.z)));
  const ceilY = Math.max(y0 + 4.5, Math.min(y0 + 9, g0 + (c.height ?? 14.7) - 0.4));
  const g = new THREE.Group(); g.name = 'concourse:' + placeId;
  const floor = new Mesh(), solid = new Mesh(), glass = new Mesh(), shops = new Mesh(), lit = new Mesh();
  const steel = col('concourse-steel', '#b3b9be'), ceilC = col('concourse-ceiling', '#eeede8').multiplyScalar(0.82), white = new THREE.Color(1, 1, 1);
  // the floor and the ceiling, from the building's outline
  const shape = ring.map(p => new THREE.Vector2(p.x, p.z)), tris = THREE.ShapeUtils.triangulateShape(shape, []);
  for (const [a, b, d] of tris) {
    const A = ring[a!]!, B = ring[b!]!, D = ring[d!]!, uv = (p: XZ) => [p.x / 1.2, p.z / 1.2];
    const up = (B.x - A.x) * (D.z - A.z) - (B.z - A.z) * (D.x - A.x) < 0;
    const [P, Q] = up ? [B, D] : [D, B];
    floor.tri([A.x, y0 + 0.01, A.z], [P.x, y0 + 0.01, P.z], [Q.x, y0 + 0.01, Q.z], [0, 1, 0], white, uv(A), uv(P), uv(Q));
    // the ceiling lit from within (unlit by the sun, which never reaches its underside)
    lit.tri([A.x, ceilY, A.z], [Q.x, ceilY, Q.z], [P.x, ceilY, P.z], [0, -1, 0], ceilC);
  }
  // the walls: glass with mullions on the street sides; open (ticket barriers) where it faces the platforms
  const plats = (place.platforms ?? []).filter(p => p.outline && p.outline.length > 2).map(p => p.outline!.map(([la, lo]) => xz(la, lo)));
  const nearPlat = (p: XZ) => plats.some(pl => pl.some((q, i) => { const r = pl[(i + 1) % pl.length]!, ex = r.x - q.x, ez = r.z - q.z, L2 = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((p.x - q.x) * ex + (p.z - q.z) * ez) / L2)); return Math.hypot(q.x + ex * t - p.x, q.z + ez * t - p.z) < 14; }));
  const glassC = col('concourse-glass', '#a9c3d0'), barrier = col('concourse-shop', '#2d3138');
  let platEdge: { a: XZ; b: XZ } | null = null, best = 0;
  for (let i = 0; i < ring.length; i++) {
    const A = ring[i]!, B = ring[(i + 1) % ring.length]!, L = Math.hypot(B.x - A.x, B.z - A.z); if (L < 0.5) continue;
    // inset 0.3 m into the building
    const nx = -(B.z - A.z) / L, nz = (B.x - A.x) / L, inward = ((cx - A.x) * nx + (cz - A.z) * nz) > 0 ? 1 : -1;
    const a = { x: A.x + nx * inward * 0.3, z: A.z + nz * inward * 0.3 }, b = { x: B.x + nx * inward * 0.3, z: B.z + nz * inward * 0.3 };
    const mid = { x: (A.x + B.x) / 2, z: (A.z + B.z) / 2 };
    if (nearPlat(mid)) {
      if (L > best) { best = L; platEdge = { a, b }; }
      // ticket barriers, a gate every 0.9 m, with a gap every eighth for the wide gate
      for (let s = 0.6; s < L - 0.6; s += 0.9) { if (Math.floor(s / 0.9) % 8 === 4) continue; const p = { x: a.x + (b.x - a.x) * s / L, z: a.z + (b.z - a.z) * s / L }, q = { x: p.x + (b.x - a.x) / L * 0.25, z: p.z + (b.z - a.z) / L * 0.25 }; solid.beam(p, q, y0, y0 + 1.0, 1.1, barrier); }
      solid.beam(a, b, ceilY - 1.2, ceilY, 0.4, steel);
      continue;
    }
    glass.quad([a.x, y0, a.z], [b.x, y0, b.z], [b.x, ceilY, b.z], [a.x, ceilY, a.z], [nx * inward, 0, nz * inward], glassC);
    for (let s = 0; s <= L; s += 3) { const p = { x: a.x + (b.x - a.x) * s / L, z: a.z + (b.z - a.z) * s / L }, q = { x: p.x + (b.x - a.x) / L * 0.12, z: p.z + (b.z - a.z) / L * 0.12 }; solid.beam(p, q, y0, ceilY, 0.18, steel); }
    solid.beam(a, b, y0 + 2.6, y0 + 2.75, 0.2, steel);
  }
  // the shops: a unit at each, its fascia (an atlas of names) facing the concourse's middle
  const names = c.shops.map(s => s.name), rowsN = Math.max(1, names.length), atlas = document.createElement('canvas');
  atlas.width = 512; atlas.height = 64 * rowsN;
  { const x = atlas.getContext('2d')!; names.forEach((n, i) => {
    x.fillStyle = '#' + col('concourse-shop', '#2d3138').getHexString(); x.fillRect(0, i * 64, 512, 64);
    x.fillStyle = '#' + col('concourse-fascia', '#f3f1ea').getHexString(); x.textAlign = 'center'; x.textBaseline = 'middle';
    let fs = 38; x.font = `600 ${fs}px system-ui, sans-serif`; while (x.measureText(n).width > 480 && fs > 12) { fs--; x.font = `600 ${fs}px system-ui, sans-serif`; }
    x.fillText(n, 256, i * 64 + 33);
  }); }
  const atlasTex = new THREE.CanvasTexture(atlas); atlasTex.colorSpace = THREE.SRGBColorSpace; atlasTex.anisotropy = 4;
  const front = col('concourse-shopfront', '#e6dcc4');
  c.shops.forEach((s, i) => {
    const p = xz(s.at[0], s.at[1]); let dx = cx - p.x, dz = cz - p.z; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
    const rx = -dz, rz = dx, w = 2.4, d = 1.6, h = 3.6;
    const corner = (u: number, v: number, y: number) => [p.x + rx * u + dx * v, y, p.z + rz * u + dz * v];
    // the unit's body and a lit shop front
    solid.beam({ x: p.x - dx * d, z: p.z - dz * d }, { x: p.x + dx * 0.0, z: p.z + dz * 0.0 }, y0, y0 + h, w * 2, steel);  // panelled in the concourse's steel grey; the dark is the fascia's
    lit.quad(corner(-w + 0.15, 0.02, y0 + 0.1), corner(w - 0.15, 0.02, y0 + 0.1), corner(w - 0.15, 0.02, y0 + 2.6), corner(-w + 0.15, 0.02, y0 + 2.6), [dx, 0, dz], front);
    const v0 = 1 - (i + 1) / rowsN, v1 = 1 - i / rowsN;
    shops.quad(corner(-w, 0.04, y0 + 2.75), corner(w, 0.04, y0 + 2.75), corner(w, 0.04, y0 + 3.5), corner(-w, 0.04, y0 + 3.5), [dx, 0, dz], white, [[0, v0], [1, v0], [1, v1], [0, v1]]);
  });
  // travelators and escalators
  const belt = col('belt', '#2d2f33'), bal = col('balustrade', '#c5d4da');
  const levelAt = (p: XZ, dy: number) => ground.railLevel(p.x, p.z) * 0 + y0 + dy;
  for (const m of c.movers) {
    for (let i = 1; i < m.points.length; i++) {
      const [la0, lo0, d0] = m.points[i - 1]!, [la1, lo1, d1] = m.points[i]!, a = xz(la0, lo0), b = xz(la1, lo1), L = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      const nx = -(b.z - a.z) / L, nz = (b.x - a.x) / L, w = m.kind === 'escalator' ? 0.55 : 0.7, ya = levelAt(a, d0 ?? 0), yb = levelAt(b, d1 ?? 0);
      solid.quad([a.x + nx * w, ya + 0.05, a.z + nz * w], [a.x - nx * w, ya + 0.05, a.z - nz * w], [b.x - nx * w, yb + 0.05, b.z - nz * w], [b.x + nx * w, yb + 0.05, b.z + nz * w], [0, 1, 0], belt);
      for (const s of [-1, 1]) {
        const ox = nx * (w + 0.12) * s, oz = nz * (w + 0.12) * s;
        glass.quad([a.x + ox, ya, a.z + oz], [b.x + ox, yb, b.z + oz], [b.x + ox, yb + 1.0, b.z + oz], [a.x + ox, ya + 1.0, a.z + oz], [nx * s, 0, nz * s], bal);
        solid.quad([a.x + ox * 1.02, ya + 1.0, a.z + oz * 1.02], [b.x + ox * 1.02, yb + 1.0, b.z + oz * 1.02], [b.x + ox * 1.02, yb + 1.06, b.z + oz * 1.02], [a.x + ox * 1.02, ya + 1.06, a.z + oz * 1.02], [nx * s, 0, nz * s], belt);
      }
    }
  }
  // the walkways along the station's paths where there's no floor of their own (off the concourse and the platforms,
  // or above them): a deck, glazed sides, a roof
  const inside = (p: XZ, poly: XZ[]) => { let k = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i]!, b = poly[j]!; if ((a.z > p.z) !== (b.z > p.z) && p.x < (b.x - a.x) * (p.z - a.z) / (b.z - a.z) + a.x) k = !k; } return k; };
  const floored = (p: XZ, dy: number) => dy < 1 && (inside(p, ring) || plats.some(pl => inside(p, pl)));
  const seen = new Set<string>(), roofC = col('concourse-roof', '#5d6268');
  for (const p of place.paths ?? []) for (let i = 1; i < p.points.length; i++) {
    const [la0, lo0, d0 = 0] = p.points[i - 1]!, [la1, lo1, d1 = 0] = p.points[i]!;
    const key = [la0, lo0, la1, lo1].map(v => v.toFixed(5)).sort().join(); if (seen.has(key)) continue; seen.add(key);
    const a = xz(la0, lo0), b = xz(la1, lo1), L = Math.hypot(b.x - a.x, b.z - a.z); if (L < 0.3) continue;
    if (floored(a, d0) && floored(b, d1)) continue;
    const ux = (b.x - a.x) / L, uz = (b.z - a.z) / L, nx = -uz, nz = ux, w = 2.1, ya = y0 + d0 + 0.03, yb = y0 + d1 + 0.03;
    const A = { x: a.x - ux * 1.2, z: a.z - uz * 1.2 }, B = { x: b.x + ux * 1.2, z: b.z + uz * 1.2 };
    floor.quad([A.x + nx * w, ya, A.z + nz * w], [A.x - nx * w, ya, A.z - nz * w], [B.x - nx * w, yb, B.z - nz * w], [B.x + nx * w, yb, B.z + nz * w], [0, 1, 0], white, [[0, 0], [w / 0.6, 0], [w / 0.6, L / 0.6], [0, L / 0.6]]);
    solid.quad([A.x - nx * w, ya - 0.4, A.z - nz * w], [A.x + nx * w, ya - 0.4, A.z + nz * w], [B.x + nx * w, yb - 0.4, B.z + nz * w], [B.x - nx * w, yb - 0.4, B.z - nz * w], [0, -1, 0], steel);
    if (Math.abs(d1 - d0) < 0.5) for (const s of [-1, 1]) {
      const ox = nx * w * s, oz = nz * w * s;
      glass.quad([A.x + ox, ya, A.z + oz], [B.x + ox, yb, B.z + oz], [B.x + ox, yb + 2.8, B.z + oz], [A.x + ox, ya + 2.8, A.z + oz], [nx * s, 0, nz * s], glassC);
      solid.quad([A.x + ox, ya - 0.4, A.z + oz], [B.x + ox, yb - 0.4, B.z + oz], [B.x + ox, yb + 0.1, B.z + oz], [A.x + ox, ya + 0.1, A.z + oz], [nx * s, 0, nz * s], steel);
    }
    if (Math.abs(d1 - d0) < 0.5) {
      lit.quad([A.x + nx * w, ya + 2.9, A.z + nz * w], [B.x + nx * w, yb + 2.9, B.z + nz * w], [B.x - nx * w, yb + 2.9, B.z - nz * w], [A.x - nx * w, ya + 2.9, A.z - nz * w], [0, -1, 0], ceilC);
      // and its roof over the ceiling, lit by the sky like the rest of the world (the ceiling's own light is for the walk
      // inside: seen from Outside high at night it glowed white over the station)
      solid.quad([A.x + nx * (w + 0.15), ya + 3.05, A.z + nz * (w + 0.15)], [A.x - nx * (w + 0.15), ya + 3.05, A.z - nz * (w + 0.15)], [B.x - nx * (w + 0.15), yb + 3.05, B.z - nz * (w + 0.15)], [B.x + nx * (w + 0.15), yb + 3.05, B.z + nz * (w + 0.15)], [0, 1, 0], roofC);
    }
  }
  // hanging signs for platforms 13 and 14 along the way there (from the first path that goes to 13), and the boards
  const signCv = document.createElement('canvas'); signCv.width = 512; signCv.height = 128;
  { const x = signCv.getContext('2d')!; x.fillStyle = '#' + col('sign-nr', '#1d2b4a').getHexString(); x.fillRect(0, 0, 512, 128); x.fillStyle = '#' + col('sign-ink', '#ffffff').getHexString(); x.font = '600 58px system-ui, sans-serif'; x.textBaseline = 'middle'; x.fillText('Platforms 13–14', 28, 66); x.font = '700 70px system-ui, sans-serif'; x.fillText('→', 440, 62); }
  const signTex = new THREE.CanvasTexture(signCv); signTex.colorSpace = THREE.SRGBColorSpace; signTex.anisotropy = 4;
  const signs = new Mesh(), boardM = new Mesh();
  const path13 = (place.paths ?? []).find(p => p.to === '13');
  if (path13) {
    let acc = 0;
    for (let i = 1; i < path13.points.length; i++) {
      const [la0, lo0, d0 = 0] = path13.points[i - 1]!, [la1, lo1] = path13.points[i]!, a = xz(la0, lo0), b = xz(la1, lo1), L = Math.hypot(b.x - a.x, b.z - a.z);
      acc += L; if (acc < 45 || L < 3) continue; acc = 0;
      const ux = (b.x - a.x) / L, uz = (b.z - a.z) / L, nx = -uz, nz = ux, y = y0 + d0 + 2.7, hw = 1.3, hh = 0.33, px = a.x + ux * 2, pz = a.z + uz * 2;
      // facing back down the path at the walker, the arrow pointing on
      signs.quad([px - nx * hw, y - hh, pz - nz * hw], [px + nx * hw, y - hh, pz + nz * hw], [px + nx * hw, y + hh, pz + nz * hw], [px - nx * hw, y + hh, pz - nz * hw], [-ux, 0, -uz], white);  // n is the walker's right: the lettering runs from their left
      // its back a plain panel, a little behind (the lettering reads only from the front)
      const bx = px + ux * 0.03, bz = pz + uz * 0.03;
      signs.quad([bx - nx * hw, y - hh, bz - nz * hw], [bx + nx * hw, y - hh, bz + nz * hw], [bx + nx * hw, y + hh, bz + nz * hw], [bx - nx * hw, y + hh, bz - nz * hw], [ux, 0, uz], white, [[0.01, 0.95], [0.02, 0.95], [0.02, 0.96], [0.01, 0.96]]);
      solid.beam({ x: px - nx * 0.6, z: pz - nz * 0.6 }, { x: px - nx * 0.58, z: pz - nz * 0.58 }, y + hh, y + 1.2, 0.03, steel);
      solid.beam({ x: px + nx * 0.6, z: pz + nz * 0.6 }, { x: px + nx * 0.58, z: pz + nz * 0.58 }, y + hh, y + 1.2, 0.03, steel);
    }
  }
  const board = new BoardFace(boardKit(signStyle(placeId, place.lang, place.region).id));
  if (platEdge) {
    // two boards hung over the concourse a few metres in from the barriers, facing in
    const { a, b } = platEdge, L = Math.hypot(b.x - a.x, b.z - a.z), ux = (b.x - a.x) / L, uz = (b.z - a.z) / L;
    let nx = -uz, nz = ux; if ((cx - a.x) * nx + (cz - a.z) * nz < 0) { nx = -nx; nz = -nz; }
    for (const f of [0.35, 0.65]) {
      const px = a.x + (b.x - a.x) * f + nx * 4, pz = a.z + (b.z - a.z) * f + nz * 4, w = 2.6, hh = 1.3, y = Math.min(ceilY - 2, y0 + 4.2);
      boardM.quad([px - ux * w, y - hh, pz - uz * w], [px + ux * w, y - hh, pz + uz * w], [px + ux * w, y + hh, pz + uz * w], [px - ux * w, y + hh, pz - uz * w], [nx, 0, nz], white);
      // and the same board on the back, for the walk back the other way
      const qx = px - nx * 0.3, qz = pz - nz * 0.3;
      boardM.quad([qx + ux * w, y - hh, qz + uz * w], [qx - ux * w, y - hh, qz - uz * w], [qx - ux * w, y + hh, qz - uz * w], [qx + ux * w, y + hh, qz + uz * w], [-nx, 0, -nz], white);
      solid.beam({ x: px - ux * w - nx * 0.15, z: pz - uz * w - nz * 0.15 }, { x: px + ux * w - nx * 0.15, z: pz + uz * w - nz * 0.15 }, y - hh - 0.1, y + hh + 0.1, 0.25, col('concourse-shop', '#2d3138'));
      for (const s of [-0.8, 0.8]) solid.beam({ x: px + ux * w * s, z: pz + uz * w * s }, { x: px + ux * w * s + nx * 0.03, z: pz + uz * w * s + nz * 0.03 }, y + hh, ceilY, 0.05, steel);
    }
  }
  const mats: THREE.Material[] = [], geos: THREE.BufferGeometry[] = [], texs: THREE.Texture[] = [atlasTex, signTex, board.tex];
  const floorTex = tileTex(); texs.push(floorTex);
  const add = (m: Mesh, mat: THREE.Material, order = 0) => { const geo = m.build(); geos.push(geo); mats.push(mat); const me = new THREE.Mesh(geo, mat); me.renderOrder = order; me.receiveShadow = true; g.add(me); return me; };
  add(floor, new THREE.MeshLambertMaterial({ map: floorTex, vertexColors: true }));
  add(solid, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  add(lit, selfLit(new THREE.MeshBasicMaterial({ vertexColors: true })));
  add(shops, new THREE.MeshBasicMaterial({ map: atlasTex, toneMapped: false }));
  add(signs, new THREE.MeshBasicMaterial({ map: signTex, toneMapped: false, side: THREE.DoubleSide }));
  add(boardM, new THREE.MeshBasicMaterial({ map: board.tex, toneMapped: false }));
  add(glass, new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.22, roughness: 0.08, metalness: 0.2, depthWrite: false, side: THREE.DoubleSide }), 2);
  return { group: g, board, dispose() { for (const x of geos) x.dispose(); for (const x of mats) x.dispose(); for (const x of texs) x.dispose(); g.removeFromParent(); } };
}
