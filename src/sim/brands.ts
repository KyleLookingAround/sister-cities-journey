// A train the map names by one of the operators that run it, where it has a brand of its own (the Nightjet out of
// München, which OpenStreetMap lists as DB Fernverkehr first): src/data/network/brands.json, a pattern's two ends and the
// operator the map gives. Applied as the skeleton's patterns fold in (src/sim/skeleton.ts), before its calls' rules. Pure.
import FILE from '../data/network/brands.json';
import type { NetworkDef, OperatorDef } from './types.ts';

interface BrandRule { operator: string; ends: [string, string]; brand: string; note?: string }
const DATA = FILE as unknown as { operators: Record<string, OperatorDef>; rules: BrandRule[] };

/** The operator a pattern runs as: its brand where a rule names it (either way between its ends), the brand then known
 *  to the network; else the operator the map gives. */
export function brandFor(net: NetworkDef, operator: string, first: string | undefined, last: string | undefined): string {
  const r = DATA.rules.find(x => x.operator === operator && ((x.ends[0] === first && x.ends[1] === last) || (x.ends[0] === last && x.ends[1] === first)));
  if (!r) return operator;
  const o = DATA.operators[r.brand]; if (o) net.operators[r.brand] ??= o;
  return r.brand;
}
