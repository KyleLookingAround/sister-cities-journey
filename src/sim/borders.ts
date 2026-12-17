// Crossing a border, by rule for every border, and the side of the road each country drives on (docs/decisions/ADR-2026-11-29-packs-and-tags.md): which country a place
// is in (from its language tag), and what a train crossing into a country says, from the country packs
// (src/data/countries/borders.json): the welcome in each of the country's languages, then in the train's own if that's
// another. Where a line crosses is data (a path's `borders`, found from OpenStreetMap's boundaries by
// tools/build-line.mjs), never written by hand. Pure.
import PACKS from '../data/countries/borders.json';
import type { BorderDef } from './types.ts';

interface CountryPack { name: string; lang: string; langs?: string[]; welcome: Record<string, string> }
const COUNTRIES = (PACKS as { countries: Record<string, CountryPack> }).countries;
const LEFT = new Set((PACKS as { drivesLeft: { countries: string[] } }).drivesLeft.countries);

/** The country (ISO 3166 alpha-2) a BCP 47 language tag says: en-GB is GB, fr-BE is BE; GB when it says none. */
export function countryOfLang(lang: string): string { return (lang.split('-')[1] ?? 'GB').toUpperCase(); }

/** Whether a country (ISO 3166 alpha-2, either case) drives on the left: the table in borders.json, else the right. */
export function drivesLeft(code: string): boolean { return LEFT.has(code.toUpperCase()); }

/** The language a country's announcements and signs are in (its first, where it has several). */
export function langOf(code: string, fallback = 'en-GB'): string { return COUNTRIES[code]?.lang ?? fallback; }

/** What's said on a train crossing into a country: its welcome in each of the country's languages, then in the train's
 *  own language if it's another; nothing for a country with no pack. */
export function borderWords(code: string, trainLang: string): { lang: string; text: string }[] {
  const p = COUNTRIES[code]; if (!p) return [];
  const langs = [...(p.langs ?? [p.lang])];
  if (!langs.some(l => l.split('-')[0] === trainLang.split('-')[0])) langs.push(trainLang);
  return langs.map(l => ({ lang: l, text: p.welcome[l.split('-')[0]!] ?? '' })).filter(w => w.text);
}

/** A line's borders by rule, where its data names none (built lines and skeleton bodies carry the map's crossings;
 *  a line into a country not built has none): between two places along it in a row (its calls and the stations it passes) in different countries (by
 *  their language tags), a border halfway between them. Estimated: with every station passed counted, it's within half
 *  the gap between two stations of the real one. */
export function bordersByRule(calls: { place: string; at: number }[], passes: { place: string; at: number }[], places: Record<string, { lang?: string } | undefined>): BorderDef[] {
  const along = [...calls, ...passes].map(x => ({ at: x.at, lang: places[x.place]?.lang })).filter((x): x is { at: number; lang: string } => !!x.lang).sort((a, b) => a.at - b.at);
  const out: BorderDef[] = [];
  for (let k = 1; k < along.length; k++) {
    const a = along[k - 1]!, b = along[k]!, ca = countryOfLang(a.lang), cb = countryOfLang(b.lang);
    if (ca !== cb) out.push({ at: Math.round((a.at + b.at) / 2), to: cb, estimated: true });
  }
  return out;
}
