// Walk the train, slice 1 (docs/decisions/ADR-2026-12-18-walk-the-train.md, the owner's choice: tap where to go): on
// the way, a tap on a free seat of the passenger's car gets them up and walks them there, and a tap on the aisle or by a
// door walks them there to stand. The journey lays the walk (src/sim/journey.ts moveTo, src/sim/inside.ts); this only
// finds what the tap was on: the car's free seats and places to stand, each put on the screen through the car's own
// transform as the camera is, the nearest within reach of the tap. A drag still looks round; a tap while the buttons
// are hidden only brings them back (src/ui/chrome.ts). Nothing allocated but on a tap (a list of seats).
import * as THREE from 'three';
import { standSpots } from '../sim/inside.ts';
import type { Page } from './page.ts';

const REACH = 48;                    // CSS px: how near the tap a seat or a spot must be on the screen
const TAP_MS = 450, TAP_PX = 10;     // a tap: short, hardly moving (as the buttons' own, src/ui/chrome.ts)

const V = new THREE.Vector3();
/** Where a place in the passenger's car (u from its middle, a height above its floor, v across) falls on the canvas, in
 *  CSS px, or null when it's behind the camera or there's no car. */
export function placeOnScreen(pg: Page, u: number, up: number, v: number): { x: number; y: number } | null {
  const car = pg.train?.cars[pg.j.car]; if (!car) return null;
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
    const j = pg.j;
    const onScreen = (u: number, up: number, vv: number): number | null => { const p = placeOnScreen(pg, u, up, vv); return p ? Math.hypot(p.x - x, p.y - y) : null; };
    let best: { seat: number } | { u: number; v: number } | null = null, bd = REACH;
    // a free seat: its cushion's middle
    for (const i of j.freeAt(pg.T)) { const s = j.seats[i]!, dd = onScreen(s.u, 0.5, s.v); if (dd !== null && dd < bd) { bd = dd; best = { seat: i }; } }
    // a place to stand: the floor there (a seat, when as near, wins)
    for (const s of standSpots(j.unit, j.car)) { const dd = onScreen(s.u, 0.05, s.v); if (dd !== null && dd < bd - 6) { bd = dd; best = { u: s.u, v: s.v }; } }
    if (best) j.moveTo(pg.T, best);
  }
}
