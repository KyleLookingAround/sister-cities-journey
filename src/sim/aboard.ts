// Places on board (Walk the train, slice 3; docs/decisions/ADR-2026-12-18-walk-the-train.md): first class, the café,
// bistro, shop or bar, the galley and the quiet coach, from the unit family's data (src/data/aboard.json), placed in the
// cars of a train by its length and by which end leads (towards a place a family names, or from it). Pure: the same
// unit and service give the same places, in a test and on the page; seatsOf (src/sim/units.ts) lays the seats by them.
import DATA from '../data/aboard.json';

export type PlaceKind = 'first' | 'cafe' | 'galley' | 'quiet';
/** A place on board in car k (0 the rear): its kind, and its stretch along the car from the car's middle, m (the whole
 *  car's length where it's the car); a café's name where the family gives one ("Shop", "Bordbistro", "Bar"). */
export interface OnBoard { car: number; kind: PlaceKind; from: number; to: number; name?: string }

interface PlaceIn { kind: PlaceKind; car?: string | number; cars?: (string | number)[]; from?: number; to?: number; name?: string; deck?: 0 | 1 }
interface FamilyIn { re: string; cars: number; names: string[]; leads?: string[]; places: PlaceIn[] }
interface RuleIn { kinds: string[]; minCars: number; places: PlaceIn[] }
const FAMILIES = DATA.families as FamilyIn[], RULES = DATA.rules as RuleIn[];

/** What a train's places come from: its unit's name, its kind of service, its cars, their length, the deck the
 *  passenger rides (a double-deck car's places on the other deck aren't this spec's), and the board's names for where
 *  it's going and where it came from. */
export interface AboardIn { unit: string; kind: string; cars: number; car: number; deck: 0 | 1; headsign?: string; origin?: string }

/** The places on board of a train, car by car (src/data/aboard.json): its family's, matched by name and length, else
 *  the rule for its kind and length; none where neither has any. */
export function aboardFor(t: AboardIn): OnBoard[] {
  const fam = FAMILIES.find(f => f.cars === t.cars && new RegExp(f.re, 'i').test(t.unit));
  const rule = fam ? null : RULES.find(r => r.kinds.includes(t.kind) && t.cars >= r.minCars);
  const places = fam?.places ?? rule?.places;
  if (!places) return [];
  // the list's first car leads towards a place the family names, and trails from one (the front where it names neither)
  const leads = fam?.leads ?? [], trails = !!t.origin && leads.includes(t.origin) && !(t.headsign && leads.includes(t.headsign));
  const first = (i: number) => trails ? i : t.cars - 1 - i;   // the list's ith car, as the sim counts (0 the rear)
  const index = (c: string | number): number => {
    if (fam && typeof c === 'string') return fam.names.indexOf(c);
    if (c === 'mid') return Math.floor(t.cars / 2);
    const n = Number(c); return n < 0 ? t.cars + n : n;
  };
  const out: OnBoard[] = [];
  for (const p of places) {
    if (p.deck !== undefined && p.deck !== t.deck) continue;
    for (const c of p.cars ?? (p.car !== undefined ? [p.car] : [])) {
      const i = index(c); if (i < 0 || i >= t.cars) continue;
      // (the share from the car's end nearer the list's first car: its +u end where that car is the front)
      const a = p.from ?? 0, b = p.to ?? 1, h = t.car / 2, s = trails ? 1 : -1;
      const u0 = s * (a * t.car - h), u1 = s * (b * t.car - h);
      out.push({ car: first(i), kind: p.kind, from: Math.min(u0, u1), to: Math.max(u0, u1), ...(p.name ? { name: p.name } : {}) });
    }
  }
  return out;
}

/** The places of car k of that kind. */
export const placesIn = (all: readonly OnBoard[] | undefined, k: number, kind?: PlaceKind): OnBoard[] =>
  (all ?? []).filter(p => p.car === k && (!kind || p.kind === kind));

/** The place of a kind at u along car k (from its middle), if any. */
export const placeAt = (all: readonly OnBoard[] | undefined, k: number, u: number, kind: PlaceKind): OnBoard | undefined =>
  (all ?? []).find(p => p.car === k && p.kind === kind && u >= p.from && u <= p.to);
