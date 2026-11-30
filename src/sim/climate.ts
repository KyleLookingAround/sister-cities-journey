// The climate anywhere the table covers (src/data/climate.json, built by tools/climate-normals.mjs from ERA5 through
// Open-Meteo): for a point and a month, the odds of each kind of day, the mean high and low, how often it freezes at
// night, the share of wet days that fall as snow, and the mean wind. Read between the four grid nodes round the point
// (bilinear), and moved to the point's height by rule: the air cools 6.5 °C a kilometre up, so the frost comes more
// often and more of the wet days are snow (a quarter more for each degree colder). Outside the grid, its nearest edge.
// Pure.
import climateJson from '../data/climate.json';

export type WeatherKind = 'clear' | 'fair' | 'overcast' | 'drizzle' | 'rain' | 'fog';
export const KINDS: WeatherKind[] = ['clear', 'fair', 'overcast', 'drizzle', 'rain', 'fog'];

export interface KindLook { cloud: number; rain: number; fog: number }
export interface MonthClimate {
  kinds: Record<WeatherKind, number>;
  /** Mean daily high and low (°C), the share of nights below freezing, the share of wet days that are snow, the mean
   *  wind (m/s), all at `height` (m). */
  high: number; low: number; frost: number; snow: number; wind: number; height: number;
}
interface Table {
  grid: { lat0: number; lon0: number; step: number; rows: number; cols: number };
  nodes: [number, number[][]][];
  kinds: Record<WeatherKind, KindLook>;
}
const T = climateJson as unknown as Table;
export const KIND_LOOKS = T.kinds;

/** The air's cooling with height (°C a metre). */
export const LAPSE = 0.0065;
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/** The node at row i, column j (clamped to the grid). */
const node = (i: number, j: number) => {
  const g = T.grid, r = Math.max(0, Math.min(g.rows - 1, i)), c = Math.max(0, Math.min(g.cols - 1, j));
  return T.nodes[r * g.cols + c]!;
};

/** The climate at a point (lat, lon), in a month (1 to 12), at a height (m above sea level; the grid's own ground
 *  height there when not given). */
export function climateAt(lat: number, lon: number, month: number, height?: number): MonthClimate {
  const g = T.grid, m = ((Math.round(month) - 1) % 12 + 12) % 12;
  const y = Math.max(0, Math.min(g.rows - 1, (lat - g.lat0) / g.step)), x = Math.max(0, Math.min(g.cols - 1, (lon - g.lon0) / g.step));
  const i = Math.floor(y), j = Math.floor(x), fy = y - i, fx = x - j;
  const corners: [number, number][] = [[i, j], [i, j + 1], [i + 1, j], [i + 1, j + 1]];
  const w = [(1 - fy) * (1 - fx), (1 - fy) * fx, fy * (1 - fx), fy * fx];
  const n = (T.nodes[0]![1][0] ?? []).length, f = new Array<number>(n).fill(0);
  let elev = 0;
  corners.forEach(([a, b], k) => {
    const [e, months] = node(a, b), row = months[m]!;
    elev += e * w[k]!; for (let q = 0; q < n; q++) f[q]! += row[q]! * w[k]!;
  });
  const kinds = {} as Record<WeatherKind, number>;
  KINDS.forEach((k, q) => { kinds[k] = f[q]!; });
  const [high = 10, low = 4, frost = 0, snow = 0, wind = 4] = f.slice(KINDS.length);
  const h = height ?? elev, cool = (h - elev) * LAPSE;
  // a degree colder: more nights below freezing (a night's low spreads about 4 °C either side of its mean) and a
  // quarter more of the wet days snow
  return { kinds, high: high - cool, low: low - cool, frost: clamp01(frost + cool / 8), snow: clamp01(snow + cool / 4), wind, height: h };
}

/** The ground height the grid's climate is for at a point (m), read between its nodes. */
export function gridHeight(lat: number, lon: number): number { return climateAt(lat, lon, 1).height; }

/** Whether snow lies on the ground in a month at a point and height, 0 to 1: where the month's mean is near or below
 *  freezing and a good share of its wet days are snow. */
export function snowCover(c: MonthClimate): number {
  const mean = (c.high + c.low) / 2;
  return clamp01((1.5 - mean) / 4) * clamp01(c.snow * 1.6);
}
