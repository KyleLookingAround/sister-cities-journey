// Walk the train, slices 1 and 2 (docs/decisions/ADR-2026-12-18-walk-the-train.md, the owner's choice: tap where to go):
// on the way, a tap on a free seat of the passenger's car, or of another car of their unit seen through the gangways,
// gets them up and walks them there, and a tap on the aisle or by a door walks them there to stand. The journey lays
// the walk (src/sim/journey.ts moveTo, src/sim/inside.ts); this only finds what the tap was on: the cars' free seats
// and places to stand, each put on the screen through its car's own transform as the camera is, the nearest within reach of the tap. A drag still looks round; a tap while the buttons
// are hidden only brings them back (src/ui/chrome.ts). Nothing allocated but on a tap (a list of seats).
import * as THREE from 'three';
import type { Page } from './page.ts';
import { unitOfCar } from '../sim/units.ts';

const REACH = 48;                    // CSS px: how near the tap a seat or a spot must be on the screen
const TAP_MS = 450, TAP_PX = 10;     // a tap: short, hardly moving (as the buttons' own, src/ui/chrome.ts)

const V = new THREE.Vector3();
/** Where a place in car k of the passenger's train (u from its middle, a height above its floor, v across) falls on the
 *  canvas, in CSS px, or null when it's behind the camera or there's no such car. */
export function placeOnScreen(pg: Page, k: number, u: number, up: number, v: number): { x: number; y: number } | null {
  const car = pg.train?.cars[k]; if (!car) return null;
  car.group.updateMatrixWorld();
  V.set(u, pg.j.unit.floor + up, v).applyMatrix4(car.group.matrixWorld).project(pg.camera);
  if (V.z > 1 || V.z < -1) return null;
  const r = pg.canvas.getBoundingClientRect();
  return { x: (V.x + 1) / 2 * r.width, y: (1 - V.y) / 2 * r.height };
}

export function walkTrain(pg: Page): void {
  const canvas = pg.canvas;
  let down: { x: number; y: number; t: number; id: number; hidden: boolean } | null = null;
  canvas.addEventListener('pointerdown', e => {
    down = e.isPrimary ? { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId, hidden: document.body.classList.contains('chrome-off') } : null;
  }, { passive: true });
  canvas.addEventListener('pointercancel', () => { down = null; }, { passive: true });
  canvas.addEventListener('pointerup', e => {
    const d = down; down = null;
    if (!d || e.pointerId !== d.id || d.hidden || performance.now() - d.t > TAP_MS || Math.hypot(e.clientX - d.x, e.clientY - d.y) > TAP_PX) return;
    const r = canvas.getBoundingClientRect();
    tap(e.clientX - r.left, e.clientY - r.top);
  }, { passive: true });

  function tap(x: number, y: number): void {
    if (!pg.started || !pg.onRail() || pg.snap.pax.where !== 'train' || !pg.j.canMove(pg.T)) return;
    const j = pg.j, here = j.carAt(pg.T), unit = unitOfCar(j.unit, here);
    let best: { car: number; seat: number } | { car: number; spot: number } | null = null, bd = REACH;
    // the cars they can walk to: theirs, and the others of their unit seen through the gangways (the nearest first, so
    // a seat in their own car wins over one as near on the screen further down the train)
    for (let dk = 0; dk < j.unit.cars; dk++) for (const k of dk ? [here - dk, here + dk] : [here]) {
      if (k < 0 || k >= j.unit.cars || unitOfCar(j.unit, k) !== unit) continue;
      const onScreen = (u: number, up: number, vv: number): number | null => { const p = placeOnScreen(pg, k, u, up, vv); return p ? Math.hypot(p.x - x, p.y - y) : null; };
      // a free seat: its cushion's middle
      const seats = j.seatsIn(k);
      for (const i of j.freeAt(pg.T, k)) { const s = seats[i]!, dd = onScreen(s.u, 0.5, s.v); if (dd !== null && dd < bd - (k === here ? 0 : 8)) { bd = dd; best = { car: k, seat: i }; } }
      // a place to stand: the floor there (a seat, when as near, wins)
      for (const s of j.spotsIn(k)) { const dd = onScreen(s.u, 0.05, s.v); if (dd !== null && dd < bd - 6 - (k === here ? 0 : 8)) { bd = dd; best = { car: k, spot: s.id }; } }
    }
    if (best) go(pg, best);
  }
}

/** The Stand / Sit button: seated, up into the aisle beside their seat; standing, down into the nearest free seat. */
export function standOrSit(pg: Page): void {
  const j = pg.j;
  if (!pg.onRail() || pg.snap.pax.where !== 'train' || !j.canMove(pg.T)) return;
  const here = j.placeAt(pg.T), at = 'seat' in here ? here.seat : here, k = j.carAt(pg.T), seats = j.seatsIn(k);
  if ('seat' in here) {
    const aisle = j.spotsIn(k).filter(s => Math.abs(s.v - j.unit.aisleV) < 1e-6).sort((a, b) => Math.abs(a.u - at.u) - Math.abs(b.u - at.u))[0];
    if (aisle) go(pg, { car: k, spot: aisle.id });
  } else {
    const seat = j.freeAt(pg.T, k).sort((a, b) => Math.hypot(seats[a]!.u - at.u, seats[a]!.v - at.v) - Math.hypot(seats[b]!.u - at.u, seats[b]!.v - at.v))[0];
    if (seat !== undefined) go(pg, { car: k, seat });
  }
}

/** The formation strip's car: walk to the aisle by the middle of car k of their unit (they choose a seat there with a
 *  tap). */
export function walkToCar(pg: Page, k: number): void {
  const j = pg.j;
  if (!pg.onRail() || pg.snap.pax.where !== 'train' || !j.canMove(pg.T) || k === j.carAt(pg.T)) return;
  const mid = j.spotsIn(k).filter(s => !s.end && Math.abs(s.v - j.unit.aisleV) < 1e-6).sort((a, b) => Math.abs(a.u) - Math.abs(b.u))[0];
  if (mid) go(pg, { car: k, spot: mid.id });
}
/** The strip's ends: walk to the cab door's window at the rear (-1) or the front (1) of the train. */
export function walkToEnd(pg: Page, e: -1 | 1): void {
  const j = pg.j;
  if (!pg.onRail() || pg.snap.pax.where !== 'train' || !j.canMove(pg.T)) return;
  const k = e < 0 ? 0 : j.unit.cars - 1, spot = j.spotsIn(k).find(s => s.end === e);
  if (spot) go(pg, { car: k, spot: spot.id });
}

/** Walk there now, or say on the HUD why not: the walk wouldn't be over before they stand for the end of the ride, or
 *  it would cross from one unit to another (no way through). */
function go(pg: Page, to: ({ seat: number } | { spot: number }) & { car: number }): void {
  if (pg.j.moveTo(pg.T, to)) return;
  const across = unitOfCar(pg.j.unit, to.car) !== unitOfCar(pg.j.unit, pg.j.carAt(pg.T));
  pg.walkSaid = { text: across ? 'No way through to the other unit' : 'Not enough time to walk there before you get off', until: performance.now() + 2600 };
}
