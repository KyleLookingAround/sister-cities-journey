// Calls a train makes only to pick up or only to set down (a sleeper's on its way out of London, src/data/network/calls.json,
// R26 step 5): a pattern's call carries `only`, and the planner, the crowd and the next trains out keep to it. Absent, a
// call is both, so a pattern no rule names is as it was. Pure.
import FILE from '../data/network/calls.json';
import type { NetworkDef, PatternDef } from './types.ts';

interface CallRule { operator: string; home: string; places: string[]; note?: string }
const RULES = (FILE as { rules: CallRule[] }).rules;
const BY_OPERATOR = new Map<string, CallRule[]>();
for (const r of RULES) BY_OPERATOR.set(r.operator, [...(BY_OPERATOR.get(r.operator) ?? []), r]);

/** A pattern's calls with the rules applied: on a train leaving a rule's home (its first call, or the place the
 *  service starts from: a built line's piece of a longer train, src/data/network/network.json), the rule's places pick
 *  up only; on one going to it (its last call, or its headsign), they set down only. A call that says for itself is
 *  left as it is. In place; returns whether any changed. */
export function applyCallRules(net: NetworkDef, p: PatternDef, rules: CallRule[] | undefined = BY_OPERATOR.get(p.service.operator)): boolean {
  if (!rules) return false;
  const first = p.calls[0]?.place, last = p.calls[p.calls.length - 1]?.place; let changed = false;
  for (const r of rules) {
    const home = net.places[r.home]?.name ?? r.home;
    const only = first === r.home || p.service.origin === home ? 'pick-up' : last === r.home || p.service.headsign === home ? 'set-down' : null; if (!only) continue;
    for (const c of p.calls) if (!c.only && c.place !== r.home && r.places.includes(c.place)) { c.only = only; changed = true; }
  }
  if (changed) ONLY.delete(p);
  return changed;
}
/** Every pattern of a network with the rules applied (the built network's, after it's loaded; the skeleton's as they're
 *  folded in, src/sim/skeleton.ts). */
export function callRules(net: NetworkDef): NetworkDef {
  for (const p of net.patterns) applyCallRules(net, p);
  return net;
}
/** A pattern's calls only to pick up (1) or only to set down (2), by index; null where it has none (nearly every
 *  pattern), worked out once a pattern so the planner's inner loop reads a typed array, not the calls. */
const ONLY = new WeakMap<PatternDef, Uint8Array | null>();
export function onlyOf(p: PatternDef): Uint8Array | null {
  let o = ONLY.get(p);
  if (o === undefined) {
    o = null;
    for (let i = 0; i < p.calls.length; i++) { const x = p.calls[i]!.only; if (x) { o ??= new Uint8Array(p.calls.length); o[i] = x === 'pick-up' ? 1 : 2; } }
    ONLY.set(p, o);
  }
  return o;
}
/** Whether a passenger may board at call i of a pattern, and alight at call j. */
export const boardsAt = (p: PatternDef, i: number): boolean => onlyOf(p)?.[i] !== 2;
export const alightsAt = (p: PatternDef, j: number): boolean => onlyOf(p)?.[j] !== 1;
/** A call's name as a board lists it: "Crewe (pick up only)", "Preston (set down only)", or as it is. */
export const callName = (name: string, only?: 'pick-up' | 'set-down'): string => only === 'pick-up' ? `${name} (pick up only)` : only === 'set-down' ? `${name} (set down only)` : name;
