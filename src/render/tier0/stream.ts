// The ground round skeleton lines made a stretch at a time (docs/DESIGN.md, Loading), so a long journey needn't have
// every height along it before it starts: each rail leg is cut into PIECE m stretches of its chainage, and a stretch's
// ground (src/render/tier0/ground.ts: its rail level, far tiles and blocks) is made once the heights round it are in
// (src/render/tier0/dem.ts, settledNear), ahead of the train, and added to the ground already drawn (Heights.addBase).
// Each stretch is made from its leg cut MARGIN m wider (and wider still to take in a tunnel or viaduct across its ends),
// keeping only its own stretch of rail, with the rails already made beside it as `prior` (their level wins within 20 m),
// so neighbouring stretches meet. The fine tiles and the world's squares are known from the track alone at once; one
// asked for before its stretch is made makes that stretch on the spot, with whatever heights are in.
import type { RailLegDef, RouteDef } from '../../sim/types.ts';
import { Track } from '../../sim/route.ts';
import { toLatLon } from '../../sim/geo.ts';
import type { Heights, TerrainData } from '../terrain.ts';
import { tier0Ground, type Tier0Ground } from './ground.ts';
import type { DemStream } from './dem.ts';

const PIECE = 2000, MARGIN = 800;    // m: a stretch's length, and how much wider its leg is cut for the rules' filters
const SAMPLE = 400;                  // m between the points a stretch checks its heights at
const RANK = 99;                     // the rule-made ground goes in after any tiles' base (Heights.addBase)
const PRIOR = 1000;                  // m round a stretch's box: the rails already in there are its `prior` (and the built ones waited for)
const MAKE = 2500;                   // m from the camera: a stretch is made now, its heights in or not
/** m round the points whose heights are fetched: the camera, the way ahead and the sample points of the stretches due
 *  (those within MAKE), so the stretches the camera needs have theirs and nothing further is asked for (the gate in
 *  docs/decisions/ADR-2026-12-06-world-on-device.md: no more bytes than the built tiles). */
const HORIZON = 600;

interface Piece { leg: number; a: number; b: number; made: Tier0Ground | null; asked: number; seen: number; pts: [number, number][]; x0: number; z0: number; x1: number; z1: number }

/** A leg cut to the chainage from a to b (m): its track, features and profile measured from a. */
function clip(leg: RailLegDef, t: Track, a: number, b: number): { leg: RailLegDef; from: number } {
  const n = leg.track.length; let i0 = 0; while (i0 < n - 2 && t.ss[i0 + 1]! <= a) i0++;
  let i1 = n - 1; while (i1 > i0 + 1 && t.ss[i1 - 1]! >= b) i1--;
  const s0 = t.ss[i0]!;
  const features = leg.features.filter(f => f.to >= s0 && f.from <= t.ss[i1]!).map(f => ({ ...f, from: f.from - s0, to: f.to - s0 }));
  const profile = leg.profile?.map(([s, y]) => [s - s0, y] as [number, number]);
  return { leg: { ...leg, id: `${leg.id}@${Math.round(a)}`, track: leg.track.slice(i0, i1 + 1), features, ...(profile ? { profile } : {}) }, from: s0 };
}

export class Tier0Stream {
  /** The keys and the track's distance, from the track alone (no heights). */
  readonly shape: Tier0Ground;
  private pieces: Piece[] = [];
  private tracks: Track[];
  private heldSince = 0; private lastAsk = -Infinity;
  /** Whether the tiles' base under a box is in (every built chunk there, asked for if not, or given up on): a stretch
   *  waits for the built rail beside it as for its heights, so its level meets theirs whichever came first (20
   *  December: at Preston the sleeper's stretch, made before the tiles' chunk came, kept the elevation model's level,
   *  the track 1.3 m low; made after it, the built track's). None: nothing to wait for. */
  builtIn: ((x0: number, z0: number, x1: number, z1: number) => boolean) | null = null;
  constructor(private route: RouteDef, private dem: DemStream | null, private legs: RailLegDef[], private heights: () => Heights | null) {
    this.shape = tier0Ground(route, null, { legs, grids: false });
    this.tracks = legs.map(l => new Track(l.track, route.origin));
    legs.forEach((leg, li) => {
      const t = this.tracks[li]!, L = t.length;
      for (let a = 0; a < L; a += PIECE) {
        const b = Math.min(L, a + PIECE), pts: [number, number][] = [];
        let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
        for (let s = Math.max(0, a - MARGIN); s <= Math.min(L, b + MARGIN) + 1; s += SAMPLE) {
          const p = t.at(Math.min(s, L)), q = toLatLon(p.x, p.z, route.origin); pts.push([q.lat, q.lon]);
          x0 = Math.min(x0, p.x); z0 = Math.min(z0, p.z); x1 = Math.max(x1, p.x); z1 = Math.max(z1, p.z);
        }
        this.pieces.push({ leg: li, a, b, made: null, asked: 0, seen: -Infinity, pts, x0, z0, x1, z1 });
      }
    });
  }
  get made(): number { return this.pieces.filter(p => p.made).length; }
  /** Whether every stretch whose box comes within `pad` m of a box (x0, z0, x1, z1) is made: one that isn't is made
   *  once its heights are in, or HOLD_MAX ms after it was first asked for here (its heights fetched first meanwhile,
   *  update), so a line's section waiting on it never waits for a stretch nothing else would make (outside MAKE and the
   *  way ahead), never takes a stand-in level under the ground made after it, and is never laid at the flat rule's
   *  level where the heights were only a moment away (docs/DESIGN.md, Loading). True once they're made. */
  madeIn(x0: number, z0: number, x1: number, z1: number, pad = 0): boolean {
    const now = performance.now(); let all = true;
    this.pieces.forEach((p, i) => {
      if (p.made || p.x0 > x1 + pad || p.x1 < x0 - pad || p.z0 > z1 + pad || p.z1 < z0 - pad) return;
      if (now - p.seen > ASKING) p.asked = now;   // (a hold starts afresh once a line stops asking a while)
      p.seen = now;
      if (this.ready(p) || now - p.asked > HOLD_MAX) this.make(i); else all = false;
    });
    return all;
  }
  /** A stretch's ground once it's made: made once its heights are in, or HOLD_MAX ms after it was first wanted (its
   *  heights fetched first meanwhile), as madeIn does (a fine tile asked for before its stretch is made). */
  whenMade(i: number): Promise<Tier0Ground | null> {
    const p = this.pieces[i]; if (!p) return Promise.resolve(null);
    return new Promise(res => {
      const look = (): void => {
        if (p.made) { res(p.made); return; }
        const now = performance.now();
        if (now - p.seen > ASKING) p.asked = now;
        p.seen = now;
        if (this.ready(p) || now - p.asked > HOLD_MAX) res(this.make(i)); else setTimeout(look, 250);   // cosmetic: when to look again
      };
      look();
    });
  }
  get total(): number { return this.pieces.length; }
  /** How far (x, z) is from a stretch's box. */
  private dist(p: Piece, x: number, z: number): number { return Math.hypot(Math.max(p.x0 - x, 0, x - p.x1), Math.max(p.z0 - z, 0, z - p.z1)); }
  /** Whether a stretch's heights are all in (or given up, or there are none to come, or none are coming: offline). */
  private ready(p: Piece): boolean {
    return (!this.builtIn || this.builtIn(p.x0 - PRIOR, p.z0 - PRIOR, p.x1 + PRIOR, p.z1 + PRIOR)) && (!this.dem || this.dem.offline || p.pts.every(([la, lo]) => this.dem!.settledNear(la, lo, HORIZON)));
  }
  /** Make a stretch's ground and add it to the heights. */
  make(i: number): Tier0Ground | null {
    const p = this.pieces[i]; if (!p) return null; if (p.made) return p.made;
    const leg = this.legs[p.leg]!, t = this.tracks[p.leg]!, L = t.length;
    // wider to take in a tunnel or viaduct across either end (its levels are set from both its ends)
    let a = Math.max(0, p.a - MARGIN), b = Math.min(L, p.b + MARGIN);
    for (const f of leg.features) if ((f.kind === 'tunnel' || f.kind === 'viaduct') && f.to > f.from && f.from < b && f.to > a) { a = Math.max(0, Math.min(a, f.from - 300)); b = Math.min(L, Math.max(b, f.to + 300)); }
    const c = clip(leg, t, a, b), h = this.heights();
    // the rails beside, already made or built (in the heights): their level wins where this stretch runs on or beside them
    const prior = (h?.railData ?? []).filter(r => { const bb = boxOf(r); return bb[0] < p.x1 + PRIOR && bb[2] > p.x0 - PRIOR && bb[1] < p.z1 + PRIOR && bb[3] > p.z0 - PRIOR; });
    const g = tier0Ground(this.route, this.dem, { legs: [c.leg], prior, core: { from: c.from, a: p.a, b: p.b }, ...(h ? { has: (far: boolean, key: string) => (far ? h.far : h.near).has(key) } : {}) });
    p.made = g;
    h?.addBase(g.data, RANK);
    return g;
  }
  /** Make every stretch within `reach` m of a point now (round the start, before the first frame). */
  makeNear(x: number, z: number, reach: number): void { this.pieces.forEach((p, i) => { if (this.dist(p, x, z) < reach) this.make(i); }); }
  /** The stretch nearest a point (by the samples of each). */
  pieceAt(x: number, z: number): number {
    let best = Infinity, bi = 0;
    this.pieces.forEach((p, i) => { const d = this.dist(p, x, z); if (d < best) { best = d; bi = i; } });
    return bi;
  }
  /** Make what's due: the stretches within MAKE m of the camera now (their heights in or not, holding a while for
   *  them first), and one a call of those near the points ahead whose heights are in. Returns whether the camera's
   *  stretches are waiting on their heights (the page holds the fast-forward). */
  update(x: number, z: number, ahead: Float64Array, n: number, now: number): boolean {
    let waiting = false, didAhead = false;
    // fetch the heights round the camera and ahead first
    if (this.dem && this.dem.queued && now - this.lastAsk > 1500) {
      this.lastAsk = now;
      const c = toLatLon(x, z, this.route.origin), pts: [number, number][] = [[c.lat, c.lon]];
      for (let k = 0; k < n; k += 4) { const q = toLatLon(ahead[k * 2]!, ahead[k * 2 + 1]!, this.route.origin); pts.push([q.lat, q.lon]); }
      // and the stretches due: those round the camera, and those a line's section waits on (madeIn)
      for (const p of this.pieces) if (!p.made && (now - p.seen < ASKING || this.dist(p, x, z) <= MAKE)) pts.push(...p.pts);
      this.dem.prioritise(pts, HORIZON);
    }
    for (let i = 0; i < this.pieces.length; i++) {
      const p = this.pieces[i]!; if (p.made || this.dist(p, x, z) > MAKE) continue;
      // near the camera: made once its heights are in, or after HOLD_MAX ms of waiting for them
      if (this.ready(p) || (this.heldSince && now - this.heldSince > HOLD_MAX)) { this.make(i); return waiting; }
      waiting = true;
    }
    if (!waiting) for (let k = 0; k < n && !didAhead; k++) {
      const ax = ahead[k * 2]!, az = ahead[k * 2 + 1]!;
      for (let i = 0; i < this.pieces.length; i++) { const p = this.pieces[i]!; if (!p.made && this.dist(p, ax, az) < 3000 && this.ready(p)) { this.make(i); didAhead = true; break; } }
    }
    this.heldSince = waiting ? this.heldSince || now : 0;
    return waiting;
  }
}
const BOXES = new WeakMap<object, [number, number, number, number]>();
/** A rail stretch's box (x0, z0, x1, z1 in m), once. */
function boxOf(r: TerrainData['rail'][number]): [number, number, number, number] {
  let b = BOXES.get(r);
  if (!b) { b = [Infinity, Infinity, -Infinity, -Infinity]; for (let q = 0; q < r.xyz.length; q += 3) { const x = r.xyz[q]! / 10, z = r.xyz[q + 1]! / 10; b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], z); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], z); } BOXES.set(r, b); }
  return b;
}
const ASKING = 3000;      // ms: a stretch a line's section asked for within this long is still wanted (its heights fetched)
const HOLD_MAX = 20000;   // ms the camera's stretch waits for its heights before it's made with what's in (flat by rule elsewhere)
