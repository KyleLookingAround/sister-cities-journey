// The passes over a square's buildings once each is described (its rectangle or outline, walls, roof and colours): one
// standing on another's roof, green roofs from the roof gardens, a house's wings split off, a terrace's houses joined
// into rows, and the rows' kinds and fronts. Pure (no fs, no DOM), for every maker of world squares: today the tool that
// builds the hosted squares (tools/osm-to-world.mjs), and the page's paths next (docs/streams/world-on-device.md, One
// world builder, step 4).
import type { BuildStyle } from '../../sim/packs.ts';
import { colourByRule, type BuildingKind, type RoofShape } from './buildings.ts';
import { hull, inRing, minRect, ringArea, type P2, type Rect } from './geometry.ts';

type Tags = Record<string, string | undefined>;
/** A building as described (tools/osm-to-world.mjs describe): `rect` its oriented rectangle, `ring` its outline (or the
 *  rectangle's), `fill` the share of the rectangle the outline fills, `nodes` the map's node ids round it (how houses
 *  find the walls they share). */
export interface Described {
  id: number; tags: Tags; ring: P2[]; nodes: (number | string)[]; rect: Rect | { x: number; z: number; w: number; d: number; yaw: number };
  fill: number; h: number; lift: number; rise: number; roof: RoofShape; wall: string; top: string; flags: number; kind: BuildingKind | 'v';
  house: boolean; part?: boolean; canopy?: boolean;
  /** Set by the passes: the host it stands on, its green roof's share, a wing split off a house, how many houses it joins. */
  on?: number; green?: number; wing?: boolean; joined?: number;
}

/** A building on a higher layer whose middle is inside a lower one stands on its roof (a tower on a bus station's deck,
 *  a pavilion on a roof park): its walls start at the host's top. Hosts are in the same square. How many stand. */
export function standOn(list: Described[]): number {
  let n = 0;
  for (const d of list) {
    const layer = +(d.tags.layer ?? 0); if (d.part || layer < 1) continue;
    const hosts = list.filter(h => h !== d && !h.canopy && !h.part && +(h.tags.layer ?? 0) < layer && ringArea(h.ring) > ringArea(d.ring) * 1.2 && inRing(d.rect.x, d.rect.z, h.ring));
    if (!hosts.length) continue;
    const host = hosts.sort((a, b) => ringArea(a.ring) - ringArea(b.ring))[0]!;
    d.lift += host.h + host.lift; d.on = host.id; n++;
  }
  return n;
}

/** OSM's roof gardens and parks: leisure=garden or park on a layer above the ground, or garden:type=roof_garden. */
export const isRoofGarden = (t: Tags): boolean => t['garden:type'] === 'roof_garden' || (+(t.layer ?? 0) >= 1 && (['garden', 'park'].includes(t.leisure ?? '') || ['grass', 'flowerbed', 'meadow'].includes(t.landuse ?? '')));

/** A flat roof 15% or more of which is roof garden (`gardens`, their outlines) is a green roof (top g). How many. */
export function greenRoofs(list: Described[], gardens: P2[][]): number {
  let n = 0;
  for (const d of list) {
    if (d.canopy || d.part || d.roof !== 'f' || ringArea(d.ring) < 150) continue;
    const near = gardens.filter(g => g.some(([x, z]) => inRing(x, z, d.ring))); if (!near.length) continue;
    let tot = 0, hit = 0;
    const R = (d.rect.w + d.rect.d) / 2;
    for (let x = d.rect.x - R; x <= d.rect.x + R; x += 3) for (let z = d.rect.z - R; z <= d.rect.z + R; z += 3) {
      if (!inRing(x, z, d.ring)) continue; tot++; if (near.some(g => inRing(x, z, g))) hit++;
    }
    if (tot && hit / tot >= 0.15) { d.top = 'g'; d.green = hit / tot; n++; }
  }
  return n;
}

/** m: the grid a house's outline is read on to split it. */
const CELL = 0.5;
/** A house whose outline isn't nearly a rectangle (a terrace's back wing, an L-shaped semi) as rectangles: the biggest
 *  that fits inside it first (the house, which keeps its nodes, so it can still join its row), then up to two more (the
 *  outrigger behind it, a side extension), each its own roof, so a narrower wing has a lower ridge as it really does. */
export function splitHouse(d: Described): Described[] {
  const r = d.rect, ux = Math.cos(r.yaw), uz = Math.sin(r.yaw);
  const W = Math.max(1, Math.round(r.w / CELL)), D = Math.max(1, Math.round(r.d / CELL)), grid = new Uint8Array(W * D);
  let filled = 0;
  for (let b = 0; b < D; b++) for (let a = 0; a < W; a++) {
    const s = -r.w / 2 + (a + 0.5) * CELL, q = -r.d / 2 + (b + 0.5) * CELL;
    if (inRing(r.x + ux * s - uz * q, r.z + uz * s + ux * q, d.ring)) { grid[b * W + a] = 1; filled++; }
  }
  const out: Described[] = [];
  for (let n = 0; n < 3 && filled > 0; n++) {
    // the largest rectangle of filled cells (each row's histogram of heights, and a stack)
    const hist = new Int32Array(W); let best: { ar: number; a0: number; a1: number; b0: number; b1: number } | null = null;
    for (let b = 0; b < D; b++) {
      for (let a = 0; a < W; a++) hist[a] = grid[b * W + a] === 1 ? hist[a]! + 1 : 0;
      const st: [number, number][] = [];
      for (let a = 0; a <= W; a++) {
        const hh = a < W ? hist[a]! : 0; let start = a;
        while (st.length && st[st.length - 1]![1] >= hh) { const [s0, h0] = st.pop()!; const ar = h0 * (a - s0); if (!best || ar > best.ar) best = { ar, a0: s0, a1: a, b0: b - h0 + 1, b1: b + 1 }; start = s0; }
        st.push([start, hh]);
      }
    }
    if (!best || best.ar * CELL * CELL < (n ? 7 : 20) || Math.min(best.a1 - best.a0, best.b1 - best.b0) * CELL < 2.2) break;
    for (let b = best.b0; b < best.b1; b++) for (let a = best.a0; a < best.a1; a++) if (grid[b * W + a] === 1) { grid[b * W + a] = 2; filled--; }
    const sm = -r.w / 2 + (best.a0 + best.a1) / 2 * CELL, qm = -r.d / 2 + (best.b0 + best.b1) / 2 * CELL;
    let w = (best.a1 - best.a0) * CELL, dd = (best.b1 - best.b0) * CELL, yaw = r.yaw;
    if (dd > w) { [w, dd] = [dd, w]; yaw = (yaw + Math.PI / 2) % Math.PI; }
    const rect = { x: r.x + ux * sm - uz * qm, z: r.z + uz * sm + ux * qm, w, d: dd, yaw };
    const cu = Math.cos(yaw), cz = Math.sin(yaw), A = w / 2, B = dd / 2;
    const ring: P2[] = [[rect.x - cu * A + cz * B, rect.z - cz * A - cu * B], [rect.x + cu * A + cz * B, rect.z + cz * A - cu * B], [rect.x + cu * A - cz * B, rect.z + cz * A + cu * B], [rect.x - cu * A - cz * B, rect.z - cz * A + cu * B]];
    if (ringArea(ring) < 0) ring.reverse();
    out.push({ ...d, rect, ring, fill: 1, nodes: n ? [] : d.nodes, wing: n > 0, h: n ? Math.max(2.5, d.h - 0.4) : d.h, roof: d.roof === 'f' ? 'f' : n ? 'p' : d.roof });
  }
  return out.length ? out : [d];
}

/** Terraces joined: rectangles sharing a wall (two nodes), alike in roof, height and direction, into rows that stay
 *  nearly rectangles (each house in turn along the row while the row fills 86% of its rectangle). */
export function joinRows(list: Described[]): Described[] {
  const parent = list.map((_, k) => k), find = (k: number): number => parent[k] === k ? k : (parent[k] = find(parent[k]!));
  const byNode = new Map<number | string, number[]>();
  list.forEach((b, k) => { for (const n of b.nodes) { let l = byNode.get(n); if (!l) { l = []; byNode.set(n, l); } l.push(k); } });
  const shared = new Map<string, number>();
  for (const ks of byNode.values()) for (let a = 0; a < ks.length; a++) for (let b = a + 1; b < ks.length; b++) { const key = ks[a]! < ks[b]! ? `${ks[a]},${ks[b]}` : `${ks[b]},${ks[a]}`; shared.set(key, (shared.get(key) ?? 0) + 1); }
  const angle = (a: number, b: number) => { const d = Math.abs(((a - b) % (Math.PI / 2) + Math.PI / 2) % (Math.PI / 2)); return Math.min(d, Math.PI / 2 - d); };
  for (const [key, n] of shared) {
    if (n < 2) continue;
    const [a, b] = key.split(',').map(Number) as [number, number], A = list[a]!, B = list[b]!;
    if (A.fill < 0.8 || B.fill < 0.8 || A.roof !== B.roof || Math.abs(A.h - B.h) > 1.6 || angle(A.rect.yaw, B.rect.yaw) > 0.2) continue;
    parent[find(a)] = find(b);
  }
  const groups = new Map<number, number[]>(); list.forEach((_, k) => { const r = find(k); let g = groups.get(r); if (!g) { g = []; groups.set(r, g); } g.push(k); });
  const out: Described[] = [];
  for (const ks of groups.values()) {
    if (ks.length === 1) { out.push(list[ks[0]!]!); continue; }
    // along the row's own direction, each house in turn while the row stays nearly a rectangle
    const all = ks.flatMap(k => list[k]!.ring), R = minRect(all), ux = Math.cos(R.yaw), uz = Math.sin(R.yaw);
    const order = ks.map(k => [k, list[k]!.rect.x * ux + list[k]!.rect.z * uz] as const).sort((p, q) => p[1] - q[1]).map(p => p[0]);
    let run: number[] = [];
    const flush = () => {
      if (!run.length) return;
      if (run.length === 1) { out.push(list[run[0]!]!); run = []; return; }
      const pts = run.flatMap(k => list[k]!.ring), r = minRect(pts), m = list[run[0]!]!;
      const hs = run.map(k => list[k]!.h).sort((a, b) => a - b);
      out.push({ ...m, ring: hull(pts), rect: r, fill: 1, h: hs[hs.length >> 1]!, flags: run.reduce((f, k) => f | list[k]!.flags, 0), joined: run.length });
      run = [];
    };
    for (const k of order) {
      const next = [...run, k], pts = next.flatMap(q => list[q]!.ring), r = minRect(pts), ar = next.reduce((s, q) => s + ringArea(list[q]!.ring), 0);
      if (run.length && ar / (r.w * r.d) < 0.86) { flush(); run = [k]; } else run = next;
    }
    flush();
  }
  return out;
}

/** Houses' kinds once they're in rows: three or more joined a terrace (a pitched roof along the row, unless OSM says
 *  otherwise), two a pair of semis (hipped, unless OSM says otherwise), one as tagged; a roof assumed (flags 4) takes
 *  its colour again for its kind. And which long side is the front, where a street (`streets`, their points) runs along
 *  one side and not the other (flags 16: the side towards +across, (-sin yaw, cos yaw); 32: the other), for the doors
 *  and bay windows. */
export function rowKinds(pieces: Described[], streets: { pts: P2[] }[], style: BuildStyle): void {
  const segs: [number, number, number, number][] = []; for (const s of streets) for (let k = 1; k < s.pts.length; k++) segs.push([...s.pts[k - 1]!, ...s.pts[k]!]);
  const dist = (x: number, z: number) => { let m = Infinity; for (const [ax, az, bx, bz] of segs) {
    if (Math.max(ax, bx) < x - 60 || Math.min(ax, bx) > x + 60 || Math.max(az, bz) < z - 60 || Math.min(az, bz) > z + 60) continue;
    const ex = bx - ax, ez = bz - az, L2 = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / L2));
    m = Math.min(m, Math.hypot(ax + ex * t - x, az + ez * t - z));
  } return m; };
  for (const p of pieces) {
    if (!p.house || p.wing) continue;
    const n = p.joined ?? 1;
    if (n >= 3) p.kind = 't'; else if (n === 2 && p.kind !== 't') p.kind = 's';
    if (p.flags & 4 && p.roof !== 'f') { p.roof = p.kind === 's' ? 'h' : p.kind === 't' ? 'p' : p.roof; p.top = colourByRule(p.tags, p.kind as BuildingKind, p.roof, p.h + p.lift, style, p.id).top; }
    if (p.fill < 0.8) continue;
    const r = p.rect, nx = -Math.sin(r.yaw), nz = Math.cos(r.yaw), a = dist(r.x + nx * r.d / 2, r.z + nz * r.d / 2), b = dist(r.x - nx * r.d / 2, r.z - nz * r.d / 2);
    if (Math.min(a, b) < 35 && Math.abs(a - b) > 1.5) p.flags |= a < b ? 16 : 32;
  }
}
