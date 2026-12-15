// What stands up out of the ground near a point, for the Outside camera (src/render/view/outside.ts): every tree crown and
// building of the world squares in (the same decoded squares the world draws, given through World.dress), each roof as
// drawn (the data's rise, else the drawing's own, riseOf), in a grid of CELL m cells, so the camera can keep itself and
// its line of sight to the train clear of crowns and roofs as it does of the ground. Plain numbers, no meshes: a square
// adds a few hundred entries when it loads and drops them when it goes.
import { riseOf, type WorldSquare } from '../world/tiles.ts';

const CELL = 24;   // m: a grid cell
/** The tallest thing a building or tree can be counted as, m over the ground (a mast or a tower block is left to the far view). */
const MAX_TOP = 60;

/** One obstacle: a circle (a crown: centre, radius) or a box (a building: centre, half sizes along and across its yaw),
 *  and how high its top stands over the ground at its middle. */
interface Ob { x: number; z: number; r: number; hw: number; hd: number; c: number; s: number; top: number }

export class Clearance {
  private cells = new Map<number, Ob[]>();
  private bySquare = new Map<string, [number, Ob][]>();
  private key(i: number, j: number): number { return (i + 50000) * 100000 + (j + 50000); }

  private put(sq: string, o: Ob, reach: number): void {
    const list = this.bySquare.get(sq) ?? [];
    for (let i = Math.floor((o.x - reach) / CELL); i <= Math.floor((o.x + reach) / CELL); i++)
      for (let j = Math.floor((o.z - reach) / CELL); j <= Math.floor((o.z + reach) / CELL); j++) {
        const k = this.key(i, j); let c = this.cells.get(k); if (!c) { c = []; this.cells.set(k, c); }
        c.push(o); list.push([k, o]);
      }
    this.bySquare.set(sq, list);
  }

  /** A square's crowns and buildings, as it loads. */
  add(key: string, sq: WorldSquare): void {
    if (this.bySquare.has(key)) return;
    this.bySquare.set(key, []);
    const t = sq.trees;
    for (let k = 0; k + 3 < t.length; k += 4) {
      const r = t[k + 3]!; if (r < 1) continue;
      this.put(key, { x: t[k]!, z: t[k + 1]!, r, hw: 0, hd: 0, c: 1, s: 0, top: Math.min(MAX_TOP, t[k + 2]!) }, r);
    }
    for (const p of sq.pieces) {
      const hw = p.w / 2, hd = p.d / 2;
      this.put(key, { x: p.x, z: p.z, r: 0, hw, hd, c: Math.cos(p.yaw), s: Math.sin(p.yaw), top: Math.min(MAX_TOP, p.lift + p.h + riseOf(p)) }, Math.hypot(hw, hd));
    }
  }

  /** A square's, as it goes. */
  drop(key: string): void {
    const list = this.bySquare.get(key); if (!list) return;
    for (const [k, o] of list) { const c = this.cells.get(k); if (!c) continue; const i = c.indexOf(o); if (i >= 0) c.splice(i, 1); if (!c.length) this.cells.delete(k); }
    this.bySquare.delete(key);
  }

  /** How high above the ground the tallest crown or building over (x, z) stands, within `pad` m of it (0 where nothing). */
  above(x: number, z: number, pad = 0): number {
    const c = this.cells.get(this.key(Math.floor(x / CELL), Math.floor(z / CELL))); if (!c) return 0;
    let best = 0;
    for (const o of c) {
      if (o.top <= best) continue;
      const dx = x - o.x, dz = z - o.z;
      if (o.r > 0) { if (dx * dx + dz * dz <= (o.r + pad) ** 2) best = o.top; continue; }
      const a = dx * o.c + dz * o.s, b = -dx * o.s + dz * o.c;
      if (Math.abs(a) <= o.hw + pad && Math.abs(b) <= o.hd + pad) best = o.top;
    }
    return best;
  }
}
