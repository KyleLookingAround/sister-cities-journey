// LanguageTool over the pages' drafted language files (tools/pages/strings/<code>.json, every one but English): each
// phrase, its placeholders filled with plain sample words in that language, checked by the open-source LanguageTool
// server run here (Java), never the public API. What it flags is written to build/langcheck.json and printed: warnings
// for a speaker to look at, not failures; it doesn't replace a speaker's review, so the files' `status` stays as it is.
//
//    node tools/pages/langcheck.mjs [--lt data/raw/languagetool/LanguageTool-6.6]
//
// The server is LanguageTool's own download (languagetool.org/download, LGPL), unpacked into the git-ignored data/raw/.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '../..'), args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const lt = join(root, opt('lt', 'data/raw/languagetool/LanguageTool-6.6')), PORT = 8091, LANG = { de: 'de-DE', fr: 'fr', it: 'it', nl: 'nl' };
if (!existsSync(join(lt, 'languagetool-server.jar'))) { console.log(`langcheck: no LanguageTool server at ${lt} (unpack languagetool.org/download/LanguageTool-6.6.zip there); nothing checked`); process.exit(0); }

// sample words for the placeholders, so a phrase reads as a sentence (place names stay names; numbers are numbers)
const SAMPLE = {
  de: { from: 'Bern', to: 'Thun', name: 'Bern', line: 'Bern – Thun', sight: 'Kirche St. Peter', country: 'Deutschland', site: 'Window Seat', operator: 'SBB', km: '12 km', m: '40 m', h: '520 m', l: '480 m', time: '20 Minuten', n: '3', j: '4', s: '5', year: '1898', lat: '46.95', lon: '7.44', list: 'Kirche St. Peter', more: '', calling: '', train: 'Zug', side: 'linke', am: 'von links', pm: 'von rechts', thing: 'ein Viadukt von 40 m', what: 'ein Reisesimulator', stations: 'Halten', sights: 'Sehenswürdigkeiten', lines: 'Strecken', journeys: 'Fahrten' },
  fr: { from: 'Lyon', to: 'Dijon', name: 'Lyon', line: 'Lyon – Dijon', sight: 'église Saint-Pierre', country: 'France', site: 'Window Seat', operator: 'SNCF', km: '12 km', m: '40 m', h: '520 m', l: '480 m', time: '20 minutes', n: '3', j: '4', s: '5', year: '1898', lat: '45,76', lon: '4,83', list: 'église Saint-Pierre', more: '', calling: '', train: 'train', side: 'gauche', am: 'à gauche', pm: 'à droite', thing: 'un viaduc de 40 m', what: 'un simulateur de voyage', stations: 'arrêts', sights: 'curiosités', lines: 'lignes', journeys: 'trajets' },
};
const fill = (code, t) => t.replace(/\{(\w+)\}/g, (_, k) => SAMPLE[code]?.[k] ?? 'Bern');

const server = spawn('java', ['-cp', join(lt, 'languagetool-server.jar'), 'org.languagetool.server.HTTPServer', '--port', String(PORT), '--allow-origin', '*'], { stdio: ['ignore', 'pipe', 'pipe'] });
const up = async () => { for (let i = 0; i < 60; i++) { try { const r = await fetch(`http://localhost:${PORT}/v2/languages`); if (r.ok) return true; } catch { /* starting */ } await new Promise(ok => setTimeout(ok, 1000)); } return false; };
const out = {};
try {
  if (!(await up())) throw new Error('the LanguageTool server did not start');
  for (const f of readdirSync(join(root, 'tools/pages/strings')).filter(x => x.endsWith('.json') && x !== 'en.json')) {
    const code = f.slice(0, -5), S = JSON.parse(readFileSync(join(root, 'tools/pages/strings', f), 'utf8')); if (!LANG[code]) continue;
    const flags = [];
    for (const [key, v] of Object.entries(S)) {
      if (key === 'status' || key === 'lang' || key === 'countryIn') continue;
      for (const [sub, t] of typeof v === 'string' ? [[null, v]] : Object.entries(v)) {
        if (typeof t !== 'string' || !t.trim()) continue;
        const text = fill(code, t), body = new URLSearchParams({ text, language: LANG[code], disabledRules: 'WHITESPACE_RULE,UPPERCASE_SENTENCE_START,PUNCTUATION_PARAGRAPH_END' });
        const r = await fetch(`http://localhost:${PORT}/v2/check`, { method: 'POST', body }); if (!r.ok) continue;
        for (const m of (await r.json()).matches ?? []) flags.push({ key: sub ? `${key}.${sub}` : key, text, said: m.message, rule: m.rule?.id, at: text.slice(m.offset, m.offset + m.length), try: (m.replacements ?? []).slice(0, 2).map(x => x.value) });
      }
    }
    out[code] = { status: S.status, flags };
    console.log(`langcheck: ${code}: ${flags.length} flagged (${S.status})`);
    for (const x of flags.slice(0, 12)) console.log(`  ${x.key}: "${x.at}" ${x.said}${x.try.length ? ` (try: ${x.try.join(' / ')})` : ''}`);
  }
} catch (e) { console.log(`langcheck: ${e.message}; nothing checked`); }
finally { server.kill(); }
mkdirSync(join(root, 'build'), { recursive: true });
writeFileSync(join(root, 'build/langcheck.json'), JSON.stringify({ checked: new Date().toISOString(), languages: out }, null, 1));
