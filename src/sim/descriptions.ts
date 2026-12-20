// A sight's one line (docs/decisions/ADR-2026-12-18-go-to-what-you-saw.md): from its country's descriptions file
// (DescriptionsDef, Wikidata's, tools/descriptions.mjs), in the language asked for, else English, else any it has.
// Pure: the file goes in, the line comes out; src/app/descriptions.ts fetches the file when a sight is first wanted.
import type { DescriptionsDef } from './types.ts';

/** A sight's description and how widely it's known: in `lang` (BCP 47, en-GB or de) where the file has it, else in
 *  English, else the first language it has; null for a sight the file doesn't list. */
export function describe(def: DescriptionsDef | null | undefined, qid: string, lang = 'en'): { text: string; lang: string; known: number } | null {
  const it = def?.items[qid]; if (!def || !it) return null;
  const want = [lang.split('-')[0]!, 'en', ...def.langs];
  for (const l of want) { const k = def.langs.indexOf(l), text = k >= 0 ? it[k + 1] : undefined; if (typeof text === 'string' && text) return { text, lang: l, known: it[0] }; }
  return null;
}
