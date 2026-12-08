// The ground's cover through the year, by rule for every place (docs/ART.md, Ground): how green the grass is, how dry
// in a southern summer, how straw-coloured in a continental winter, and what the fields are sown with month by month.
// The farm year is the season's calendar (src/sim/season.ts fields) with green cereal and maize added, run earlier the
// further south and later the further north (about a month each way over eight degrees of latitude); a region's style pack (src/sim/packs.ts BuildStyle `land`) says how
// much of its farmland is arable, vines, orchards or hay meadow, and which palette its grass takes. The climate
// (src/sim/climate.ts) says how warm and wet the month is. The view (src/render/buildings.ts, src/render/terrain.ts)
// turns the kinds and shares into colours from the tokens. Pure: a month, a climate and a style in; shares out.
import type { MonthClimate } from './climate.ts';
import { fields as seasonFields } from './season.ts';

/** What a field holds in a month. */
export type FieldKind = 'pasture' | 'ley' | 'meadow' | 'cereal' | 'ripe' | 'stubble' | 'plough' | 'rape' | 'maize' | 'vines' | 'orchard';
export const FIELD_KINDS: FieldKind[] = ['pasture', 'ley', 'meadow', 'cereal', 'ripe', 'stubble', 'plough', 'rape', 'maize', 'vines', 'orchard'];
/** The grass's palette (the --map-grass-<palette>-* tokens): Atlantic (Britain, Ireland, the Low Countries, Brittany),
 *  continental (northern France to Bavaria), Mediterranean (the Languedoc, Italy's coasts), Alpine (the mountains). */
export type GrassPalette = 'atlantic' | 'continental' | 'mediterranean' | 'alpine';
export interface LandStyle {
  /** Shares of the open farmland: arable (the calendar's crops), vines, orchards and hay meadow; pasture takes the rest. */
  arable?: number; vines?: number; orchards?: number; meadow?: number;
  grass?: GrassPalette;
  /** The soil's token (--map-<name>) where it isn't the brown everywhere else has: South Devon's red (pack
   *  `build.stone.soil`). */
  soil?: string;
}
export interface Land {
  /** The grass's palette. */
  grass: GrassPalette;
  /** How fresh the grass is: 1 in the spring flush, 0 in high summer or winter. */
  fresh: number;
  /** How burnt by a dry summer: 0 green, 1 straw (the Languedoc in July). */
  dry: number;
  /** How dormant in the cold: 0 growing, 1 winter straw (a Franconian January). */
  dormant: number;
  /** What the fields hold, weighted (sums to 1). */
  fields: Record<FieldKind, number>;
  /** How the vines look: 0 bare wood, 1 in full leaf; `turn` how far their leaves have gone gold and red. */
  vineLeaf: number; vineTurn: number;
  /** How far the green cereal covers its soil: winter wheat and barley sown in autumn are thin rows over brown soil
   *  through the winter (about a third), closing over in spring, full from April to the harvest. */
  cerealCover: number;
  /** The soil's token, if the region has its own (LandStyle soil). */
  soil?: string;
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
/** What the season's calendar (src/sim/season.ts fields: grazing, leys, pale grass, rape, hay, corn, stubble and
 *  ploughland by month) leaves out: green cereal (winter wheat and barley, sown in autumn, green until June) and maize
 *  (sown in May, cut in October), as a share of the arable, by month (index 0 = January). */
const CEREAL = [0.45, 0.45, 0.4, 0.4, 0.45, 0.35, 0.05, 0, 0.05, 0.3, 0.45, 0.45];
const MAIZE = [0, 0, 0, 0, 0.08, 0.15, 0.15, 0.2, 0.25, 0.12, 0, 0];

/** The farm year's months at a latitude: earlier the further south (a month over eight degrees), later north. */
export const farmShift = (lat: number): number => Math.max(-1.2, Math.min(1.2, (50 - Math.abs(lat)) / 8));

/** The season's calendar in a (fractional) month, between its months, as this rule's arable kinds (each a share of
 *  the arable) and the hay cut in summer (a share of the meadows). */
function calendarIn(month: number): { plough: number; cereal: number; ripe: number; stubble: number; rape: number; maize: number; hay: number } {
  const at = (i: number) => {
    const f = seasonFields(`2026-${String(i + 1).padStart(2, '0')}-15`, 50);
    const crops = f.rape + f.corn + f.stubble + f.plough, cereal = CEREAL[i]!, maize = MAIZE[i]!, rest = Math.max(0, 1 - cereal - maize);
    const k = crops > 0 ? rest / crops : 0;
    return { plough: f.plough * k, cereal: crops > 0 ? cereal : cereal + rest, ripe: f.corn * k, stubble: f.stubble * k, rape: f.rape * k, maize, hay: f.hay / (f.hay + f.grass + f.lush + f.pale) };
  };
  const m = ((month - 1) % 12 + 12) % 12, i = Math.floor(m), t = m - i, a = at(i), b = at((i + 1) % 12);
  const mix = (x: number, y: number) => x + (y - x) * t;
  return { plough: mix(a.plough, b.plough), cereal: mix(a.cereal, b.cereal), ripe: mix(a.ripe, b.ripe), stubble: mix(a.stubble, b.stubble), rape: mix(a.rape, b.rape), maize: mix(a.maize, b.maize), hay: mix(a.hay, b.hay) };
}

/** The land in a month (1 to 12) at a latitude, in a climate, for a region's style. */
export function landAt(month: number, lat: number, c: MonthClimate, style: LandStyle = {}): Land {
  const mean = (c.high + c.low) / 2, wet = c.kinds.drizzle + c.kinds.rain + c.kinds.fog;
  // the grass: dormant in the cold or after frosty nights, burnt in a hot dry summer, fresh in a mild wet spring
  // (frosty nights brown the grass even where the days are mild: an Alpine valley in November)
  const dormant = clamp01(Math.max((6 - mean) / 7, (c.frost - 0.15) / 0.45));
  const dry = clamp01((c.high - 18) / 8) * clamp01(1 - wet * 2.0);
  const southern = lat < 0;
  const m = southern ? ((month + 5) % 12) + 1 : month;
  const spring = clamp01(1 - Math.abs(m + farmShift(lat) - 5) / 2) * clamp01((mean - 4) / 6);
  // and a second, smaller flush after the autumn rains where the autumn stays mild (the Mediterranean's green November;
  // too cool in Britain for much)
  const autumn = 0.6 * clamp01(1 - Math.abs(m - 11) / 1.5) * clamp01((mean - 9) / 4) * clamp01(wet * 4);
  const fresh = Math.max(spring, autumn) * (1 - dry);
  // the fields: the calendar run earlier in the south, the region's shares of each use
  const arable = clamp01(style.arable ?? 0.35), vines = clamp01(style.vines ?? 0), orchards = clamp01(style.orchards ?? 0), meadow = clamp01(style.meadow ?? 0.08);
  const pasture = Math.max(0, 1 - arable - vines - orchards - meadow);
  const { plough, cereal, ripe, stubble, rape, maize, hay } = calendarIn(m + farmShift(lat));
  // grass fields: most grazed, some leys re-sown greener
  const fields: Record<FieldKind, number> = {
    // (the hay cut in summer: a share of the meadows and the grass fields lie as cut, pale stripes)
    pasture: pasture * 0.7, ley: pasture * 0.3, meadow: meadow + pasture * hay * 0.4, vines, orchard: orchards,
    plough: plough * arable, cereal: cereal * arable, ripe: ripe * arable, stubble: stubble * arable, rape: rape * arable, maize: maize * arable,
  };
  let sum = 0; for (const k of FIELD_KINDS) sum += fields[k];
  if (sum > 0) for (const k of FIELD_KINDS) fields[k] /= sum; else fields.pasture = 1;
  // the vines: bud-burst in April, full leaf from June, gold and red in October, bare by December (a month earlier south)
  const vm = m + farmShift(lat) * 0.5;
  const vineLeaf = clamp01((vm - 4) / 2) * (1 - clamp01((vm - 10.6) / 1.2));
  const vineTurn = clamp01((vm - 9.2) / 1.2);
  // the cereal's cover: sown in October, a third by November, through the winter, closed over by April
  const cm = ((m + farmShift(lat) - 1) % 12 + 12) % 12 + 1;   // (the farm year's month, 1 to 12)
  const cerealCover = cm >= 10 ? 0.2 + 0.15 * clamp01((cm - 10) / 1.5) : cm <= 2 ? 0.35 : cm < 4 ? 0.35 + 0.65 * (cm - 2) / 2 : 1;
  return { grass: style.grass ?? 'atlantic', fresh, dry, dormant, fields, vineLeaf, vineTurn, cerealCover, ...(style.soil ? { soil: style.soil } : {}) };
}

/** The field kind at a share u (0 to 1) of the weights: the same u gives the same kind, so a field's own hash picks it. */
export function pickField(land: Land, u: number): FieldKind {
  let acc = 0;
  for (const k of FIELD_KINDS) { acc += land.fields[k]; if (u < acc) return k; }
  return 'pasture';
}
