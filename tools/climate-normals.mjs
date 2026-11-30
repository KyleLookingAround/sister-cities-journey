// Builds the climate table the seeded weather draws from (src/data/climate.json): for every node of a grid over the UK
// and Europe, each month's odds of each kind of day (clear, fair, overcast, drizzle, rain, fog), the mean high and low,
// how often it freezes at night, how many of the wet days fall as snow, and the mean wind. From ERA5 reanalysis through
// Open-Meteo's historical weather API (https://open-meteo.com, data CC BY 4.0, "Weather data by Open-Meteo.com" and
// "Contains modified Copernicus Climate Change Service information"), daily values for a fortnight in the middle of
// each month over the years asked, the days sorted into kinds by rule:
//   rain: 4 mm or more; drizzle: 1 mm or more (the Met Office's rain day); fog: dry, the day's mean humidity 92 % or more and its mean wind under
//   9 km/h (ERA5 has no visibility; a still, saturated day is the proxy); else by the day's mean cloud: clear under
//   40 %, fair under 75 %, overcast above.
// A wet day falls as snow when its snowfall (cm) is at least half its precipitation (mm) times 1.4 (fresh snow is
// about seven times the depth of its water).
// The answers are cached in data/raw/climate/ (one file a node), so a run can stop and go on. Throttled to stay well
// inside the free API's limits (about 9,400 of its 10,000 weighted calls a day for the whole grid over three years).
// With --cached, nothing is fetched: a node not yet cached takes its nearest cached neighbour's months (for trying the
// table out while a fetch is still running; a real build has every node).
//   node tools/climate-normals.mjs [--years 2018-2020] [--step 2] [--cached]
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const [Y0, Y1] = arg('--years', '2018-2020').split('-').map(Number);
const STEP = Number(arg('--step', '2'));
// the box (degrees): Portugal and the Irish west to the Baltic and Greece, Sicily to the north of Scotland
const LAT0 = 36, LAT1 = 60, LON0 = -10, LON1 = 28;
const CACHE = join(root, 'data/raw/climate'); mkdirSync(CACHE, { recursive: true });
const VARS = ['precipitation_sum', 'snowfall_sum', 'cloud_cover_mean', 'temperature_2m_max', 'temperature_2m_min', 'wind_speed_10m_mean', 'relative_humidity_2m_mean'];
const PAUSE = Number(arg('--pause', '8000'));   // ms between calls of ten nodes: ~4,500 weighted calls an hour
const KINDS = ['clear', 'fair', 'overcast', 'drizzle', 'rain', 'fog'];

const nodes = [];
for (let lat = LAT0; lat <= LAT1; lat += STEP) for (let lon = LON0; lon <= LON1; lon += STEP) nodes.push([lat, lon]);
const key = ([lat, lon]) => `${lat}_${lon}`;
const cacheFile = n => join(CACHE, `${key(n)}-${Y0}-${Y1}.json`);
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function fetchJson(url) {
  for (let k = 0; k < 8; k++) {
    try {
      const r = await fetch(url);
      if (r.status === 429) { console.log('  limited, waiting a minute'); await sleep(65000); continue; }
      if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
      return await r.json();
    } catch (e) { console.log('  retry:', String(e).slice(0, 120)); await sleep(5000 * (k + 1)); }
  }
  throw new Error('gave up on ' + url);
}

/** Every node's days: fetched in groups of ten, a mid-month fortnight a call. */
async function fetchAll() {
  const todo = nodes.filter(n => !existsSync(cacheFile(n)));
  console.log(`${nodes.length} nodes, ${todo.length} to fetch, ${Y0}-${Y1}`);
  for (let i = 0; i < todo.length; i += 10) {
    const group = todo.slice(i, i + 10);
    const out = group.map(() => ({ elevation: 0, days: [] }));
    for (let y = Y0; y <= Y1; y++) for (let m = 1; m <= 12; m++) {
      const mm = String(m).padStart(2, '0');
      const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${group.map(n => n[0]).join(',')}&longitude=${group.map(n => n[1]).join(',')}` +
        `&start_date=${y}-${mm}-08&end_date=${y}-${mm}-21&daily=${VARS.join(',')}&timezone=GMT`;
      const res = await fetchJson(url), arr = Array.isArray(res) ? res : [res];
      arr.forEach((r, k) => {
        out[k].elevation = r.elevation;
        const d = r.daily;
        d.time.forEach((t, j) => out[k].days.push([Number(t.slice(5, 7)), ...VARS.map(v => d[v][j])]));
      });
      await sleep(PAUSE);
    }
    group.forEach((n, k) => writeFileSync(cacheFile(n), JSON.stringify(out[k])));
    console.log(`  ${Math.min(i + 10, todo.length)} / ${todo.length}`);
  }
}

const r2 = x => Math.round(x * 100) / 100, r1 = x => Math.round(x * 10) / 10;
function kindOf(p, cloud, wind, rh) {
  if (p >= 4) return 'rain';
  if (p >= 1) return 'drizzle';
  if (rh >= 92 && wind < 9) return 'fog';
  return cloud < 40 ? 'clear' : cloud < 75 ? 'fair' : 'overcast';
}

/** One node's months from its days. */
function months(days) {
  const out = [];
  for (let m = 1; m <= 12; m++) {
    const ds = days.filter(d => d[0] === m && d.slice(1).every(v => v !== null));
    const n = ds.length || 1, count = Object.fromEntries(KINDS.map(k => [k, 0]));
    let hi = 0, lo = 0, frost = 0, wet = 0, snow = 0, wind = 0;
    for (const [, p, sf, cloud, tmax, tmin, ws, rh] of ds) {
      count[kindOf(p, cloud, ws, rh)]++;
      hi += tmax; lo += tmin; wind += ws; if (tmin < 0) frost++;
      if (p >= 1) { wet++; if (sf >= p * 1.4 * 0.5) snow++; }
    }
    // the odds in the order of KINDS, then high, low, frost, snow share of the wet days, wind (m/s)
    out.push([...KINDS.map(k => r2(count[k] / n)), r1(hi / n), r1(lo / n), r2(frost / n), r2(wet ? snow / wet : 0), r1(wind / n / 3.6)]);
  }
  return out;
}

const cachedOnly = process.argv.includes('--cached');
if (!cachedOnly) await fetchAll();
const have = nodes.filter(n => existsSync(cacheFile(n)));
if (!have.length) { console.log('nothing cached yet'); process.exit(1); }
const nearest = n => have.reduce((b, m) => (Math.hypot(m[0] - n[0], m[1] - n[1]) < Math.hypot(b[0] - n[0], b[1] - n[1]) ? m : b));
const grid = nodes.map(n => { const c = JSON.parse(readFileSync(cacheFile(existsSync(cacheFile(n)) ? n : nearest(n)), 'utf8')); return { elev: Math.round(c.elevation), months: months(c.days) }; });
if (cachedOnly) console.log(`${have.length} of ${nodes.length} nodes cached; the rest from their nearest`);
const file = join(root, 'src/data/climate.json');
const old = JSON.parse(readFileSync(file, 'utf8'));
const json = {
  note: `Monthly climate on a ${STEP}-degree grid over the UK and Europe, for the seeded weather (src/sim/climate.ts, src/sim/weather.ts). Built by tools/climate-normals.mjs from ERA5 reanalysis through Open-Meteo's historical weather API (CC BY 4.0: Weather data by Open-Meteo.com; contains modified Copernicus Climate Change Service information), daily values for the 8th to the 21st of each month, ${Y0} to ${Y1}, each day sorted into a kind by rule (see the tool). A short sample, not a 30-year normal: right in its pattern (the Languedoc dry, the Alps snowy in winter, the Atlantic coasts wet), rough in its decimals.`,
  grid: { lat0: LAT0, lon0: LON0, step: STEP, rows: (LAT1 - LAT0) / STEP + 1, cols: (LON1 - LON0) / STEP + 1 },
  fields: [...KINDS, 'high', 'low', 'frost', 'snow', 'wind'],
  nodes: grid.map(g => [g.elev, g.months]),
  kinds: old.kinds,
};
writeFileSync(file, JSON.stringify(json).replace(/\],\[\d/g, s => s.replace('],[', '],\n[')) + '\n');
console.log('wrote', file);
