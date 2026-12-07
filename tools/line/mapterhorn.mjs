// Ground heights from Mapterhorn (https://mapterhorn.com: tiles.mapterhorn.com/{z}/{x}/{y}.webp, terrarium-encoded,
// 512 px lossless WebP), for the build tools where the Environment Agency's own service hasn't answered (the owner
// approved Mapterhorn for the tools, 7 December 2026). In England its tiles are the same EA LIDAR Composite DTM 1 m
// (Open Government Licence: "Contains Environment Agency information © Environment Agency and/or database right"),
// merged with other open sources elsewhere, each under its own licence (download.mapterhorn.com/attribution.json).
// Its terms: the live endpoint for a handful of tiles, the PMTiles archives (`pmtiles extract`) for anything in bulk;
// this reader is for a handful (a few chunks) and refuses more than MAX_TILES a run.
// Each tile as answered is kept in data/raw/mapterhorn-terrarium/ and the shared raw store (tools/rawstore.mjs, mapterhorn-terrarium);
// decoded in the browser the checks already use (Playwright's Chromium: Node has no WebP decoder), one page a run.
import { rawGet } from '../rawstore.mjs';
import { toBNG } from './ea.mjs';

export const ZOOM = 15;               // about 1.4 m a pixel in Britain: finer than the 4 m chunks it fills
export const MAX_TILES = 120;         // a handful, by the terms; more is a job for the PMTiles archive
const UA = 'window-seat terrain builder (a passenger journey simulator; polite, cached)';
/** The source as a tile's note and docs/DATA.md name it. */
export const CREDIT = 'Mapterhorn (mapterhorn.com, zoom 15), here the Environment Agency LIDAR Composite DTM 1 m (Open Government Licence; contains Environment Agency information © Environment Agency and/or database right)';

/** National Grid eastings and northings to WGS84, by inverting toBNG (a few Newton steps; well under a centimetre). */
export function fromBNG(E, N) {
  let lat = 49 + (N + 100000) / 111200, lon = -2 + (E - 400000) / (111200 * Math.cos(lat * Math.PI / 180));
  for (let k = 0; k < 8; k++) {
    const [e, n] = toBNG(lat, lon), d = 1e-5, [e1, n1] = toBNG(lat + d, lon), [e2, n2] = toBNG(lat, lon + d);
    const a = (e1 - e) / d, b = (e2 - e) / d, c = (n1 - n) / d, dd = (n2 - n) / d, det = a * dd - b * c;
    const dE = E - e, dN = N - n; lat += (dd * dE - b * dN) / det; lon += (-c * dE + a * dN) / det;
    if (Math.abs(dE) < 1e-4 && Math.abs(dN) < 1e-4) break;
  }
  return [lat, lon];
}
const tileXY = (lat, lon, z) => { const n = 2 ** z, x = (lon + 180) / 360 * n, r = lat * Math.PI / 180, y = (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n; return [x, y]; };

let browser = null, page = null, fetched = 0;
async function decoder() {
  if (page) return page;
  const { chromium } = await import('playwright');
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  page = await browser.newPage(); return page;
}
/** Close the decoding browser (once the run is done). */
export async function done() { if (browser) await browser.close(); browser = null; page = null; }

const tiles = new Map();
/** A tile's heights (rows from the north), NaN where it has none; null where Mapterhorn has no tile. */
async function tile(z, x, y) {
  const key = `${z}/${x}/${y}`; if (tiles.has(key)) return tiles.get(key);
  const p = (async () => {
    const b = await rawGet(`mapterhorn-terrarium/${key}.webp`, async () => {
      if (++fetched > MAX_TILES) throw new Error(`more than ${MAX_TILES} Mapterhorn tiles in a run: use its PMTiles archive (pmtiles extract) for that`);
      for (let tries = 0; ; tries++) {
        const r = await fetch(`https://tiles.mapterhorn.com/${key}.webp`, { headers: { 'user-agent': UA } }).catch(() => null);
        if (r?.status === 404) return null;
        if (r?.ok) { await new Promise(res => setTimeout(res, 300)); return Buffer.from(await r.arrayBuffer()); }
        if (tries >= 4) throw new Error(`Mapterhorn ${key}: ${r?.status}`);
        await new Promise(res => setTimeout(res, 3000 * (tries + 1)));
      }
    });
    if (!b) return null;
    const pg = await decoder();
    const [w, data] = await pg.evaluate(async b64 => {
      const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0)), bmp = await createImageBitmap(new Blob([bytes], { type: 'image/webp' }));
      const c = new OffscreenCanvas(bmp.width, bmp.height), g = c.getContext('2d'); g.drawImage(bmp, 0, 0);
      const d = g.getImageData(0, 0, bmp.width, bmp.height).data; let s = ''; for (let i = 0; i < d.length; i += 32768) s += String.fromCharCode(...d.subarray(i, i + 32768)); return [bmp.width, btoa(s)];
    }, b.toString('base64'));
    const px = Buffer.from(data, 'base64'), v = new Float32Array(w * w);
    for (let i = 0; i < w * w; i++) v[i] = px[i * 4 + 3] === 0 ? NaN : px[i * 4] * 256 + px[i * 4 + 1] + px[i * 4 + 2] / 256 - 32768;
    return { w, v };
  })();
  tiles.set(key, p); return p;
}

/** The ground over a box in National Grid metres, w by h samples at the cells' middles, rows from the north (as eaGrid
 *  answers), from Mapterhorn's zoom-ZOOM tiles, bilinear; NaN where it has nothing. */
export async function mapterhornGrid(e0, n0, e1, n1, w, h) {
  const out = new Float32Array(w * h), cw = (e1 - e0) / w, ch = (n1 - n0) / h;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const [lat, lon] = fromBNG(e0 + (i + 0.5) * cw, n1 - (j + 0.5) * ch), [fx, fy] = tileXY(lat, lon, ZOOM);
    const tx = Math.floor(fx), ty = Math.floor(fy), t = await tile(ZOOM, tx, ty); if (!t) { out[j * w + i] = NaN; continue; }
    const px = Math.max(0, Math.min(t.w - 1.001, (fx - tx) * t.w - 0.5)), py = Math.max(0, Math.min(t.w - 1.001, (fy - ty) * t.w - 0.5)), a = Math.floor(px), b = Math.floor(py), u = px - a, v = py - b;
    const q = (x, y) => t.v[y * t.w + x];
    out[j * w + i] = (q(a, b) * (1 - u) + q(a + 1, b) * u) * (1 - v) + (q(a, b + 1) * (1 - u) + q(a + 1, b + 1) * u) * v;
  }
  return out;
}
