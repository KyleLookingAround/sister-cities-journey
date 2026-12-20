// A unit built in Blender (the owner's trial, docs/ROADMAP.md R24; tools/models/build.mjs): its glTF, compressed with
// meshopt, loaded by three's own GLTFLoader and MeshoptDecoder (no runtime dependency) and put into the passenger's
// train in place of the procedural body, car by car, keeping everything the train does: its materials (the weather's
// glass and paint), where each car is placed, the doors opening on the platform side, the insides drawn only near, the
// seats in full only in the car the camera is in or beside. The unit's spec names its model (UnitSpec.model); the
// models in DEFAULT_MODELS are what every player sees (the owner, 18 December 2026, Q41), the procedural train standing in
// while one loads and for any unit with none; ?model=0 forces the procedural train, ?model=1 also draws a model still on
// trial (the sleeper's berth).
//
// The file's nodes (tools/models/class-323.py): cab-* and mid-* for a driving car (its cab at +x; the rear one turned
// round) and a middle car, pan-* for a middle car with a pantograph where the unit draws those apart (UnitSpec.pans),
// door-leaf and door-pane, one seat and a table one metre across. Their materials are named
// by the colour tokens (--map-<name>), turned into vertex colours here, so a livery stays data and each car draws in
// the same few calls as today's. The far file (<model>-far.glb, a quarter of the triangles) draws a car's shell beyond
// FAR m and the seats seen from another car.
import * as THREE from 'three';
import { mapColor } from '../palette.ts';
import { aboardGeometry, type TrainView } from './train.ts';
import { cabOf, liveryToken, seatsOf, type UnitSpec } from '../../sim/units.ts';

const FAR = 90;   // m: a car further from the camera than this draws its shell from the far file

/** The units built in Blender every player sees (the owner, 18 December 2026, on Q41: "Yes, switch on and build more"),
 *  each added once it passes the phone budget and the checks; a model not among them is still on trial (?model=1). */
export const DEFAULT_MODELS: ReadonlySet<string> = new Set(['class-323', 'class-390', 'rhb-capricorn', 'eurostar-e320', 'class-150', 'class-158', 'class-377', 'class-156', 'class-195', 'class-331', 'class-802', 'class-385', 'class-350', 'class-730', 'class-220', 'regiolis']);

/** Whether to draw a unit's Blender model: one of DEFAULT_MODELS, unless the page asks ?model=0 (the procedural train,
 *  for comparison and checks); with ?model=1, any unit's model, those on trial too. */
export const wantsModel = (spec: UnitSpec): boolean => {
  if (!spec.model) return false;
  const q = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('model') : null;
  return q === '0' ? false : q === '1' ? true : DEFAULT_MODELS.has(spec.model);
};

interface Parts { [name: string]: THREE.BufferGeometry }
const loaded = new Map<string, Promise<{ near: Parts; far: Parts }>>();

/** The shade baked into the inside's vertex colours, as the procedural train bakes its own (src/render/traffic/train.ts). */
function bake(nx: number, ny: number, nz: number, y: number, top: number): number {
  const up = Math.max(0, Math.min(1, y / top)), ao = 0.6 + 0.4 * Math.pow(up, 0.7);
  return ao * (ny > 0.5 ? 1.0 : ny < -0.5 ? 0.62 : 0.84 + 0.05 * nx + 0.03 * nz);
}

/** Every mesh under a node merged into one geometry in the node's frame: float positions, normals, uvs, and colours
 *  from the materials' token names. */
function merged(root: THREE.Object3D, name: string, tok: (n: string) => string): THREE.BufferGeometry {
  const node = root.getObjectByName(name); if (!node) throw new Error(`unit model: no ${name}`);
  const P: number[] = [], N: number[] = [], U: number[] = [], C: number[] = [], I: number[] = [];
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert(), m = new THREE.Matrix4(), nm = new THREE.Matrix3(), v = new THREE.Vector3();
  node.traverse(o => {
    const mesh = o as THREE.Mesh; if (!mesh.isMesh) return;
    m.multiplyMatrices(inv, mesh.matrixWorld); nm.getNormalMatrix(m);
    const g = mesh.geometry, pos = g.getAttribute('position'), nrm = g.getAttribute('normal'), uv = g.getAttribute('uv');
    const mat = mesh.material as THREE.MeshStandardMaterial, c = mapColor(tok(mat.name), '#' + mat.color.getHexString()), base = P.length / 3;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m); P.push(v.x, v.y, v.z);
      if (nrm) { v.fromBufferAttribute(nrm, i).applyMatrix3(nm).normalize(); N.push(v.x, v.y, v.z); } else N.push(0, 1, 0);
      U.push(uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0); C.push(c.r, c.g, c.b);
    }
    const idx = g.getIndex();
    if (idx) for (let i = 0; i < idx.count; i++) I.push(base + idx.getX(i)); else for (let i = 0; i < pos.count; i++) I.push(base + i);
  });
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); out.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); out.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  out.setIndex(I); out.computeBoundingSphere(); return out;
}

/** The model's parts, near and far, in a livery, loaded once a page for each. */
function load(model: string, livery: UnitSpec['livery']): Promise<{ near: Parts; far: Parts }> {
  const key = `${model}|${livery.body}`, tok = (n: string): string => liveryToken(n, livery);
  let p = loaded.get(key);
  if (!p) {
    p = (async () => {
      const [{ GLTFLoader }, { MeshoptDecoder }] = await Promise.all([import('three/examples/jsm/loaders/GLTFLoader.js'), import('three/examples/jsm/libs/meshopt_decoder.module.js')]);
      const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
      const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
      const read = async (file: string): Promise<Parts> => {
        const gltf = await loader.loadAsync(`${base}models/${file}`), root = gltf.scene; root.updateMatrixWorld(true);
        const parts: Parts = {};
        root.traverse(o => { if (o.name && /^(cab|mid|pan|door)-[a-z]+$|^(seat|table)$/.test(o.name) && !parts[o.name]) parts[o.name] = merged(root, o.name, tok); });
        // the loader's own geometry and materials are copied out; let them go
        root.traverse(o => { const mesh = o as THREE.Mesh; if (mesh.isMesh) { mesh.geometry.dispose(); (mesh.material as THREE.Material).dispose(); } });
        return parts;
      };
      const [near, far] = await Promise.all([read(`${model}.glb`), read(`${model}-far.glb`)]);
      return { near, far };
    })();
    loaded.set(key, p);
  }
  return p;
}

/** Join geometries, each moved by its matrix, into one; colours multiplied by `shade` where given. */
function join(items: { g: THREE.BufferGeometry; m: THREE.Matrix4 }[], shade?: (n: THREE.Vector3, p: THREE.Vector3) => number): THREE.BufferGeometry {
  const P: number[] = [], N: number[] = [], U: number[] = [], C: number[] = [], I: number[] = [];
  const v = new THREE.Vector3(), n = new THREE.Vector3(), nm = new THREE.Matrix3();
  for (const { g, m } of items) {
    nm.getNormalMatrix(m);
    const pos = g.getAttribute('position'), nrm = g.getAttribute('normal'), uv = g.getAttribute('uv'), col = g.getAttribute('color'), idx = g.getIndex()!, base = P.length / 3;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m); n.fromBufferAttribute(nrm, i).applyMatrix3(nm).normalize();
      P.push(v.x, v.y, v.z); N.push(n.x, n.y, n.z); U.push(uv.getX(i), uv.getY(i));
      const k = shade ? shade(n, v) : 1; C.push(col.getX(i) * k, col.getY(i) * k, col.getZ(i) * k);
    }
    for (let i = 0; i < idx.count; i++) I.push(base + idx.getX(i));
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); out.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); out.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  out.setIndex(I); out.computeBoundingSphere(); return out;
}

/** A model's parts, near and far, once loaded. */
export type ModelParts = { near: Parts; far: Parts };

/** The unit's model files, loaded (once a page), or null where they won't load: the procedural train stays. */
export async function loadModel(spec: UnitSpec): Promise<ModelParts | null> {
  if (!spec.model) return null;
  try { return await load(spec.model, spec.livery); } catch (e) { console.warn('unit model:', e); return null; }
}

/** Put a loaded model into the train in place of its procedural body; true when it's in. The page does it where the
 *  swap can't be seen (src/page/trip.ts). */
export function applyModel(train: TrainView, parts: ModelParts): boolean {
  const spec = train.spec; if (!spec.model || !train.group.parent) return false;   // (replaced while it loaded)
  const { near, far } = parts, mine: THREE.BufferGeometry[] = [], I = new THREE.Matrix4(), turn = new THREE.Matrix4().makeRotationY(Math.PI);
  const warm = mapColor('cabin-warm', '#fff1dc'), w = (warm.r + warm.g + warm.b) / 3;
  const keep = <T extends THREE.BufferGeometry>(g: T): T => { mine.push(g); return g; };
  // shared by every car: the door's leaf and pane, the seat near and far
  const seatShade = (n: THREE.Vector3, p: THREE.Vector3) => bake(n.x, n.y, n.z, p.y, spec.ceiling) * w;
  const leaf = keep(join([{ g: near['door-leaf']!, m: I }])), pane = keep(join([{ g: near['door-pane']!, m: I }]));
  const seatNear = keep(join([{ g: near['seat']!, m: I }], seatShade)), seatFar = keep(join([{ g: far['seat']!, m: I }], seatShade));
  const cloth = mapColor(spec.livery.seat, '#4a5666'), leather = mapColor('seat-first', '#3d3f45'), white = new THREE.Color(1, 1, 1);
  const firstTint = new THREE.Color(Math.min(2, leather.r / Math.max(0.02, cloth.r)), Math.min(2, leather.g / Math.max(0.02, cloth.g)), Math.min(2, leather.b / Math.max(0.02, cloth.b)));
  for (const [k, car] of train.cars.entries()) {
    const cab = cabOf(spec, k), m = cab === -1 ? turn : I;
    const pre = cab ? 'cab' : spec.pans?.includes(k) && near['pan-shell'] ? 'pan' : 'mid';
    const byName = (n: string) => car.group.getObjectByName(n) as THREE.Mesh;
    const part = (src: Parts, n: string) => src[`${pre}-${n}`];
    // the shell: near, and the far file's beyond FAR m (one drawn at a time)
    const shell = byName('shell'), nearShell = keep(join([{ g: part(near, 'shell')!, m }])), farShell = keep(join([{ g: part(far, 'shell')!, m }]));
    const lod = new THREE.LOD(); lod.name = 'shell';
    const farMesh = new THREE.Mesh(farShell, shell.material); farMesh.castShadow = shell.castShadow; farMesh.receiveShadow = shell.receiveShadow;
    shell.geometry = nearShell; shell.name = 'shell-near'; farMesh.name = 'shell-far';
    car.group.remove(shell); lod.addLevel(shell, 0); lod.addLevel(farMesh, FAR); car.group.add(lod);
    // the inside, with the tables at their bays, shaded as the procedural train's is
    const seats = seatsOf(spec, k), tables: { g: THREE.BufferGeometry; m: THREE.Matrix4 }[] = [], tabled = new Set<number>();
    for (const st of seats) if (st.table && st.facing === 1) {
      const c = st.u + 0.7, key = Math.round(c * 10) * (st.v < spec.aisleV ? -1 : 1); if (tabled.has(key)) continue; tabled.add(key);
      const left = st.v < spec.aisleV, za = left ? -spec.inW + 0.02 : spec.aisleV + 0.24, zb = left ? spec.aisleV - 0.24 : spec.inW - 0.02;
      tables.push({ g: near['table']!, m: new THREE.Matrix4().makeTranslation(c, spec.floor, (za + zb) / 2).multiply(new THREE.Matrix4().makeScale(1, 1, zb - za)) });
    }
    const shade = (n: THREE.Vector3, p: THREE.Vector3) => bake(n.x, n.y, n.z, p.y - spec.floor, spec.ceiling) * w;
    // the cab's back wall's door (its window into the cab: tools/models/kit.py cab_door), and where it stands along the
    // car, its saloon face, for the check that the sim's end spot is in front of it (cabIn, src/sim/units.ts)
    const door = cab ? part(near, 'door') : undefined;
    // and the car's places on board, drawn by rule over the model's inside (UnitSpec.aboard: a café's counter, a galley's
    // wall), shaded as it is
    const extra = aboardGeometry(spec, k); if (extra) mine.push(extra);
    byName('inside').geometry = keep(join([{ g: part(near, 'inside')!, m }, ...(door ? [{ g: door, m }] : []), ...tables, ...(extra ? [{ g: extra, m: I }] : [])], shade));
    if (door) { door.computeBoundingBox(); car.group.userData.cabDoor = cab * door.boundingBox!.min.x; } else delete car.group.userData.cabDoor;
    byName('glass').geometry = keep(join([{ g: part(near, 'glass')!, m }]));
    // the windscreen, dark from outside and seen through from inside (Train.openCab): the model's own where it has one;
    // else the procedural train's goes, the model's shell drawing it
    const scr = part(near, 'screen');
    if (scr && cab) {
      if (!car.screen) { car.screen = new THREE.Mesh(scr, shell.material); car.screen.name = 'windscreen'; car.group.add(car.screen); }
      car.screen.geometry = keep(join([{ g: scr, m }]));
    } else if (car.screen) { car.group.remove(car.screen); car.screen = null; }
    const lamp = cab === 1 ? part(near, 'head') : cab === -1 ? part(near, 'tail') : undefined;
    byName('head-lamps').geometry = keep(join([{ g: part(near, 'lights')!, m }, ...(lamp ? [{ g: lamp, m }] : [])]));
    // the seats, one instanced draw each, from the sim's own seat list; the far file's for the plainer ones
    const place = seats.map(st => new THREE.Matrix4().makeTranslation(st.u, spec.floor, st.v).multiply(st.facing < 0 ? turn : I));
    const instanced = (g: THREE.BufferGeometry, old: THREE.Mesh, name: string) => {
      const im = new THREE.InstancedMesh(g, old.material, place.length);
      place.forEach((mx, i) => im.setMatrixAt(i, mx)); im.computeBoundingSphere(); im.name = name; im.visible = old.visible;
      // (first class's seats in its own colour: the model's seat cloth turned to it, by the colours' ratio)
      if (seats.some(st => st.first)) seats.forEach((st, i) => im.setColorAt(i, st.first ? firstTint : white));
      car.group.remove(old); car.group.add(im); return im;
    };
    const fullSeats = instanced(seatNear, car.seats, 'seats'), loSeats = instanced(seatFar, car.seatsLo, 'seats-far');
    car.inside[car.inside.indexOf(car.seats)] = fullSeats; car.seats = fullSeats; car.seatsLo = loSeats;
    // the door leaves and their panes: the same instances, opened by the train as before
    car.leaves.geometry = leaf; car.panes.geometry = pane;
  }
  // (the procedural train's far seats aren't wanted now: the model's own are instanced, so their building stops)
  train.dropFarSeats();
  train.group.addEventListener('removed', () => { for (const g of mine) g.dispose(); });
  train.group.userData.model = spec.model;
  return true;
}

