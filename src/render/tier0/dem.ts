// A coarse ground for skeleton lines (tier 0, docs/DESIGN.md), fetched at runtime from the source the data names
// (src/data/terrain/heights.json, read by src/render/tier0/heights-source.ts: its tiles, how a pixel holds a height,
// its zooms and credit; now the Terrain Tiles on the AWS open data registry, docs/DATA.md). Tiles in Web Mercator at
// the source's near zoom (12: about 24 m a pixel in Britain) within NEAR of the line, its far zoom (10) beyond to FAR: those round the start before the page starts (src/boot.ts), the rest streamed along the line ahead of
// the train (DemStream), the ground made a stretch at a time once its tiles are in (src/render/tier0/ground.ts).
// No tiles (offline, ?dem=0, or a tile given up after its tries) leaves the ground there flat by rule.

import { OFM_Z, ofmTile } from './ofm.ts';
import { decodeHeight, fallbackSource, heightSource, tileUrl, type HeightSource } from './heights-source.ts';

const SRC = heightSource(), BACK = fallbackSource();   // the heights' source (data), and the one a tile falls back to
export const TERRAIN_CREDIT = [SRC.credit, ...(BACK ? [BACK.credit] : [])].join(' ');
const NEAR = 1600, FAR = 10000;   // m from the track: the near zoom within NEAR (the blocks' reach), the far zoom within FAR (the far ground's
// reach, src/render/tier0/ground.ts: its 4 km tiles within 6 km of the line, so the hills across a loch aren't cut off
// where the heights stop; a far tile is about 20 km across, so this is a few tiles a line)
const ZN = SRC.near, ZF = SRC.far, TIMEOUT = 9000, AT_ONCE = 8;
// (START: m of track from the journey's start whose heights the start screen waits for, at most START_WAIT ms;
// START_WATER: the same for the map's water, inside START; START_REACH: m round each of their points whose tiles it
// waits for. The rest of the water, the next few km included, streams in with the ride. The water was waited for over
// the whole 3 km until 14 December: its tiles were 0.8 MB of a phone's first visit to Plymouth to Inverness, with no time
// to the start screen saved by waiting for them, tools/loadtime.mjs. The heights' 3 km kept: the ground near the start
// is made from the same heights as before)
const START = 3000, START_WATER = 800, START_WAIT = 6000, START_REACH = 600;
// the map's water (OpenFreeMap's vector tiles, the water layer: the sea, lochs, lakes, rivers' areas), from the same
// zoom-14 tiles the world's squares read (src/render/tier0/ofm.ts: one set, each fetched once; about 5 m a pixel at 56
// degrees north) within WATER_NEAR m of the line, each tile's polygons drawn into a mask of which water each pixel is
// in: the ground under it is laid level at the water's level (src/render/tier0/ground.ts)
const WZ = OFM_Z, WATER_NEAR = 1000, WATER_BANK = 120, WATER_SLACK = 400;
// Water the line's band reaches into, followed out (17 December: the Venetian lagoon drew as fields beyond the band): a
// sea or lake that covers SPREAD_AREA of a water tile or more and runs out along a quarter or more of its edge
// (SPREAD_EDGE: a lagoon, a bay, a wide lake; not a pond that brushes it, nor a reservoir down a valley) asks for the
// tile on that side, up to SPREAD_STEPS tiles out from the band, and a ride
// asks for at most SPREAD_BASE tiles and one more each SPREAD_KM km of it (SPREAD_CAP at most; its rail legs' length,
// `ride`, not the corridors' whole tracks the stream is given). They're fetched as the
// train nears them (SPREAD_GRACE m nearer than a band's tile), never for the start: spreading starts once the start
// screen is down (window-seat-started).
const SPREAD_STEPS = 2, SPREAD_EDGE = 0.25, SPREAD_AREA = 0.3, SPREAD_BASE = 12, SPREAD_KM = 8, SPREAD_CAP = 192, SPREAD_GRACE = 2600;
const SPREADS = new Set(['ocean', 'lake']);
const waterWanted = (): boolean => typeof location === 'undefined' || (new URLSearchParams(location.search).get('osm') !== '0' && (globalThis as { __osm?: number }).__osm !== 0);
/** One water tile: each pixel's water (0 none, else 1 + its index), and each water's class and a few of its outline's points. */
interface WaterTile { mask: Uint16Array; /** each pixel's distance to the nearest water (pixels) and which water that is */ dist: Float32Array; nid: Uint16Array; waters: { cls: string; pts: [number, number][]; level?: number }[] }
async function fetchWater(x: number, y: number): Promise<WaterTile | null> {
  try {
    const bytes = await ofmTile(x, y); if (!bytes) return null;
    const { readTile } = await import('./mvt.ts');
    const layers = readTile(bytes, ['water']), mask = new Uint16Array(256 * 256), waters: WaterTile['waters'] = [];
    for (const layer of layers) for (const f of layer.features) {
      if (f.type !== 3 || f.tags.brunnel === 'tunnel' || waters.length > 60000) continue;
      const id = waters.length + 1, E = layer.extent, k = 256 / E, rings = f.geom;
      // the outline's points, a few, for the level (lat, lon)
      const pts: [number, number][] = [];
      for (const r of rings) for (let q = 0; q + 1 < r.length; q += Math.max(2, Math.floor(r.length / 48) * 2)) { const px = x + r[q]! / E, py = y + r[q + 1]! / E; pts.push([latOf(py, WZ), lonOf(px, WZ)]); }
      waters.push({ cls: String(f.tags.class ?? ''), pts });
      // even-odd scanlines at each row's pixel centres, every ring together (so the holes stay dry)
      for (let row = 0; row < 256; row++) {
        const yc = (row + 0.5) / k, xs: number[] = [];
        for (const r of rings) for (let q = 0; q + 3 < r.length + 2; q += 2) {
          const ax = r[q]!, ay = r[q + 1]!, bx = r[(q + 2) % r.length]!, by = r[(q + 3) % r.length]!;
          if ((ay > yc) !== (by > yc)) xs.push(ax + (bx - ax) * (yc - ay) / (by - ay));
        }
        xs.sort((a, b) => a - b);
        for (let q = 0; q + 1 < xs.length; q += 2) { const c0 = Math.max(0, Math.ceil(xs[q]! * k - 0.5)), c1 = Math.min(255, Math.floor(xs[q + 1]! * k - 0.5)); for (let c = c0; c <= c1; c++) mask[row * 256 + c] = id; }
      }
    }
    // each pixel's distance to the nearest water and which (two chamfer passes, 1 and 1.414 a step), so the bank's
    // ease is one lookup however wide
    const dist = new Float32Array(256 * 256).fill(1e9), nid = new Uint16Array(mask);
    for (let k = 0; k < mask.length; k++) if (mask[k]) dist[k] = 0;
    const relax = (k: number, j: number, c: number) => { const v = dist[j]! + c; if (v < dist[k]!) { dist[k] = v; nid[k] = nid[j]!; } };
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) { const k = y * 256 + x; if (x) relax(k, k - 1, 1); if (y) { relax(k, k - 256, 1); if (x) relax(k, k - 257, 1.414); if (x < 255) relax(k, k - 255, 1.414); } }
    for (let y = 255; y >= 0; y--) for (let x = 255; x >= 0; x--) { const k = y * 256 + x; if (x < 255) relax(k, k + 1, 1); if (y < 255) { relax(k, k + 256, 1); if (x < 255) relax(k, k + 257, 1.414); if (x) relax(k, k + 255, 1.414); } }
    return { mask, dist, nid, waters };
  } catch { return null; }
}
const lonOf = (x: number, z: number) => x / 2 ** z * 360 - 180;
const latOf = (y: number, z: number) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))) * 180 / Math.PI;   // m round the start whose tiles the page waits for before it starts, and for at most so long

/** The heights read: at(lat, lon) in metres above the datum (NaN where no tile is in); and where the map's water is,
 *  its level and how far the point is from it (water: NaN level where there's none near). */
export interface Dem { at(lat: number, lon: number): number; tiles: number; failed: number; water?(lat: number, lon: number, out: WaterAt): WaterAt }
/** The water at a point: its level (m above the datum, NaN for none within WATER_BANK m) and the distance to it (0 inside). */
export interface WaterAt { level: number; d: number }

const tileX = (lon: number, z: number) => (lon + 180) / 360 * 2 ** z;
// (the last latitude's row and its cosine remembered: the ground is read a row of the same latitude at a time, and the
// log, tan and cos for every sample were a large share of a fine tile's cost, 14 December)
let rowLat = NaN, rowMerc = 0, rowCos = 1;
const merc = (lat: number): number => { if (lat !== rowLat) { const r = lat * Math.PI / 180; rowLat = lat; rowCos = Math.cos(r); rowMerc = (1 - Math.log(Math.tan(r) + 1 / rowCos) / Math.PI) / 2; } return rowMerc; };
const tileY = (lat: number, z: number) => merc(lat) * 2 ** z;
/** cos(lat) for the latitude last asked (merc's). */
const cosLat = (lat: number) => { merc(lat); return rowCos; };

/** A tile's heights (each pixel, row by row) and its size in pixels. */
export interface Tile { v: Float32Array; t: number }
/** The time spent decoding height tiles (ms, after the bytes are in), and how many (for the checks: a phone's cost). */
export const decodeTime = { ms: 0, n: 0 };
/** A tile's heights, or null where it couldn't be had; `missing` is told when the source answered that it has no such
 *  tile (404: no survey that fine there), as against an error or a time-out. */
export async function fetchTile(src: HeightSource, key: string, signal: AbortSignal, missing?: () => void): Promise<Tile | null> {
  try {
    const [z, x, y] = key.split('/').map(Number) as [number, number, number], T = src.tile;
    const res = await fetch(tileUrl(src, z, x, y), { signal, mode: 'cors' }); if (!res.ok) { if (res.status === 404) missing?.(); return null; }
    const blob = await res.blob(), t0 = performance.now();
    const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(T, T) : Object.assign(document.createElement('canvas'), { width: T, height: T });
    const g = c.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null; if (!g) return null;
    g.drawImage(bmp, 0, 0); bmp.close();
    const px = g.getImageData(0, 0, T, T).data, v = new Float32Array(T * T);
    for (let k = 0; k < v.length; k++) v[k] = decodeHeight(src.encoding, px[k * 4]!, px[k * 4 + 1]!, px[k * 4 + 2]!);
    decodeTime.ms += performance.now() - t0; decodeTime.n++;
    return { v, t: T };
  } catch { return null; }
}

let loaded: DemStream | null = null;
/** The heights for the journey (loadDem), or null: flat by rule. */
export const demLoaded = (): DemStream | null => loaded;

const OFFLINE = 8;   // tiles given up in a row before the heights are taken to be out of reach (DemStream.offline)
const TRIES = 3, FIRST_TRIES = 2, BACKOFF = 1500;   // a tile tried FIRST_TRIES times from the source, then TRIES from the fallback (waiting longer each time), before the ground there is flat by rule
/** The heights round the tracks, streamed (docs/DESIGN.md, Loading): every tile within reach of the tracks queued in
 *  order along them, fetched a few at a time in the background (each tried again on failure, then given up: flat by
 *  rule there), nearest the points asked for first (prioritise). The ground asks whether a stretch's tiles are all
 *  settled (in or given up) before it makes that stretch (settledNear), so the heights a stretch is made from never change. */
export class DemStream implements Dem {
  private got = new Map<string, Tile>();
  private wet = new Map<string, WaterTile>();
  /** The last tile each zoom's sample and the water read (a fine tile's ground reads the same tile thousands of times
   *  over: the key's string and the map's lookup each time were most of the cost; a tile once in stays in). */
  private seen: ({ x: number; y: number; t: Tile } | undefined)[] = [];
  private seenWet: { x: number; y: number; t: WaterTile } | undefined;
  private withWater = waterWanted();
  private settled = new Set<string>();
  private queue: Queued[] = [];
  /** Water tiles asked for by spreading (key: how many steps out from the band), and whether spreading has started. */
  private spread = new Map<string, number>(); private spreading = false;
  /** How many tiles spreading asked for (for the checks and the bytes). */
  spreadTiles = 0; private spreadMax = SPREAD_BASE;
  private busy = 0; private stopped = false;
  /** Fetched only within `horizon` m of these points (lat, lon): the start, then the train and the way ahead. */
  private focus: [number, number][] = []; private horizon = Infinity; private wetHorizon = Infinity;
  tiles = 0; failed = 0; /** tiles had from the fallback source (the first's failed or timed out) */ fellBack = 0;
  /** Tiles given up in a row since the last one came in. */
  private streak = 0;
  /** Whether the heights look out of reach (the last OFFLINE tiles all given up, none in since): the ground's stretches
   *  then stop waiting for theirs (flat by rule where they didn't come), so a ride offline isn't held for tiles that
   *  aren't coming; one tile in and they wait again. */
  get offline(): boolean { return this.streak >= OFFLINE; }
  constructor(tracks: [number, number][][]) {
    const seen = new Set<string>();
    for (const t of tracks) for (let k = 0; k < t.length; k += 20) {
      const [lat, lon] = t[k]!;
      for (const key of this.keys(lat, lon)) if (!seen.has(key)) { seen.add(key); this.queue.push(queued(key)); }
    }
    let m = 0; for (const t of tracks) for (let k = 1; k < t.length; k++) { const [a, b] = t[k - 1]!, [c, e] = t[k]!; m += Math.hypot((c - a) * 111320, (e - b) * 111320 * cosLat(a)); }
    this.ride(m);
  }
  /** Tiles still to come within the horizon (those beyond wait till the ride nears them: the settled signal is these). */
  get waiting(): number { let n = this.busy; for (const q of this.queue) if (!this.focus.length || this.away(q) <= this.horizon) n++; return n; }
  /** Every tile not yet in, along the whole journey. */
  get queued(): number { return this.queue.length + this.busy; }
  /** Fetch those nearest these points (lat, lon pairs) next, and only those within `horizon` m of them. */
  prioritise(pts: [number, number][], horizon = this.horizon, wetHorizon = horizon): void {
    if (!pts.length) return;
    this.focus = pts; this.horizon = horizon; this.wetHorizon = Math.min(wetHorizon, horizon);
    if (this.queue.length > 1) this.queue.sort((a, b) => this.away(a) - this.away(b));
    this.run();
  }
  /** How far a queued tile is from the nearest focus, m (0 for a tile a focus is in). */
  private away(q: Queued): number { let m = Infinity; for (const [la, lo] of this.focus) m = Math.min(m, dist(q, la, lo)); return m; }
  /** Start (or carry on) fetching in the background (what's within the horizon). */
  run(): void {
    this.stopped = false;
    while (this.busy < AT_ONCE && this.queue.length) {
      // (the nearest within its horizon: a water tile's can be nearer than the heights', START_WATER)
      const i = !this.focus.length ? 0 : this.queue.findIndex(q => this.away(q) <= (q.key.startsWith('w') ? this.wetHorizon : this.horizon)); if (i < 0) break;
      const q = this.queue.splice(i, 1)[0]!; this.busy++;
      const done = () => { this.busy--; this.settled.add(q.key); if (!this.stopped) this.run(); };
      if (q.key.startsWith('w')) void this.fetchWet(q.key).then(v => { if (v) { this.wet.set(q.key, v); this.spreadFrom(q.key, v); } done(); });
      else void this.fetch(q.key).then(v => { if (v) { this.got.set(q.key, v); this.tiles++; this.streak = 0; } else { this.failed++; this.streak++; } done(); });
    }
  }
  stop(): void { this.stopped = true; }
  /** The ride's length, m: the line's cap on the tiles spreading asks for (till it's given, the tracks' own length). */
  ride(m: number): void { this.spreadMax = Math.min(SPREAD_CAP, SPREAD_BASE + Math.floor(m / 1000 / SPREAD_KM)); }
  /** Spreading on (once the start's wait is over): from every water tile in, and from each as it comes. */
  startSpreading(): void { if (this.spreading) return; this.spreading = true; for (const [k, v] of this.wet) this.spreadFrom(k, v); this.run(); }
  /** The tiles beside a water tile that a sea or lake in it runs into (it touches that edge), asked for. */
  private spreadFrom(key: string, t: WaterTile): void {
    if (!this.spreading || !this.withWater) return;
    const step = this.spread.get(key) ?? 0; if (step >= SPREAD_STEPS) return;
    const [x, y] = key.slice(1).split('/').slice(1).map(Number) as [number, number];
    const wets = (k: number) => { const id = t.mask[k]!; return id > 0 && SPREADS.has(t.waters[id - 1]?.cls ?? ''); };
    let wet = 0; for (let j = 0; j < 256; j += 4) for (let i = 0; i < 256; i += 4) if (wets(j * 256 + i)) wet++;
    if (wet < 64 * 64 * SPREAD_AREA) return;
    const sides: [number, number, (q: number) => number][] = [[0, -1, q => q], [0, 1, q => 255 * 256 + q], [-1, 0, q => q * 256], [1, 0, q => q * 256 + 255]];
    for (const [dx, dy, at] of sides) {
      let n = 0; for (let q = 0; q < 256; q += 4) if (wets(at(q))) n++;
      if (n < 64 * SPREAD_EDGE) continue;
      const nk = `w${WZ}/${x + dx}/${y + dy}`;
      if (this.spread.has(nk) || this.wet.has(nk) || this.settled.has(nk) || this.queue.some(q => q.key === nk) || this.spreadTiles >= this.spreadMax) continue;
      this.spread.set(nk, step + 1); this.spreadTiles++; SPREAD_KEYS.add(nk);
      this.queue.push({ ...queued(nk), spread: true });
    }
  }
  /** A tile from the source, tried FIRST_TRIES times; else from the fallback, tried TRIES times (null: flat by rule). */
  private async fetch(key: string): Promise<Tile | null> {
    for (const [src, tries] of [[SRC, BACK ? FIRST_TRIES : TRIES], ...(BACK ? [[BACK, TRIES]] : [])] as [HeightSource, number][]) {
      for (let k = 0; k < tries; k++) {
        const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), TIMEOUT);   // cosmetic: one fetch's time limit
        const v = await fetchTile(src, key, ctl.signal); clearTimeout(timer);
        if (v) { if (src !== SRC) this.fellBack++; return v; }
        if (k < tries - 1) await new Promise(r => setTimeout(r, BACKOFF * 2 ** k));   // cosmetic: when to try again
      }
    }
    return null;
  }
  private async fetchWet(key: string): Promise<WaterTile | null> {
    const [x, y] = key.slice(1).split('/').slice(1).map(Number) as [number, number];
    return fetchWater(x, y);   // (the shared set tries again itself)
  }
  /** The tiles round a point: the heights', and the water's where the map's water is wanted. */
  private keys(lat: number, lon: number): string[] {
    if (!this.withWater) return keysNear(lat, lon);
    const out = [...keysNear(lat, lon), ...waterKeysNear(lat, lon)];
    // (and the spread water within the grace of here, so a stretch of ground waits for the lagoon it borders)
    for (const k of this.spread.keys()) if (reachOf(extent(k), lat, lon) <= SPREAD_GRACE + HORIZON_SPREAD) out.push(k);
    return out;
  }
  /** Whether the heights' tiles under a point are in (fetched, not given up): the checks wait on this before reading a
   *  level, so a slow network isn't read as a low rail (tools/checks/fetch.mjs). */
  heightsIn(lat: number, lon: number): boolean { return keysNear(lat, lon).every(k => dist(extent(k), lat, lon) > 0 || this.got.has(k)); }
  /** Whether every tile round a point, those within `reach` m of it, is in or given up (the ground's stretches ask
   *  within the horizon their heights are fetched in: a tile beyond is never fetched for them). */
  settledNear(lat: number, lon: number, reach = Infinity, water = true): boolean {
    for (const k of water ? this.keys(lat, lon) : keysNear(lat, lon)) if (!this.settled.has(k) && (reach === Infinity || dist(extent(k), lat, lon) <= reach)) return false;
    return true;
  }
  /** The map's water at a point: its level (the sea's 0; a loch's, a lake's or a river's the lowest of the heights
   *  along its outline), and how far the point is from it (0 inside), within WATER_BANK m; NaN level for none. */
  water(lat: number, lon: number, out: WaterAt): WaterAt {
    out.level = NaN; out.d = 0;
    const fx = tileX(lon, WZ), fy = tileY(lat, WZ), tx = Math.floor(fx), ty = Math.floor(fy), sw = this.seenWet;
    const t = sw && sw.x === tx && sw.y === ty ? sw.t : this.wet.get(`w${WZ}/${tx}/${ty}`); if (!t) return out;
    if (t !== sw?.t) this.seenWet = { x: tx, y: ty, t };
    const px = Math.min(255, Math.max(0, Math.floor((fx - tx) * 256))), py = Math.min(255, Math.max(0, Math.floor((fy - ty) * 256)));
    const mpp = 40075016 * cosLat(lat) / 2 ** WZ / 256;
    // the nearest water in this tile, or across its edge in a neighbour's (its distance there plus the way to its edge),
    // so a bank doesn't stop at a tile's edge and leave a step along it
    const k = py * 256 + px, R = WATER_BANK / mpp; let best = t.nid[k] ? t.dist[k]! : Infinity, bt = t, bid = t.nid[k]!;
    if (px < R || py < R || px > 255 - R || py > 255 - R) for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      if (!di && !dj) continue;
      const n = this.wet.get(`w${WZ}/${tx + di}/${ty + dj}`); if (!n) continue;
      const qx = di < 0 ? 255 : di > 0 ? 0 : px, qy = dj < 0 ? 255 : dj > 0 ? 0 : py, q = qy * 256 + qx; if (!n.nid[q]) continue;
      const gap = Math.hypot(di ? (di < 0 ? px + 1 : 256 - px) : 0, dj ? (dj < 0 ? py + 1 : 256 - py) : 0), v = gap + n.dist[q]!;
      if (v < best) { best = v; bt = n; bid = n.nid[q]!; }
    }
    const d = best * mpp; if (!bid || d > WATER_BANK) return out;
    const w = bt.waters[bid - 1]!;
    if (w.level === undefined || w.level !== w.level) {   // (NaN: not yet worked out, or the heights weren't in)
      // the level: the lowest fifth of the heights along its outline (a coarse model smears a shore up its hillside); a
      // river's outline falls along its course, so it isn't level and is left to the heights, as is a pool
      const hs: number[] = []; for (const [la, lo2] of w.pts) { const h = this.at(la, lo2); if (h === h) hs.push(h); }
      hs.sort((a, b) => a - b);
      w.level = w.cls === 'ocean' ? 0 : w.cls === 'river' || w.cls === 'swimming_pool' ? -Infinity : hs.length ? Math.max(-5, hs[Math.floor(hs.length * 0.2)]!) : NaN;
    }
    out.level = Number.isFinite(w.level) ? w.level : NaN; out.d = d; return out;
  }
  /** The height at a point, m above the datum (NaN where no tile is in): the finer zoom where it's in. */
  at(lat: number, lon: number): number { for (const z of [ZN, ZF]) { const h = this.sample(lat, lon, z); if (h === h) return h; } return NaN; }
  private sample(lat: number, lon: number, z: number): number {
    const fx = tileX(lon, z), fy = tileY(lat, z), tx = Math.floor(fx), ty = Math.floor(fy), m = this.seen[z];
    const tile = m && m.x === tx && m.y === ty ? m.t : this.got.get(`${z}/${tx}/${ty}`); if (!tile) return NaN;
    if (tile !== m?.t) this.seen[z] = { x: tx, y: ty, t: tile };
    const v = tile.v, T = tile.t;
    // pixel centres at half pixels; clamp at the tile's edge (a seam of half a pixel, under the metre)
    const px = Math.min(T - 1.001, Math.max(0, (fx - tx) * T - 0.5)), py = Math.min(T - 1.001, Math.max(0, (fy - ty) * T - 0.5));
    const a = Math.floor(px), b = Math.floor(py), u = px - a, w = py - b, k = b * T + a;
    return (v[k]! * (1 - u) + v[k + 1]! * u) * (1 - w) + (v[k + T]! * (1 - u) + v[k + T + 1]! * u) * w;
  }
}
/** A tile waiting to be fetched, with its extent (degrees). */
interface Queued { key: string; s: number; n: number; w: number; e: number; /** asked for by spreading */ spread?: boolean }
const EXTENTS = new Map<string, Queued>();
/** The keys spreading asked for, so settledNear's distance (by extent) counts them as the queue does. */
const SPREAD_KEYS = new Set<string>();
/** m beyond the grace a stretch's points look for spread water to wait for. */
const HORIZON_SPREAD = 600;
/** A tile's extent, once. */
function extent(key: string): Queued { let q = EXTENTS.get(key); if (!q) { q = queued(key); EXTENTS.set(key, q); } return q; }
/** How far a point (lat, lon) is from a tile's extent, m (0 inside), as the queue counts it: a water tile (zoom 14,
 *  about 1.5 km across, where the heights' are 6 km) WATER_SLACK m further, so only those close by are asked for: the
 *  water near the track, not every tile that reaches within the horizon (the gate's bytes). */
function dist(q: Queued, la: number, lo: number): number {
  // (a far tile counts as near anywhere within FAR: wanted with the stretch it reaches, not once the ride is beside it,
  // since the far ground a stretch makes reaches kilometres out and is kept as made)
  return q.spread || SPREAD_KEYS.has(q.key) ? Math.max(0, reachOf(q, la, lo) - SPREAD_GRACE) : q.key.startsWith('w') ? reachOf(q, la, lo) + WATER_SLACK : q.key.startsWith(`${ZF}/`) ? Math.max(0, reachOf(q, la, lo) - FAR) : reachOf(q, la, lo);
}
function reachOf(q: Queued, la: number, lo: number): number {
  const dy = Math.max(q.s - la, 0, la - q.n), dx = Math.max(q.w - lo, 0, lo - q.e) * Math.cos(la * Math.PI / 180);
  return Math.hypot(dx, dy) * 111320;
}
function queued(key: string): Queued {
  const [z, x, y] = key.replace(/^w/, '').split('/').map(Number) as [number, number, number];
  return { key, s: latOf(y + 1, z), n: latOf(y, z), w: lonOf(x, z), e: lonOf(x + 1, z) };
}
/** The tiles round a point: at zoom ZN within NEAR, at ZF within FAR. */
function keysNear(lat: number, lon: number): string[] {
  const out: string[] = [];
  for (const [z, reach] of [[ZN, NEAR], [ZF, FAR]] as const) {
    const dLat = reach / 111320, dLon = reach / (111320 * Math.cos(lat * Math.PI / 180));
    for (let x = Math.floor(tileX(lon - dLon, z)); x <= Math.floor(tileX(lon + dLon, z)); x++)
      for (let y = Math.floor(tileY(lat + dLat, z)); y <= Math.floor(tileY(lat - dLat, z)); y++) out.push(`${z}/${x}/${y}`);
  }
  return out;
}

/** The water tiles round a point, within WATER_NEAR. */
function waterKeysNear(lat: number, lon: number): string[] {
  const out: string[] = [], dLat = WATER_NEAR / 111320, dLon = WATER_NEAR / (111320 * Math.cos(lat * Math.PI / 180));
  for (let x = Math.floor(tileX(lon - dLon, WZ)); x <= Math.floor(tileX(lon + dLon, WZ)); x++)
    for (let y = Math.floor(tileY(lat + dLat, WZ)); y <= Math.floor(tileY(lat - dLat, WZ)); y++) out.push(`w${WZ}/${x}/${y}`);
  return out;
}

/** Start the heights round the tracks: wait (at most START_WAIT ms) for the tiles within START m of the journey's start
 *  (`from`, lat and lon), then leave the rest coming in the background while the page goes on. */
export async function loadDem(tracks: [number, number][][], from?: [number, number], onProgress?: (f: number) => void, rideM?: number): Promise<DemStream | null> {
  const d = new DemStream(tracks); if (rideM) d.ride(rideM);
  if (!d.waiting) { loaded = null; return null; }
  loaded = d;
  (globalThis as { __dem0?: DemStream }).__dem0 = d;   // (for the checks: heightsIn)
  // (only round the start till the ride asks for more, so the start's tiles have the connection to themselves)
  if (from) d.prioritise([from], START, START_WATER); else d.run();
  const first = new Set<string>(); if (from) { const pts = tracks.flatMap(t => t.filter((_, k) => k % 20 === 0)).filter(([la, lo]) => Math.hypot((la - from[0]) * 111320, (lo - from[1]) * 111320 * Math.cos(la * Math.PI / 180)) < START); for (const [la, lo] of pts) first.add(`${la},${lo}`); }
  const pts = [...first].map(s => s.split(',').map(Number) as [number, number]);
  const near = (la: number, lo: number): number => (from ? Math.hypot((la - from[0]) * 111320, (lo - from[1]) * 111320 * Math.cos(la * Math.PI / 180)) : 0);
  const t0 = performance.now();
  await new Promise<void>(res => {
    const poll = () => {
      const done = pts.filter(([la, lo]) => d.settledNear(la, lo, START_REACH, near(la, lo) < START_WATER)).length;
      onProgress?.(pts.length ? done / pts.length : 1);
      if (done === pts.length || d.offline || performance.now() - t0 > START_WAIT) res(); else setTimeout(poll, 100);   // cosmetic: when to look again
    };
    poll();
  });
  if (typeof addEventListener === 'function') addEventListener('window-seat-started', () => d.startSpreading(), { once: true });
  return d;
}
