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
import { darkSpans } from '../sim/condense.ts';
import type { FeatureDef } from '../sim/types.ts';
import { Builder, matte, type LineCtx } from './linekit.ts';

/** Tunnels shorter than this (m) stay open: a covered way or a road over the line, whose ground the elevation models
 *  rarely show (shared with the formation, src/render/terrain.ts). */
export const BORE_MIN = 80;
/** The bore's half-width beside one track, its wall's height before the roof springs, the crown above the rail, and the
 *  sample step along it, m; the portal's face round the mouth (out from the lining, up over the crown). */
const HALF = 2.6, SPRING = 3.4, CROWN = 6.0, STEP = 6, FOOT = -0.8, PORTAL = 1.6, PORTAL_TOP = 2.2;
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

/** How dark it is along a train's track: 0 outside, rising to 1 within DARK_IN of a bore's mouth (bores nearly
 *  touching are one stretch of dark, as the condensing has it). The tunnels drawn are the ones that darken. */
export class TunnelDark {
  private spans: [number, number][];
  constructor(features: FeatureDef[]) { this.spans = darkSpans(features.filter(f => f.kind !== 'tunnel' || f.to - f.from >= BORE_MIN)); }
  dark(s: number): number {
    for (const [a, b] of this.spans) if (s > a && s < b) return Math.min(1, Math.min(s - a, b - s) / DARK_IN);
    return 0;
  }
  /** Whether chainage s is inside a bore. */
  inside(s: number): boolean { return this.spans.some(([a, b]) => s > a && s < b); }
}

export function buildTunnels(ctx: LineCtx): THREE.Group {
  const g = new THREE.Group(); g.name = 'tunnels';
  const bores = ctx.leg.features.filter(f => f.kind === 'tunnel' && f.to - f.from >= BORE_MIN);
  if (!bores.length) return g;
  const P = ctx.mainPath, perChunk = new Map<THREE.Group, Builder>();
  const builderAt = (x: number, z: number): Builder => { const home = ctx.chunk(x, z); let b = perChunk.get(home); if (!b) { b = new Builder(); perChunk.set(home, b); } return b; };
  for (const f of bores) {
    const s0 = Math.max(0, f.from), s1 = Math.min(P.length, f.to); if (s1 - s0 < BORE_MIN / 2) continue;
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
    for (const [s, out] of [[s0, -1], [s1, 1]] as const) {
      const p = P.at(s), rx = -p.dz, rz = p.dx, y = ctx.railY(p.x, p.z), nx = p.dx * out, nz = p.dz * out;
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
  for (const [home, b] of perChunk) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
    geo.setIndex(b.idx); geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, mat); mesh.name = 'tunnel'; mesh.matrixAutoUpdate = false; mesh.updateMatrix();
    home.add(mesh);
  }
  return g;
}
