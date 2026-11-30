// A coarse ground for skeleton lines (tier 0, docs/DESIGN.md), fetched at runtime: the Terrain Tiles on the AWS open
// data registry (Mapzen's terrarium PNGs, s3 elevation-tiles-prod, CORS open to any page, free to use with the
// credits in TERRAIN_CREDIT; docs/DATA.md). Each tile is 256 px square in Web Mercator, its height (m) packed in a pixel
// as R * 256 + G + B / 256 - 32768. Tiles at zoom 12 (about 24 m a pixel in Britain) within NEAR of the line, zoom 10
// beyond to FAR: those round the start before the page starts (src/boot.ts), the rest streamed along the line ahead of
// the train (DemStream), the ground made a stretch at a time once its tiles are in (src/render/tier0/ground.ts).
// No tiles (offline, ?dem=0, or a tile given up after its tries) leaves the ground there flat by rule.

const URL0 = 'https://elevation-tiles-prod.s3.amazonaws.com/terrarium';
export const TERRAIN_CREDIT = 'Terrain round skeleton lines: Terrain Tiles on the Registry of Open Data on AWS (Mapzen, tilezen/joerd): United Kingdom terrain data © Environment Agency copyright and/or database right 2015, all rights reserved; Europe terrain data produced using Copernicus data and information funded by the European Union, EU-DEM layers; Austria © offene Daten Österreichs, Digitales Geländemodell Österreich; Norway © Kartverket; SRTM, GMTED2010 and 3DEP courtesy of the U.S. Geological Survey; ETOPO1 U.S. National Oceanic and Atmospheric Administration.';
const NEAR = 2500, FAR = 6000;   // m from the track: zoom 12 within NEAR, zoom 10 within FAR
const ZN = 12, ZF = 10, TIMEOUT = 9000, AT_ONCE = 4;
const START = 9000, START_WAIT = 6000;   // m round the start whose tiles the page waits for before it starts, and for at most so long

/** The heights read: at(lat, lon) in metres above the datum (NaN where no tile is in). */
export interface Dem { at(lat: number, lon: number): number; tiles: number; failed: number }

const tileX = (lon: number, z: number) => (lon + 180) / 360 * 2 ** z;
const tileY = (lat: number, z: number) => { const r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z; };

async function fetchTile(key: string, signal: AbortSignal): Promise<Float32Array | null> {
  try {
    const res = await fetch(`${URL0}/${key}.png`, { signal, mode: 'cors' }); if (!res.ok) return null;
    const bmp = await createImageBitmap(await res.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(256, 256) : Object.assign(document.createElement('canvas'), { width: 256, height: 256 });
    const g = c.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null; if (!g) return null;
    g.drawImage(bmp, 0, 0); bmp.close();
    const px = g.getImageData(0, 0, 256, 256).data, v = new Float32Array(256 * 256);
    for (let k = 0; k < v.length; k++) v[k] = px[k * 4]! * 256 + px[k * 4 + 1]! + px[k * 4 + 2]! / 256 - 32768;
    return v;
  } catch { return null; }
}

let loaded: DemStream | null = null;
/** The heights for the journey (loadDem), or null: flat by rule. */
export const demLoaded = (): DemStream | null => loaded;

const TRIES = 3, BACKOFF = 1500;   // a tile tried this many times (waiting longer each time) before the ground there is flat by rule
/** The heights round the tracks, streamed (docs/DESIGN.md, Loading): every tile within reach of the tracks queued in
 *  order along them, fetched a few at a time in the background (each tried again on failure, then given up: flat by
 *  rule there), nearest the points asked for first (prioritise). The ground asks whether a stretch's tiles are all
 *  settled (in or given up) before it makes that stretch (settledNear), so the heights a stretch is made from never change. */
export class DemStream implements Dem {
  private got = new Map<string, Float32Array>();
  private settled = new Set<string>();
  private queue: { key: string; lat: number; lon: number }[] = [];
  private busy = 0; private stopped = false;
  /** Fetched only within `horizon` m of these points (lat, lon): the start, then the train and the way ahead. */
  private focus: [number, number][] = []; private horizon = Infinity;
  tiles = 0; failed = 0;
  constructor(tracks: [number, number][][]) {
    const seen = new Set<string>();
    for (const t of tracks) for (let k = 0; k < t.length; k += 20) {
      const [lat, lon] = t[k]!;
      for (const key of keysNear(lat, lon)) if (!seen.has(key)) { seen.add(key); this.queue.push({ key, lat, lon }); }
    }
  }
  /** Tiles still to come. */
  get waiting(): number { return this.queue.length + this.busy; }
  /** Fetch those nearest these points (lat, lon pairs) next, and only those within `horizon` m of them. */
  prioritise(pts: [number, number][], horizon = this.horizon): void {
    if (!pts.length) return;
    this.focus = pts; this.horizon = horizon;
    if (this.queue.length > 1) this.queue.sort((a, b) => this.away(a) - this.away(b));
    this.run();
  }
  /** How far a queued tile's point is from the nearest focus, m. */
  private away(q: { lat: number; lon: number }): number {
    let m = Infinity; for (const [la, lo] of this.focus) m = Math.min(m, (q.lat - la) ** 2 + ((q.lon - lo) * Math.cos(la * Math.PI / 180)) ** 2);
    return Math.sqrt(m) * 111320;
  }
  /** Start (or carry on) fetching in the background (what's within the horizon). */
  run(): void {
    this.stopped = false;
    while (this.busy < AT_ONCE && this.queue.length && (!this.focus.length || this.away(this.queue[0]!) <= this.horizon)) {
      const q = this.queue.shift()!; this.busy++;
      void this.fetch(q.key).then(v => { this.busy--; if (v) { this.got.set(q.key, v); this.tiles++; } else this.failed++; this.settled.add(q.key); if (!this.stopped) this.run(); });
    }
  }
  stop(): void { this.stopped = true; }
  private async fetch(key: string): Promise<Float32Array | null> {
    for (let k = 0; k < TRIES; k++) {
      const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), TIMEOUT);   // cosmetic: one fetch's time limit
      const v = await fetchTile(key, ctl.signal); clearTimeout(timer);
      if (v) return v;
      if (k < TRIES - 1) await new Promise(r => setTimeout(r, BACKOFF * 2 ** k));   // cosmetic: when to try again
    }
    return null;
  }
  /** Whether every tile round a point is in or given up. */
  settledNear(lat: number, lon: number): boolean { for (const k of keysNear(lat, lon)) if (!this.settled.has(k)) return false; return true; }
  /** The height at a point, m above the datum (NaN where no tile is in): the finer zoom where it's in. */
  at(lat: number, lon: number): number { for (const z of [ZN, ZF]) { const h = this.sample(lat, lon, z); if (h === h) return h; } return NaN; }
  private sample(lat: number, lon: number, z: number): number {
    const fx = tileX(lon, z), fy = tileY(lat, z), tx = Math.floor(fx), ty = Math.floor(fy), v = this.got.get(`${z}/${tx}/${ty}`); if (!v) return NaN;
    // pixel centres at half pixels; clamp at the tile's edge (a seam of half a pixel, under the metre)
    const px = Math.min(254.999, Math.max(0, (fx - tx) * 256 - 0.5)), py = Math.min(254.999, Math.max(0, (fy - ty) * 256 - 0.5));
    const a = Math.floor(px), b = Math.floor(py), u = px - a, w = py - b, k = b * 256 + a;
    return (v[k]! * (1 - u) + v[k + 1]! * u) * (1 - w) + (v[k + 256]! * (1 - u) + v[k + 257]! * u) * w;
  }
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

/** Start the heights round the tracks: wait (at most START_WAIT ms) for the tiles within START m of the journey's start
 *  (`from`, lat and lon), then leave the rest coming in the background while the page goes on. */
export async function loadDem(tracks: [number, number][][], from?: [number, number], onProgress?: (f: number) => void): Promise<DemStream | null> {
  const d = new DemStream(tracks);
  if (!d.waiting) { loaded = null; return null; }
  loaded = d;
  // (only round the start till the ride asks for more, so the start's tiles have the connection to themselves)
  if (from) d.prioritise([from], START + NEAR); else d.run();
  const first = new Set<string>(); if (from) { const pts = tracks.flatMap(t => t.filter((_, k) => k % 20 === 0)).filter(([la, lo]) => Math.hypot((la - from[0]) * 111320, (lo - from[1]) * 111320 * Math.cos(la * Math.PI / 180)) < START); for (const [la, lo] of pts) first.add(`${la},${lo}`); }
  const pts = [...first].map(s => s.split(',').map(Number) as [number, number]);
  const t0 = performance.now();
  await new Promise<void>(res => {
    const poll = () => {
      const done = pts.filter(([la, lo]) => d.settledNear(la, lo)).length;
      onProgress?.(pts.length ? done / pts.length : 1);
      if (done === pts.length || performance.now() - t0 > START_WAIT) res(); else setTimeout(poll, 100);   // cosmetic: when to look again
    };
    poll();
  });
  return d;
}
