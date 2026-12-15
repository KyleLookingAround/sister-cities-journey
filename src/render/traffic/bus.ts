// Buses and coaches, from the sim's numbers (src/sim/bus.ts's BusSpec): a 2020s low-floor double-decker in the Bee
// Network's yellow for the 192, or a white touring coach signed "Rail Replacement". Stand-in models from memory, not
// drawings. Outside: the body with its window bands, the big upper-deck front window, the destination blind (crisp
// canvas lettering), the black skirt, wheels, and doors that slide open at the kerb. Inside (drawn only near the
// camera): floors, lined walls, the ceilings, rows of seats in moquette colours, the yellow poles and red bell pushes,
// the stairs behind the driver with a hole in the top deck's floor, the grab rail across the front window, a driver,
// a few cosmetic passengers, and the "Bus stopping" sign that lights when the bell's been rung. Also the stops along a
// bus leg: a pole, its flag and a glass shelter at each, a red "Rail Replacement" board at a coach's. One merged mesh a
// material; nothing allocates per frame.
import * as THREE from 'three';
import { mapColor } from '../palette.ts';
import { glassy, selfLit } from '../materials.ts';
import { LANE, type BusSpec } from '../../sim/bus.ts';
import type { BusLegDef } from '../../sim/types.ts';
import type { Track } from '../../sim/route.ts';
import { toXZ } from '../../sim/geo.ts';

type C = THREE.Color;
const col = (name: string, fb: string) => mapColor(name, fb);

/** A merged buffer of coloured boxes. */
class Boxes {
  P: number[] = []; N: number[] = []; Cl: number[] = []; U: number[] = [];
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, c: C, shade = true): void {
    if (x1 <= x0 || y1 <= y0 || z1 <= z0) return;
    const f: [number[][], number[]][] = [
      [[[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1]], [[[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1]],
      [[[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0]], [[[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0]],
      [[[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0]], [[[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0]],
    ];
    for (const [q, n] of f) {
      const k = shade ? (n[1]! > 0.5 ? 1 : n[1]! < -0.5 ? 0.7 : 0.86 + 0.06 * n[0]!) : 1;
      for (const i of [0, 1, 2, 0, 2, 3]) { const p = q[i]!; this.P.push(p[0]!, p[1]!, p[2]!); this.N.push(n[0]!, n[1]!, n[2]!); this.Cl.push(c.r * k, c.g * k, c.b * k); this.U.push(i === 1 || i === 2 ? 1 : 0, i >= 2 ? 1 : 0); }
    }
  }
  /** A flat quad facing +n, given its four corners in order. */
  quad(a: number[], b: number[], c: number[], d: number[], n: number[], cl: C): void {
    const q = [a, b, c, d], uv = [[0, 0], [1, 0], [1, 1], [0, 1]];
    for (const i of [0, 1, 2, 0, 2, 3]) { const p = q[i]!; this.P.push(p[0]!, p[1]!, p[2]!); this.N.push(n[0]!, n[1]!, n[2]!); this.Cl.push(cl.r, cl.g, cl.b); this.U.push(uv[i]![0]!, uv[i]![1]!); }
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.Cl, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.U, 2));
    return g;
  }
}

/** A destination blind or a sign: orange lettering on black (or white on red), drawn once on a canvas. */
function signTexture(lines: string[], fg: string, bg: string, w = 512, h = 96): THREE.Texture {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const x = cv.getContext('2d')!;
  x.fillStyle = bg; x.fillRect(0, 0, w, h);
  x.fillStyle = fg; x.textBaseline = 'middle';
  const [a = '', b = ''] = lines;
  if (b) {
    x.font = `bold ${Math.round(h * 0.62)}px system-ui, sans-serif`; x.textAlign = 'left'; x.fillText(a, h * 0.18, h / 2);
    const aw = x.measureText(a).width + h * 0.4;
    let fs = Math.round(h * 0.4); x.font = `600 ${fs}px system-ui, sans-serif`;
    while (x.measureText(b).width > w - aw - 10 && fs > 10) { fs--; x.font = `600 ${fs}px system-ui, sans-serif`; }
    x.fillText(b, aw, h / 2);
  } else {
    let fs = Math.round(h * 0.55); x.font = `bold ${fs}px system-ui, sans-serif`; x.textAlign = 'center';
    while (x.measureText(a).width > w - 16 && fs > 10) { fs--; x.font = `bold ${fs}px system-ui, sans-serif`; }
    x.fillText(a, w / 2, h / 2);
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

const hashF = (i: number, k: number) => { const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return s - Math.floor(s); };   // cosmetic

export class BusView {
  readonly group = new THREE.Group();
  readonly body: THREE.Group = new THREE.Group();
  readonly spec: BusSpec;
  private inside: THREE.Object3D[] = [];
  private leaves: THREE.Mesh[] = []; private leafHome: number[] = [];
  private stopOn: THREE.Mesh | null = null;
  private mats: THREE.Material[] = []; private geos: THREE.BufferGeometry[] = []; private texs: THREE.Texture[] = [];
  private a = { x: 0, z: 0, dx: 0, dz: 0 }; private b = { x: 0, z: 0, dx: 0, dz: 0 };

  constructor(spec: BusSpec, leg: BusLegDef, env: THREE.Texture | null, shadows: boolean) {
    this.spec = spec; this.group.name = 'bus'; this.group.add(this.body); this.body.rotation.order = 'YZX';
    const coach = spec.kind === 'coach', dd = spec.kind === 'double-decker';
    const L = spec.length, hw = spec.halfW, x0 = -L / 2, x1 = L / 2;
    const paint = coach ? col('coach-body', '#eef0f2') : col('bus-bee', '#f6c200'), band = coach ? col('coach-band', '#2c5aa8') : col('bus-skirt', '#1d1e21');
    const skirt = col('bus-skirt', '#1d1e21'), roofC = col('bus-roof', '#e9e6dc'), dark = col('bus-glass', '#22303b');
    const wall = col('bus-wall', '#d9d6cf'), ceil = col('bus-ceiling', '#f1efe9'), floorC = col('bus-floor', '#5a5e66');
    const seatC = coach ? col('coach-seat', '#41455a') : col('bus-seat', '#3a4a6e'), seat2 = coach ? col('coach-seat', '#41455a') : col('bus-seat-2', '#f6c200');
    const pole = col('bus-pole', '#f2c400'), bell = col('bus-bell', '#d23a2e');
    const fl = spec.floor, top = dd ? 4.3 : coach ? 3.55 : 3.05;
    // window bands: [sill, head] a deck
    const decks: [number, number][] = dd ? [[1.15, 2.05], [2.8, 3.9]] : coach ? [[1.95, 3.15]] : [[1.1, 2.4]];
    const shell = new Boxes(), lining = new Boxes(), seats = new Boxes(), glass = new Boxes(), lamps = new Boxes();
    const T = 0.06;
    // ---- outside ----
    shell.box(x0 + 0.15, x1 - 0.1, 0.28, 0.62, -hw, hw, skirt);
    if (coach) shell.box(x0 + 0.1, x1 - 0.05, 0.62, decks[0]![0], -hw, hw, paint);   // the coach's tall lower body (lockers)
    else shell.box(x0 + 0.1, x1 - 0.05, 0.62, decks[0]![0], -hw, -hw + T, paint), shell.box(x0 + 0.1, x1 - 0.05, 0.62, decks[0]![0], hw - T, hw, paint);
    if (coach) shell.box(x0 + 0.1, x1 - 0.05, 1.2, 1.38, -hw - 0.005, hw + 0.005, band);
    const doorsAt = [{ u: spec.entry, w: coach ? 0.95 : 1.15 }, ...(spec.exit !== spec.entry ? [{ u: spec.exit, w: 1.2 }] : [])];
    const inDoor = (x: number) => doorsAt.some(d => Math.abs(x - d.u) < d.w / 2 + 0.02);
    decks.forEach(([sill, head], k) => {
      const next = decks[k + 1]?.[0] ?? top - 0.05;
      // pillars between the windows, both sides; the band above
      for (let x = x0 + 0.5; x <= x1 - 0.6; x += 1.35) for (const s of [-1, 1]) if (!(s < 0 && k === 0 && inDoor(x))) shell.box(x - 0.07, x + 0.07, sill, head, s < 0 ? -hw : hw - T, s < 0 ? -hw + T : hw, paint);
      for (const s of [-1, 1]) shell.box(x0 + 0.1, x1 - 0.05, head, next, s < 0 ? -hw : hw - T, s < 0 ? -hw + T : hw, paint);
      // the window glass, sides
      for (const s of [-1, 1]) glass.box(x0 + 0.3, x1 - 0.35, sill, head, s * hw - 0.012, s * hw + 0.012, dark, false);
      // the lining inside, under and over the windows
      for (const s of [-1, 1]) { lining.box(x0 + 0.2, x1 - 0.2, (k ? decks[k - 1]![1] + 0.15 : fl), sill, s < 0 ? -hw + T : hw - T - 0.04, s < 0 ? -hw + T + 0.04 : hw - T, wall); }
    });
    // the lower deck's doorways: panels round them, the leaves themselves are their own meshes
    for (const d of doorsAt) { shell.box(d.u - d.w / 2 - 0.08, d.u - d.w / 2, 0.62, decks[0]![1], -hw, -hw + T, paint); shell.box(d.u + d.w / 2, d.u + d.w / 2 + 0.08, 0.62, decks[0]![1], -hw, -hw + T, paint); }
    // front: the windscreen(s), the destination blind, the lower panel and lamps
    const fx = x1 - 0.05;
    shell.box(fx - 0.06, fx, 0.28, coach ? 1.5 : 0.95, -hw, hw, paint);
    glass.box(fx - 0.03, fx + 0.01, coach ? 1.5 : 0.95, dd ? 2.15 : coach ? 3.2 : 2.5, -hw + 0.06, hw - 0.06, dark, false);
    for (const z of [-hw + 0.03, hw - 0.03]) shell.box(fx - 0.07, fx, 0.28, top - 0.05, z - 0.03, z + 0.03, paint);
    if (dd) {
      shell.box(fx - 0.06, fx, 2.15, 2.65, -hw, hw, skirt);                 // the blind's case
      glass.box(fx - 0.03, fx + 0.01, 2.65, 3.98, -hw + 0.06, hw - 0.06, dark, false);   // the upper deck's front window
      shell.box(fx - 0.06, fx, 3.98, top - 0.05, -hw, hw, paint);
    } else shell.box(fx - 0.06, fx, coach ? 3.2 : 2.5, top - 0.05, -hw, hw, paint);
    for (const z of [-hw + 0.3, hw - 0.3]) lamps.box(fx - 0.02, fx + 0.02, 0.45, 0.62, z - 0.18, z + 0.18, col('headlight', '#fff6dd'), false);
    // rear
    shell.box(x0 + 0.05, x0 + 0.12, 0.28, top - 0.05, -hw, hw, paint);
    lamps.box(x0 + 0.02, x0 + 0.05, 0.9, 1.25, -hw + 0.1, -hw + 0.3, col('tail', '#ff3b2f'), false); lamps.box(x0 + 0.02, x0 + 0.05, 0.9, 1.25, hw - 0.3, hw - 0.1, col('tail', '#ff3b2f'), false);
    // roof
    shell.box(x0 + 0.05, x1 - 0.02, top - 0.07, top, -hw, hw, roofC);
    // wheels
    const wheel = new THREE.CylinderGeometry(0.5, 0.5, 0.3, 18).rotateX(Math.PI / 2);
    const wm = new THREE.MeshLambertMaterial({ color: skirt });
    const wheels = new THREE.InstancedMesh(wheel, wm, 4); const m = new THREE.Matrix4();
    [[x1 - 2.6, -hw + 0.15], [x1 - 2.6, hw - 0.15], [x0 + 2.6, -hw + 0.15], [x0 + 2.6, hw - 0.15]].forEach(([x, z], i) => { m.makeTranslation(x!, 0.5, z!); wheels.setMatrixAt(i, m); });
    this.geos.push(wheel); this.mats.push(wm); this.body.add(wheels);

    // ---- inside ----
    const upperFloor = spec.upper;
    lining.box(x0 + 0.15, x1 - 0.1, fl - 0.05, fl, -hw + T, hw - T, floorC);
    if (dd) {
      // the top deck's floor, with the stairwell left open; the lower deck's ceiling under it
      const sx0 = (spec.stairs?.u ?? 3) - 1.75, sx1 = (spec.stairs?.u ?? 3) + 0.45, sz0 = 0.05;
      lining.box(x0 + 0.15, sx0, upperFloor - 0.12, upperFloor, -hw + T, hw - T, floorC);
      lining.box(sx1, x1 - 0.1, upperFloor - 0.12, upperFloor, -hw + T, hw - T, floorC);
      lining.box(sx0, sx1, upperFloor - 0.12, upperFloor, -hw + T, sz0, floorC);
      lining.box(x0 + 0.15, x1 - 0.1, upperFloor - 0.16, upperFloor - 0.12, -hw + T, hw - T, ceil);
      // the stairs: steps rising towards the back, against the offside wall
      const st = spec.stairs!, n = 11;
      for (let i = 0; i < n; i++) { const xs = st.u + 0.4 - (i + 1) * (2.0 / n), y = fl + (i + 1) * ((upperFloor - fl) / n); lining.box(xs, xs + 2.0 / n + 0.02, fl, y, sz0 + 0.02, hw - T, floorC); }
      seats.box(sx0, sx1, upperFloor + 0.85, upperFloor + 0.9, sz0 - 0.02, sz0 + 0.02, pole);       // the rail round the stairwell
      seats.box(sx0 - 0.02, sx0 + 0.02, upperFloor, upperFloor + 0.9, sz0 - 0.02, sz0 + 0.02, pole);
    }
    lining.box(x0 + 0.15, x1 - 0.1, top - 0.2, top - 0.15, -hw + T, hw - T, ceil);
    // the grab rail across the top deck's front window, and its ledge
    const frontY = dd ? upperFloor : fl;
    seats.box(fx - 0.45, fx - 0.08, frontY + 0.55, frontY + 0.62, -hw + T, hw - T, wall);
    seats.box(fx - 0.33, fx - 0.29, frontY + 0.92, frontY + 0.96, -hw + 0.12, hw - 0.12, dd ? pole : wall);
    // rows of seats, two and two, from the front back
    const pitch = coach ? 0.82 : 0.76, row0 = spec.seat.u, deckY = spec.seat.upper ? upperFloor : fl;
    const seatAt = (x: number, z: number, y: number, c: C, c2: C) => {
      seats.box(x - 0.22, x + 0.22, y + 0.38, y + 0.48, z - 0.22, z + 0.22, c);       // cushion
      seats.box(x - 0.3, x - 0.2, y + 0.4, y + (coach ? 1.18 : 1.02), z - 0.22, z + 0.22, c);   // back
      seats.box(x - 0.31, x - 0.21, y + (coach ? 1.0 : 0.88), y + (coach ? 1.18 : 1.02), z - 0.2, z + 0.2, c2);
      seats.box(x - 0.05, x + 0.05, y, y + 0.38, z - 0.05, z + 0.05, floorC);
    };
    const rows: number[] = []; for (let x = row0; x > x0 + 0.8; x -= pitch) rows.push(x);
    rows.forEach((x, i) => {
      for (const z of [-0.78, -0.33, 0.33, 0.78].map(v => v * (hw / 1.275))) {
        if (dd && spec.stairs && x > spec.stairs.u - 1.9 && x < spec.stairs.u + 0.6 && z > 0) continue;    // over the stairwell
        seatAt(x, z, deckY, seatC, seat2);
      }
      // a pole and a bell push every few rows, on the aisle side of the seat backs
      if (i % 3 === 1) for (const z of [-0.11, 0.11]) { seats.box(x - 0.34, x - 0.3, deckY, deckY + (coach ? 2 : 1.8), z - 0.02, z + 0.02, coach ? wall : pole); seats.box(x - 0.36, x - 0.28, deckY + 1.1, deckY + 1.16, z - 0.03, z + 0.03, bell); }
    });
    if (dd) {
      // the lower deck: seats behind the middle door, the space for a wheelchair or a buggy by it, poles at the doors
      for (let x = spec.exit - 1.1; x > x0 + 0.8; x -= 0.78) for (const z of [-0.78, -0.33, 0.33, 0.78]) seatAt(x, z, fl, seatC, seat2);
      for (const d of doorsAt) seats.box(d.u - 0.02, d.u + 0.02, fl, upperFloor - 0.16, -0.35, -0.31, pole);
      seats.box(spec.entry - 0.65, spec.entry - 0.6, fl, upperFloor - 0.16, -0.02, 0.02, pole);
      // the driver's cab, front right, and the ticket machine by the door
      lining.box(x1 - 1.55, x1 - 0.1, fl, fl + 1.25, 0.05, hw - T, col('bus-skirt', '#1d1e21'));
      lining.box(spec.entry - 0.5, spec.entry - 0.3, fl + 0.9, fl + 1.35, -0.25, -0.05, col('bus-floor', '#5a5e66'));
    }
    // a driver and a few passengers (cosmetic, fixed by the seat's place)
    const coat = [col('coat-1', '#3b4a63'), col('coat-2', '#6e4a3f'), col('coat-3', '#4c5a46'), col('coat-4', '#6a6c70'), col('coat-6', '#2b2d31')];
    const skin = [col('skin-1', '#f0c9a8'), col('skin-2', '#c68e63'), col('skin-3', '#8d5a3b')];
    const person = (x: number, z: number, y: number, i: number) => {
      const c = coat[i % coat.length]!, s = skin[i % skin.length]!;
      seats.box(x - 0.18, x + 0.12, y + 0.45, y + 1.05, z - 0.2, z + 0.2, c); seats.box(x - 0.08, x + 0.14, y + 1.08, y + 1.32, z - 0.1, z + 0.1, s);
      seats.box(x + 0.05, x + 0.4, y + 0.42, y + 0.56, z - 0.18, z + 0.18, c);
    };
    person(x1 - 0.95, 0.62, fl, 4);
    rows.forEach((x, i) => { for (const [k, z] of [-0.78, -0.33, 0.33, 0.78].entries()) { if (i === 0 && z < 0) continue; if (hashF(i, k) < (coach ? 0.32 : 0.22) && !(dd && spec.stairs && x > spec.stairs.u - 1.9 && x < spec.stairs.u + 0.6 && z > 0)) person(x, z, deckY, i + k); } });
    // the "Bus stopping" sign at the front of the top deck (or over the coach's windscreen), and the ceiling lights
    for (let x = x0 + 1; x < x1 - 0.8; x += 2.2) for (const z of [-0.75, 0.75]) lamps.box(x - 0.5, x + 0.5, top - 0.22, top - 0.2, z - 0.06, z + 0.06, col('cabin-light', '#fff3d9'), false);
    if (dd) for (let x = x0 + 1; x < x1 - 0.8; x += 2.2) for (const z of [-0.75, 0.75]) lamps.box(x - 0.5, x + 0.5, upperFloor - 0.18, upperFloor - 0.16, z - 0.06, z + 0.06, col('cabin-light', '#fff3d9'), false);

    const shellMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.1, envMap: env, envMapIntensity: 0.6, side: THREE.DoubleSide });
    const insideMat = selfLit(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    const glassMat = glassy(new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.22, roughness: 0.05, metalness: 0.3, envMap: env, envMapIntensity: 1, depthWrite: false, side: THREE.DoubleSide }));
    const lampMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    this.mats.push(shellMat, insideMat, glassMat, lampMat);
    const add = (b: Boxes, mat: THREE.Material, inner = false, cast = false) => { const g = b.build(); this.geos.push(g); const me = new THREE.Mesh(g, mat); me.castShadow = cast && shadows; this.body.add(me); if (inner) this.inside.push(me); return me; };
    add(shell, shellMat, false, true); add(lining, insideMat, true); add(seats, insideMat, true); add(lamps, lampMat);
    const gm = add(glass, glassMat); gm.renderOrder = 2;

    // the destination blind front and side, and the stop sign
    const svc = leg.service;
    const dest = coach ? signTexture(['Rail Replacement'], '#ffffff', '#e2231a') : signTexture([svc.route, svc.headsign.replace(/^Manchester /, '')], '#ffb000', '#111214');
    this.texs.push(dest);
    const blindMat = new THREE.MeshBasicMaterial({ map: dest, toneMapped: false }); this.mats.push(blindMat);
    const blindG = new THREE.PlaneGeometry(coach ? 1.4 : 2.0, coach ? 0.32 : 0.38).rotateY(Math.PI / 2); this.geos.push(blindG);
    const blind = new THREE.Mesh(blindG, blindMat); blind.position.set(fx + 0.012, dd ? 2.4 : coach ? 2.95 : 2.25, 0); this.body.add(blind);
    if (coach) { const b2 = new THREE.Mesh(blindG, blindMat); b2.position.set(fx - 0.15, 2.0, -0.6); b2.scale.setScalar(0.7); this.body.add(b2); }
    const stopTex = signTexture(['BUS STOPPING'], '#ff4a2a', '#120806', 256, 48), offTex = signTexture([''], '#000', '#0d0e10', 64, 16);
    this.texs.push(stopTex, offTex);
    const signG = new THREE.PlaneGeometry(0.62, 0.12).rotateY(-Math.PI / 2); this.geos.push(signG);
    const signOff = new THREE.Mesh(signG, new THREE.MeshBasicMaterial({ map: offTex })), signOn = new THREE.Mesh(signG, new THREE.MeshBasicMaterial({ map: stopTex, toneMapped: false }));
    this.mats.push(signOff.material as THREE.Material, signOn.material as THREE.Material);
    for (const s of [signOff, signOn]) { s.position.set(fx - 0.5, top - 0.3, 0.3); this.body.add(s); this.inside.push(s); }
    signOn.visible = false; this.stopOn = signOn;
    // the door leaves, at the kerb
    const leafG = new THREE.BoxGeometry(1, 1, 0.04); this.geos.push(leafG);
    const leafMat = new THREE.MeshStandardMaterial({ color: dark, transparent: true, opacity: 0.55, roughness: 0.1, metalness: 0.3, envMap: env }); this.mats.push(leafMat);
    for (const d of doorsAt) for (const s of [-1, 1]) {
      const lf = new THREE.Mesh(leafG, leafMat), w = d.w / 2;
      lf.scale.set(w, (coach ? decks[0]![1] : decks[0]![1]) - 0.6, 1); lf.position.set(d.u + s * w / 2, 0.6 + lf.scale.y / 2, -hw + 0.03);
      this.body.add(lf); this.leaves.push(lf); this.leafHome.push(d.u + s * w / 2);
    }
  }

  /** Open the doors (0 shut to 1 open): the leaves fold back along the body. */
  setDoors(open: number): void {
    const e = open * open * (3 - 2 * open);
    this.leaves.forEach((lf, i) => { const home = this.leafHome[i]!, dir = i % 2 === 0 ? -1 : 1; lf.position.x = home + dir * e * lf.scale.x * 0.85; lf.position.z = -this.spec.halfW + 0.03 - e * 0.05; });
  }
  setStopping(on: boolean): void { if (this.stopOn) this.stopOn.visible = on; }

  /** Put the bus's middle at s along the road, its wheels on the road (roadY), and show its insides near the camera. */
  place(road: Track, s: number, roadY: (s: number) => number, cam: THREE.Vector3, lane = LANE): void {
    const half = this.spec.length * 0.32, a = road.at(s + half, this.a), b = road.at(s - half, this.b);
    const ya = roadY(s + half), yb = roadY(s - half), dx = a.x - b.x, dz = a.z - b.z, len = Math.hypot(dx, dz) || 1;
    // in its lane, on its country's side of the road's centre line (lane: + to the left)
    const ux = dx / len, uz = dz / len;
    this.body.position.set((a.x + b.x) / 2 + uz * lane, (ya + yb) / 2, (a.z + b.z) / 2 - ux * lane);
    this.body.rotation.set(0, Math.atan2(-dz, dx), Math.atan2(ya - yb, len), 'YZX');
    const near = this.body.position.distanceTo(cam) < 60;
    for (const o of this.inside) o.visible = near;
  }

  dispose(): void {
    for (const g of this.geos) g.dispose(); for (const t of this.texs) t.dispose(); for (const m of this.mats) m.dispose();
    this.group.removeFromParent();
  }
}

/** The road's level along a bus leg: the ground (smoothed a little), straight across each bridge between its ends. */
export class RoadLevel {
  private ys: Float32Array; private step = 4; private stamp = -1;
  constructor(private road: Track, private offset: number, private bridges: [number, number][], private heightAt: (x: number, z: number) => number) {
    this.ys = new Float32Array(Math.ceil(road.length / this.step) + 2);
    this.refresh(0);
  }
  /** Read the ground again (the terrain refines as tiles come in): at most every few seconds. */
  refresh(now: number): void {
    if (now - this.stamp < 4000 && this.stamp >= 0) return;
    this.stamp = now;
    const p = { x: 0, z: 0, dx: 0, dz: 0 }, raw = new Float32Array(this.ys.length);
    for (let i = 0; i < raw.length; i++) { this.road.at(i * this.step, p); raw[i] = this.heightAt(p.x, p.z); }
    for (let i = 0; i < raw.length; i++) { let s = 0, n = 0; for (let k = -2; k <= 2; k++) { const v = raw[i + k]; if (v !== undefined) { s += v; n++; } } this.ys[i] = s / n; }
    for (const [a, b] of this.bridges) {
      const i0 = Math.max(0, Math.floor((a + this.offset - 6) / this.step)), i1 = Math.min(this.ys.length - 1, Math.ceil((b + this.offset + 6) / this.step));
      const y0 = this.ys[i0]!, y1 = this.ys[i1]!;
      for (let i = i0; i <= i1; i++) this.ys[i] = Math.max(this.ys[i]!, y0 + (y1 - y0) * (i - i0) / Math.max(1, i1 - i0));
    }
  }
  at(s: number): number {
    const x = Math.max(0, Math.min(this.ys.length - 1.001, s / this.step)), i = Math.floor(x), f = x - i;
    return this.ys[i]! + (this.ys[i + 1]! - this.ys[i]!) * f;
  }
}

/** The stops along a bus leg: a pole with its flag and a glass shelter at each (a coach's: a red board). */
export function buildStops(leg: BusLegDef, origin: { lat: number; lon: number }, road: Track, offset: number, roadY: RoadLevel): THREE.Group {
  const g = new THREE.Group(); g.name = 'stops:' + leg.id;
  const b = new Boxes(), glass = new Boxes(), poleC = col('stop-pole', '#3c4046'), flagC = leg.replacement ? col('stop-rr', '#e2231a') : col('stop-flag', '#f6c200'), shelterC = col('stop-shelter', '#c9d6dc');
  const p = { x: 0, z: 0, dx: 0, dz: 0 };
  const out: { x: number; z: number; ang: number; y: number; side: number }[] = [];
  for (const st of leg.stops) {
    const q = toXZ(st.lat, st.lon, origin), s = road.nearest(q.x, q.z).s; road.at(s, p);
    const side = st.side === 'right' ? 1 : -1, off = LANE + 2.6;
    const x = p.x - p.dz * side * off, z = p.z + p.dx * side * off;
    out.push({ x, z, ang: Math.atan2(-p.dz, p.dx), y: roadY.at(s + offset) + 0.12, side });
  }
  // each stop's frame, for what dresses the stops (the decals' adshel posters, src/render/art/decals.ts)
  g.userData.stops = leg.replacement ? [] : out.map(o => ({ ...o }));
  // one merged mesh: each stop's parts in its own frame (x along the road, z out from it)
  for (const o of out) {
    const cs = Math.cos(o.ang), sn = Math.sin(o.ang);
    const put = (bx: Boxes, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, c: C) => {
      const at = bx.P.length; bx.box(x0, x1, y0, y1, z0, z1, c);
      for (let i = at; i < bx.P.length; i += 3) { const lx = bx.P[i]!, lz = bx.P[i + 2]! * o.side; bx.P[i] = o.x + lx * cs + lz * sn; bx.P[i + 1] = bx.P[i + 1]! + o.y; bx.P[i + 2] = o.z - lx * sn + lz * cs; }
      for (let i = at; i < bx.N.length; i += 3) { const nx = bx.N[i]!, nz = bx.N[i + 2]! * o.side; bx.N[i] = nx * cs + nz * sn; bx.N[i + 2] = -nx * sn + nz * cs; }
    };
    put(b, 0.25, 0.35, 0, 2.7, -0.95, -0.85, poleC); put(b, 0.2, 0.4, 2.2, 2.75, -0.92, -0.5, flagC);
    if (!leg.replacement) {
      put(b, -4.0, -0.6, 2.35, 2.45, -0.4, 1.1, poleC); put(b, -4.0, -3.92, 0, 2.35, 0.95, 1.05, poleC); put(b, -0.68, -0.6, 0, 2.35, 0.95, 1.05, poleC);
      put(b, -3.6, -1.0, 0.45, 0.52, 0.6, 0.9, poleC);
      put(glass, -4.0, -0.6, 0.1, 2.35, 1.0, 1.04, shelterC); put(glass, -4.0, -3.96, 0.1, 2.35, 0.1, 1.0, shelterC);
    }
  }
  const m1 = new THREE.MeshLambertMaterial({ vertexColors: true }), m2 = new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.35, depthWrite: false, roughness: 0.1, side: THREE.DoubleSide });
  g.add(new THREE.Mesh(b.build(), m1)); const gm = new THREE.Mesh(glass.build(), m2); gm.renderOrder = 2; g.add(gm);
  return g;
}
