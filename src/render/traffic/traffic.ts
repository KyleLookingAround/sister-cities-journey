// The other trains on the line, drawn: the timetabled traffic (src/sim/traffic.ts) on its lanes, and the trains the
// passenger didn't choose on their own runs, standing at their platforms and running their journeys. Exteriors only,
// cheap: each unit's cars are the passenger's train's own models (src/render/traffic/train.ts) with the doors shut and the
// glass dark (lit warm at night through the scene's `night` uniform), one instanced mesh for each kind of car (rear
// cab, middle, front cab) and part (body, glass, lamps), so every train of a kind is three or so draw calls however
// many there are. A Class 66 and its wagons (containers, or stone in hoppers) are built here, from memory. Each frame
// puts every car near enough on its own two bogies on the rails, and notes a train passing close by the camera, for the
// whoosh and the pressure wave (src/render/sound/sound.ts). Drawn, so nothing here changes the journey.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mapColor } from '../palette.ts';
import { carGeometry, leafGeometry, leafMatrix, poseAt, BOGIE_IN, type Ground } from './train.ts';
import { trainRule, unitFor, type UnitSpec } from '../../sim/units.ts';
import type { Track, TrackPoint } from '../../sim/route.ts';

/** Where a mover's s is: a track, and its chainage at s. */
export interface Path { track: Track; chain(s: number): number }
/** One train to draw: its model, its path and way along it, and where it is at a clock time. */
export interface Mover { id: string; model: string; cars: number; path: Path; dir: 1 | -1; at(clock: number, out: { s: number; v: number; on: boolean }): void }
/** A train passing close by the camera: how long it takes to pass (real s), and how fast it closes (m per real s). */
export interface PassBy { dur: number; speed: number }

const FAR = 2600;             // m: trains farther than this from the camera aren't drawn
const PASS_NEAR = 9;          // m: a car this near the camera is passing it
const CAP_TRAINS = 6;         // trains of one model drawn at once, at most

/** The model a unit and livery draw with: 'Class nnn|livery', or the unit's name where it has no class number (a
 *  Régiolis, a Capricorn), so the trains passing abroad are drawn by the same rule as the passenger's. */
export const modelKey = (unit: string, livery: string): string => { const cls = (/(\d{2,3})/.exec(unit) ?? [])[1]; return `${cls ? `Class ${cls}` : unit || 'Class 323'}|${livery}`; };
/** The livery for an operator's name, for the trains the passenger can choose: the train by rule's (src/sim/units.ts,
 *  src/data/countries/trains.json), from the operator and the language its trains speak. */
export const liveryOf = (operator: string, lang = 'en-GB', unit = ''): string => trainRule({ unit, cars: 0, operator, lang }).livery;
/** The model key for a service drawn by the train by rule: its unit, livery, language and operator. */
export const ruleKey = (s: { unit: string; operator: string; lang: string; decks?: 1 | 2 }): string => `${s.unit}|${liveryOf(s.operator, s.lang, s.unit)}|${s.lang}|${s.operator}|${s.decks ?? ''}`;

/** The unit spec for a traffic train's class and livery: the game's own models where it has them, else the nearest; a
 *  service keyed by the rule (ruleKey) is built by the rule from its language and operator, as the passenger's is. */
export function trafficSpec(unit: string, cars: number, livery: string, lang?: string, operator?: string, decks?: 1 | 2): UnitSpec {
  if (lang) { const spec = unitFor({ unit, cars, operator: operator ?? '', lang, ...(decks ? { decks } : {}) }); spec.cars = cars; return spec; }
  const cls = Number((/(\d{2,3})/.exec(unit) ?? [])[1] ?? 0);
  const shape = cls === 185 || cls === 158 || cls === 43 ? 'Class 221' : cls === 195 ? 'Class 331' : unit;
  const spec = unitFor({ unit: shape, cars, operator: '' });
  spec.cars = cars; spec.name = unit;
  if (livery) spec.livery = { ...spec.livery, body: `${livery}-body`, lower: `${livery}-lower`, band: `${livery}-band`, door: `${livery}-door` };
  return spec;
}

// ---- simple boxes, for the freight ----
class Boxes {
  P: number[] = []; N: number[] = []; C: number[] = [];
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, c: THREE.Color): void {
    const f: [number[][], number[]][] = [
      [[[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1]], [[[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1]],
      [[[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0]], [[[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0]],
      [[[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0]], [[[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0]],
    ];
    for (const [q, n] of f) for (const k of [0, 1, 2, 0, 2, 3]) { const p = q[k]!; this.P.push(p[0]!, p[1]!, p[2]!); this.N.push(n[0]!, n[1]!, n[2]!); this.C.push(c.r, c.g, c.b); }
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(this.P.length / 3 * 2), 2));
    g.computeBoundingSphere(); return g;
  }
}
const col = (n: string, f: string) => mapColor(n, f);

/** A Class 66, 21.4 m: the body on its frame, the cabs at both ends with their windows and yellow fronts, the roof's
 *  fans, the six-wheeled bogies. From memory. Its front is +x. */
function class66(livery: string): { shell: THREE.BufferGeometry; glass: THREE.BufferGeometry; lamps: THREE.BufferGeometry } {
  const s = new Boxes(), gl = new Boxes(), lp = new Boxes(), L = 21.35, hw = 1.32;
  const body = livery === 'freight-gb' ? col('loco-gb', '#1e3f8a') : col('loco-freight', '#1f5a3c');
  const band = livery === 'freight-gb' ? col('loco-gb-band', '#f07f1e') : col('loco-freight-cab', '#f2c230');
  const yellow = col('warning', '#f2c230'), dark = col('underframe', '#2b2d31'), bog = col('bogie', '#1f2023'), roof = col('train-roof', '#5d636c');
  s.box(-L / 2, L / 2, 0.75, 1.15, -hw, hw, dark);                       // the frame
  s.box(-L / 2 + 2.6, L / 2 - 2.6, 1.15, 3.6, -hw + 0.12, hw - 0.12, body); // the engine room
  s.box(-L / 2 + 2.6, L / 2 - 2.6, 1.6, 1.9, -hw + 0.1, hw - 0.1, band);   // a band along it
  s.box(-L / 2 + 3, L / 2 - 3, 3.6, 3.85, -hw + 0.35, hw - 0.35, roof);
  for (const e of [-1, 1]) {
    const x0 = e > 0 ? L / 2 - 2.6 : -L / 2, x1 = e > 0 ? L / 2 : -L / 2 + 2.6;
    s.box(x0, x1, 1.15, 2.4, -hw, hw, body); s.box(x0, x1, 1.15, 2.4, -hw - 0.005, hw + 0.005, band);
    s.box(x0 + (e > 0 ? 0 : 0.25), x1 - (e > 0 ? 0.25 : 0), 2.4, 3.75, -hw, hw, body);
    const fx = e > 0 ? L / 2 - 0.25 : -L / 2 + 0.25;
    s.box(Math.min(fx, fx + e * 0.25), Math.max(fx, fx + e * 0.25), 1.15, 2.6, -hw, hw, yellow);
    gl.box(Math.min(fx, fx + e * 0.27), Math.max(fx, fx + e * 0.27), 2.75, 3.4, -hw + 0.15, hw - 0.15, col('windscreen', '#11151b'));
    gl.box(x0 + 0.6, x1 - 0.6, 2.7, 3.35, -hw - 0.01, hw + 0.01, col('windscreen', '#11151b'));
    for (const z of [-0.8, 0.8]) lp.box(Math.min(fx, fx + e * 0.28), Math.max(fx, fx + e * 0.28), 1.45, 1.65, z - 0.12, z + 0.12, e > 0 ? col('headlight', '#fff6dd') : col('tail', '#ff3b2f'));
    // the bogie: a frame and three wheels a side
    const bx = e * (L / 2 - 4.1);
    s.box(bx - 2, bx + 2, 0.25, 0.8, -hw + 0.15, hw - 0.15, bog);
    for (const w of [-1.4, 0, 1.4]) s.box(bx + w - 0.5, bx + w + 0.5, 0, 1.0, -0.85, 0.85, dark);
  }
  return { shell: s.build(), glass: gl.build(), lamps: lp.build() };
}

/** A wagon, 20.5 m over its buffers: a container flat with two 40 ft boxes (or one, or none), or a box hopper of stone.
 *  `v` picks the boxes' colours. Its front is +x. */
function wagon(kind: string, v: number): THREE.BufferGeometry {
  const s = new Boxes(), L = 20.5, dark = col('wagon', '#34373b'), bog = col('bogie', '#1f2023');
  for (const e of [-1, 1]) { const bx = e * (L / 2 - 2.4); s.box(bx - 1.2, bx + 1.2, 0.15, 0.85, -1.1, 1.1, bog); }
  if (kind === 'hopper') {
    const h = col('wagon-hopper', '#5b5650'), st = col('stone', '#a8a39a');
    s.box(-L / 2 + 0.4, L / 2 - 0.4, 0.85, 1.1, -1.2, 1.2, dark);
    s.box(-L / 2 + 0.8, L / 2 - 0.8, 1.1, 3.55, -1.45, 1.45, h);
    s.box(-L / 2 + 1, L / 2 - 1, 3.4, 3.5, -1.38, 1.38, st);
    for (let x = -L / 2 + 2.5; x < L / 2 - 1; x += 3.2) s.box(x - 0.08, x + 0.08, 1.1, 3.58, -1.5, 1.5, dark);
  } else {
    s.box(-L / 2 + 0.3, L / 2 - 0.3, 0.85, 1.15, -1.25, 1.25, dark);
    const boxes = ['box-1', 'box-2', 'box-3', 'box-4', 'box-5', 'box-6'];
    const n = v % 5 === 4 ? 0 : v % 3 === 2 ? 1 : 2;
    for (let i = 0; i < n; i++) {
      const c = col(boxes[(v * 7 + i * 3) % boxes.length]!, '#3f6f9a'), x0 = n === 1 ? -6.1 : i === 0 ? -L / 2 + 0.5 : 0.25, x1 = n === 1 ? 6.1 : i === 0 ? -0.25 : L / 2 - 0.5;
      s.box(x0, x1, 1.15, 3.75, -1.22, 1.22, c);
      for (let x = x0 + 0.6; x < x1 - 0.3; x += 0.6) s.box(x - 0.03, x + 0.03, 1.2, 3.7, -1.24, 1.24, c.clone().multiplyScalar(0.82));
    }
  }
  return s.build();
}

/** A kind of car: its meshes, how many are placed this frame, half its bogie spacing, and the box round them this
 *  frame (x0, y0, z0, x1, y1, z1), for its bounds. */
interface Kind { meshes: THREE.InstancedMesh[]; n: number; half: number; box: Float64Array; lamps: THREE.InstancedMesh | null }
/** m from a car's middle to its farthest point (half a 26 m car, and its height): the bounds' margin. */
const CAR_REACH = 15;
interface Model { kinds: Map<string, Kind>; offsets(cars: number): number[]; kindOf(k: number, cars: number, id: string): string; length(cars: number): number }

/** A cab's lamps as drawn (the headlights' colour in the geometry), and turned to tail lights: red over the headlights'. */
const HEAD = new THREE.Color(1, 1, 1);
const TAIL = (() => { const h = mapColor('headlight', '#fff6dd'), t = mapColor('tail', '#ff3b2f'); return new THREE.Color(t.r / Math.max(h.r, 0.01), t.g / Math.max(h.g, 0.01), t.b / Math.max(h.b, 0.01)); })();
/** All the other trains, drawn. */
const UNBUILT = 500;   // m: longer than any train, for one whose model isn't built yet
export class TrafficView {
  readonly group = new THREE.Group();
  /** The glass's night glow: the scene's night uniform, read by the glass's emissive. */
  private shellMat: THREE.MeshStandardMaterial; private glassMat: THREE.MeshStandardMaterial; private lampMat: THREE.MeshBasicMaterial;
  private models = new Map<string, Model>();
  private movers: Mover[] = [];
  private pos = { s: 0, v: 0, on: false };
  private tp: TrackPoint = { x: 0, z: 0, dx: 0, dz: 0 }; private tq: TrackPoint = { x: 0, z: 0, dx: 0, dz: 0 };
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private e = new THREE.Euler(0, 0, 0, 'YZX'); private p = new THREE.Vector3(); private one = new THREE.Vector3(1, 1, 1);
  private near = new Map<string, { d: number; x: number; z: number }>();
  private lastCam = new THREE.Vector3(); private camV = new THREE.Vector3(); private camInit = false;
  /** Passes heard since the last frame (cleared by the caller). */
  readonly passes: PassBy[] = [];
  /** Draw calls and triangles in use, for the stats. */
  drawn = 0; tris = 0;

  constructor(env: THREE.Texture | null) {
    this.group.name = 'traffic';
    this.shellMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.15, envMap: env, envMapIntensity: 0.6 });
    this.glassMat = new THREE.MeshStandardMaterial({ color: mapColor('traffic-glass', '#1e2833'), roughness: 0.12, metalness: 0.55, envMap: env, envMapIntensity: 0.9, emissive: mapColor('window-lit', '#ffd9a0'), emissiveIntensity: 0 });
    this.lampMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  }

  /** The night: 0 by day to 1 in the dark, lighting the windows. Cheap; call when it changes. */
  setNight(night: number, envScale = 1): void {
    this.glassMat.emissiveIntensity = night * 0.55;   // warm, not white, under the night's exposure (src/render/scene.ts)
    this.glassMat.envMapIntensity = 0.9 * envScale; this.shellMat.envMapIntensity = 0.6 * envScale;
  }

  private kind(shell: THREE.BufferGeometry, glass: THREE.BufferGeometry | null, lamps: THREE.BufferGeometry | null, cap: number, half: number): Kind {
    const meshes: THREE.InstancedMesh[] = [];
    const add = (g: THREE.BufferGeometry, mat: THREE.Material) => {
      if (!g.getAttribute('position')?.count) return;
      const im = new THREE.InstancedMesh(g, mat, cap); im.count = 0; im.visible = false; im.boundingSphere = new THREE.Sphere(); this.group.add(im); meshes.push(im);
    };
    add(shell, this.shellMat); if (glass) add(glass, this.glassMat);
    let lm: THREE.InstancedMesh | null = null;
    if (lamps) { add(lamps, this.lampMat); lm = meshes[meshes.length - 1] ?? null; if (lm) { lm.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3); } }
    return { meshes, n: 0, half, box: new Float64Array(6), lamps: lm };
  }

  /** The model for a key ('unit|livery'), built on first use. */
  private model(key: string): Model {
    let md = this.models.get(key); if (md) return md;
    const [unit = '', livery = '', lang = '', operator = '', decks = ''] = key.split('|');
    if (/66/.test(unit)) {
      const loco = class66(livery), kinds = new Map<string, Kind>();
      kinds.set('loco', this.kind(loco.shell, loco.glass, loco.lamps, CAP_TRAINS, 21.35 / 2 - 4.1));
      const wk = livery === 'freight-gb' ? 'hopper' : 'container';
      for (let v = 0; v < 5; v++) kinds.set('w' + v, this.kind(wagon(wk, v), null, null, CAP_TRAINS * 6, 20.5 / 2 - 2.4));
      md = { kinds, length: c => 21.35 + 20.5 * (c - 1),
        offsets: c => { const L = 21.35 + 20.5 * (c - 1), out = [L / 2 - 21.35 / 2]; for (let k = 1; k < c; k++) out.push(L / 2 - 21.35 - 20.5 * (k - 0.5)); return out; },
        kindOf: (k, _c, id) => (k === 0 ? 'loco' : 'w' + ((k * 7 + id.length * 3 + id.charCodeAt(id.length - 1)) % 5)) };
    } else {
      const spec = trafficSpec(unit, 3, livery, lang || undefined, operator, decks === '2' ? 2 : undefined), leaf = leafGeometry(spec), kinds = new Map<string, Kind>();
      // the doors shut: the leaves where setDoors(0) puts them, merged into the body; their panes into the glass
      const shut = (g: THREE.BufferGeometry, pane: boolean): THREE.BufferGeometry[] => {
        const out: THREE.BufferGeometry[] = [g], w = spec.doorW / spec.leaves;
        for (const d of spec.doors) for (const s of [-1, 1]) for (let l = 0; l < spec.leaves; l++) {
          const dir = spec.leaves === 2 ? (l === 0 ? -1 : 1) : 1, x = d + (spec.leaves === 2 ? dir * w / 2 : 0), z = s * (spec.halfW - 0.035);
          out.push((pane ? leaf.pane : leaf.leaf).clone().applyMatrix4(leafMatrix(spec, s, x, z)));
        }
        return out;
      };
      const strip = (g: THREE.BufferGeometry) => { for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color', 'uv'].includes(k)) g.deleteAttribute(k); return g; };
      // (the cab car at the back is the front's turned round, its lamps red: one set of meshes for both ends, so a model
      // costs five draw calls, not eight)
      for (const [name, cab, front] of [['mid', 0, false], ['front', 1, true]] as const) {
        const cg = carGeometry(spec, cab, front);
        // (the windscreen, dark, with the body: a passing train is only ever seen from outside)
        const withScreen = cg.screen.getAttribute('position')?.count ? mergeGeometries([cg.shell, cg.screen]) ?? cg.shell : cg.shell;
        const shell = mergeGeometries(shut(withScreen, false).map(strip)) ?? withScreen, glass = mergeGeometries(shut(cg.glass, true).map(strip)) ?? cg.glass;
        cg.inside.dispose(); cg.seats.dispose(); cg.screen.dispose();
        kinds.set(name, this.kind(shell, glass, cg.lamps, name === 'mid' ? CAP_TRAINS * 10 : CAP_TRAINS * 2, spec.car / 2 - BOGIE_IN));
      }
      md = { kinds, length: c => c * spec.car,
        offsets: c => Array.from({ length: c }, (_, k) => (c - 1 - k - (c - 1) / 2) * spec.car),
        kindOf: (k, c) => (c === 1 || k === 0 ? 'front' : k === c - 1 ? 'rear' : 'mid') };
    }
    this.models.set(key, md); return md;
  }

  /** A new sky to reflect. */
  setEnv(env: THREE.Texture | null): void { for (const m of [this.shellMat, this.glassMat]) { m.envMap = env; m.needsUpdate = true; } }

  /** The trains to draw from now on (a new journey, a new choice). */
  /** The trains to draw. Each model is built the first time one of its trains comes near (at most one a frame), so a
   *  busy station's many kinds of train don't hold up the start (docs/DESIGN.md, Loading). */
  setMovers(ms: Mover[]): void { this.movers = ms; this.near.clear(); }

  /** Put every train near enough where it is at the clock; dt is real seconds since the last frame. */
  update(clock: number, cam: THREE.Vector3, ground: Ground, dt: number): void {
    for (const md of this.models.values()) for (const k of md.kinds.values()) { k.n = 0; k.box.fill(Infinity, 0, 3); k.box.fill(-Infinity, 3, 6); }
    if (this.camInit && dt > 0) this.camV.subVectors(cam, this.lastCam).divideScalar(dt); else this.camV.set(0, 0, 0);
    this.lastCam.copy(cam); this.camInit = true;
    let built = false;
    for (const mv of this.movers) {
      mv.at(clock, this.pos);
      if (!this.pos.on) { this.near.delete(mv.id); continue; }
      // the train's middle on its path, and each car at its own distance from it measured along the path itself (not
      // the line's chainage, which runs at another rate where the path crosses over), each on its own two bogies
      const c0 = mv.path.chain(this.pos.s), tr = mv.path.track;
      const mid = poseAt(tr, c0, this.tp), away = Math.hypot(mid.x - cam.x, mid.z - cam.z);
      let md = this.models.get(mv.model);
      // (a model not yet built: built now if its train is near enough, one a frame; a train is under UNBUILT m long)
      if (!md) { if (away > FAR + UNBUILT / 2 || built) { this.near.delete(mv.id); continue; } md = this.model(mv.model); built = true; }
      if (away > FAR + md.length(mv.cars) / 2) { this.near.delete(mv.id); continue; }
      const offs = md.offsets(mv.cars);
      let best = Infinity, bx = 0, bz = 0;
      for (let k = 0; k < offs.length; k++) {
        const kn = md.kindOf(k, mv.cars, mv.id), turn = kn === 'rear' && !md.kinds.has('rear'), kd = md.kinds.get(turn ? 'front' : kn)!;
        const cc = c0 + mv.dir * offs[k]!;
        const a = poseAt(tr, cc + mv.dir * kd.half, this.tp), b = poseAt(tr, cc - mv.dir * kd.half, this.tq);
        const ya = ground.railLevel(a.x, a.z), yb = ground.railLevel(b.x, b.z);
        const dx = a.x - b.x, dz = a.z - b.z, len = Math.hypot(dx, dz) || 1;
        this.p.set((a.x + b.x) / 2, (ya + yb) / 2, (a.z + b.z) / 2);
        const d = Math.hypot(this.p.x - cam.x, this.p.z - cam.z);
        if (d < best) { best = d; bx = this.p.x; bz = this.p.z; }
        if (kd.n >= kd.meshes[0]!.instanceMatrix.count) continue;
        // (the back car turned round: half a turn about the vertical, its slope the other way)
        const slope = Math.atan2(ya - yb, len);
        this.e.set(0, Math.atan2(-dz, dx) + (turn ? Math.PI : 0), turn ? -slope : slope, 'YZX'); this.q.setFromEuler(this.e);
        this.m.compose(this.p, this.q, this.one);
        for (const im of kd.meshes) im.setMatrixAt(kd.n, this.m);
        if (kd.lamps) kd.lamps.setColorAt(kd.n, turn ? TAIL : HEAD);
        const kb = kd.box; kb[0] = Math.min(kb[0]!, this.p.x); kb[1] = Math.min(kb[1]!, this.p.y); kb[2] = Math.min(kb[2]!, this.p.z); kb[3] = Math.max(kb[3]!, this.p.x); kb[4] = Math.max(kb[4]!, this.p.y); kb[5] = Math.max(kb[5]!, this.p.z);
        kd.n++;
      }
      // passing close by: the moment the nearest car comes abreast
      const prev = this.near.get(mv.id);
      if (prev && prev.d >= PASS_NEAR && best < PASS_NEAR && dt > 0) {
        const vx = (bx - prev.x) / dt - this.camV.x, vz = (bz - prev.z) / dt - this.camV.z, rel = Math.hypot(vx, vz);
        if (rel > 6) this.passes.push({ dur: md.length(mv.cars) / rel, speed: rel });
      }
      if (prev) { prev.d = best; prev.x = bx; prev.z = bz; } else this.near.set(mv.id, { d: best, x: bx, z: bz });
    }
    let calls = 0, tris = 0;
    for (const md of this.models.values()) for (const k of md.kinds.values()) for (const im of k.meshes) {
      im.count = k.n; im.visible = k.n > 0;
      if (k.n) {
        // the bounds: round the cars' middles, out by a car's half length and height, so the frustum culls those out of view
        const b = k.box, bs = im.boundingSphere!;
        bs.center.set((b[0]! + b[3]!) / 2, (b[1]! + b[4]!) / 2, (b[2]! + b[5]!) / 2); bs.radius = Math.hypot(b[3]! - b[0]!, b[4]! - b[1]!, b[5]! - b[2]!) / 2 + CAR_REACH;
        im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; calls++; tris += k.n * im.geometry.getAttribute('position').count / 3;
      }
    }
    this.drawn = calls; this.tris = tris;
  }

  dispose(): void {
    for (const md of this.models.values()) for (const k of md.kinds.values()) for (const im of k.meshes) im.geometry.dispose();
    this.shellMat.dispose(); this.glassMat.dispose(); this.lampMat.dispose(); this.group.removeFromParent();
  }
}
