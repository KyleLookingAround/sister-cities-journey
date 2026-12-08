// The leaves through the year, by rule for every place: broadleaves bare in winter, budding in spring, full in summer
// and turning in autumn. Leaf-out comes later the further north and the higher up (about 2.5 days a degree of latitude
// and 3 days a hundred metres, round 20 April at 50° N near sea level, the European phenological gardens' beech and
// oak), and the leaves turn and fall earlier the same way (3 days a hundred metres, and what's held goes sooner higher up) (falling round 6 November at 50° N; oak and young beech hold
// their dry leaves into early winter). The tropics are in leaf all year, and the southern hemisphere's seasons are half a
// year on. The view
// (src/render/buildings.ts) draws a share of the broadleaves bare, the rest fresh green, green or turned, from this.
// Pure: a date, a latitude and a height in; shares out.

export interface Foliage {
  /** The share of broadleaves in leaf (0 bare to 1 all in leaf). */
  leaf: number;
  /** The share of the leaves left that have turned (bronze, rust, gold). */
  turn: number;
  /** How fresh the green is: 1 just after leaf-out, 0 by midsummer. */
  fresh: number;
  /** The share of the leaves left that are the dry ones held into winter (oak's and young beech's bronze): the gold and
   *  rust of birch, maple and hornbeam drop first, so by late autumn what's left is brown. */
  held: number;
}

const ramp = (x: number, a: number, b: number) => Math.max(0, Math.min(1, (x - a) / (b - a)));
const dayOfYear = (date: string): number => {
  const [y = 2026, m = 1, d = 1] = date.split('-').map(Number);
  return Math.floor((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 0)) / 86400000);
};

/** The leaves on a date at a latitude (degrees) and a height (m above sea level). */
export function foliageAt(date: string, lat: number, height = 50): Foliage {
  const a = Math.abs(lat), h = Math.max(0, height);
  // the tropics in leaf all year; the southern hemisphere's seasons half a year on
  if (a < 23) return { leaf: 1, turn: 0, fresh: 0, held: 0 };
  const d = lat < 0 ? (dayOfYear(date) + 182) % 365 : dayOfYear(date);
  const out = 110 + 2.5 * (a - 50) + 0.03 * h;      // leaf-out
  const fall = 310 - 3 * (a - 50) - 0.03 * h;       // leaf-fall
  // half the crowns drop their leaves over a month or so; oak and young beech hold their dry brown ones into the winter,
  // gone over the next six weeks (in late November in Manchester about half the broadleaves bare, most of the rest bronze).
  // Higher up there's little oak and the frosts strip the beech and the larch: what's held is gone within a fortnight
  // (an Alpine valley at 1,000 m bare by mid-November)
  const held = 70 - 50 * ramp(h, 300, 900);
  const leaf = Math.min(ramp(d, out - 12, out + 12), 1 - 0.5 * ramp(d, fall - 10, fall + 25) - 0.45 * ramp(d, fall + 25, fall + Math.max(30, held)));
  const turn = ramp(d, fall - 40, fall);
  const fresh = d >= out - 12 && d < out + 60 ? 1 - ramp(d, out, out + 60) : 0;
  const heldShare = ramp(d, fall, fall + Math.min(30, held * 0.5));
  return { leaf, turn, fresh, held: heldShare };
}
