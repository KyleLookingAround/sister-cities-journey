// The journey's own announcements by language (src/data/countries/announce.json): the templates for a language (its
// own, else its country's first, else British English), filled in, with times said the country's way. Pure.
import FILE from '../data/countries/announce.json';

export interface Sayings { say: string; and: string; platform: string; here: string; arrive: string; arriveNonstop: string; late: string; short: string; alter: string; hold: string; welcome: string; welcomeLast: string; next: string; last: string;
  /** A train's calls only to pick up or only to set down (src/sim/calls.ts): named once aboard, and said on the way into each. */
  pickUpList: string; setDownList: string; pickUpHere: string; setDownHere: string;
  /** A sleeper's first words of the morning (src/sim/journey.ts, morningAt): {to}, {time} its arrival there. */
  morning: string }
const LANGS = (FILE as { langs: Record<string, Sayings> }).langs;

/** The templates for a language tag: its own, else the first of its language's (de-LI is de-DE), else British English. */
export function sayingsFor(lang: string): Sayings & { lang: string } {
  if (LANGS[lang]) return { lang, ...LANGS[lang]! };
  const base = lang.split('-')[0]!, k = Object.keys(LANGS).find(x => x.split('-')[0] === base);
  return k ? { lang: k, ...LANGS[k]! } : { lang: 'en-GB', ...LANGS['en-GB']! };
}
/** A template with its placeholders filled ({x} left as is where no value is given). */
export const fill = (t: string, v: Record<string, string | number>): string => t.replace(/\{(\w+)\}/g, (m, k: string) => (k in v ? String(v[k]) : m));
/** A list as the language says it: "A, B and C". */
export const listIn = (xs: string[], and: string): string => (xs.length > 1 ? xs.slice(0, -1).join(', ') + and + xs[xs.length - 1] : xs[0] ?? '');
/** A clock time ("HH:MM") as said: "09:12" in Britain (the voice reads it), "9 h 12" in France, "9 Uhr 12" in Germany. */
export function sayTime(hm: string, fmt: string): string {
  const [h = '0', m = '00'] = hm.split(':'), H = String(Number(h));
  return fmt === 'HH:MM' ? `${h.padStart(2, '0')}:${m}` : fmt.replace('HH', h.padStart(2, '0')).replace('H', H).replace('MM', m);
}
