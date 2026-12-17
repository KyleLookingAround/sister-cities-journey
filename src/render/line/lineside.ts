// What stands beside the track: the signals from OpenStreetMap (leg.signals: on posts to the side OSM gives, or on
// gantries over the line, facing the way OSM says), and the furniture every British main line has that no map
// records, drawn as stand-ins along the default run and placed by a fixed hash so they're the same every time: concrete
// cable troughs along both cesses, lineside equipment cabinets every few hundred metres, scrub and saplings on the
// slopes beyond the formation, and a palisade along the top of each cutting. None of it is ever nearer the tracks than
// the cess, so nothing hides the line. Merged and instanced; nothing here changes the journey.
import * as THREE from 'three';
import type { FeatureDef, RailLegDef, SignalDef } from '../../sim/types.ts';
import { mapColor } from '../palette.ts';
import { Builder, concreteTex, matte, palesTex, type LineCtx } from './linekit.ts';
import { farLimit } from '../view/cull.ts';
import { weathered } from '../materials.ts';
import { foliageAt } from '../../sim/foliage.ts';

type XZ = { x: number; z: number };
/** A repeatable value in [0, 1) for an integer: the stand-ins' places never change between loads. */
/** m beyond which a chunk's scrub and saplings, and its cable troughs, aren't drawn (small, low, and in the haze). */
const SCRUB_FAR = 600, TROUGH_FAR = 450;
const hash = (i: number) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

/** Each mapped signal's leg on a journey: the first that draws it (a leg's sections rebuilt draw theirs again). */
const SIGNALS_DRAWN = new WeakMap<object, Map<string, string>>();
const signalOwners = (legs: object) => { let o = SIGNALS_DRAWN.get(legs); if (!o) { o = new Map(); SIGNALS_DRAWN.set(legs, o); } return o; };
/** A leg's claim to its signals at its turn in the journey's order, before any of it is built (src/render/line/line.ts). */
/** Each mapped signal's leg on a journey (for the checks). */
export const signalOwnersOf = (legs: object): Record<string, string> => Object.fromEntries(signalOwners(legs));
export function claimSignals(legs: object, leg: RailLegDef): void { const o = signalOwners(legs); for (const x of leg.signals ?? []) if (x.osm && !o.has(x.osm)) o.set(x.osm, leg.id); }
export function buildLineside(ctx: LineCtx): THREE.Group {
  const g = new THREE.Group(); g.name = 'lineside';
  const plats = Object.values(ctx.route.places).flatMap(p => (p.platforms ?? []).map(q => (q.outline ?? []).map(([lat, lon]) => ctx.xz(lat, lon)))).filter(o => o.length > 2);
  const onPlatform = (x: number, z: number, pad = 0) => plats.some(o => inPoly({ x, z }, o) || (pad > 0 && near(o, x, z) < pad));
  const lifted = ctx.leg.features.filter(f => f.kind === 'viaduct' || f.kind === 'bridge').map(f => [f.from - 10, f.to + 10] as const);
  const offDeck = (s: number) => !lifted.some(([a, b]) => s > a && s < b);
  const cuttings = ctx.leg.features.filter(f => f.kind === 'cutting');
  const inCutting = (s: number) => cuttings.some(f => s > f.from && s < f.to);
  const troughs = new Map<THREE.Group, Builder>(), cab = new Builder(), steel = new Builder(), head = new Builder(), lit = new Builder(), pales = new Builder();
  const L = ctx.main.length;

  // cable troughs along both cesses, 2.2 m beyond the outermost track, in 10 m runs
  // a city line keeps its own furniture: none of the main line's in a tram's street or a metro's
  const quiet = (s: number) => !!ctx.leg.mode && (ctx.leg.mode !== 'tram' || !!ctx.street?.(ctx.mainPath.at(s).x, ctx.mainPath.at(s).z));
  const mine = (s: number) => !ctx.shared?.(s) && !quiet(s);
  for (let s = 5; s < L - 5; s += 10) {
    if (!mine(s)) continue;
    const p = ctx.mainPath.at(s), [l, r] = ctx.formation(s), y = ctx.railY(p.x, p.z) - 0.4;
    for (const o of [l - 2.2, r + 2.2]) {
      const x = p.x - p.dz * o, z = p.z + p.dx * o; if (onPlatform(x, z, 0.5) || ctx.ground.bare?.(x, z)) continue;   // (not along a beach)
      const k = ctx.block(x, z); let concrete = troughs.get(k); if (!concrete) { concrete = new Builder(); troughs.set(k, concrete); }
      concrete.box(x, y, z, p.dx, p.dz, 9.9, 0.26, 0.42);
      concrete.box(x, y + 0.14, z, p.dx, p.dz, 9.9, 0.03, 0.46);   // its lid, a shade proud
    }
  }
  // equipment cabinets every 350 to 450 m, alternating sides, just beyond the trough
  for (let s = 180, i = 0; s < L - 50; s += 350 + hash(i) * 100, i++) {
    if (!offDeck(s) || !mine(s)) continue;
    const p = ctx.mainPath.at(s), [l, r] = ctx.formation(s), o = i % 2 ? r + 3.2 : l - 3.2, x = p.x - p.dz * o, z = p.z + p.dx * o;
    if (onPlatform(x, z, 2)) continue;
    const y = ctx.railY(p.x, p.z) - 0.45;
    cab.box(x, y + 0.7, z, p.dx, p.dz, 0.9, 1.4, 0.55);
    steel.box(x, y + 1.43, z, p.dx, p.dz, 1.0, 0.06, 0.65);
  }

  // scrub and saplings on the slopes, 4.5 to 10 m beyond the outermost track (never in the cess), off the viaducts
  const bushes: THREE.Matrix4[] = [], tint: THREE.Color[] = [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  const greens = ['scrub', 'scrub-2', 'scrub-3'].map((t, i) => mapColor(t, ['#55663a', '#6b7a3e', '#7a6a3a'][i]!));
  // the season (src/sim/foliage.ts): a share of the scrub and saplings bare, in winter's browns, the rest green or turned
  const browns = [mapColor('leaf-bare', '#7d7168'), mapColor('leaf-bronze', '#88714f'), mapColor('leaf-rust', '#7d5a40')];
  const winterGreen = mapColor('leaf-ever', '#2f4532').clone().lerp(browns[0]!, 0.25), trunkCol = mapColor('sapling-trunk', '#5a4636');
  const foliage = (z: number, y: number) => foliageAt(ctx.route.date, ctx.route.origin.lat - z / 111320, y);
  for (let s = 3, i = 0; s < L - 3; s += 4.5, i++) {
    if (!offDeck(s) || !mine(s)) continue;
    const p = ctx.mainPath.at(s), [l, r] = ctx.formation(s), rail = ctx.railY(p.x, p.z);
    for (const side of [-1, 1]) {
      const h1 = hash(i * 2 + (side > 0 ? 1 : 0)); if (h1 > (inCutting(s) ? 0.8 : 0.5)) continue;
      // in a cutting, behind its wall; else out on the slope
      const base = inCutting(s) ? 4.4 : 4.5, o = side < 0 ? l - base - hash(i + 9001) * 5.5 : r + base + hash(i + 7001) * 5.5;
      const x = p.x - p.dz * o + p.dx * (hash(i + 5003) - 0.5) * 3, z = p.z + p.dx * o + p.dz * (hash(i + 5003) - 0.5) * 3;
      if (onPlatform(x, z, 3) || ctx.ground.bare?.(x, z)) continue;   // nothing on sand, shingle or water
      const gy = ctx.ground.heightAt(x, z); if (gy < rail - 6) continue;   // a deep drop: leave it to the world's trees
      const kind = hash(i + 3301), size = 0.6 + hash(i + 1201) * 0.75;
      q.setFromEuler(e.set(0, hash(i + 77) * 6.28, 0));
      const f = foliage(z, gy), leafy = hash(i + 6113) < f.leaf, turned = hash(i + 6211) < f.turn;
      if (kind < 0.18) {
        const tall = 2.2 + hash(i + 2203) * 2.5;
        // a sapling: its trunk a thin spindle of the same shape, in the trunks' brown, and in leaf its crown (one instanced
        // mesh a chunk for all of it)
        bushes.push(new THREE.Matrix4().compose(v.set(x, gy + tall / 2, z), q, sc.set(0.09, tall / 2, 0.09))); tint.push(trunkCol);
        if (leafy) { bushes.push(new THREE.Matrix4().compose(v.set(x, gy + tall + size * 0.6, z), q, sc.set(size * 1.4, size * 1.8, size * 1.4))); tint.push(turned ? browns[1 + (i % 2)]! : greens[1]!); }
      } else {
        bushes.push(m4.compose(v.set(x, gy + size * 0.35, z), q, sc.set(size * 1.3, size * 0.8, size * (leafy ? 1.1 : 0.8))).clone());
        // out of leaf, bare in winter's browns, but for the odd holly, bramble or gorse that keeps a dark, dull green (not
        // a summer one: a bright bush stands out against snow or straw); in leaf green, or turned
        tint.push(!leafy ? (hash(i + 6301) > 0.12 ? browns[Math.floor(hash(i + 4409) * browns.length)]! : winterGreen) : turned ? browns[1 + (i % 2)]! : greens[Math.floor(hash(i + 4409) * greens.length)]!);
      }
    }
  }
  const leaf = new THREE.IcosahedronGeometry(1, 1);
  // per 500 m chunk, each hidden beyond SCRUB_FAR (src/render/view/cull.ts)
  const inst = (geo: THREE.BufferGeometry, mat: THREE.Material, ms: THREE.Matrix4[], name: string, colours?: THREE.Color[]) => {
    const by = new Map<THREE.Group, number[]>();
    ms.forEach((mm, i) => { const k = ctx.chunk(mm.elements[12]!, mm.elements[14]!); let a = by.get(k); if (!a) { a = []; by.set(k, a); } a.push(i); });
    for (const [k, list] of by) {
      const im = new THREE.InstancedMesh(geo, mat, list.length); im.name = name;
      list.forEach((i, j) => { im.setMatrixAt(j, ms[i]!); if (colours) im.setColorAt(j, colours[i]!); }); im.computeBoundingSphere(); k.add(farLimit(im, SCRUB_FAR));
    }
  };
  inst(leaf, weathered(new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true })), bushes, 'scrub', tint);

  // a palisade along the top of each cutting: where the ground has climbed most of the way to the cutting's top
  for (const f of cuttings) cuttingFence(ctx, f, pales, steel);

  // the signals
  // each OSM signal once, whichever legs list it
  claimSignals(ctx.route.legs, ctx.leg);
  const owner = signalOwners(ctx.route.legs), sigs = (ctx.leg.signals ?? []).filter(x => !x.osm || owner.get(x.osm) === ctx.leg.id);
  g.userData.signals = sigs.flatMap(x => x.osm ? [x.osm] : []);
  signals(ctx, sigs, steel, head, lit);

  const add = (b: Builder, m: THREE.Material, name: string) => { const mesh = b.mesh(m, name); if (mesh) g.add(mesh); };
  const troughMat = matte('trough', '#a7a49c', concreteTex());
  for (const [k, b] of troughs) { const mesh = b.mesh(troughMat, 'troughs'); if (mesh) k.add(farLimit(mesh, TROUGH_FAR)); }
  add(cab, matte('cabinet', '#7d8a84'), 'cabinets');
  add(steel, matte('ole', '#9aa1a6'), 'lineside-steel');
  add(head, matte('signal-head', '#1c1d1f'), 'signal-heads');
  add(lit, new THREE.MeshBasicMaterial({ color: mapColor('signal-green', '#4dff7a') }), 'signal-aspects');
  add(pales, matte('fence', '#2f3d36', palesTex(), { alphaTest: 0.5, side: THREE.DoubleSide }), 'cutting-palisade');
  return g;
}

function cuttingFence(ctx: LineCtx, f: FeatureDef, pales: Builder, steel: Builder): void {
  for (const side of [-1, 1]) {
    let prev: { x: number; y: number; z: number } | null = null;
    for (let s = f.from; s <= f.to; s += 3) {
      const p = ctx.mainPath.at(s), [l, r] = ctx.formation(s), rail = ctx.railY(p.x, p.z), o0 = side < 0 ? l : r;
      // the ground's rise across the cutting, out to 30 m
      let top = 0; for (let o = 4; o <= 30; o += 1) top = Math.max(top, ctx.ground.heightAt(p.x - p.dz * (o0 + side * o), p.z + p.dx * (o0 + side * o)) - rail);
      if (top < 2) { prev = null; continue; }
      let o = 4; for (; o <= 30; o += 0.5) if (ctx.ground.heightAt(p.x - p.dz * (o0 + side * o), p.z + p.dx * (o0 + side * o)) - rail >= top * 0.88) break;
      const x = p.x - p.dz * (o0 + side * o), z = p.z + p.dx * (o0 + side * o), y = ctx.ground.heightAt(x, z);
      const pt = { x, y, z };
      if (prev && Math.hypot(pt.x - prev.x, pt.z - prev.z) < 6) {
        const L = Math.hypot(pt.x - prev.x, pt.z - prev.z), w = L / 0.15, dx = (pt.x - prev.x) / L, dz = (pt.z - prev.z) / L;
        pales.faceN([{ x: prev.x, y: prev.y - 0.1, z: prev.z }, { x: pt.x, y: pt.y - 0.1, z: pt.z }, { x: pt.x, y: pt.y + 1.8, z: pt.z }, { x: prev.x, y: prev.y + 1.8, z: prev.z }], [-dz, 0, dx], [[0, 0], [w, 0], [w, 1], [0, 1]]);
        steel.box(pt.x, pt.y + 0.9, pt.z, dx, dz, 0.08, 1.9, 0.08);
      }
      prev = pt;
    }
  }
}

/** Colour-light signals: a black head with its lamps, the lowest lit green for one facing the train (cosmetic: the
 *  aspects aren't the sim's yet), on a post 1.9 m to the side OSM gives or hung from a gantry over the line. */
function signals(ctx: LineCtx, list: SignalDef[], steel: Builder, head: Builder, lit: Builder): void {
  // a gantry where signals hang over the line: square to the track nearest them, spanning the formation that track is
  // in (out through gaps under 7 m), one for the signals within 12 m of each other
  const gantries: { x: number; z: number }[] = [];
  for (const sg of list) {
    const P = ctx.xz(sg.at.lat, sg.at.lon), near = ctx.index.nearest(P.x, P.z, 6);
    const m = ctx.main.at(sg.s), t = near ?? m, dir0 = sg.faces === 'with' ? 1 : -1;
    // the way the trains it faces run: along its own track, the leg's way round if it faces with the leg
    const along = (t.dx * m.dx + t.dz * m.dz) >= 0 ? dir0 : -dir0;
    const tx = t.dx * along, tz = t.dz * along;
    const y0 = ctx.railY(P.x, P.z);
    let x = P.x, z = P.z, y: number;
    if (sg.position === 'bridge') {
      y = y0 + 5.6;
      if (!gantries.some(g => Math.hypot(g.x - P.x, g.z - P.z) < 12)) gantries.push(P);
    } else {
      const side = sg.position === 'right' ? 1 : -1;      // right of travel is (-tz, tx)
      x += -tz * side * 1.9; z += tx * side * 1.9; y = y0 + 3.2;
      steel.box(x, y0 + 1.7, z, tx, tz, 0.14, 3.6, 0.14);
    }
    // the head faces the oncoming train: its lamps on the face towards -t
    head.box(x, y, z, tx, tz, 0.14, 1.3, 0.5);
    const n = Math.max(2, Math.min(4, sg.aspects));
    for (let a = 0; a < n; a++) {
      const ly = y - 0.45 + a * 0.3, fx = x - tx * 0.08, fz = z - tz * 0.08;
      (a === 0 && sg.faces === 'with' ? lit : head).box(fx, ly, fz, tx, tz, 0.02, 0.16, 0.16);
      head.box(fx - tx * 0.06, ly + 0.1, fz - tz * 0.06, tx, tz, 0.12, 0.03, 0.2);   // its hood
    }
  }
  for (const P of gantries) {
    const near = ctx.index.nearest(P.x, P.z, 6); if (!near) continue;
    const sp = ctx.index.spread(P.x, P.z, near.dx, near.dz); if (!sp) continue;
    const rx = -near.dz, rz = near.dx, y0 = ctx.railY(P.x, P.z), top = y0 + 6.5;
    let a = sp[0] - 2.8, b = sp[1] + 2.8;
    // posts clear of any track
    for (let k = 0; k < 8 && ctx.index.clearance(P.x + rx * a, P.z + rz * a, 2.2) < 2.2; k++) a -= 0.5;
    for (let k = 0; k < 8 && ctx.index.clearance(P.x + rx * b, P.z + rz * b, 2.2) < 2.2; k++) b += 0.5;
    for (const o of [a, b]) steel.box(P.x + rx * o, (y0 - 0.4 + top) / 2, P.z + rz * o, near.dx, near.dz, 0.3, top - y0 + 0.4, 0.3);
    const c = (a + b) / 2;
    steel.box(P.x + rx * c, top, P.z + rz * c, rx, rz, b - a + 0.4, 0.5, 0.6);
    steel.box(P.x + rx * c, top + 0.3, P.z + rz * c, rx, rz, b - a + 0.4, 0.06, 1.0);   // its walkway
  }
}

function inPoly(p: XZ, poly: XZ[]): boolean { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i]!, b = poly[j]!; if ((a.z > p.z) !== (b.z > p.z) && p.x < (b.x - a.x) * (p.z - a.z) / (b.z - a.z) + a.x) c = !c; } return c; }
function near(poly: XZ[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) { const a = poly[i]!, b = poly[(i + 1) % poly.length]!, ex = b.x - a.x, ez = b.z - a.z, L2 = ex * ex + ez * ez || 1, u = Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.z) * ez) / L2)); best = Math.min(best, Math.hypot(x - a.x - ex * u, z - a.z - ez * u)); }
  return best;
}
