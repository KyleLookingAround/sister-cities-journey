// England's Environment Agency LIDAR over its WCS, for the route builder's tools (tools/line/terrain.mjs): WGS84 to
// the British National Grid, and a box of the Composite DTM 1 m (Open Government Licence: "Contains Environment Agency
// information © Environment Agency and/or database right"), as tools/lidar-to-terrain.mjs fetches it: one request at a time, a
// pause between, backing off on the service's 429 (eaGrid).
const rad = Math.PI / 180;
/** WGS84 latitude and longitude to OSGB36 National Grid eastings and northings (Helmert, then Transverse Mercator; a few
 * metres at worst). */
export function toBNG(lat, lon) {
  let a = 6378137, f = 1 / 298.257223563, e2 = 2 * f - f * f;
  let p = lat * rad, l = lon * rad, nu = a / Math.sqrt(1 - e2 * Math.sin(p) ** 2);
  const x1 = nu * Math.cos(p) * Math.cos(l), y1 = nu * Math.cos(p) * Math.sin(l), z1 = nu * (1 - e2) * Math.sin(p);
  const s = -20.4894e-6, rx = -0.1502 / 3600 * rad, ry = -0.2470 / 3600 * rad, rz = -0.8421 / 3600 * rad;
  const x2 = -446.448 + (1 + s) * x1 - rz * y1 + ry * z1, y2 = 125.157 + rz * x1 + (1 + s) * y1 - rx * z1, z2 = -542.060 - ry * x1 + rx * y1 + (1 + s) * z1;
  a = 6377563.396; const b = 6356256.909; e2 = 1 - (b * b) / (a * a);
  const pr = Math.hypot(x2, y2); l = Math.atan2(y2, x2); p = Math.atan2(z2, pr * (1 - e2));
  for (let i = 0; i < 10; i++) { nu = a / Math.sqrt(1 - e2 * Math.sin(p) ** 2); p = Math.atan2(z2 + e2 * nu * Math.sin(p), pr); }
  const F0 = 0.9996012717, p0 = 49 * rad, l0 = -2 * rad, N0 = -100000, E0 = 400000, n = (a - b) / (a + b);
  const sp = Math.sin(p), cp = Math.cos(p), tp = Math.tan(p);
  nu = a * F0 / Math.sqrt(1 - e2 * sp * sp); const rho = a * F0 * (1 - e2) / Math.pow(1 - e2 * sp * sp, 1.5), eta2 = nu / rho - 1;
  const dp = p - p0, pp = p + p0;
  const M = b * F0 * ((1 + n + 5 / 4 * n * n + 5 / 4 * n ** 3) * dp - (3 * n + 3 * n * n + 21 / 8 * n ** 3) * Math.sin(dp) * Math.cos(pp)
    + (15 / 8 * n * n + 15 / 8 * n ** 3) * Math.sin(2 * dp) * Math.cos(2 * pp) - 35 / 24 * n ** 3 * Math.sin(3 * dp) * Math.cos(3 * pp));
  const I = M + N0, II = nu / 2 * sp * cp, III = nu / 24 * sp * cp ** 3 * (5 - tp * tp + 9 * eta2), IIIA = nu / 720 * sp * cp ** 5 * (61 - 58 * tp * tp + tp ** 4);
  const IV = nu * cp, V = nu / 6 * cp ** 3 * (nu / rho - tp * tp), VI = nu / 120 * cp ** 5 * (5 - 18 * tp * tp + tp ** 4 + 14 * eta2 - 58 * tp * tp * eta2);
  const dl = l - l0;
  return [E0 + IV * dl + V * dl ** 3 + VI * dl ** 5, I + II * dl * dl + III * dl ** 4 + IIIA * dl ** 6];
}

const MODELS = {
  dtm: ['https://environment.data.gov.uk/spatialdata/lidar-composite-digital-terrain-model-dtm-1m/wcs', '13787b9a-26a4-4775-8523-806d13af58fc__Lidar_Composite_Elevation_DTM_1m'],
  // the first-return surface: what the laser met first, a viaduct's deck where the DTM has the street under it
  dsm: ['https://environment.data.gov.uk/spatialdata/lidar-composite-digital-surface-model-first-return-dsm-1m/wcs', 'df4e3ec3-315e-48aa-aaaf-b5ae74d7b2bb__Lidar_Composite_Elevation_FZ_DSM_1m'],
};
/** Requests to the service one at a time, GAP ms apart (it limits bursts: answering 429 to a few at once), however many
 *  callers ask together; a 429 waits its Retry-After, else BACKOFF doubling each time up to BACKOFF_MAX, the whole queue
 *  with it (the limit is the service's, not one request's). */
// (EA_TRIES_SLOW: fewer tries at a 429, for a run that can take the box from elsewhere: tools/line/terrain.mjs, Mapterhorn)
const GAP = 2000, BACKOFF = 15000, BACKOFF_MAX = 300000, TRIES_SLOW = Number(process.env.EA_TRIES_SLOW) || 12, TRIES = 4;
let queue = Promise.resolve(), last = 0;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const inTurn = fn => { const p = queue.then(async () => { const wait = last + GAP - Date.now(); if (wait > 0) await sleep(wait); try { return await fn(); } finally { last = Date.now(); } }); queue = p.catch(() => {}); return p; };
/** The DTM (or with model 'dsm' the first-return surface) over a box in National Grid metres, w by h samples, rows from
 *  the north; NaN in a void. */
export async function eaGrid(e0, n0, e1, n1, w, h, model = 'dtm') {
  const [WCS, COVERAGE] = MODELS[model];
  const url = `${WCS}?service=WCS&version=2.0.1&request=GetCoverage&coverageId=${COVERAGE}&subset=E(${e0},${e1})&subset=N(${n0},${n1})&format=text/plain&scalesize=i(${w}),j(${h})`;
  for (let tries = 0; ; tries++) {
    let after = NaN;
    try {
      return await inTurn(async () => {
        const res = await fetch(url);
        // outside the survey (the sea off the coast): a void, not an error
        if (res.status === 404) return new Float32Array(w * h).fill(NaN);
        if (res.status === 429) { after = Number(res.headers.get('retry-after')) * 1000; throw new Error('HTTP 429'); }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const text = await res.text(), at = text.indexOf('Band 0:'); if (at < 0) throw new Error('no band in the answer: ' + text.slice(0, 200));
        const vals = text.slice(at + 7).trim().split(/\s+/).map(Number);
        if (vals.length !== w * h) throw new Error(`${vals.length} values for ${w}x${h}`);
        return Float32Array.from(vals, v => Number.isFinite(v) && v > -100 && v < 2000 ? v : NaN);
      });
    } catch (err) {
      const slow = /429/.test(err.message);
      if (tries >= (slow ? TRIES_SLOW : TRIES)) throw err;
      const wait = slow ? (Number.isFinite(after) && after > 0 ? after : Math.min(BACKOFF_MAX, BACKOFF * 2 ** tries)) : 2000 * 2 ** tries;
      console.log(`  retrying ${e0},${n0} in ${Math.round(wait / 1000)} s: ${err.message}`);
      await inTurn(() => sleep(wait));
    }
  }
}
