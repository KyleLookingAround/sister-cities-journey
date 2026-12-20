// The stations along a rail leg, from the route's places (src/data/network/places/, from OpenStreetMap): every platform
// from its real outline, 915 mm above the rail, with brick faces (concrete on the continent, by the sign style), coping stones along the edge beside its track, the
// tactile strip and the yellow line; lamp posts, benches and glass shelters where OSM says it has them; running-in
// name boards in the managing operator's colours with crisp canvas lettering; the canopies and train sheds from OSM's
// roofs (Piccadilly's two glass barrel vaults); and the footbridges over the line. The station buildings
// by the line are drawn here too (the world leaves OSM's buildings within 8 m of the line, and its roofs, to the line).
// Merged per station and material; nothing here allocates per frame.
import * as THREE from 'three';
import type { PlaceDef, PlatformDef, StructureDef } from '../../sim/types.ts';
import { mapColor } from '../palette.ts';
import { signStyle, type SignStyle } from './signs.ts';
import { EDGE } from '../../sim/units.ts';
import { buildUnderpass, stairHoles } from './underpass.ts';
import { Path2, Builder, PAVE, brickTex, concreteTex, copingTex, matte, deckingTex, palesTex, pavingTex, shiny, tactileTex, valanceTex, type LineCtx } from './linekit.ts';
import { farByName } from '../view/cull.ts';
import { markLit } from '../lit.ts';
import { clockTex, stationBoardTex } from './boards.ts';
import { boardKit, departuresAt } from '../../sim/boards.ts';

type XZ = { x: number; z: number };
/** The places already drawn for each route: a station is drawn once, by the first rail leg whose tracks reach it (a
 *  leg's own tracks snap its platforms' edges and decide its fences, so a leg that only passes far off can't). */
const drawnFor = new WeakMap<object, Set<string>>();
/** The places whose stations are drawn for a route (a long leg's sections draw the rest, and forget theirs when dropped). */
export const stationsDrawn = (route: object): Set<string> => { let d = drawnFor.get(route); if (!d) { d = new Set(); drawnFor.set(route, d); } return d; };

export function buildStations(ctx: LineCtx): THREE.Group {
  const g = new THREE.Group(); g.name = 'stations';
  let drawn = drawnFor.get(ctx.route); if (!drawn) { drawn = new Set(); drawnFor.set(ctx.route, drawn); }
  for (const [id, pl] of Object.entries(ctx.route.places)) {
    if (!pl.platforms?.length && !pl.structures?.length) continue;
    if (drawn.has(id)) continue;
    const pts = (pl.platforms ?? []).flatMap(p => p.outline ?? []).map(([lat, lon]) => ctx.xz(lat, lon));
    if (pts.length && !pts.some(q => ctx.index.nearest(q.x, q.z, 40))) continue;
    drawn.add(id);
    const sg = new THREE.Group(); sg.name = `station:${id}`;
    buildStation(ctx, id, pl, sg);
    g.add(sg);
  }
  return g;
}

interface Kit { top: Builder; wall: Builder; coping: Builder; tactile: Builder; paint: Builder; white: Builder; steel: Builder; dark: Builder; glass: Builder; lamp: Builder; canopy: Builder; valance: Builder; shedGlass: Builder; rib: Builder; board: Builder; boardBack: Builder; bench: Builder; frame: Builder; fence: Builder; pales: Builder; building: Builder; roof: Builder; soffit: Builder; base: Builder; grate: Builder; facade: Builder; mullion: Builder; sign: Builder; slate: Builder; fascia: Builder; depBoard: Builder; clock: Builder }

/** Each glass shelter's frame as a bus stop's is (src/render/traffic/bus.ts, its group's userData.stops): x, z, its angle along
 *  the platform, its foot's height and which side its back is, the shelter running 4 m back along it from the frame and
 *  out from 0.1 to 1.05 m, so what dresses a bus stop's shelters (the decals' adshel posters) dresses these the same. */
export interface ShelterFrame { x: number; z: number; ang: number; y: number; side: number }
let shelterFrames: ShelterFrame[] | null = null;
function buildStation(ctx: LineCtx, id: string, pl: PlaceDef, sg: THREE.Group): void {
  // (the station's glass shelters' frames, on its group for what dresses them: userData.stops)
  const frames: ShelterFrame[] = []; shelterFrames = frames; sg.userData.stops = frames;
  const k: Kit = { top: new Builder(), wall: new Builder(), coping: new Builder(), tactile: new Builder(), paint: new Builder(), white: new Builder(), steel: new Builder(), dark: new Builder(), glass: new Builder(), lamp: new Builder(), canopy: new Builder(), valance: new Builder(), shedGlass: new Builder(), rib: new Builder(), board: new Builder(), boardBack: new Builder(), bench: new Builder(), frame: new Builder(), fence: new Builder(), pales: new Builder(), building: new Builder(), roof: new Builder(), soffit: new Builder(), base: new Builder(), grate: new Builder(), facade: new Builder(), mullion: new Builder(), sign: new Builder(), slate: new Builder(), fascia: new Builder(), depBoard: new Builder(), clock: new Builder() };
  // a canopy is a platform's only where it's over one (OSM's building=roof also maps porches and carports nearby)
  const plPolys = (pl.platforms ?? []).map(p => (p.outline ?? []).map(([lat, lon]) => ctx.xz(lat, lon))).filter(o => o.length > 2);
  const overPlatform = (st: StructureDef) => { const o = st.outline.map(([lat, lon]) => ctx.xz(lat, lon)); return plPolys.some(q => o.some(v => inPoly(v, q)) || q.some(v => inPoly(v, o))); };
  // a station building mapped over the tracks (OSM's building=train_station drawn round a whole train shed, Preston's)
  // is their roof, a shed: as a building its walls ran across the rails and its flat roof, at the ground's level plus a
  // storey, cut through a train standing under it (the Caledonian Sleeper's coach at Preston, 20 December)
  const structs = (pl.structures ?? []).filter(s => s.kind !== 'canopy' || overPlatform(s)).map(s => s.kind === 'building' && overTracks(ctx, s.outline.map(([lat, lon]) => ctx.xz(lat, lon))) ? { ...s, kind: 'shed' as const } : s);
  const roofs = structs.filter(s => s.kind === 'canopy' || s.kind === 'shed').map(s => s.outline.map(([lat, lon]) => ctx.xz(lat, lon)));
  const sheds = structs.filter(s => s.kind === 'shed').map(s => s.outline.map(([lat, lon]) => ctx.xz(lat, lon)));
  const who = signStyle(id, pl.lang, pl.region);
  const outlines = (pl.platforms ?? []).map(p => (p.outline ?? []).map(([lat, lon]) => ctx.xz(lat, lon)));
  const holes = pl.walkable ? stairHoles(ctx, pl) : [];
  // where the station's mapped ways come onto its platforms (the walkable corridors' ends): posts keep clear of them
  const wayEnds = (pl.walkable?.areas ?? []).flatMap(a => a.along ? a.along.map(([lat, lon]) => ctx.xz(lat, lon)) : []);
  (pl.platforms ?? []).forEach((p, i) => platform(ctx, p, k, roofs, outlines.filter((o, j) => j !== i && o.length > 2), holes, sheds, wayEnds));
  const under = pl.walkable ? buildUnderpass(ctx, pl, holes) : null; if (under) sg.add(under);
  for (const st of structs) structure(ctx, st, k, pl.name, st.kind === 'building' && plPolys.some(q => inPoly(centroid(st.outline.map(([lat, lon]) => ctx.xz(lat, lon))), q)));
  const tex = boardTex(pl.name, who);
  const add = (b: Builder, m: THREE.Material, name: string) => { const mesh = b.mesh(m, name); if (mesh) { markLit(mesh); sg.add(farByName(mesh)); } };
  add(k.top, matte('platform', '#8f8d88', pavingTex()), 'platform-top');
  add(k.wall, who.wall === 'concrete' ? matte('platform-wall-concrete', '#a8a59d', concreteTex()) : matte('platform-wall', '#7e4a3a', brickTex('platform-wall', '#7e4a3a')), 'platform-wall');
  add(k.coping, matte('coping', '#d8d6cf', copingTex(), { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }), 'coping');
  add(k.tactile, matte(who.tactile ?? 'tactile', who.tactile ? '#d6d4cc' : '#e0c45a', tactileTex(), { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }), 'tactile');
  add(k.paint, matte(who.line ?? 'yellow-line', who.line ? '#f1f1ec' : '#f2cf1d', undefined, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -3 }), 'yellow-line');
  add(k.white, matte('white-line', '#f1f1ec', undefined, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -3 }), 'white-line');
  add(k.steel, matte('station-steel', '#3d4650'), 'steel');
  add(k.dark, matte('station-dark', '#2b2f33'), 'dark');
  add(k.glass, shiny('shelter-glass', '#bcd3dc', { transparent: true, opacity: 0.35, shininess: 80, depthWrite: false, side: THREE.DoubleSide }), 'glass');
  add(k.lamp, matte('lamp', '#f7f3e3', undefined, { emissive: mapColor('lamp', '#f7f3e3'), emissiveIntensity: 0.25 }), 'lamps');
  add(k.canopy, matte('canopy', '#e6e4dd', undefined, { side: THREE.DoubleSide }), 'canopy');
  add(k.valance, matte('canopy-valance', '#5a6b7c', valanceTex(), { alphaTest: 0.5, side: THREE.DoubleSide }), 'valance');
  add(k.soffit, matte('canopy-soffit', '#f2f0ea', deckingTex(), { side: THREE.DoubleSide }), 'canopy-soffit');
  add(k.base, matte('lamp-base', '#a8a59e'), 'lamp-bases');
  add(k.grate, matte('grating', '#3a3c3e', gratingTex(), { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -3 }), 'gratings');
  add(k.frame, matte('canopy-frame', '#9aa5ae'), 'canopy-frame');
  add(k.fence, matte('fence', '#2f3d36'), 'fence');
  add(k.building, who.building ? matte(who.building, '#cfc4ae', concreteTex()) : matte('station-building', '#8a5040', brickTex('station-building', '#8a5040')), 'station-buildings');
  add(k.roof, matte('station-roof', '#4b4f55', undefined, { side: THREE.DoubleSide }), 'station-roofs');
  add(k.pales, matte('fence', '#2f3d36', palesTex(), { alphaTest: 0.5, side: THREE.DoubleSide }), 'pales');
  add(k.shedGlass, shiny('shed-glass', '#cfe0e8', { transparent: true, opacity: 0.62, shininess: 60, depthWrite: false, side: THREE.DoubleSide }), 'shed-glass');
  add(k.rib, matte('shed-rib', '#e9ecee'), 'shed-ribs');
  add(k.board, new THREE.MeshLambertMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.35 }), 'running-in');
  add(k.boardBack, matte('station-dark', '#2b2f33'), 'running-in-back');
  add(k.bench, matte('bench', '#4c5866'), 'benches');
  add(k.facade, shiny('facade-glass', '#7f9fb0', { transparent: true, opacity: 0.55, shininess: 90, depthWrite: false, side: THREE.DoubleSide }), 'facade-glass');
  add(k.mullion, matte('facade-frame', '#c9ced2'), 'facade-frames');
  add(k.slate, matte('shed-slate', '#737a80', undefined, { side: THREE.DoubleSide }), 'shed-slate');
  if (k.sign.count) add(k.sign, new THREE.MeshBasicMaterial({ map: signAtlas(who), toneMapped: false }), 'platform-signs');
  // the departure board and the clock on each platform, in the country's look (src/render/line/boards.ts)
  if (k.depBoard.count) {
    const kit = boardKit(who.id), deps = departuresAt(ctx.route, id), [h = '0', m = '0'] = (ctx.route.start ?? '00:00').split(':');
    add(k.depBoard, new THREE.MeshBasicMaterial({ map: stationBoardTex(`${who.id}:${id}`, who.id, kit.words.title, deps, +h * 3600 + +m * 60), toneMapped: false }), 'departure-board');
    add(k.clock, new THREE.MeshLambertMaterial({ map: clockTex(kit.clockId, kit.clock), alphaTest: 0.5, emissive: 0xffffff, emissiveIntensity: 0.3, emissiveMap: clockTex(kit.clockId, kit.clock) }), 'station-clock');
  }
  if (k.fascia.count) add(k.fascia, new THREE.MeshLambertMaterial({ map: fasciaTex(pl.name, who), emissiveMap: fasciaTex(pl.name, who), emissive: 0xffffff, emissiveIntensity: 0.3 }), 'station-fascia');
}

// ---- platforms ----
function platform(ctx: LineCtx, p: PlatformDef, k: Kit, roofs: XZ[][], others: XZ[][], allHoles: XZ[][] = [], sheds: XZ[][] = [], wayEnds: XZ[] = []): void {
  if (!p.outline || p.outline.length < 3) return;
  // (which side of each track beside it the platform stands, from its middle, so every edge point near that track
  // snaps to the same side: a track drawn a metre off, as a skeleton line's simplified one, wanders across the mapped
  // edge, and snapped point by point its outline twisted across the rails and drew nothing)
  // (only where the outline's points near a track fall on both sides of it, the track drawn a metre off and wandering
  // across the mapped edge, is its side decided for the platform as a whole, from its middle; where they agree each
  // point keeps its own side as always)
  const raw = p.outline.map(([lat, lon]) => ctx.xz(lat, lon)), mid = centroid(raw), sides = new Map<number, number>(), seen = new Map<number, Set<number>>();
  const edgeRaw = (p.edge ?? []).map(([lat, lon]) => ctx.xz(lat, lon));
  for (const q of [...raw, ...edgeRaw]) {
    const n = ctx.index.nearest(q.x, q.z, SNAP + 0.6); if (!n) continue;
    const c = ctx.tracks[n.t]!.path.at(n.s), o = (q.x - c.x) * -c.dz + (q.z - c.z) * c.dx; if (Math.abs(o) < 0.15 || Math.abs(o) > SNAP) continue;
    let set = seen.get(n.t); if (!set) { set = new Set(); seen.set(n.t, set); } set.add(Math.sign(o));
  }
  for (const [t, set] of seen) if (set.size > 1) { const o = signedOffset(ctx.tracks[t]!.path, mid.x, mid.z); if (Math.abs(o) > 0.3) sides.set(t, Math.sign(o)); }
  const ring = raw.map(q => snapEdge(ctx, q, sides));
  const yOf = (q: XZ) => ctx.railY(q.x, q.z) + 0.915;
  // the top: the outline triangulated, less the openings where stairs come up through it (those wholly on it)
  const holes = allHoles.filter(h => h.every(q => inPoly(q, ring)));
  const verts = [...ring, ...holes.flat()], ys = verts.map(yOf);
  const tris = THREE.ShapeUtils.triangulateShape(ring.map(q => new THREE.Vector2(q.x, -q.z)), holes.map(h => h.map(q => new THREE.Vector2(q.x, -q.z))));
  // paving laid square to the platform's length
  const pa = axis(ring);
  const i0 = k.top.count; verts.forEach((q, i) => k.top.v(q.x, ys[i]!, q.z, 0, 1, 0, ((q.x - pa.c.x) * pa.dx + (q.z - pa.c.z) * pa.dz) / PAVE, ((q.x - pa.c.x) * pa.rx + (q.z - pa.c.z) * pa.rz) / PAVE));
  for (const t of tris) {
    const a = t[0]!, b = t[1]!, c = t[2]!;
    // keep every face up
    const A = verts[a]!, B = verts[b]!, C = verts[c]!, up = (B.x - A.x) * (C.z - A.z) - (B.z - A.z) * (C.x - A.x);
    up < 0 ? k.top.tri(i0 + a, i0 + b, i0 + c) : k.top.tri(i0 + a, i0 + c, i0 + b);
  }
  // the faces: brick down to below the ballast, all round (an island's ends too)
  const cen = centroid(ring);
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!, b = ring[(i + 1) % ring.length]!, ya = ys[i]!, yb = ys[(i + 1) % ring.length]!;
    const L = Math.hypot(b.x - a.x, b.z - a.z); if (L < 0.01) continue;
    // outward: away from the middle
    let nx = (b.z - a.z) / L, nz = -(b.x - a.x) / L; if (inPoly({ x: (a.x + b.x) / 2 + nx * 0.2, z: (a.z + b.z) / 2 + nz * 0.2 }, ring)) { nx = -nx; nz = -nz; }
    const lo = 1.5, uA = 0, uB = L;
    const v0 = k.wall.v(a.x, ya - 0.03, a.z, nx, 0, nz, uA / 1.2, lo / 0.6 + 0.03), v1 = k.wall.v(b.x, yb - 0.03, b.z, nx, 0, nz, uB / 1.2, lo / 0.6 + 0.03);
    const v2 = k.wall.v(b.x, yb - lo, b.z, nx, 0, nz, uB / 1.2, 0), v3 = k.wall.v(a.x, ya - lo, a.z, nx, 0, nz, uA / 1.2, 0);
    k.wall.orient(v0, v3, v2, v1, nx, 0, nz);
    // a platform standing well over the ground (a suspension railway's, an elevated stop's): on steel posts down to it
    // every 6 m along its edges, by rule
    for (let t = 0; t < L; t += 6) {
      const x = a.x + (b.x - a.x) * t / L - nx * 0.3, z = a.z + (b.z - a.z) * t / L - nz * 0.3, top = ya + (yb - ya) * t / L - lo, g = ctx.ground.heightAt(x, z);
      if (top - g > 1.0) k.steel.box(x, (top + g) / 2, z, (b.x - a.x) / L, (b.z - a.z) / L, 0.3, top - g, 0.3);
    }
  }
  // a palisade along the back of the platform: every side of the outline that isn't beside a track
  const nearTrack = (x: number, z: number) => ctx.tracks.some(t => { const q = nearestPt(t.path, x, z); return q < 3.2; });
  for (let i = 0; i < ring.length && !p.abandoned; i++) {
    const a = ring[i]!, b = ring[(i + 1) % ring.length]!, L = Math.hypot(b.x - a.x, b.z - a.z); if (L < 2) continue;
    const n = Math.max(1, Math.round(L / 2.5)), dx = (b.x - a.x) / L, dz = (b.z - a.z) / L;
    for (let j = 0; j < n; j++) {
      const t0 = j / n, t1 = (j + 1) / n, mx = a.x + (b.x - a.x) * (t0 + t1) / 2, mz = a.z + (b.z - a.z) * (t0 + t1) / 2;
      if (nearTrack(mx, mz)) continue;
      // not between two platforms OSM maps side by side (an island's two faces)
      const ox = -dz, oz = dx, out = inPoly({ x: mx + ox * 0.6, z: mz + oz * 0.6 }, ring) ? -1 : 1;
      if (others.some(o => inPoly({ x: mx + ox * 0.6 * out, z: mz + oz * 0.6 * out }, o))) continue;
      const y = yOf({ x: mx, z: mz }), x0 = a.x + (b.x - a.x) * t0, z0 = a.z + (b.z - a.z) * t0;
      k.fence.box(x0, y + 0.6, z0, dx, dz, 0.08, 1.2, 0.08);
      for (const h of [0.25, 1.05]) k.fence.box(mx, y + h, mz, dx, dz, L / n, 0.06, 0.04);
      // the pales: one panel, the bars cut out of its texture
      const x1 = a.x + (b.x - a.x) * t1, z1 = a.z + (b.z - a.z) * t1, w = L / n / 0.15;
      k.pales.faceN([{ x: x0, y: y + 0.05, z: z0 }, { x: x1, y: y + 0.05, z: z1 }, { x: x1, y: y + 1.2, z: z1 }, { x: x0, y: y + 1.2, z: z0 }], [-dz, 0, dx], [[0, 0], [w, 0], [w, 1], [0, 1]]);
    }
  }
  // the edges beside the tracks, and the strips set back from them: the mapped edge (beside its own track), and every
  // other run of the outline set at a track (an island's far face)
  const inward = (a: XZ, b: XZ): [number, number] => { const L = Math.hypot(b.x - a.x, b.z - a.z) || 1; let nx = -(b.z - a.z) / L, nz = (b.x - a.x) / L; const m = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
    // into the platform: towards whichever side a probe lands inside the outline (a thin curved platform's middle can
    // lie off it), else towards its middle
    const inA = inPoly({ x: m.x + nx * 0.4, z: m.z + nz * 0.4 }, ring), inB = inPoly({ x: m.x - nx * 0.4, z: m.z - nz * 0.4 }, ring);
    if (inA !== inB ? inB : nx * (cen.x - m.x) + nz * (cen.z - m.z) < 0) { nx = -nx; nz = -nz; } return [nx, nz]; };
  const drawEdge = (edge: XZ[]) => {
    // a point's inward normal: the mean of its segments'
    const nrm = edge.map((_, i) => { const a = inward(edge[Math.max(0, i - 1)]!, edge[Math.max(1, i)]!), b = inward(edge[Math.min(edge.length - 2, i)]!, edge[Math.min(edge.length - 1, i + 1)]!); const x = a[0] + b[0], z = a[1] + b[1], l = Math.hypot(x, z) || 1; return [x / l, z / l] as const; });
    const run = [0]; for (let i = 1; i < edge.length; i++) run.push(run[i - 1]! + Math.hypot(edge[i]!.x - edge[i - 1]!.x, edge[i]!.z - edge[i - 1]!.z));
    const strip = (b: Builder, d0: number, d1: number, lift: number, uScale: number, vSpan = 1) => {
      const ids: number[] = [];
      edge.forEach((q, i) => { const [nx, nz] = nrm[i]!, y = yOf(q) + lift; ids.push(b.v(q.x + nx * d0, y, q.z + nz * d0, 0, 1, 0, run[i]! / uScale, 0), b.v(q.x + nx * d1, y, q.z + nz * d1, 0, 1, 0, run[i]! / uScale, vSpan)); });
      for (let i = 0; i + 1 < edge.length; i++) b.orient(ids[2 * i]!, ids[2 * i + 2]!, ids[2 * i + 3]!, ids[2 * i + 1]!, 0, 1, 0);
    };
    strip(k.coping, -0.05, 0.6, 0.02, 1.8);          // coping stones, a little proud of the edge
    // a low-floor tram's stop: a white line along its kerb, no railway's blister strip or yellow line
    if (!p.abandoned && p.low) strip(k.white, 0.45, 0.6, 0.012, 10);
    else if (!p.abandoned) {
      strip(k.white, 0.6, 0.66, 0.012, 10);
      strip(k.tactile, 0.66, 1.06, 0.012, 0.4, 1);     // blister paving 400 mm deep, 600 mm back from the edge (from memory)
      strip(k.paint, 1.3, 1.4, 0.012, 10);             // the line behind it (yellow in Britain, white on the continent: the sign style's)
    }
    // the coping's face over the wall
    edge.forEach((q, i) => { if (i + 1 >= edge.length) return; const r = edge[i + 1]!, [nx, nz] = nrm[i]!, y0 = yOf(q) + 0.02, y1 = yOf(r) + 0.02;
      const a = { x: q.x - nx * 0.05, y: y0, z: q.z - nz * 0.05 }, b = { x: r.x - nx * 0.05, y: y1, z: r.z - nz * 0.05 };
      k.coping.faceN([a, b, { ...b, y: y1 - 0.1 }, { ...a, y: y0 - 0.1 }], [-nx, 0, -nz], [[run[i]! / 1.8, 0], [run[i + 1]! / 1.8, 0], [run[i + 1]! / 1.8, 0.1], [run[i]! / 1.8, 0.1]]);
    });
    return { nrm, run };
  };
  // (the mapped edge snapped to the same side of each track as the outline: snapped point by point it could land on the
  // far side of the rails, the platform measured from it nothing deep, and its shelter and benches went)
  const edge = (p.edge ?? []).map(([lat, lon]) => snapEdge(ctx, ctx.xz(lat, lon), sides));
  const onEdge = (q: XZ) => edge.some(e => Math.hypot(e.x - q.x, e.z - q.z) < 0.3);
  // the other runs of set vertices, round the ring from one that isn't
  const start = ring.findIndex(q => !q.set || onEdge(q));
  if (start >= 0) {
    let cur: (XZ & { track?: number })[] = [];
    const flush = () => { let L = 0; for (let i = 1; i < cur.length; i++) L += Math.hypot(cur[i]!.x - cur[i - 1]!.x, cur[i]!.z - cur[i - 1]!.z); if (cur.length > 1 && L > 8) drawEdge(cur); cur = []; };
    for (let n = 1; n <= ring.length; n++) { const q = ring[(start + n) % ring.length]!; if (q.set && !onEdge(q)) { if (cur.length && (cur[cur.length - 1] as typeof q).track !== q.track) flush(); cur.push(q); } else flush(); }
    flush();
  }
  if (edge.length < 2) return;
  const { nrm, run } = drawEdge(edge);
  if (p.abandoned) return;
  // furniture along the edge, at a distance back from it that stays on the platform
  const depth = (q: XZ, nx: number, nz: number) => { let d = 0; while (d < 12 && inPoly({ x: q.x + nx * (d + 0.3), z: q.z + nz * (d + 0.3) }, ring)) d += 0.3; return d; };
  const L = run[run.length - 1]!;
  const along = (s: number) => { let i = 0; while (i < run.length - 2 && run[i + 1]! < s) i++; const t = (s - run[i]!) / ((run[i + 1]! - run[i]!) || 1), a = edge[i]!, b = edge[i + 1]!; const dl = Math.hypot(b.x - a.x, b.z - a.z) || 1; return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, dx: (b.x - a.x) / dl, dz: (b.z - a.z) / dl, n: nrm[i]! }; };
  const covered = (q: XZ) => roofs.some(r => inPoly(q, r));
  // how far along the edge each of the station's ways comes onto this platform (an end within 3 m of it): a post (a lamp,
  // a sign's, the board's) keeps CLEAR_WAY m either side, so the way across to the edge is clear for those walking it
  const wayAt: number[] = [];
  for (const w of wayEnds) {
    let inside = inPoly(w, ring), dmin = Infinity; for (let i = 0; i < ring.length && !inside; i++) dmin = Math.min(dmin, segDist(w, ring[i]!, ring[(i + 1) % ring.length]!)); if (!inside && dmin > 3) continue;
    let best = Infinity, at = 0; for (let i = 0; i + 1 < edge.length; i++) { const a = edge[i]!, b = edge[i + 1]!, ex = b.x - a.x, ez = b.z - a.z, L2 = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((w.x - a.x) * ex + (w.z - a.z) * ez) / L2)), d = Math.hypot(a.x + ex * t - w.x, a.z + ez * t - w.z); if (d < best) { best = d; at = run[i]! + t * (run[i + 1]! - run[i]!); } }
    wayAt.push(at);
  }
  const clearOf = (s: number) => { for (const w of wayAt) if (Math.abs(s - w) < CLEAR_WAY) return w + (s < w ? -CLEAR_WAY : CLEAR_WAY); return s; };
  for (let s0 = 8; s0 < L - 4; s0 += 18) {      // lamp posts: 5 m columns with a lantern, 2.6 m back (or mid-platform)
    const s = clearOf(s0); if (s < 2 || s > L - 2) continue;
    const f = along(s), d = Math.min(2.6, depth(f, f.n[0], f.n[1]) / 2); const x = f.x + f.n[0] * d, z = f.z + f.n[1] * d;
    if (covered({ x, z })) continue;
    const y = yOf(f);
    k.steel.box(x, y + 2.6, z, f.dx, f.dz, 0.12, 5.2, 0.12);
    k.steel.box(x + f.n[0] * -0.35, y + 5.15, z + f.n[1] * -0.35, f.n[0], f.n[1], 0.8, 0.07, 0.07);
    k.lamp.box(x + f.n[0] * -0.7, y + 5.05, z + f.n[1] * -0.7, f.dx, f.dz, 0.5, 0.12, 0.22);
    k.base.box(x, y + 0.12, z, f.dx, f.dz, 0.38, 0.24, 0.38);
  }
  // drainage: a grating every 15 m, set back where the platform falls away from the edge
  for (let s = 14; s < L - 6; s += 15) {
    const f = along(s), d = Math.min(2.2, depth(f, f.n[0], f.n[1]) * 0.6), x = f.x + f.n[0] * d, z = f.z + f.n[1] * d, y = yOf(f) + 0.008;
    const a = { x: x - f.dx * 0.3 - f.n[0] * 0.18, y, z: z - f.dz * 0.3 - f.n[1] * 0.18 }, b = { x: x + f.dx * 0.3 - f.n[0] * 0.18, y, z: z + f.dz * 0.3 - f.n[1] * 0.18 };
    const c2 = { x: b.x + f.n[0] * 0.36, y, z: b.z + f.n[1] * 0.36 }, d2 = { x: a.x + f.n[0] * 0.36, y, z: a.z + f.n[1] * 0.36 };
    k.grate.faceN([a, b, c2, d2], [0, 1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]]);
  }
  if (p.bench) for (let s = 22; s < L - 10; s += 36) {
    const f = along(s), dd = depth(f, f.n[0], f.n[1]); if (dd < 3) continue; const d = Math.min(3.4, dd - 0.8), x = f.x + f.n[0] * d, z = f.z + f.n[1] * d, y = yOf(f);
    k.bench.box(x, y + 0.45, z, f.dx, f.dz, 1.8, 0.06, 0.45); k.bench.box(x - f.n[0] * -0.2, y + 0.75, z - f.n[1] * -0.2, f.dx, f.dz, 1.8, 0.45, 0.05);
    for (const e of [-0.75, 0.75]) k.steel.box(x + f.dx * e, y + 0.22, z + f.dz * e, f.dx, f.dz, 0.06, 0.45, 0.45);
  }
  if (p.shelter && !p.covered) {
    const f = along(L * 0.45), dd = depth(f, f.n[0], f.n[1]);
    if (dd >= 3.2 && !covered(f)) { const d = Math.min(4.2, dd - 1.0); shelterAt(k, f.x + f.n[0] * d, yOf(f), f.z + f.n[1] * d, f.dx, f.dz, f.n); }
  }
  // a ticket machine (a tram stop's): a dark cabinet with a lit screen and a coloured head, facing the platform
  if (p.machine) {
    const f = along(L * 0.25), dd = depth(f, f.n[0], f.n[1]);
    if (dd >= 2) { const d = Math.min(dd - 0.5, 2.4), x = f.x + f.n[0] * d, z = f.z + f.n[1] * d, y = yOf(f);
      k.dark.box(x, y + 0.85, z, f.dx, f.dz, 0.62, 1.7, 0.42); k.lamp.box(x - f.n[0] * 0.22, y + 1.25, z - f.n[1] * 0.22, f.dx, f.dz, 0.4, 0.3, 0.02); k.board.box(x, y + 1.78, z, f.dx, f.dz, 0.66, 0.18, 0.46); }
  }
  // the platform's number near each end and, under a roof, every 60 m between, double-sided, facing along the platform
  // (in the manager's colours, from memory): hung from the roof where it's covered, else on a post; an island mapped as
  // one ("1;2") has a sign for each face, its own track's number on the mapped edge's side. Under a train shed,
  // pendant lamps every 12 m.
  const nums = p.id.split(';').filter(n => /^\d{1,2}$/.test(n) && +n <= SIGN_MAX);
  if (nums.length) {
    for (let s = 12; s < L - 6; s += 12) {
      const f = along(s), d = Math.min(2.4, depth(f, f.n[0], f.n[1]) / 2), x = f.x + f.n[0] * d, z = f.z + f.n[1] * d;
      if (!sheds.some(r => inPoly({ x, z }, r))) continue;
      const y = yOf(f);
      k.steel.box(x, y + 5.6, z, f.dx, f.dz, 0.03, 2.2, 0.03);
      k.lamp.box(x, y + 4.45, z, f.dx, f.dz, 1.4, 0.1, 0.2);
    }
    const marks: number[] = [Math.min(18, L * 0.2), Math.max(L - 18, L * 0.8)];
    for (let s = marks[0]! + 60; s < marks[1]! - 30; s += 60) marks.push(s);
    const own = nums.length > 1 && p.track && nums.includes(p.track) ? p.track : nums[0]!, other = nums.find(n => n !== own);
    marks.forEach((s0, mi) => {
      const s = Math.max(1, Math.min(L - 1, clearOf(s0))), f = along(s), dd = depth(f, f.n[0], f.n[1]), faces: [string, number][] = other ? [[own, Math.min(2.2, dd * 0.25)], [other, dd - Math.min(2.2, dd * 0.25)]] : [[own, Math.min(2.8, dd / 2)]];
      for (const [n, d] of faces) {
        const x = f.x + f.n[0] * d, z = f.z + f.n[1] * d;
        if (covered({ x, z })) signAt(k, x, yOf(f) + 3.3, z, f.dx, f.dz, +n);
        else if (mi < 2) signAt(k, x, yOf(f) + 2.5, z, f.dx, f.dz, +n, true);
      }
    });
  }
  // the departure board and its clock, about a third of the way along, between two lamp posts (every 18 m from 8 m): hung
  // under the canopy, else on a post
  {
    const sb = Math.max(4, Math.min(L - 4, clearOf(16.5 + 18 * Math.max(0, Math.round((L * 0.36 - 17) / 18))))), f = along(sb), dd = depth(f, f.n[0], f.n[1]), d = Math.min(3.0, Math.max(dd * 0.5, dd - 1.4)), x = f.x + f.n[0] * d, z = f.z + f.n[1] * d, y = yOf(f);
    depBoardAt(k, x, y, z, f.dx, f.dz, f.n, !(covered({ x, z }) && (p.covered ?? false)));
  }
  // running-in boards: near each end and the middle of a long platform, facing the track, 2.9 m back (none at a bus stop:
  // its shelter is enough)
  if (p.id.startsWith('bus:')) return;
  const spots = L > 120 ? [0.15, 0.5, 0.85] : [0.2, 0.75];
  for (const t of spots) {
    const f = along(L * t), dd = depth(f, f.n[0], f.n[1]), d = Math.min(3.8, Math.max(dd * 0.5, dd - 1.2)), x = f.x + f.n[0] * d, z = f.z + f.n[1] * d, y = yOf(f);
    if (covered({ x, z }) && (p.covered ?? false)) { boardAt(k, x, y + 2.4, z, f.dx, f.dz, f.n, false); continue; }
    boardAt(k, x, y, z, f.dx, f.dz, f.n, true);
  }
}

/** A platform's outline point beside a track (within SNAP m of its middle) moved square to it to EDGE from it, so
 *  every platform's coping stands where the train's side and the passenger's step expect it, whatever the map's
 *  drawing error (OpenStreetMap's outlines are good to about half a metre). */
const SNAP = 3.4;
function snapEdge(ctx: LineCtx, q: XZ, sides?: Map<number, number>): XZ & { set?: boolean; track?: number } {
  const n = ctx.index.nearest(q.x, q.z, SNAP + 0.6); if (!n) return q;
  const t = ctx.tracks[n.t]!, c = t.path.at(n.s), rx = -c.dz, rz = c.dx;
  const o = (q.x - c.x) * rx + (q.z - c.z) * rz, a = (q.x - c.x) * c.dx + (q.z - c.z) * c.dz, side = sides?.get(n.t);
  if ((side === undefined && Math.abs(o) < 0.15) || Math.abs(o) > SNAP) return q;
  const v = (side ?? Math.sign(o)) * EDGE;
  return { x: c.x + c.dx * a + rx * v, z: c.z + c.dz * a + rz * v, set: true, track: n.t };
}

/** A running-in board 3.6 m by 0.62 m, its face to the track (the edge's outward side), on two posts (or hung). */
function boardAt(k: Kit, x: number, y: number, z: number, dx: number, dz: number, n: readonly [number, number], posts: boolean): void {
  const W = 3.6, H = 0.62, base = posts ? y + 1.7 : y, fx = -n[0], fz = -n[1];
  // the face (towards the track) and the back, a frame round them
  const c = (u: number, v: number, o: number) => ({ x: x + dx * u + fx * o, y: base + v, z: z + dz * u + fz * o });
  // seen from the track the board reads left to right along -dx or +dx depending on which way the face looks
  const right = (dx * -fz + dz * fx) < 0 ? 1 : -1;  // the screen's right as seen from the track, along the edge
  const u0 = -W / 2 * right, u1 = W / 2 * right;
  k.board.faceN([c(u0, 0, 0.04), c(u1, 0, 0.04), c(u1, H, 0.04), c(u0, H, 0.04)], [fx, 0, fz], [[0, 0], [1, 0], [1, 1], [0, 1]]);
  k.board.faceN([c(u1, 0, -0.04), c(u0, 0, -0.04), c(u0, H, -0.04), c(u1, H, -0.04)], [-fx, 0, -fz], [[0, 0], [1, 0], [1, 1], [0, 1]]);
  k.boardBack.box(x, base + H / 2, z, dx, dz, W + 0.08, H + 0.08, 0.07);
  if (posts) for (const e of [-1.5, 1.5]) k.steel.box(x + dx * e, (y + base + H) / 2, z + dz * e, dx, dz, 0.09, base + H - y, 0.09);
}

/** A departure board 1.6 m by 0.5 m and a clock 0.44 m across beside it, both faces readable (from the track and from
 *  behind), hung at 2.5 m or on a post. */
function depBoardAt(k: Kit, x: number, y: number, z: number, dx: number, dz: number, n: readonly [number, number], posts: boolean): void {
  const W = 1.6, H = 0.5, D = 0.44, base = y + (posts ? 2.0 : 2.5), fx = -n[0], fz = -n[1];
  const c = (u: number, v: number, o: number) => ({ x: x + dx * u + fx * o, y: base + v, z: z + dz * u + fz * o });
  const right = (dx * -fz + dz * fx) < 0 ? 1 : -1;
  const quad = (b: Builder, a: number, w: number, v0: number, h: number) => {
    const u0 = (a - w / 2) * right, u1 = (a + w / 2) * right;
    b.faceN([c(u0, v0, 0.05), c(u1, v0, 0.05), c(u1, v0 + h, 0.05), c(u0, v0 + h, 0.05)], [fx, 0, fz], [[0, 0], [1, 0], [1, 1], [0, 1]]);
    b.faceN([c(u1, v0, -0.05), c(u0, v0, -0.05), c(u0, v0 + h, -0.05), c(u1, v0 + h, -0.05)], [-fx, 0, -fz], [[0, 0], [1, 0], [1, 1], [0, 1]]);
  };
  quad(k.depBoard, 0, W, 0, H);
  k.boardBack.box(x, base + H / 2, z, dx, dz, W + 0.06, H + 0.06, 0.09);
  // the clock to the board's right as seen from the track, a face each way
  const cu = W / 2 + 0.12 + D / 2;
  quad(k.clock, cu, D, (H - D) / 2, D);
  const bar = W / 2 + 0.07; k.boardBack.box(x + dx * bar * right, base + H / 2, z + dz * bar * right, dx, dz, 0.16, 0.06, 0.06);
  k.boardBack.box(x + dx * cu * right, base + H / 2, z + dz * cu * right, dx, dz, D * 0.65, D * 0.65, 0.08);
  if (posts) k.steel.box(x, (y + base) / 2, z, dx, dz, 0.1, base - y, 0.1);
  else for (const e of [-0.6, 0.6]) k.steel.box(x + dx * e, base + H + 0.35, z + dz * e, dx, dz, 0.03, 0.7, 0.03);
}

/** The platform number signs' figures: 0 to SIGN_MAX in an atlas of 256 by 128 px cells, four across. */
const SIGN_MAX = 19;
/** m along the platform a post keeps from where one of the station's ways comes onto it. */
const CLEAR_WAY = 2;
const segDist = (p: XZ, a: XZ, b: XZ) => { const ex = b.x - a.x, ez = b.z - a.z, L2 = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.z - a.z) * ez) / L2)); return Math.hypot(a.x + ex * t - p.x, a.z + ez * t - p.z); };
const signTex = new Map<string, THREE.CanvasTexture>();
function signAtlas(who: SignStyle & { id: string }): THREE.CanvasTexture {
  const hit = signTex.get(who.id); if (hit) return hit;
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 128 * Math.ceil((SIGN_MAX + 1) / 4);
  // the style's colour, a rule under the word or a frame (src/data/countries/signs.json)
  const g = cv.getContext('2d')!, bg = '#' + mapColor(who.sign, '#1d2b4a').getHexString(), ink = '#' + mapColor('sign-ink', '#ffffff').getHexString();
  const accent = who.accent ? '#' + mapColor(who.accent, '#3fb3a5').getHexString() : null;
  for (let i = 0; i <= SIGN_MAX; i++) {
    const x = (i % 4) * 256, y = Math.floor(i / 4) * 128;
    g.fillStyle = bg; g.fillRect(x, y, 256, 128);
    if (accent) { g.fillStyle = accent; g.fillRect(x + 70, y + 48, 116, 4); }
    if (who.frame) { g.strokeStyle = ink; g.lineWidth = 4; g.strokeRect(x + 8, y + 8, 240, 112); }
    g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '600 26px system-ui, sans-serif'; g.fillText(who.platform, x + 128, y + 32);
    g.font = '700 64px system-ui, sans-serif'; g.fillText(String(i), x + 128, y + 82);
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; signTex.set(who.id, t);
  return t;
}
/** A platform number sign 1.2 by 0.6 m hung from rods (or on a post), its two faces along the platform (each reads
 *  the right way). */
function signAt(k: Kit, x: number, y: number, z: number, dx: number, dz: number, n: number, post = false): void {
  const W = 0.6, H = 0.3, rx = -dz, rz = dx, u0 = (n % 4) / 4, v1 = 1 - Math.floor(n / 4) / Math.ceil((SIGN_MAX + 1) / 4), v0 = v1 - 1 / Math.ceil((SIGN_MAX + 1) / 4);
  for (const side of [1, -1]) {
    const ox = dx * side * 0.045, oz = dz * side * 0.045, sx = rx * side, sz = rz * side;
    // facing +side along the platform: its right (as read) is -side across
    k.sign.faceN([{ x: x + ox - sx * W, y: y - H, z: z + oz - sz * W }, { x: x + ox + sx * W, y: y - H, z: z + oz + sz * W }, { x: x + ox + sx * W, y: y + H, z: z + oz + sz * W }, { x: x + ox - sx * W, y: y + H, z: z + oz - sz * W }],
      [dx * side, 0, dz * side], [[u0 + 0.25, v0], [u0, v0], [u0, v1], [u0 + 0.25, v1]]);
  }
  k.dark.box(x, y, z, rx, rz, W * 2 + 0.06, H * 2 + 0.06, 0.05);
  if (post) k.steel.box(x, y - H / 2 - 1.25, z, dx, dz, 0.08, 2.5 - H, 0.08);
  else for (const e of [-0.45, 0.45]) k.steel.box(x + rx * e, y + H + 1.2, z + rz * e, dx, dz, 0.03, 2.4, 0.03);
}

/** A glass shelter 4.2 m long and 1.5 m deep with a flat roof, its open front to the track. */
function shelterAt(k: Kit, x: number, y: number, z: number, dx: number, dz: number, n: readonly [number, number]): void {
  const L = 4.2, D = 1.5, Hh = 2.3;
  // its frame, as a bus stop's: 1.9 m on along the platform from its middle (so its far end is 4 m back), and 0.55 m to
  // the track from its middle (half way out across it), its back the side out
  const side = Math.sign(n[0] * -dz + n[1] * dx) || 1;
  shelterFrames?.push({ x: x + dx * (4.0 - L / 2) - n[0] * 0.55, z: z + dz * (4.0 - L / 2) - n[1] * 0.55, ang: Math.atan2(-dz, dx), y, side });
  k.dark.box(x, y + Hh + 0.06, z, dx, dz, L + 0.3, 0.12, D + 0.4);
  for (const [a, b] of [[-L / 2, -D / 2], [L / 2, -D / 2], [-L / 2, D / 2], [L / 2, D / 2]] as const) k.steel.box(x + dx * a + n[0] * b, y + Hh / 2, z + dz * a + n[1] * b, dx, dz, 0.08, Hh, 0.08);
  // the back (away from the track) and the two ends, glazed
  const bx = x + n[0] * D / 2, bz = z + n[1] * D / 2;
  k.glass.box(bx, y + Hh / 2 + 0.1, bz, dx, dz, L, Hh - 0.2, 0.02);
  for (const e of [-L / 2, L / 2]) k.glass.box(x + dx * e, y + Hh / 2 + 0.1, z + dz * e, n[0], n[1], D, Hh - 0.2, 0.02);
  k.bench.box(bx - n[0] * 0.35, y + 0.45, bz - n[1] * 0.35, dx, dz, L * 0.7, 0.05, 0.4);
}

// ---- structures ----
/** m: a shed wider than SPAN_MAX is drawn as spans of about SPAN each. */
const SPAN = 35, SPAN_MAX = 45;
function structure(ctx: LineCtx, st: StructureDef, k: Kit, station = '', onPlatform = false): void {
  const pts = st.outline.map(([lat, lon]) => ctx.xz(lat, lon)); if (pts.length < 2) return;
  const c = centroid(pts), base = ctx.railY(c.x, c.z);
  if (st.kind === 'canopy') {
    // a platform canopy: its roof at about 3.6 m over the platform (OSM's height where it has one), a valance round it
    const under = base + 0.915 + Math.max(3.4, Math.min(6, (st.height ?? 4.3) - 0.6)), top = under + 0.25;
    slab(k.canopy, pts, under, top, k.soffit);
    // the valance: boarding with pointed ends hanging round the roof's edge (from memory of Stockport's, not survey)
    valance(k.valance, pts, under + 0.2, 0.5);
    rim(k.canopy, pts, under, top);
    const ax = axis(pts);
    // rafters under the roof every 3 m across its width, clipped to the outline, and a purlin down its length
    for (let s = -ax.len / 2 + 1.5; s < ax.len / 2; s += 3) {
      const o = { x: ax.c.x + ax.dx * s, z: ax.c.z + ax.dz * s }, e = across(pts, o, { x: ax.rx, z: ax.rz }); if (!e) continue;
      const m = (e[0] + e[1]) / 2; k.frame.box(o.x + ax.rx * m, under - 0.09, o.z + ax.rz * m, ax.rx, ax.rz, e[1] - e[0] - 0.1, 0.16, 0.07);
    }
    k.frame.box(ax.c.x, under - 0.25, ax.c.z, ax.dx, ax.dz, ax.len - 0.4, 0.3, 0.16);
    // strip lights under it, either side of the purlin, every 5 m
    for (let s = -ax.len / 2 + 2.5; s < ax.len / 2 - 1; s += 5) for (const side of [-1.2, 1.2]) {
      const x = ax.c.x + ax.dx * s + ax.rx * side, z = ax.c.z + ax.dz * s + ax.rz * side; if (!inPoly({ x, z }, pts)) continue;
      k.lamp.box(x, under - 0.06, z, ax.dx, ax.dz, 1.5, 0.07, 0.16);
    }
    // columns down the middle of its length every 7 m
    for (let s = -ax.len / 2 + 3; s <= ax.len / 2 - 3; s += 7) {
      const x = ax.c.x + ax.dx * s, z = ax.c.z + ax.dz * s; if (!inPoly({ x, z }, pts)) continue;
      k.steel.box(x, (base + 0.915 + under) / 2, z, ax.dx, ax.dz, 0.2, under - base - 0.915, 0.2);
    }
  } else if (st.kind === 'shed') {
    // a Victorian train shed's span (Piccadilly's four, from OSM's roofs: height to the crown, roofHeight the arch's
    // rise): a segmental arch of glass between its two long sides, carried on lattice ribs every 7.5 m (a top and a
    // bottom chord and their bracing), purlins along it and a solid band each side where the real roof is slated
    // (from memory of photos); at the sides a valley gutter on a lattice girder, on cast iron columns every 9 m with
    // their bases and capitals; and at each end a glazed screen in the arch with radial bars. Each rib spans the outline
    // where the outline is its full width, so a span with skewed ends stops square instead of overhanging.
    // Where the outline isn't one straight span (a terminus mapped as one irregular outline, Temple Meads' curve), the
    // shed is spanned along the running track inside it instead: each rib square to the track there, as wide as the
    // outline across that point, so the vault follows the track's curve and covers only where trains are under it.
    const ax = axis(pts), H = st.height ?? 20, rise = Math.min(H * 0.6, st.roofHeight ?? 8), spring = base + H - rise, W = ax.wid;
    const n = 16, ribs: { s: number; m: number; w: number }[] = [];
    for (let s = -ax.len / 2; s <= ax.len / 2 + 0.01; s += 1.5) {
      const e = across(pts, { x: ax.c.x + ax.dx * s, z: ax.c.z + ax.dz * s }, { x: ax.rx, z: ax.rz });
      if (e && e[1] - e[0] > W * 0.9) ribs.push({ s, m: (e[0] + e[1]) / 2, w: e[1] - e[0] });
    }
    /** A rib's frame at s along the shed: the middle of its span, along and across, and its width. */
    type Frame = { x: number; z: number; dx: number; dz: number; rx: number; rz: number; w: number };
    let s0: number, s1: number, frameAt: (s: number) => Frame;
    // (the straight span only where its ribs reach across most of the outline's length: an irregular outline, a
    // terminus's whole roof, can be full width in one or two places only, and its vault was a sliver there)
    const spanned = ribs.length >= 2 && ribs[ribs.length - 1]!.s - ribs[0]!.s >= ax.len * 0.6;
    const run = spanned ? null : trackRun(ctx, pts);
    if (run) {
      s0 = run[0]!.s; s1 = run[run.length - 1]!.s;
      frameAt = s => {
        let i = 1; while (i < run.length - 1 && run[i]!.s < s) i++;
        const a = run[i - 1]!, b = run[i]!, t = Math.max(0, Math.min(1, (s - a.s) / ((b.s - a.s) || 1))), mix = (u: number, v: number) => u + (v - u) * t;
        const dx = mix(a.dx, b.dx), dz = mix(a.dz, b.dz), l = Math.hypot(dx, dz) || 1;
        return { x: mix(a.x, b.x), z: mix(a.z, b.z), dx: dx / l, dz: dz / l, rx: -dz / l, rz: dx / l, w: mix(a.w, b.w) };
      };
    } else {
      if (ribs.length < 2) return;
      s0 = ribs[0]!.s; s1 = ribs[ribs.length - 1]!.s;
      const mAt = (s: number) => { let best = ribs[0]!; for (const r of ribs) if (Math.abs(r.s - s) < Math.abs(best.s - s)) best = r; return best.m; };
      frameAt = s => { const m = mAt(s); return { x: ax.c.x + ax.dx * s + ax.rx * m, z: ax.c.z + ax.dz * s + ax.rz * m, dx: ax.dx, dz: ax.dz, rx: ax.rx, rz: ax.rz, w: W }; };
    }
    const len = s1 - s0, nb = Math.max(1, Math.round(len / 7.5)), bay = len / nb;
    // a wide outline (a terminus's several spans mapped as one roof) is split by rule into spans of about 35 m, side by
    // side, sharing the valleys between them (how many from its widest)
    let wMax = 0; for (let j = 0; j <= nb; j++) wMax = Math.max(wMax, frameAt(s0 + j * bay).w);
    const spans = wMax > SPAN_MAX ? Math.round(wMax / SPAN) : 1;
    for (let sp = 0; sp < spans; sp++) {
      // the arch's point at t (0 one side to 1 the other) at s; `drop` below the roof's surface
      const arc = (t: number, s: number, drop = 0) => {
        const f = frameAt(s), Ws = f.w / spans, off = -f.w / 2 + Ws * (sp + 0.5);
        const R = (Ws * Ws / 4 + rise * rise) / (2 * rise), th = Math.asin(Math.min(1, Ws / 2 / R));
        const a = -th + 2 * th * t, u = (R - drop) * Math.sin(a), y = spring + (R - drop) * Math.cos(a) - (R - rise);
        return { x: f.x + f.rx * (off + u), y, z: f.z + f.rz * (off + u) };
      };
      const dirAt = (s: number) => frameAt(s);
      for (let j = 0; j < nb; j++) {
        const sa = s0 + j * bay, sb = sa + bay;
        for (let i = 0; i < n; i++) {
          const q = [arc(i / n, sa), arc((i + 1) / n, sa), arc((i + 1) / n, sb), arc(i / n, sb)];
          // the outer two panels each side are slated, the rest glazed
          (i < 2 || i >= n - 2 ? k.slate : k.shedGlass).face(q);
        }
      }
      for (let j = 0; j <= nb; j++) {
        const s = s0 + j * bay, f = dirAt(s);
        for (let i = 0; i < n; i++) {
          k.rib.beam(arc(i / n, s), arc((i + 1) / n, s), 0.16, f.dx, f.dz);
          k.rib.beam(arc(i / n, s, 0.9), arc((i + 1) / n, s, 0.9), 0.12, f.dx, f.dz);
          k.rib.beam(arc(i / n, s), arc((i + 1) / n, s, 0.9), 0.07, f.dx, f.dz);
        }
      }
      // purlins along the vault
      for (let i = 1; i < n; i += 2) for (let j = 0; j < nb; j++) { const f = dirAt(s0 + (j + 0.5) * bay); k.rib.beam(arc(i / n, s0 + j * bay, -0.05), arc(i / n, s0 + (j + 1) * bay, -0.05), 0.1, f.rx, f.rz); }
      // the sides: a lattice girder carrying the valley gutter, on columns every 9 m
      for (const t of [0, 1]) {
        const nc = Math.max(1, Math.round(len / 9));
        for (let j = 0; j < nb; j++) {
          const a = arc(t, s0 + j * bay), b = arc(t, s0 + (j + 1) * bay), f = dirAt(s0 + (j + 0.5) * bay);
          k.rib.beam({ x: a.x, y: spring - 0.1, z: a.z }, { x: b.x, y: spring - 0.1, z: b.z }, 0.3, f.rx, f.rz);
          k.rib.beam({ x: a.x, y: spring - 1.4, z: a.z }, { x: b.x, y: spring - 1.4, z: b.z }, 0.25, f.rx, f.rz);
          k.rib.beam({ x: a.x, y: spring - 1.4, z: a.z }, { x: b.x, y: spring - 0.1, z: b.z }, 0.08, f.rx, f.rz);
        }
        for (let j = 0; j <= nc; j++) {
          const s = s0 + j * len / nc, p = arc(t, s), f = dirAt(s);
          k.rib.box(p.x, (base + 0.9 + spring - 1.4) / 2, p.z, f.dx, f.dz, 0.26, spring - 1.4 - base - 0.9, 0.26);
          k.rib.box(p.x, base + 0.915 + 0.5, p.z, f.dx, f.dz, 0.46, 0.9, 0.46);                 // its base
          k.rib.box(p.x, spring - 1.6, p.z, f.dx, f.dz, 0.6, 0.35, 0.6);                       // its capital
          k.rib.beam({ x: p.x, y: spring - 3.2, z: p.z }, arc(t > 0 ? 0.94 : 0.06, s, 0.9), 0.12, f.dx, f.dz);   // a spandrel brace into the rib
        }
      }
      // the end screens: glass in the arch above a deep valance, radial glazing bars
      for (const s of [s0, s1]) {
        const c = arc(0.5, s), cy = spring - 2.5, low = spring - 0.4, f = dirAt(s);
        for (let i = 0; i < n; i++) {
          const a = arc(i / n, s), b = arc((i + 1) / n, s);
          k.shedGlass.face([{ x: a.x, y: Math.max(low, a.y - 0.05), z: a.z }, { x: b.x, y: Math.max(low, b.y - 0.05), z: b.z }, { x: c.x, y: Math.max(low, cy), z: c.z }]);
          if (i % 2 === 0) k.rib.beam({ x: c.x, y: low, z: c.z }, a, 0.1, f.dx, f.dz);
        }
        const l = arc(0, s), r = arc(1, s);
        k.rib.beam({ x: l.x, y: low, z: l.z }, { x: r.x, y: low, z: r.z }, 0.35, f.dx, f.dz);
      }
    }
  } else if (st.kind === 'building' || st.kind === 'signalbox') {
    // the station's own buildings (the world leaves those by the line to the line): walls to OSM's height, a flat roof
    const g0 = Math.min(...pts.map(q => ctx.ground.heightAt(q.x, q.z)));
    const y0 = st.minHeight !== undefined ? g0 + st.minHeight : g0 - 0.5, h = st.height ?? (st.levels ? st.levels * 3.4 : st.kind === 'signalbox' ? 6 : 7);
    const y1 = Math.max(y0 + 2.5, g0 + h);
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]!, b = pts[(i + 1) % pts.length]!, L = Math.hypot(b.x - a.x, b.z - a.z); if (L < 0.05) continue;
      let nx = (b.z - a.z) / L, nz = -(b.x - a.x) / L; if (inPoly({ x: (a.x + b.x) / 2 + nx * 0.2, z: (a.z + b.z) / 2 + nz * 0.2 }, pts)) { nx = -nx; nz = -nz; }
      if (st.material === 'glass') {
        // a glazed front (Piccadilly's 2002 concourse building): a curtain wall, mullions every 1.5 m, transoms
        // every 3.4 m, a solid band where each floor meets it
        k.facade.faceN([{ x: a.x, y: y0, z: a.z }, { x: b.x, y: y0, z: b.z }, { x: b.x, y: y1, z: b.z }, { x: a.x, y: y1, z: a.z }], [nx, 0, nz]);
        const ux = (b.x - a.x) / L, uz = (b.z - a.z) / L;
        for (let d = 0; d <= L + 0.01; d += L / Math.max(1, Math.round(L / 1.5))) k.mullion.box(a.x + ux * d + nx * 0.05, (y0 + y1) / 2, a.z + uz * d + nz * 0.05, ux, uz, 0.09, y1 - y0, 0.14);
        for (let y = y0 + 3.4; y < y1 - 0.5; y += 3.4) k.mullion.box((a.x + b.x) / 2 + nx * 0.05, y, (a.z + b.z) / 2 + nz * 0.05, ux, uz, L, 0.4, 0.16);
        k.mullion.box((a.x + b.x) / 2 + nx * 0.05, y1 - 0.4, (a.z + b.z) / 2 + nz * 0.05, ux, uz, L + 0.2, 0.8, 0.3);
        continue;
      }
      k.building.faceN([{ x: a.x, y: y0, z: a.z }, { x: b.x, y: y0, z: b.z }, { x: b.x, y: y1, z: b.z }, { x: a.x, y: y1, z: a.z }], [nx, 0, nz], [[0, 0], [L / 1.2, 0], [L / 1.2, (y1 - y0) / 0.6], [0, (y1 - y0) / 0.6]]);
    }
    if ((st.roof === 'hipped' || st.roof === 'gabled') && pts.length <= 6) {
      // OSM's roof shape on its bounding rectangle: slates rising to a ridge along the long side, hipped or gabled ends
      const ax = axis(pts), hl = ax.len / 2, hw = ax.wid / 2, rise = Math.min(3, ax.wid * 0.4), inset = st.roof === 'hipped' ? Math.min(hw, hl * 0.5) : 0;
      const P = (u: number, v: number, y: number) => ({ x: ax.c.x + ax.dx * u + ax.rx * v, y, z: ax.c.z + ax.dz * u + ax.rz * v });
      const a = P(-hl, -hw, y1), b = P(hl, -hw, y1), c = P(hl, hw, y1), d = P(-hl, hw, y1), r0 = P(-hl + inset, 0, y1 + rise), r1 = P(hl - inset, 0, y1 + rise);
      k.slate.face([a, b, r1, r0]); k.slate.face([c, d, r0, r1]);
      if (inset > 0) { k.slate.face([b, c, r1]); k.slate.face([d, a, r0]); }
      else { k.building.face([b, c, r1]); k.building.face([d, a, r0]); }
      slab(k.roof, pts, y1 - 0.05, y1);
    } else slab(k.roof, pts, y1, y1 + 0.3);
    // the station's own building (named for the station, or the station): its front is the longest wall facing away
    // from the tracks, glazed along the ground floor with the entrance doors, the station's name on a fascia over them
    if (st.kind === 'building' && !onPlatform && (!st.name || st.name === station || st.name === `${station} station` || /\brailway station\b/i.test(st.name))) {
      let best: { a: XZ; b: XZ; L: number; nx: number; nz: number } | null = null;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i]!, b = pts[(i + 1) % pts.length]!, L = Math.hypot(b.x - a.x, b.z - a.z); if (L < 6) continue;
        let nx = (b.z - a.z) / L, nz = -(b.x - a.x) / L; if (inPoly({ x: (a.x + b.x) / 2 + nx * 0.2, z: (a.z + b.z) / 2 + nz * 0.2 }, pts)) { nx = -nx; nz = -nz; }
        const m = { x: (a.x + b.x) / 2 + nx * 8, z: (a.z + b.z) / 2 + nz * 8 };
        if (ctx.index.clearance(m.x, m.z, 12) < 12) continue;
        if (!best || L > best.L) best = { a, b, L, nx, nz };
      }
      if (best && y1 - g0 > 4) {
        const { a, b, L, nx, nz } = best, ux = (b.x - a.x) / L, uz = (b.z - a.z) / L, mx = (a.x + b.x) / 2 + nx * 0.07, mz = (a.z + b.z) / 2 + nz * 0.07;
        const gl = Math.min(L * 0.7, 16), gy = Math.max(g0, y0) + 0.1;
        k.facade.faceN([{ x: mx - ux * gl / 2, y: gy, z: mz - uz * gl / 2 }, { x: mx + ux * gl / 2, y: gy, z: mz + uz * gl / 2 }, { x: mx + ux * gl / 2, y: gy + 2.7, z: mz + uz * gl / 2 }, { x: mx - ux * gl / 2, y: gy + 2.7, z: mz - uz * gl / 2 }], [nx, 0, nz]);
        for (let d = -gl / 2; d <= gl / 2 + 0.01; d += gl / Math.max(1, Math.round(gl / 1.8))) k.mullion.box(mx + ux * d, gy + 1.35, mz + uz * d, ux, uz, 0.1, 2.7, 0.12);
        k.mullion.box(mx, gy + 2.75, mz, ux, uz, gl + 0.2, 0.12, 0.14);
        const fl = Math.min(L * 0.6, 12), fy = gy + 3.2;
        const c = (u: number, v: number) => ({ x: mx + nx * 0.1 + ux * u, y: fy + v, z: mz + nz * 0.1 + uz * u });
        // read left to right as seen from outside: outside looks along -n, its right is (n x up) = (-nz, nx)... in plan
        const right = (ux * -nz + uz * nx) > 0 ? -1 : 1;
        k.fascia.faceN([c(-fl / 2 * right, 0), c(fl / 2 * right, 0), c(fl / 2 * right, 1.0), c(-fl / 2 * right, 1.0)], [nx, 0, nz], [[0, 0], [1, 0], [1, 1], [0, 1]]);
        k.dark.box(mx, fy + 0.5, mz, ux, uz, fl + 0.1, 1.1, 0.12);
      }
    }
  } else if (st.kind === 'footbridge') {
    // over the line: a deck 6.6 m over the rail (OSM's layer 2 at Piccadilly is the concourse level), glazed if indoor
    const w = st.width ?? 3, deck = base + 6.6;
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i]!, b = pts[i + 1]!, L = Math.hypot(b.x - a.x, b.z - a.z); if (L < 0.5) continue;
      const dx = (b.x - a.x) / L, dz = (b.z - a.z) / L, mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
      k.steel.box(mx, deck - 0.4, mz, dx, dz, L + 0.2, 0.8, w + 0.4);
      for (const sd of [-1, 1]) { k.glass.box(mx - dz * sd * w / 2, deck + 1.1, mz + dx * sd * w / 2, dx, dz, L, 2.2, 0.04); k.steel.box(mx - dz * sd * w / 2, deck + 2.3, mz + dx * sd * w / 2, dx, dz, L, 0.2, 0.25); }
      k.frame.box(mx, deck + 2.45, mz, dx, dz, L + 0.2, 0.15, w + 0.6);
    }
  }
}

// ---- helpers ----
/** A flat slab over an outline, top and bottom and its edge. */
function slab(b: Builder, pts: XZ[], y0: number, y1: number, under: Builder = b): void {
  const tris = THREE.ShapeUtils.triangulateShape(pts.map(q => new THREE.Vector2(q.x, -q.z)), []);
  // uv along the slab's length (the soffit's decking runs across it), 2.4 m per repeat
  const ax = axis(pts), uv = (q: XZ) => [((q.x - ax.c.x) * ax.dx + (q.z - ax.c.z) * ax.dz) / 2.4, ((q.x - ax.c.x) * ax.rx + (q.z - ax.c.z) * ax.rz) / 2.4] as const;
  for (const [y, t] of [[y0, under], [y1, b]] as const) { const i0 = t.count; pts.forEach(q => { const [u, v] = uv(q); t.v(q.x, y, q.z, 0, y === y1 ? 1 : -1, 0, u, v); }); for (const tr of tris) t.tri(i0 + tr[0]!, i0 + tr[1]!, i0 + tr[2]!); }
  if (under === b) rim(b, pts, y0, y1);
}
/** Boarding round an outline hanging from y down h, the board pattern every 0.15 m (double-sided, alpha-cut). */
function valance(b: Builder, pts: XZ[], y: number, h: number): void {
  let run = 0;
  for (let i = 0; i < pts.length; i++) { const a = pts[i]!, c = pts[(i + 1) % pts.length]!, L = Math.hypot(c.x - a.x, c.z - a.z); if (L < 0.05) continue;
    const nx = (c.z - a.z) / L, nz = -(c.x - a.x) / L;
    b.faceN([{ x: a.x, y: y - h, z: a.z }, { x: c.x, y: y - h, z: c.z }, { x: c.x, y, z: c.z }, { x: a.x, y, z: a.z }], [nx, 0, nz], [[run / 0.15, 0], [(run + L) / 0.15, 0], [(run + L) / 0.15, 1], [run / 0.15, 1]]);
    run += L; }
}
/** A vertical band round an outline from y0 to y1 (double-sided materials take care of its facing). */
function rim(b: Builder, pts: XZ[], y0: number, y1: number): void {
  for (let i = 0; i < pts.length; i++) { const a = pts[i]!, c = pts[(i + 1) % pts.length]!; const L = Math.hypot(c.x - a.x, c.z - a.z); if (L < 0.01) continue;
    b.face([{ x: a.x, y: y0, z: a.z }, { x: c.x, y: y0, z: c.z }, { x: c.x, y: y1, z: c.z }, { x: a.x, y: y1, z: a.z }]);
    b.face([{ x: c.x, y: y0, z: c.z }, { x: a.x, y: y0, z: a.z }, { x: a.x, y: y1, z: a.z }, { x: c.x, y: y1, z: c.z }]); }
}
/** The outline's long axis (from its second moments): middle, unit along (dx, dz) and across (rx, rz), length, width. */
function axis(pts: XZ[]): { c: XZ; dx: number; dz: number; rx: number; rz: number; len: number; wid: number } {
  const c = centroid(pts); let sxx = 0, sxz = 0, szz = 0;
  for (const p of pts) { const x = p.x - c.x, z = p.z - c.z; sxx += x * x; sxz += x * z; szz += z * z; }
  const th = 0.5 * Math.atan2(2 * sxz, sxx - szz), dx = Math.cos(th), dz = Math.sin(th), rx = -dz, rz = dx;
  let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
  for (const p of pts) { const a = (p.x - c.x) * dx + (p.z - c.z) * dz, b = (p.x - c.x) * rx + (p.z - c.z) * rz; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); }
  return { c: { x: c.x + dx * (a0 + a1) / 2 + rx * (b0 + b1) / 2, z: c.z + dz * (a0 + a1) / 2 + rz * (b0 + b1) / 2 }, dx, dz, rx, rz, len: a1 - a0, wid: b1 - b0 };
}
/** The longest stretch of one running track inside a shed's outline (more than 3 m inside, at least 40 m long), sampled
 *  every 1.5 m: where along it, the middle of the outline across the track there, the track's direction and the
 *  outline's width across it. Null where no track runs far enough inside. */
function trackRun(ctx: LineCtx, poly: XZ[]): RunPt[] | null {
  let best: RunPt[] | null = null;
  for (const t of ctx.tracks) {
    if (t.kind !== 'run' && t.kind !== 'line') continue;
    const runs: RunPt[][] = [[]];
    for (let s = 0; s <= t.path.length; s += 1.5) {
      const p = t.path.at(s), e = across(poly, p, { x: -p.dz, z: p.dx }), cur = runs[runs.length - 1]!;
      if (!e || e[0] > -3 || e[1] < 3 || !inPoly(p, poly)) { if (cur.length) runs.push([]); continue; }
      const m = (e[0] + e[1]) / 2, last = cur[cur.length - 1];
      cur.push({ s: last ? last.s + 1.5 : 0, x: p.x - p.dz * m, z: p.z + p.dx * m, dx: p.dx, dz: p.dz, w: e[1] - e[0] });
    }
    for (const r of runs) if (r.length > 1 && r[r.length - 1]!.s >= 40 && (!best || r.length > best.length)) best = r;
  }
  return best;
}
type RunPt = { s: number; x: number; z: number; dx: number; dz: number; w: number };
/** A point's offset from a path, m, to its right (+) or left (-), at the path's nearest point. */
function signedOffset(P: Path2, x: number, z: number): number {
  let best = Infinity, off = 0;
  for (let i = 0; i + 1 < P.xs.length; i++) {
    const ax = P.xs[i]!, az = P.zs[i]!, ex = P.xs[i + 1]! - ax, ez = P.zs[i + 1]! - az, L2 = ex * ex + ez * ez || 1;
    const u = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / L2)), px = ax + ex * u, pz = az + ez * u, d = Math.hypot(x - px, z - pz);
    if (d < best) { best = d; const L = Math.sqrt(L2); off = ((x - px) * -ez + (z - pz) * ex) / L; }
  }
  return off;
}
/** How far (x, z) is from a path (coarse: its vertices' segments). */
function nearestPt(P: { xs: number[]; zs: number[] }, x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i + 1 < P.xs.length; i++) {
    const ax = P.xs[i]!, az = P.zs[i]!, ex = P.xs[i + 1]! - ax, ez = P.zs[i + 1]! - az;
    if (Math.min(ax, ax + ex) > x + 50 || Math.max(ax, ax + ex) < x - 50 || Math.min(az, az + ez) > z + 50 || Math.max(az, az + ez) < z - 50) continue;
    const L2 = ex * ex + ez * ez || 1, u = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / L2)); best = Math.min(best, Math.hypot(x - ax - ex * u, z - az - ez * u));
  }
  return best;
}
/** Where a line through o along d crosses a polygon: the first and last offsets along d. */
function across(poly: XZ[], o: XZ, d: XZ): [number, number] | null {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!, b = poly[(i + 1) % poly.length]!, ex = b.x - a.x, ez = b.z - a.z, den = d.x * ez - d.z * ex; if (Math.abs(den) < 1e-9) continue;
    const t = ((a.x - o.x) * ez - (a.z - o.z) * ex) / den, u = ((a.x - o.x) * d.z - (a.z - o.z) * d.x) / den;
    if (u >= 0 && u <= 1) { lo = Math.min(lo, t); hi = Math.max(hi, t); }
  }
  return lo < hi ? [lo, hi] : null;
}
const centroid = (pts: XZ[]): XZ => ({ x: pts.reduce((a, p) => a + p.x, 0) / pts.length, z: pts.reduce((a, p) => a + p.z, 0) / pts.length });
function inPoly(p: XZ, poly: XZ[]): boolean { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i]!, b = poly[j]!; if ((a.z > p.z) !== (b.z > p.z) && p.x < (b.x - a.x) * (p.z - a.z) / (b.z - a.z) + a.x) c = !c; } return c; }
// ---- a drain grating's bars ----
let grating: THREE.CanvasTexture | null = null;
function gratingTex(): THREE.CanvasTexture {
  if (grating) return grating;
  const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d')!;
  g.fillStyle = '#d0d0d0'; g.fillRect(0, 0, 32, 32); g.fillStyle = '#202020'; for (let i = 3; i < 30; i += 4) g.fillRect(i, 3, 2, 26);
  grating = new THREE.CanvasTexture(c); grating.colorSpace = THREE.SRGBColorSpace; return grating;
}

// ---- the station building's fascia ----
const fascias = new Map<string, THREE.CanvasTexture>();
/** The station's name over its entrance: white on the manager's colour (Avanti's dark grey with a teal rule, from
 *  memory, no logo), the double arrow at the left. */
function fasciaTex(name: string, who: SignStyle & { id: string }): THREE.CanvasTexture {
  const key = `${who.id}:${name}`, hit = fascias.get(key); if (hit) return hit;
  const W = 1024, H = 86, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d')!;
  g.fillStyle = '#' + mapColor(who.fascia, '#1d2b4a').getHexString(); g.fillRect(0, 0, W, H);
  if (who.accent) { g.fillStyle = '#' + mapColor(who.accent, '#3fb3a5').getHexString(); g.fillRect(0, H - 8, W, 8); }
  g.fillStyle = '#ffffff'; g.textBaseline = 'middle'; g.textAlign = 'center';
  let size = 54; const font = (z: number) => `600 ${z}px "Helvetica Neue", Helvetica, Arial, "Liberation Sans", sans-serif`;
  const text = `${name}${who.suffix}`; g.font = font(size); while (g.measureText(text).width > W - 160 && size > 24) { size -= 2; g.font = font(size); }
  g.fillText(text, W / 2 + (who.arrow ? 30 : 0), H / 2);
  if (!who.arrow) { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; fascias.set(key, t); return t; }
  // the double arrow
  const s = 58, ax = W / 2 - g.measureText(text).width / 2 - 50, ay = (H - s) / 2 - 2; g.save(); g.translate(ax, ay);
  g.fillRect(s * 0.05, s * 0.3, s * 0.9, s * 0.12); g.fillRect(s * 0.05, s * 0.58, s * 0.9, s * 0.12);
  g.beginPath(); g.moveTo(s * 0.62, s * 0.06); g.lineTo(s * 0.98, s * 0.36); g.lineTo(s * 0.78, s * 0.36); g.lineTo(s * 0.44, s * 0.06); g.fill();
  g.beginPath(); g.moveTo(s * 0.38, s * 0.94); g.lineTo(s * 0.02, s * 0.64); g.lineTo(s * 0.22, s * 0.64); g.lineTo(s * 0.56, s * 0.94); g.fill();
  g.beginPath(); g.moveTo(s * 0.62, s * 0.3); g.lineTo(s * 0.38, s * 0.7); g.lineTo(s * 0.5, s * 0.7); g.lineTo(s * 0.74, s * 0.3); g.fill();
  g.restore();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; fascias.set(key, t); return t;
}

// ---- the running-in board's face ----
const boards = new Map<string, THREE.CanvasTexture>();
/** The station's name in white bold sans (Rail Alphabet's style) on the manager's colour, the double arrow at the left. */
function boardTex(name: string, who: SignStyle & { id: string }): THREE.CanvasTexture {
  const key = `${who.id}:${name}`, hit = boards.get(key); if (hit) return hit;
  const W = 1024, H = 176, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d')!;
  const bg = mapColor(who.board, '#262a6e');
  g.fillStyle = `#${bg.getHexString()}`; g.fillRect(0, 0, W, H);
  if (who.frame || who.arrow) { g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 4; g.strokeRect(10, 10, W - 20, H - 20); }
  if (who.accent) { g.fillStyle = '#' + mapColor(who.accent, '#3fb3a5').getHexString(); g.fillRect(0, H - 12, W, 12); }
  // the double arrow, white, in a square at the left (Britain's)
  const ax = 34, ay = 34, s = 108; g.save(); g.translate(ax, ay); g.fillStyle = '#ffffff'; if (!who.arrow) g.globalAlpha = 0;
  const bar = s * 0.12;
  g.fillRect(s * 0.05, s * 0.3, s * 0.9, bar); g.fillRect(s * 0.05, s * 0.58, s * 0.9, bar);
  g.beginPath(); g.moveTo(s * 0.62, s * 0.06); g.lineTo(s * 0.98, s * 0.36); g.lineTo(s * 0.78, s * 0.36); g.lineTo(s * 0.44, s * 0.06); g.fill();
  g.beginPath(); g.moveTo(s * 0.38, s * 0.94); g.lineTo(s * 0.02, s * 0.64); g.lineTo(s * 0.22, s * 0.64); g.lineTo(s * 0.56, s * 0.94); g.fill();
  g.beginPath(); g.moveTo(s * 0.62, s * 0.3); g.lineTo(s * 0.38, s * 0.7); g.lineTo(s * 0.5, s * 0.7); g.lineTo(s * 0.74, s * 0.3); g.fill();
  g.restore();
  // the name, as large as fits
  g.fillStyle = '#ffffff'; g.textBaseline = 'middle';
  let size = 104; const font = (z: number) => `700 ${z}px "Helvetica Neue", Helvetica, Arial, "Liberation Sans", sans-serif`;
  g.font = font(size); while (g.measureText(name).width > W - (who.arrow ? 210 : 80) && size > 40) { size -= 4; g.font = font(size); }
  if (!who.arrow) { g.textAlign = 'center'; g.fillText(name, W / 2, H / 2 + 4); } else g.fillText(name, 172, H / 2 + 4);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; boards.set(key, t); return t;
}
/** Whether an outline stands over the station's tracks: 40 m or more of the drawn tracks (out of tunnels) inside it, sampled
 *  every 5 m. A building beside the line has none, or a corner of a siding. */
function overTracks(ctx: LineCtx, o: XZ[]): boolean {
  if (o.length < 3) return false;
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const v of o) { x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); z0 = Math.min(z0, v.z); z1 = Math.max(z1, v.z); }
  let n = 0;
  for (const t of ctx.tracks) {
    if (t.tunnel) continue;
    const p = t.path;
    for (let s = 0; s <= p.length; s += 5) { const q = p.at(s); if (q.x < x0 || q.x > x1 || q.z < z0 || q.z > z1) continue; if (inPoly(q, o) && ++n >= 8) return true; }
  }
  return false;
}
