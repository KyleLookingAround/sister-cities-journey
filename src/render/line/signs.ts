// Station signs by country and place (src/data/countries/signs.json, docs/decisions/ADR-2026-11-29-packs-and-tags.md):
// every station takes its country's style (from its language tag: en-GB is gb), and a place with a style of its own
// (its manager's) takes that; so a line crossing a border changes its signs at the first station over it, by rule.
import PACK from '../../data/countries/signs.json';

export interface SignStyle {
  /** Tokens (--map-<name>) for the running-in board, the platform number signs and the fascia; an accent rule. */
  board: string; sign: string; fascia: string; accent?: string;
  /** A white frame inside the edge; Britain's double arrow; the word over a platform's number; after the name on the fascia. */
  frame: boolean; arrow: boolean; platform: string; suffix: string;
  /** The platform's edge: its faces ('brick', Britain's, unless 'concrete'), the token for the line behind the tactile
   *  strip (yellow-line unless given) and for the tactile strip (tactile unless given). */
  wall?: 'brick' | 'concrete'; line?: string; tactile?: string;
  /** The token for a station building's walls where they aren't brick (a pale stone, a render). */
  building?: string;
}
interface Pack { style: string; places?: Record<string, string>; regions?: Record<string, string> }
const FILE = PACK as { styles: Record<string, SignStyle>; packs: Record<string, Pack> };

/** The style for a station: its own, else its region's (the manager most of a region's stations have), else its
 *  country's, else Britain's. */
export function signStyle(place: string, lang: string, region?: string): SignStyle & { id: string } {
  const country = (lang.split('-')[1] ?? 'gb').toLowerCase(), pack = FILE.packs[country] ?? FILE.packs['gb']!;
  const id = pack.places?.[place] ?? FILE.packs['gb']!.places?.[place] ?? (region ? pack.regions?.[region] : undefined) ?? pack.style;
  return { id, ...(FILE.styles[id] ?? FILE.styles['northern']!) };
}
