// The sound's packs (src/data/soundscape.json): chimes, siren styles and birds by country, matched by tags with the
// most specific item winning (docs/decisions/ADR-2026-11-29-packs-and-tags.md). Regional and local packs slot in under a
// country as `gb/north-west`, `gb/north-west/stockport`, and are tried first. Pure.
import PACKS from '../../data/soundscape.json';
import type { Habitat } from './mix.ts';

export interface SoundItem { kind: 'chime' | 'siren' | 'bird'; tags: string[]; notes?: number[]; style?: string; bird?: string }
/** A recorded bed: a CC0 recording looped (tools/sound-beds.mjs), its file under public/ and its credit. */
/** A recorded bed; `moment` ones (the sea's) are fetched only when the mix first wants them. */
export interface Bed { file: string; seconds: number; title: string; author: string; source: string; licence: string; moment?: boolean }
interface PackFile { packs: Record<string, { items: SoundItem[] }>; beds?: Record<string, Bed> }
const FILE = PACKS as PackFile;
/** The recorded beds there are (carriage, rain, station; the sea's surf and gale), by name. */
export const BEDS: Record<string, Bed> = FILE.beds ?? {};

export type Bird = 'pigeon' | 'crow' | 'gull';

/** The country pack's id for a BCP 47 language tag (en-GB → gb), Britain's by default. */
export function countryOf(lang: string): string {
  const c = (lang.split('-')[1] ?? '').toLowerCase();
  return FILE.packs[c] ? c : 'gb';
}

/** The packs to try for a place, most specific first: its local pack, its region's, its country's. */
function chain(where: string): SoundItem[][] {
  const parts = where.split('/'), out: SoundItem[][] = [];
  for (let i = parts.length; i > 0; i--) { const p = FILE.packs[parts.slice(0, i).join('/')]; if (p) out.push(p.items); }
  if (!out.length) out.push(FILE.packs['gb']!.items);
  return out;
}
/** Whether a wanted tag gives an item's tag: the same tag, or for `operator:x` the operator's name containing x
 *  (wanted as `operator=<name>`, so "Avanti West Coast" gives operator:avanti). */
function has(want: readonly string[], tag: string): boolean {
  if (want.includes(tag)) return true;
  if (!tag.startsWith('operator:')) return false;
  const x = tag.slice(9);
  return want.some(w => w.startsWith('operator=') && w.slice(9).includes(x));
}
/** How well an item's tags match: every one of its tags must be wanted; more matched tags is more specific. */
function score(item: SoundItem, want: readonly string[]): number {
  if (!item.tags.every(t => has(want, t))) return -1;
  return item.tags.length;
}

/** The best item of a kind for these tags: the most specific pack that has a match, then the item matching most tags. */
export function pick(where: string, kind: SoundItem['kind'], want: readonly string[]): SoundItem | null {
  for (const items of chain(where)) {
    let best: SoundItem | null = null, bs = -1;
    for (const it of items) { if (it.kind !== kind) continue; const s = score(it, want); if (s > bs) { bs = s; best = it; } }
    if (best) return best;
  }
  return null;
}

/** The chime's notes: a station's, or the operator's on board. */
export function chimeNotes(where: string, platform: boolean, operator: string): number[] {
  const op = operator.toLowerCase().replace(/[^a-z]/g, '');
  const it = pick(where, 'chime', platform ? ['platform'] : ['onboard', `operator=${op}`]);
  return it?.notes ?? [659.3, 523.3];
}

/** The birds heard in a habitat (at a station, its pigeons too). An item lists the habitats it's found in. */
export function birdsOf(where: string, habitat: Habitat, station: boolean): Bird[] {
  const out = new Set<Bird>();
  for (const items of chain(where)) for (const it of items) {
    if (it.kind !== 'bird' || !it.bird) continue;
    if (it.tags.includes(habitat) && (it.bird !== 'pigeon' || station)) out.add(it.bird as Bird);
  }
  return [...out];
}

/** The siren's style (a hook for the street's sounds): wail, two-tone or yelp. */
export function sirenOf(where: string): string { return pick(where, 'siren', [])?.style ?? 'wail'; }
