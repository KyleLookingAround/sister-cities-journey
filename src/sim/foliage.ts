// The leaves through the year, by rule for every place: broadleaves bare in winter, budding in spring, full in summer
// and turning in autumn. Leaf-out comes later the further north and the higher up (about 2.5 days a degree of latitude
// and 3 days a hundred metres, round 20 April at 50° N near sea level, the European phenological gardens' beech and
// oak), and the leaves turn and fall earlier the same way (falling round 27 October at 50° N; oak and young beech hold
// their dry leaves into early winter). The view
// (src/render/buildings.ts) draws a share of the broadleaves bare, the rest fresh green, green or turned, from this.
// Pure: a date, a latitude and a height in; shares out.

export interface Foliage {
  /** The share of broadleaves in leaf (0 bare to 1 all in leaf). */
  leaf: number;
  /** The share of the leaves left that have turned (bronze, rust, gold). */
  turn: number;
  /** How fresh the green is: 1 just after leaf-out, 0 by midsummer. */
  fresh: number;
}

const ramp = (x: number, a: number, b: number) => Math.max(0, Math.min(1, (x - a) / (b - a)));
const dayOfYear = (date: string): number => {
  const [y = 2026, m = 1, d = 1] = date.split('-').map(Number);
  return Math.floor((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 0)) / 86400000);
};

/** The leaves on a date at a latitude (degrees) and a height (m above sea level). */
export function foliageAt(date: string, lat: number, height = 50): Foliage {
  const d = dayOfYear(date), h = Math.max(0, height);
  const out = 110 + 2.5 * (lat - 50) + 0.03 * h;    // leaf-out
  const fall = 300 - 3 * (lat - 50) - 0.02 * h;      // leaf-fall
  // the leaves fall over a month or so, but oak and young beech hold their dry brown ones into the winter, a quarter of
  // the crowns until about six weeks after leaf-fall, gone by the turn of the year
  const leaf = Math.min(ramp(d, out - 12, out + 12), 1 - 0.7 * ramp(d, fall - 12, fall + 30) - 0.25 * ramp(d, fall + 30, fall + 75));
  const turn = ramp(d, fall - 40, fall);
  const fresh = d >= out - 12 && d < out + 60 ? 1 - ramp(d, out, out + 60) : 0;
  return { leaf, turn, fresh };
}
