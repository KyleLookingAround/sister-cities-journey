// The other passengers, drawn from the sim's list (src/sim/crowd.ts) every frame: on the platforms and in every car.
// Each figure is jointed: hips, torso, head, two-part arms and legs, hands, so they walk with a stride (legs and arms
// swinging, a slight bob, from the distance the sim says they've walked), turn smoothly, sit down and stand up, reach
// up to the rack, and hold a pole, a phone, a suitcase's handle, a bike or a pushchair. Seated, some look at their
// phones, some out of the window, someone dozes against it; a child points out of the window crossing the viaduct.
// On a platform in the rain, those with an umbrella open it where there's no roof. Variety from each one's look: age,
// height and build, coat, trousers, hair (short or long, grey for some), a beanie or a flat cap, a scarf. No faces, on
// purpose: smooth bodies (a coat turned on a lathe, with its hem, collar, placket and pockets; rounded shoes) and what
// people wear and carry by the season's odds (src/data/crowd.json's dress): a baseball cap, glasses, headphones, a
// takeaway coffee, a phone in hand on the move; glasses, headphones and coffee only on the nearest figures.
// One instanced mesh per part type for the whole crowd (about twenty draws, each skipped when empty), and a second set
// with fewer segments round each part for those beyond MID; far figures are a single rounded body and a head. Matrices are built in reused scratch objects: nothing is allocated per frame. Colours are
// the --map-coat/legs/hair/scarf/bag/umbrella tokens. Nothing here changes the journey: the small idle movements are
// cosmetic, from each one's look.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mapColor } from '../palette.ts';
import { soften } from '../materials.ts';
import { CUSHION, PLATFORM, carMiddle, type UnitSpec } from '../../sim/units.ts';
import type { Crowd, CrowdEntry, Dress } from '../../sim/crowd.ts';
import type { Track, TrackPoint } from '../../sim/route.ts';
import type { Ground } from '../traffic/train.ts';

type C = THREE.Color;
const WHITE = new THREE.Color(1, 1, 1);
/** A primitive painted one colour (vertex colours), moved into place, ready to merge. */
function paint(g: THREE.BufferGeometry, c: C, m?: THREE.Matrix4): THREE.BufferGeometry {
  const geo = g.index ? g.toNonIndexed() : g; if (geo !== g) g.dispose();
  if (m) geo.applyMatrix4(m);
  const n = geo.attributes.position!.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.deleteAttribute('uv');
  return geo;
}
const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
const at = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) =>
  new THREE.Matrix4().compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));
function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(parts)!; parts.forEach(p => p.dispose()); return g;
}
const grey = (k: number) => new THREE.Color(k, k, k);

// the figure's proportions (m) for someone 1.72 m tall; everyone else is scaled from it
const HIP = 0.92, TORSO = 0.56, SHOULDER = 0.2, HIP_Z = 0.09, THIGH = 0.44, SHIN = 0.44, UPPER = 0.29, FORE = 0.27, TALL = 1.72;
const SEAT_HIP = CUSHION + 0.07;
/** m from the camera beyond which a figure is drawn with fewer segments round each part. */
const MID = 8;
/** m across the floor a standing figure in the train keeps from the camera: one standing where the passenger stands
 *  (a window at the cab end, a vestibule) steps aside to let them by rather than fill the view with the back of a head
 *  (the guard too, src/render/people/guard.ts). */
export const MAKE_WAY = 0.6;
/** And one between the camera and the car's end it's nearer (where a passenger at the end window looks) keeps this far. */
export const MAKE_WAY_AHEAD = 1.4;

/** A primitive coloured per vertex by where each vertex is (a multiplier on the instance's colour), moved into place. */
function paintBy(g: THREE.BufferGeometry, by: (x: number, y: number, z: number) => number, m?: THREE.Matrix4): THREE.BufferGeometry {
  const geo = paint(g, WHITE), p = geo.attributes.position!, col = geo.attributes.color!;
  for (let i = 0; i < p.count; i++) { const k = by(p.getX(i), p.getY(i), p.getZ(i)); col.setXYZ(i, k, k, k); }
  if (m) geo.applyMatrix4(m);
  return geo;
}
/** A coat or jacket's body, hem to collar, turned on a lathe (round, then flattened front to back): a little flared at
 * the hem, in at the waist, fuller at the chest, the shoulders rounded down to the neck. Colour multipliers: a darker
 * hem band and collar, a placket (zip or buttons) down the front and two pockets, so it reads as a coat. Shared with
 * the guard (src/render/people/guard.ts). */
export function coatGeometry(seg: number, length = 0.14): THREE.BufferGeometry {
  const prof: [number, number][] = [[0.152, -length], [0.158, -length + 0.06], [0.16, 0.02], [0.149, 0.17], [0.158, 0.32], [0.171, 0.44], [0.168, 0.51], [0.135, 0.548], [0.085, 0.566], [0.058, 0.572]];
  const lathe = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), seg, Math.PI / 2);
  const body = paintBy(lathe, (_x, y) => (y < -length + 0.035 ? 0.84 : y > 0.535 ? 0.72 : 1), at(0, 0, 0, 0, 0, 0, 0.6, 1, 1));
  return merge([
    body,
    paint(new THREE.BoxGeometry(0.012, 0.6, 0.016), grey(0.62), at(0.094, 0.22 - length / 2 + 0.02, 0)),                 // the placket
    paint(new THREE.BoxGeometry(0.012, 0.06, 0.07), grey(0.8), at(0.093, 0.04, 0.075, 0, 0.35, 0)),                      // the pockets
    paint(new THREE.BoxGeometry(0.012, 0.06, 0.07), grey(0.8), at(0.093, 0.04, -0.075, 0, -0.35, 0)),
    paint(new THREE.TorusGeometry(0.066, 0.02, 4, Math.max(6, seg)), grey(0.7), at(0, 0.565, 0, Math.PI / 2, 0, 0, 0.95, 1, 1)), // the collar
  ]);
}
/** A head with no face: an egg on a neck, the ears for its shape. */
export function headGeometry(seg: number, s = (n: number) => n): THREE.BufferGeometry {
  return merge([
    paint(new THREE.CylinderGeometry(0.047, 0.055, 0.11, s(8)), WHITE, at(0, 0.045, 0)),
    paint(new THREE.SphereGeometry(1, seg, Math.max(5, Math.round(seg * 0.7))), WHITE, at(0.006, 0.17, 0, 0, 0, 0, 0.094, 0.117, 0.084)),
    paint(new THREE.SphereGeometry(1, s(6), s(4)), WHITE, at(-0.004, 0.162, 0.082, 0, 0, 0, 0.014, 0.024, 0.009)),
    paint(new THREE.SphereGeometry(1, s(6), s(4)), WHITE, at(-0.004, 0.162, -0.082, 0, 0, 0, 0.014, 0.024, 0.009)),
  ]);
}

/** Every part's geometry, jointed at its origin: limbs hang down -y from the joint; the figure faces +x, +z its right.
 *  No faces, on purpose: smooth shapes, clothes that read as clothes, and what people wear and carry. */
function partGeometries(k = 1) {
  // segments round, scaled by k (fewer for the mid-distance figures), never under 3 (4 round a sphere)
  const S = (n: number) => Math.max(n >= 6 ? 4 : 3, Math.round(n * k));
  const sole = grey(0.2), dark = grey(0.35);
  const torso = coatGeometry(S(14));
  const head = headGeometry(S(14), S);
  const cap = (k: number) => new THREE.SphereGeometry(1, S(14), S(8), 0, Math.PI * 2, 0, Math.PI * k);
  const hairShort = merge([paint(cap(0.6), WHITE, at(-0.012, 0.182, 0, 0, 0, 0.45, 0.103, 0.125, 0.093))]);
  const hairLong = merge([
    paint(cap(0.62), WHITE, at(-0.012, 0.182, 0, 0, 0, 0.4, 0.105, 0.127, 0.095)),
    paint(new THREE.SphereGeometry(1, S(10), S(8)), WHITE, at(-0.06, 0.08, 0, 0, 0, 0.12, 0.058, 0.155, 0.09)),
  ]);
  const beanie = merge([
    paint(cap(0.5), WHITE, at(-0.006, 0.2, 0, 0, 0, 0.2, 0.104, 0.112, 0.097)),
    paintBy(new THREE.CylinderGeometry(0.106, 0.106, 0.05, S(14), 2, true), (_x, y) => 0.8 + 0.06 * Math.sign(y), at(-0.006, 0.208, 0, 0, 0, 0.2, 1, 1, 0.93)),
    paint(new THREE.SphereGeometry(0.032, S(8), S(5)), grey(0.92), at(-0.03, 0.316, 0)),
  ]);
  const flatCap = merge([
    paint(new THREE.SphereGeometry(1, S(14), S(5), 0, Math.PI * 2, 0, Math.PI * 0.45), WHITE, at(0.0, 0.232, 0, 0, 0, 0.14, 0.11, 0.06, 0.1)),
    paint(new THREE.CylinderGeometry(0.075, 0.075, 0.01, S(10), 1, false, -Math.PI / 2, Math.PI), grey(0.85), at(0.085, 0.24, 0, 0, 0, -0.14, 0.8, 1, 1.25)),
  ]);
  // a baseball cap: a round crown and its peak forward
  const baseball = merge([
    paint(cap(0.5), WHITE, at(-0.004, 0.198, 0, 0, 0, 0.12, 0.103, 0.1, 0.096)),
    paint(new THREE.CylinderGeometry(0.07, 0.07, 0.008, S(10), 1, false, -Math.PI / 2, Math.PI), WHITE, at(0.09, 0.205, 0, 0, 0, -0.1, 1, 1, 1.25)),
    paint(new THREE.SphereGeometry(0.012, S(5), S(3)), grey(0.8), at(-0.004, 0.298, 0)),
  ]);
  const scarf = merge([
    paint(new THREE.TorusGeometry(0.07, 0.034, S(7), S(14)), WHITE, at(0, 0.03, 0, Math.PI / 2, 0, 0, 0.92, 1, 1)),
    paint(new THREE.CapsuleGeometry(0.02, 0.2, 2, S(6)), WHITE, at(0.11, -0.08, 0.045, 0, 0, 0.12, 0.7, 1, 1.6)),
  ]);
  // glasses: two rims and the bridge in front of the eyes, the arms back to the ears
  const rim = (z: number) => paint(new THREE.TorusGeometry(0.021, 0.0035, 3, S(10)), WHITE, at(0.101, 0.168, z, 0, Math.PI / 2, 0));
  const glasses = merge([
    rim(0.034), rim(-0.034),
    paint(new THREE.BoxGeometry(0.004, 0.004, 0.026), WHITE, at(0.103, 0.172, 0)),
    paint(new THREE.BoxGeometry(0.085, 0.004, 0.004), WHITE, at(0.05, 0.172, 0.08)),
    paint(new THREE.BoxGeometry(0.085, 0.004, 0.004), WHITE, at(0.05, 0.172, -0.08)),
  ]);
  // headphones: the band over the crown, a cup over each ear
  const headphones = merge([
    paint(new THREE.TorusGeometry(0.108, 0.011, 4, S(16), Math.PI), WHITE, at(-0.006, 0.175, 0, 0, Math.PI / 2, 0, 1, 1.08, 1)),
    paint(new THREE.CylinderGeometry(0.038, 0.038, 0.03, S(10)), WHITE, at(-0.006, 0.168, 0.1, Math.PI / 2, 0, 0)),
    paint(new THREE.CylinderGeometry(0.038, 0.038, 0.03, S(10)), WHITE, at(-0.006, 0.168, -0.1, Math.PI / 2, 0, 0)),
  ]);
  const thigh = merge([paint(new THREE.CapsuleGeometry(0.076, THIGH - 0.08, 2, S(10)), WHITE, at(0, -THIGH / 2, 0, 0, 0, 0, 1, 1, 0.94))]);
  // the shin, and a rounded shoe on a flat sole
  const shin = merge([
    paint(new THREE.CapsuleGeometry(0.058, SHIN - 0.08, 2, S(10)), WHITE, at(0, -SHIN / 2 + 0.01, 0)),
    paint(new THREE.SphereGeometry(1, S(10), S(6), 0, Math.PI * 2, 0, Math.PI / 2), sole, at(0.045, -SHIN - 0.03, 0, 0, 0, 0, 0.135, 0.07, 0.056)),
    paint(new THREE.CylinderGeometry(1, 1, 0.022, S(10)), grey(0.12), at(0.045, -SHIN - 0.03, 0, 0, 0, 0, 0.138, 1, 0.058)),
  ]);
  const upper = merge([paint(new THREE.CapsuleGeometry(0.054, UPPER - 0.07, 2, S(8)), WHITE, at(0, -UPPER / 2, 0))]);
  // the sleeve, a little darker at the cuff
  const fore = merge([paint(new THREE.CapsuleGeometry(0.046, FORE - 0.07, 2, S(8)), WHITE, at(0, -FORE / 2, 0)), paint(new THREE.CylinderGeometry(0.049, 0.049, 0.035, S(8), 1, true), grey(0.8), at(0, -FORE + 0.035, 0))]);
  const hand = merge([paint(new THREE.SphereGeometry(1, S(8), S(6)), WHITE, at(0, -0.03, 0, 0, 0, 0, 0.034, 0.045, 0.026))]);
  const phone = merge([
    paint(new THREE.BoxGeometry(0.075, 0.012, 0.14), WHITE, at(0, 0, 0)),
    paint(new THREE.BoxGeometry(0.066, 0.002, 0.125), grey(3.2), at(0, 0.007, 0)),
  ]);
  // a takeaway coffee: the cup, its card sleeve and its lid (their own colours: drawn white)
  const cupC = mapColor('cup', '#efe9df'), sleeveC = mapColor('cup-sleeve', '#7b5a3c');
  const cup = merge([
    paint(new THREE.CylinderGeometry(0.04, 0.031, 0.12, S(10)), cupC, at(0, 0.06, 0)),
    paint(new THREE.CylinderGeometry(0.039, 0.035, 0.05, S(10), 1, true), sleeveC, at(0, 0.065, 0, 0, 0, 0, 1.03, 1, 1.03)),
    paint(new THREE.CylinderGeometry(0.042, 0.042, 0.012, S(10)), cupC.clone().multiplyScalar(0.85), at(0, 0.125, 0)),
  ]);
  // what they carry, each from its own origin: a shoulder bag at the hip, a rucksack on the back, a suitcase on its
  // wheels, a bike and a pushchair on the ground, an umbrella from the hand
  const bag = merge([
    paint(rounded(0.11, 0.25, 0.32, 0.03, S), WHITE, at(0, 0, 0)),
    paint(new THREE.BoxGeometry(0.116, 0.07, 0.322), grey(0.75), at(0.002, 0.095, 0)),
    paint(new THREE.BoxGeometry(0.02, 0.62, 0.025), grey(0.6), at(-0.04, 0.4, -0.14, 0.38, 0, 0)),
  ]);
  const rucksack = merge([
    paint(rounded(0.19, 0.42, 0.3, 0.07, S), WHITE, at(0, 0, 0)),
    paint(rounded(0.07, 0.2, 0.24, 0.03, S), grey(0.8), at(-0.12, -0.06, 0)),
    paint(new THREE.BoxGeometry(0.04, 0.36, 0.035), grey(0.6), at(0.11, 0.0, 0.1)),
    paint(new THREE.BoxGeometry(0.04, 0.36, 0.035), grey(0.6), at(0.11, 0.0, -0.1)),
  ]);
  const suitcase = merge([
    paint(rounded(0.42, 0.56, 0.24, 0.05, S), WHITE, at(0, 0.33, 0)),
    paint(new THREE.BoxGeometry(0.02, 0.38, 0.02), grey(0.55), at(-0.16, 0.8, 0.07)),
    paint(new THREE.BoxGeometry(0.02, 0.38, 0.02), grey(0.55), at(-0.16, 0.8, -0.07)),
    paint(new THREE.BoxGeometry(0.03, 0.03, 0.17), grey(0.4), at(-0.16, 0.99, 0)),
    paint(new THREE.CylinderGeometry(0.03, 0.03, 0.03, S(8)), sole, at(0.15, 0.03, 0.09, Math.PI / 2, 0, 0)),
    paint(new THREE.CylinderGeometry(0.03, 0.03, 0.03, S(8)), sole, at(0.15, 0.03, -0.09, Math.PI / 2, 0, 0)),
  ]);
  const wheel = (x: number) => paint(new THREE.TorusGeometry(0.31, 0.022, S(5), S(18)), sole, at(x, 0.335, 0));
  const tube = (x0: number, y0: number, x1: number, y1: number) => {
    const len = Math.hypot(x1 - x0, y1 - y0), rz = Math.atan2(y1 - y0, x1 - x0) - Math.PI / 2;
    return paint(new THREE.CylinderGeometry(0.02, 0.02, len, S(6)), WHITE, at((x0 + x1) / 2, (y0 + y1) / 2, 0, 0, 0, rz));
  };
  const bike = merge([
    wheel(-0.52), wheel(0.52),
    tube(-0.52, 0.335, -0.12, 0.34), tube(-0.12, 0.34, 0.38, 0.72), tube(-0.52, 0.335, -0.2, 0.74), tube(-0.2, 0.74, 0.38, 0.72),
    tube(-0.12, 0.34, -0.2, 0.74), tube(0.52, 0.335, 0.38, 0.72), tube(0.38, 0.72, 0.34, 0.92),
    paint(new THREE.BoxGeometry(0.03, 0.03, 0.5), sole, at(0.34, 0.93, 0)),
    paint(new THREE.BoxGeometry(0.22, 0.05, 0.1), sole, at(-0.22, 0.79, 0)),
  ]);
  const small = (x: number, z: number) => paint(new THREE.CylinderGeometry(0.075, 0.075, 0.035, S(10)), sole, at(x, 0.075, z, Math.PI / 2, 0, 0));
  const pushchair = merge([
    small(-0.25, 0.2), small(-0.25, -0.2), small(0.25, 0.2), small(0.25, -0.2),
    paint(new THREE.BoxGeometry(0.42, 0.06, 0.38), grey(0.5), at(0, 0.18, 0)),
    paint(rounded(0.36, 0.3, 0.36, 0.06, S), WHITE, at(0.02, 0.5, 0, 0, 0, -0.25)),
    paint(new THREE.SphereGeometry(1, S(10), S(6), 0, Math.PI, 0, Math.PI / 2), WHITE, at(-0.1, 0.66, 0, 0, Math.PI / 2, 0, 0.2, 0.24, 0.19)),
    paint(new THREE.BoxGeometry(0.03, 0.85, 0.03), grey(0.5), at(-0.3, 0.55, 0.17, 0, 0, 0.35)),
    paint(new THREE.BoxGeometry(0.03, 0.85, 0.03), grey(0.5), at(-0.3, 0.55, -0.17, 0, 0, 0.35)),
    paint(new THREE.BoxGeometry(0.04, 0.04, 0.4), sole, at(-0.44, 0.94, 0)),
  ]);
  // an umbrella: the shaft, a domed canopy in eight panels, the handle
  const umbrella = merge([
    paint(new THREE.CylinderGeometry(0.008, 0.008, 1.0, S(5)), grey(0.25), at(0, 0.5, 0)),
    paintBy(new THREE.SphereGeometry(0.56, 8, S(4), 0, Math.PI * 2, 0, Math.PI * 0.32), (x, _y, z) => 0.9 + 0.1 * Math.cos(Math.atan2(z, x) * 8), at(0, 0.5, 0, 0, 0, 0, 1, 0.75, 1)),
    paint(new THREE.TorusGeometry(0.03, 0.007, 3, S(8), Math.PI), grey(0.25), at(0.03, -0.02, 0, 0, 0, Math.PI)),
  ]);
  // far away: one rounded body in a coat over darker legs (the head is drawn with the near ones)
  const far = merge([
    paint(new THREE.CapsuleGeometry(0.17, 0.62, 2, S(6)), WHITE, at(0, 1.08, 0, 0, 0, 0, 0.7, 1, 1)),
    paint(new THREE.CapsuleGeometry(0.15, 0.62, 2, S(6)), grey(0.4), at(0, 0.47, 0, 0, 0, 0, 0.66, 1, 1)),
  ]);
  return { torso, head, hairShort, hairLong, beanie, flatCap, baseball, scarf, glasses, headphones, thigh, shin, upper, fore, hand, phone, cup, bag, rucksack, suitcase, bike, pushchair, umbrella, far };
}
/** A softened box w by h by d, its edges rounded r: for the bags, cases and pushchair (fewer segments round far off). */
function rounded(w: number, h: number, d: number, r: number, S: (n: number) => number): THREE.BufferGeometry {
  const n = S(6) >= 6 ? 3 : 1, g = new THREE.BoxGeometry(w, h, d, n, n, n), p = g.attributes.position!, hw = w / 2 - r, hh = h / 2 - r, hd = d / 2 - r;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), cx = Math.max(-hw, Math.min(hw, x)), cy = Math.max(-hh, Math.min(hh, y)), cz = Math.max(-hd, Math.min(hd, z));
    const dx = x - cx, dy = y - cy, dz = z - cz, L = Math.hypot(dx, dy, dz) || 1;
    p.setXYZ(i, cx + dx / L * r, cy + dy / L * r, cz + dz / L * r);
  }
  g.computeVertexNormals(); return g;
}
type PartName = keyof ReturnType<typeof partGeometries>;
/** Parts drawn only for the nearest figures (within MID): too small to see beyond, so no simpler set is made. */
const NEAR_ONLY = new Set<string>(['glasses', 'headphones', 'cup']);
/** A second, third… draw from a figure's look for the renderer's own choices (cosmetic). */
const pick = (k: number, salt: number) => { const x = Math.sin(k * 7919.13 + salt * 12.9898) * 43758.5453; return x - Math.floor(x); };
/** How many of each part a figure can have. */
const PER: Partial<Record<PartName, number>> = { thigh: 2, shin: 2, upper: 2, fore: 2, hand: 2, bag: 2, rucksack: 2 };

/** Arms: the swing forward (about z), the roll in towards the body (about x), the elbow's bend, and a turn outwards
 *  (about y, for pointing). */
interface Arm { sw: number; roll: number; elbow: number; out: number }
const arm = (o: Arm, sw: number, roll: number, elbow: number, out = 0) => { o.sw = sw; o.roll = roll; o.elbow = elbow; o.out = out; };
const mixArm = (o: Arm, b: Arm, k: number) => { o.sw += (b.sw - o.sw) * k; o.roll += (b.roll - o.roll) * k; o.elbow += (b.elbow - o.elbow) * k; o.out += (b.out - o.out) * k; };
const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);

export interface CrowdFrame { track: Track; at: number }
export interface CrowdCar { group: THREE.Object3D; mid: number }
export interface CrowdUpdate {
  t: number; real: number; cam: THREE.Vector3;
  /** The platforms the sim's frames index, and the train's cars (their groups placed this frame). */
  frames: CrowdFrame[]; cars: CrowdCar[]; train: THREE.Object3D;
  /** How hard it's raining (0 to 1). */
  rain: number;
  /** Draw only the player's own figure and the other players: not the crowd (a walk or a bus, where the crowd isn't). */
  solo?: boolean;
}

export class CrowdView {
  readonly group = new THREE.Group();
  /** Each part's mesh and how many are drawn this frame: in full, and simpler (beyond MID). */
  private meshes = [new Map<PartName, THREE.InstancedMesh>(), new Map<PartName, THREE.InstancedMesh>()];
  private counts = [new Map<PartName, number>(), new Map<PartName, number>()];
  /** Which of those the figure being drawn uses. */
  private lod = 0;
  private list: CrowdEntry[] = [];
  // per figure (by id), eased between frames: walking, and the arms
  private walkK = new Float32Array(4096); private seen = new Float32Array(4096);
  private armR: Arm = { sw: 0, roll: 0, elbow: 0, out: 0 }; private armL: Arm = { sw: 0, roll: 0, elbow: 0, out: 0 }; private tmpArm: Arm = { sw: 0, roll: 0, elbow: 0, out: 0 };
  // scratch
  private W = new THREE.Matrix4(); private H = new THREE.Matrix4(); private N = new THREE.Matrix4(); private J = new THREE.Matrix4(); private K = new THREE.Matrix4();
  private L = new THREE.Matrix4(); private M = new THREE.Matrix4(); private G = new THREE.Matrix4();
  private Ci = new THREE.Matrix4(); private c = new THREE.Vector3();
  private q = new THREE.Quaternion(); private e = new THREE.Euler(0, 0, 0, 'XYZ'); private v = new THREE.Vector3(); private s = new THREE.Vector3(); private one = new THREE.Vector3(1, 1, 1);
  private tp: TrackPoint = { x: 0, z: 0, dx: 0, dz: 0 };
  private bright = 0.2;
  private colours: { avatarCoat: C[]; coat: C[]; brights: C[]; legs: C[]; hair: C[]; skin: C[]; scarf: C[]; bag: C[]; umbrella: C[]; caps: C[]; team: C; player: C; teamScarf: C; phone: C; bike: C; pushchair: C; glasses: C; headphones: C };
  /** What people wear and carry on the route's date (src/data/crowd.json's dress, by season). */
  private dress: Dress;
  private cap: number; private nearD: number; private farD: number;
  private pointT: number;
  private now = 0;
  /** How many were drawn last frame. */
  drawn = 0;
  /** Real players riding with this one (src/render/people/others.ts), where they are this frame: drawn first, in their own
   *  coat; on foot their frame is -1 and u, v are the route's x, z (yaw from the world's +x). The crowd's own 'player'
   *  trips only hold their seats, so they aren't drawn. */
  live: CrowdEntry[] = [];
  /** The player's own figure (src/render/people/avatar.ts), drawn first in their own look when set: one more instance of each part, no more draws. */
  me: CrowdEntry | null = null;

  constructor(scene: THREE.Scene, readonly crowd: Crowd, readonly unit: UnitSpec, readonly ground: Ground, opts: { quality: 'high' | 'low'; pointAt?: number; kit?: string[]; bright?: number }) {
    const low = opts.quality === 'low';
    this.cap = low ? 120 : 280; this.nearD = low ? 22 : 45; this.farD = low ? 140 : 240;
    this.pointT = opts.pointAt ?? NaN;
    const mat = soften(new THREE.MeshLambertMaterial({ vertexColors: true }), 0.45, 0.45);
    const umat = soften(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    // the parts in full, and with fewer segments for those beyond MID (one mesh a part for the whole crowd, either way)
    for (const [lod, geos] of [partGeometries(), partGeometries(0.5)].entries()) for (const name of Object.keys(geos) as PartName[]) {
      if (lod === 1 && (name === 'far' || NEAR_ONLY.has(name))) { geos[name].dispose(); continue; }
      const n = this.cap * (PER[name] ?? 1);
      const m = new THREE.InstancedMesh(geos[name], name === 'umbrella' ? umat : mat, n);
      m.count = 0; m.visible = false; m.frustumCulled = false; m.name = (lod ? 'crowd-mid-' : 'crowd-') + name;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.setColorAt(0, WHITE);
      this.meshes[lod]!.set(name, m); this.counts[lod]!.set(name, 0); this.group.add(m);
    }
    const list = (pre: string, n: number, fb: string) => Array.from({ length: n }, (_, i) => mapColor(`${pre}-${i + 1}`, fb));
    this.colours = {
      avatarCoat: list('avatar-coat', 8, '#c8553d'), coat: list('coat', 10, '#3b4a63'), brights: list('coat-bright', 8, '#d6322f'), legs: list('legs', 4, '#262a33'), hair: list('hair', 6, '#3a2b22'), skin: list('skin', 4, '#c68e63'),
      scarf: list('scarf', 4, '#a8323a'), bag: list('bag', 4, '#2b2a2a'), umbrella: list('umbrella', 3, '#1b1d22'), caps: list('cap', 3, '#1f2a44'),
      glasses: mapColor('glasses', '#18191b'), headphones: mapColor('headphones', '#202124'),
      team: mapColor('coat-team', '#6cabdd'), player: mapColor('player-coat', '#c8553d'), teamScarf: mapColor('scarf-team', '#f2f4f7'), phone: mapColor('phone', '#0d0e10'), bike: mapColor('bike', '#2d6f5a'), pushchair: mapColor('pushchair', '#2a2c31'),
    };
    // the share in bright coats and jackets: by the season, the weather and the region (src/render/regionlook.ts, crowdBright)
    this.bright = opts.bright ?? 0.2;
    // the club's colours from the culture packs on a match day (src/sim/packs.ts, matchFor): its coat and its scarf
    if (opts.kit?.[0]) this.colours.team = new THREE.Color(opts.kit[0]);
    if (opts.kit?.[1]) this.colours.teamScarf = new THREE.Color(opts.kit[1]);
    this.dress = crowd.dress;
    this.group.name = 'crowd';
    scene.add(this.group);
  }

  /** Draw everyone in sight at t. */
  update(o: CrowdUpdate): void {
    this.now += o.real;
    for (const c of this.counts) for (const k of c.keys()) c.set(k, 0);
    const list = o.solo ? NONE : this.crowd.at(o.t, this.list), un = this.unit, me = this.me, nMe = me ? 1 : 0;
    o.train.updateMatrixWorld();
    const ease = Math.min(1, o.real * 7);
    let drawn = 0;
    const live = this.live, nLive = live.length;
    for (let i = 0; i < nMe + nLive + list.length && drawn < this.cap; i++) {
      const e = i < nMe ? me! : i < nMe + nLive ? live[i - nMe]! : list[i - nMe - nLive]!;
      if (i >= nMe + nLive && e.role === 'player') continue;
      // where they stand, as a world matrix W facing the way they face
      if (e.where === 'train') {
        const car = o.cars[e.car]; if (!car) continue;
        let du = e.u - car.mid, dv = e.v;
        // sitting down from in front of the seat, not inside it
        const seat = e.seat >= 0 ? this.crowd.seats[e.car]?.[e.seat] : undefined;
        if (seat && e.sit < 1 && (e.phase === 'sitting' || e.phase === 'seated' || e.phase === 'rising' || e.phase === 'to-exit' || e.phase === 'stowing')) {
          const span = Math.abs(seat.v - un.aisleV) || 1, frac = clamp(1 - Math.abs(e.v - seat.v) / span, 0, 1);
          du += seat.facing * 0.3 * (1 - e.sit) * frac;
        }
        // standing where the camera is in this car, or just in front of it towards the car's end: stepped back behind it
        if (e.role === 'npc' && e.sit < 0.5 && !e.look.own) {
          this.c.copy(o.cam).applyMatrix4(this.Ci.copy(car.group.matrixWorld).invert());
          const d = Math.hypot(this.c.x - du, this.c.z - dv);
          const ahead = (du - this.c.x) * Math.sign(this.c.x) > 0;
          if ((d < MAKE_WAY || (ahead && d < MAKE_WAY_AHEAD)) && Math.abs(this.c.y - un.floor - 1.5) < 1.2) {
            // (along the car towards its middle: the passenger standing there faces out of the end or the door's window,
            // so behind them, out of the view)
            du = this.c.x + (this.c.x > 0 ? -1 : 1) * (MAKE_WAY + 0.3);
          }
        }
        this.L.compose(this.v.set(du, un.floor, dv), this.q.setFromAxisAngle(UP, e.yaw), this.one);
        this.W.multiplyMatrices(car.group.matrixWorld, this.L);
        // far cars draw no insides, and nor do we
        this.v.setFromMatrixPosition(this.W);
        if (this.v.distanceToSquared(o.cam) > 75 * 75) continue;
      } else if (e.frame < 0) {
        const dx = e.u - o.cam.x, dz = e.v - o.cam.z;
        if (dx * dx + dz * dz > this.farD * this.farD && !e.look.own) continue;
        this.W.compose(this.v.set(e.u, e.y ?? this.ground.railLevel(e.u, e.v) + PLATFORM + (e.dy ?? 0), e.v), this.q.setFromAxisAngle(UP, e.yaw), this.one);
      } else {
        const f = o.frames[e.frame]; if (!f) continue;
        const p = f.track.at(f.at + e.u, this.tp);
        const x = p.x - p.dz * e.v, z = p.z + p.dx * e.v;
        const dx = x - o.cam.x, dz = z - o.cam.z;
        if (dx * dx + dz * dz > this.farD * this.farD) continue;
        this.W.compose(this.v.set(x, this.ground.railLevel(p.x, p.z) + PLATFORM, z), this.q.setFromAxisAngle(UP, e.yaw + Math.atan2(-p.dz, p.dx)), this.one);
      }
      this.v.setFromMatrixPosition(this.W);
      const dist = this.v.distanceTo(o.cam);
      const slot = e.id & 4095;
      // eased walking, so a stop or a start isn't a snap
      if (this.now - this.seen[slot]! > 0.5) this.walkK[slot] = e.walking ? 1 : 0;
      this.seen[slot] = this.now;
      this.walkK[slot] = this.walkK[slot]! + ((e.walking ? 1 : 0) - this.walkK[slot]!) * ease;
      this.lod = dist > MID && !e.look.own ? 1 : 0;
      if (dist > this.nearD && e.sit < 0.5 && !e.look.own) this.drawFar(e);
      else this.drawNear(e, this.walkK[slot]!, o);
      drawn++;
    }
    this.drawn = drawn;
    for (let l = 0; l < 2; l++) for (const [k, m] of this.meshes[l]!) {
      const n = this.counts[l]!.get(k)!; m.count = n; m.visible = n > 0;
      if (n) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
    }
  }

  /** One instance of a part at M (copied), in a colour. */
  private put(name: PartName, m: THREE.Matrix4, c: C): void {
    const l = name === 'far' ? 0 : this.lod, mesh = this.meshes[l]!.get(name), counts = this.counts[l]!, n = counts.get(name) ?? 0;
    if (!mesh || n >= mesh.instanceMatrix.count) return;
    mesh.setMatrixAt(n, m); mesh.setColorAt(n, c); counts.set(name, n + 1);
  }
  /** out = parent × (translate, rotate XYZ, scale). */
  private joint(out: THREE.Matrix4, parent: THREE.Matrix4, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): THREE.Matrix4 {
    this.L.compose(this.v.set(x, y, z), this.q.setFromEuler(this.e.set(rx, ry, rz)), this.s.set(sx, sy, sz));
    return out.multiplyMatrices(parent, this.L);
  }

  private coatOf(e: CrowdEntry): C { const own = e.look.own; return own ? this.colours.avatarCoat[own.coat % 8]! : e.role === 'player' ? this.colours.player : e.look.colours ? this.colours.team : ((Math.imul(e.id + 17, 2654435761) >>> 0) / 4294967296 < this.bright ? this.colours.brights[e.look.coat % 8]! : this.colours.coat[e.look.coat % 10]!); }

  private drawFar(e: CrowdEntry): void {
    const lk = e.look, sc = lk.height / TALL;
    this.joint(this.M, this.W, 0, 0, 0, 0, 0, 0, sc * lk.build, sc, sc * lk.build); this.put('far', this.M, this.coatOf(e));
    this.joint(this.M, this.W, 0, (HIP + TORSO + 0.02) * sc, 0, 0, 0, 0, sc, sc, sc); this.put('head', this.M, this.colours.skin[lk.skin % 4]!);
  }

  private drawNear(e: CrowdEntry, wk: number, o: CrowdUpdate): void {
    const lk = e.look, C = this.colours, sc = lk.height / TALL, k = lk.k, now = this.now, ph = k * 40;
    const coat = this.coatOf(e), legs = C.legs[lk.legs % 4]!, skin = C.skin[lk.skin % 4]!;
    const inTrain = e.where === 'train', sit = e.sit, child = lk.age === 'child';
    const still = 1 - wk;
    // the stride: a step every 0.7 m of their height's worth
    const phase = (e.stride / (0.7 * sc)) * Math.PI, sw = Math.sin(phase) * wk, bob = Math.abs(Math.cos(phase)) * wk;
    // what they're doing with their hands, and where they look
    const lug = e.luggage, carrying = e.carry;
    const brolly = !inTrain && !e.covered && lk.umbrella && o.rain > 0.12 && !child && (lug === 'none' || lug === 'bag' || lug === 'rucksack');
    const windowSide = inTrain && e.seat >= 0 ? Math.sign(e.v - this.unit.aisleV) : 0;
    const winSeat = inTrain && e.seat >= 0 && this.crowd.seats[e.car]?.[e.seat]?.byWindow === true;
    const seatedNow = sit > 0.6;
    const viaduct = inTrain && Math.abs(o.t - this.pointT) < 14;
    const habit = (k * 7.13) % 1;   // a second draw from the look, for their habit
    // what else they wear and carry, by the season's odds (cosmetic draws from the look)
    const D = this.dress, adult = !child, near = this.lod === 0;
    const own = lk.own;   // a real player: what they chose, not the season's odds
    const glasses = near && (own ? own.glasses : pick(k, 1) < D.glasses * (lk.age === 'older' ? 1.9 : child ? 0.4 : 1));
    const phones = !own && near && adult && lk.age !== 'older' && pick(k, 2) < D.headphones;
    const baseball = own ? own.hat === 3 : lk.hat === 0 && !lk.colours && pick(k, 3) < D.cap * (lk.age === 'older' ? 0.3 : 1);
    const free = !inTrain && sit < 0.5 && lug !== 'bike' && lug !== 'pushchair';
    const coffee = !own && near && adult && free && pick(k, 4) < D.coffee;
    const walkPhone = !own && adult && free && !coffee && wk > 0.5 && pick(k, 5) < D.phone * 0.35;
    let usePhone = false, headYaw = 0, headPitch = 0, headRoll = 0, leanBack = 0.12 * sit - 0.05 * wk;
    const R = this.armR, Lf = this.armL;
    // the window's side in their own frame: +z is their right
    const winZ = Math.sign(windowSide * Math.cos(e.yaw));
    arm(R, 0.05 - sw * 0.38, -0.08, 0.15 + 0.25 * wk); arm(Lf, 0.05 + sw * 0.38, -0.08, 0.15 + 0.25 * wk);
    if (seatedNow) {
      arm(this.tmpArm, 0.5, 0.42, 0.8); mixArm(R, this.tmpArm, sit); mixArm(Lf, this.tmpArm, sit);
      const asleep = winSeat && habit > 0.8 && !child;
      if (child && viaduct) { const pt = winZ > 0 ? R : Lf; arm(pt, 1.35, 0, 0.1, 0.75); headYaw = -winZ * 1.1; }
      else if (asleep) { headRoll = winZ * 0.38; headPitch = -0.22; }
      else if (winSeat && (habit > 0.45 || viaduct)) headYaw = -winZ * (0.7 + 0.25 * Math.sin(now * 0.13 + ph));
      else if (habit < 0.45) { usePhone = true; arm(R, 0.12, 0.5, 1.2); arm(Lf, 0.12, 0.5, 1.15); headPitch = -0.5; }
      else headYaw = Math.sin(now * 0.2 + ph) * 0.4;
    } else if (wk < 0.5) {
      // standing still
      if (inTrain && e.phase === 'standing' && habit > 0.45 && lug !== 'bike' && lug !== 'pushchair') arm(R, 2.75, 0.12, 0.25);
      else if (brolly) arm(R, 0.55, 0.3, 1.45);
      else if (habit < 0.3 && lug !== 'pushchair') { usePhone = true; arm(R, 0.15, 0.5, 1.3); arm(Lf, 0.12, 0.5, 1.25); headPitch = -0.45; }
      else if (habit < 0.55 && !child) { arm(R, -0.12, -0.28, 0.55); arm(Lf, -0.12, -0.28, 0.55); }
      if (!usePhone && e.phase !== 'queueing' && e.phase !== 'boarding') headYaw = Math.sin(now * 0.31 + ph * 2) * 0.4 * still;
    } else if (brolly) arm(R, 0.55, 0.3, 1.45);
    if (walkPhone && !brolly && sit < 0.5 && wk >= 0.5) { usePhone = true; arm(R, 0.2, 0.45, 1.3); headPitch = -0.4; }
    if (coffee && !usePhone) arm(Lf, wk > 0.5 ? 0.12 : 0.22, 0.22, wk > 0.5 ? 1.15 : 1.4);
    if (carrying && lug === 'pushchair' && sit < 0.5) { arm(R, 0.85, 0.15, 0.35); arm(Lf, 0.85, 0.15, 0.35); }
    else if (carrying && lug === 'bike' && sit < 0.5) arm(R, 0.55, -0.1, 0.45);
    else if (carrying && lug === 'suitcase' && wk > 0.3 && sit < 0.5) arm(R, -0.4, -0.12, 0.05);
    if (e.reach > 0) { arm(this.tmpArm, 2.85, windowSide ? -0.2 : 0.1, 0.3); mixArm(R, this.tmpArm, e.reach); headPitch += 0.35 * e.reach; }

    // the body: root scaled to their height; the hips, the torso over them, the head
    this.joint(this.H, this.W, 0, 0, 0, 0, 0, 0, sc, sc, sc);
    const hipY = HIP + (SEAT_HIP / sc - HIP) * sit - bob * 0.025, hipX = -0.06 * sit / sc;
    const sway = still * (1 - sit) * Math.sin(now * 0.5 + ph) * 0.05;
    this.joint(this.N, this.H, hipX, hipY, 0, 0, sway, 0);                      // the hips
    this.joint(this.J, this.N, 0, 0, 0, 0, 0, leanBack);                         // the torso's frame
    this.joint(this.M, this.J, 0, 0, 0, 0, 0, 0, lk.build, 1, lk.build); this.put('torso', this.M, coat);
    // the head and what's on it
    this.joint(this.K, this.J, 0, TORSO, 0, headRoll, headYaw, headPitch);
    this.put('head', this.K, skin);
    const hairC = C.hair[lk.hair % 6]!, long = !child && lk.age !== 'older' && ((k * 13.7) % 1) < 0.42;
    if (lk.hat === 1) this.put('beanie', this.K, lk.colours ? C.teamScarf : own ? C.scarf[own.accent % 4]! : C.scarf[Math.floor(k * 31) % 4]!);
    else if (lk.hat === 2) this.put('flatCap', this.K, C.coat[(lk.coat + 3) % 10]!);
    else if (baseball) this.put('baseball', this.K, C.caps[(own ? own.accent : Math.floor(k * 37)) % 3]!);
    if (lk.hat !== 2 || long) this.put(long ? 'hairLong' : 'hairShort', this.K, hairC);
    if (glasses) this.put('glasses', this.K, C.glasses);
    if (phones) this.put('headphones', this.K, C.headphones);
    if (lk.scarf >= 0) { this.joint(this.M, this.J, 0, TORSO - 0.02, 0, 0, 0, 0, lk.build, 1, lk.build); this.put('scarf', this.M, lk.scarf === 9 ? C.teamScarf : C.scarf[lk.scarf % 4]!); }
    // legs: from the hips, swinging as they walk, bent to sit
    for (const side of [-1, 1]) {
      const swing = side * sw * 0.42, knee = -(0.06 + 0.5 * Math.max(0, Math.cos(phase + (side > 0 ? 0 : Math.PI)))) * wk;
      const tz = 1.45 * sit + swing * (1 - sit), kz = -1.45 * sit + knee * (1 - sit);
      this.joint(this.M, this.N, 0, 0, side * HIP_Z * lk.build, 0, 0, tz); this.put('thigh', this.M, legs);
      this.K.copy(this.M); this.joint(this.M, this.K, 0, -THIGH, 0, 0, 0, kz); this.put('shin', this.M, legs);
    }
    // arms: from the shoulders, the elbow, the hand
    for (const side of [-1, 1]) {
      const a = side > 0 ? R : Lf;
      this.joint(this.K, this.J, -0.01, TORSO - 0.04, side * SHOULDER * lk.build, side * a.roll, -side * a.out, a.sw); this.put('upper', this.K, coat);
      this.joint(this.M, this.K, 0, -UPPER, 0, 0, 0, a.elbow); this.put('fore', this.M, coat);
      this.joint(this.K, this.M, 0, -FORE, 0); this.put('hand', this.K, skin);
      if (side > 0) this.H.copy(this.K); else this.G.copy(this.K);   // each hand's frame, for what it holds
    }
    if (usePhone) { this.joint(this.M, this.H, 0.02, -0.06, -0.03, 0, 0, -0.4 + Math.sin(now * 0.7 + ph) * 0.05); this.put('phone', this.M, C.phone); }
    if (brolly) {
      // held upright whatever the arm does: from the hand's position, in the root's orientation
      this.v.setFromMatrixPosition(this.H); this.K.copy(this.W).setPosition(this.v);
      this.joint(this.M, this.K, 0, -0.05, 0, 0.06, 0, -0.08); this.put('umbrella', this.M, C.umbrella[Math.floor(k * 17) % 3]!);
    }
    if (coffee && !usePhone) {
      // a takeaway coffee in the left hand, held upright
      this.v.setFromMatrixPosition(this.G); this.K.copy(this.W).setPosition(this.v);
      this.joint(this.M, this.K, 0, -0.07 * sc, 0, 0, 0, 0, sc, sc, sc); this.put('cup', this.M, WHITE);
    }
    // what they carry
    const bagC = C.bag[(own ? own.accent : Math.floor(k * 23)) % 4]!;
    if (lug === 'bag' || lug === 'rucksack') {
      if (carrying) {
        if (lug === 'bag') { this.joint(this.M, this.J, 0.0, -0.02, 0.24 * lk.build, 0, 0, 0); this.put('bag', this.M, bagC); }
        else { this.joint(this.M, this.J, -0.2 * lk.build, 0.3, 0, 0, 0, leanBack * 0.2); this.put('rucksack', this.M, bagC); }
      } else if (inTrain && e.car >= 0) {
        // up on the rack over their seat
        const car = o.cars[e.car];
        if (car) {
          // lying on the rack (drawn as the rucksack's shape either way: a bag's strap would stand up)
          const side = Math.sign(e.v - this.unit.aisleV) || 1, flat = lug === 'bag' ? 0.75 : 1;
          this.L.compose(this.v.set(e.u - car.mid, this.unit.floor + this.unit.head + 0.2, side * (this.unit.inW - 0.26)), this.q.setFromEuler(this.e.set(0, 0, Math.PI / 2)), this.s.set(flat, flat, flat));
          this.M.multiplyMatrices(car.group.matrixWorld, this.L); this.put('rucksack', this.M, bagC);
        }
      }
    } else if (lug === 'suitcase' && carrying) {
      if (sit > 0.5) this.joint(this.M, this.W, 0.55, 0, 0, 0, Math.PI / 2, 0);
      else if (wk > 0.3) this.joint(this.M, this.W, -0.3 * sc, 0, 0.3 * sc, 0, 0, -0.45 * wk);
      else this.joint(this.M, this.W, 0.05, 0, 0.36 * sc, 0, 0, 0);
      this.put('suitcase', this.M, bagC);
    } else if (lug === 'bike' && carrying) { this.joint(this.M, this.W, 0.25, 0, 0.42 * sc, 0, 0, 0); this.put('bike', this.M, C.bike); }
    else if (lug === 'pushchair' && carrying) { this.joint(this.M, this.W, 0.78 * sc, 0, 0, 0, 0, 0); this.put('pushchair', this.M, C.pushchair); }
  }

  dispose(): void {
    for (const ms of this.meshes) for (const m of ms.values()) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); m.dispose(); }
    this.group.removeFromParent();
  }
}
const UP = new THREE.Vector3(0, 1, 0);
const NONE: CrowdEntry[] = [];
