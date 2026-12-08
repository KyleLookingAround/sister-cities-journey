#!/usr/bin/env node
// Grammar and spelling hints for the pages' phrase files (tools/pages/strings/<code>.json) from LanguageTool, the
// open-source checker, run as a local server (never its public service): `node tools/languagetool.mjs [files...]`
// (every language file but English by default). Each phrase is checked with its {placeholders} filled by neutral
// names, so a slot isn't reported as a misspelling. It prints what LanguageTool flags, as warnings: it never fails for
// a finding (a speaker's review is still what moves a file's `status`), only when the server can't be reached.
// `--md` writes Markdown for a run's summary. The server is started by the Language workflow
// (.github/workflows/language.yml); locally: java -cp languagetool-server.jar org.languagetool.server.HTTPServer --port 8081
import { readFileSync, readdirSync } from 'node:fs';
import { join, basename } from 'node:path';

const args = process.argv.slice(2);
const md = args.includes('--md');
const server = process.env.LANGUAGETOOL_URL ?? 'http://localhost:8081';
const dir = new URL('./pages/strings/', import.meta.url).pathname;
const files = args.filter(a => !a.startsWith('--'));
const targets = files.length ? files : readdirSync(dir).filter(f => f.endsWith('.json') && f !== 'en.json').map(f => join(dir, f));

// Neutral fillers for the slots: place names every language's dictionary knows, numbers in a plain form.
const FILL = { from: 'Paris', to: 'Berlin', site: 'Paris', km: '42 km', train: 'Intercity', min: '35', n: '12' };
// A slot written straight after a word ({calling} in "habituel{calling}") is a suffix the page fills with its own
// punctuation, so it's left empty here.
const fill = s => s.replace(/\{(\w+)\}/g, (_, k, at) => (at > 0 && /\S/.test(s[at - 1]) && !(k in FILL)) ? '' : (FILL[k] ?? 'Paris'));
// Phrases that are lists of names (the credits) aren't prose to check.
const SKIP = new Set(['credits']);

function phrases(obj, path = '') {
  const out = [];
  for (const [k, v] of Object.entries(obj)) {
    const p = path ? `${path}.${k}` : k;
    if (k === 'status' || k === 'lang' || SKIP.has(k)) continue;
    if (typeof v === 'string') out.push([p, v]);
    else if (v && typeof v === 'object') out.push(...phrases(v, p));
  }
  return out;
}

async function check(text, language) {
  // Phrases are fragments filled into pages, so a lowercase start or a slot's spacing isn't a fault.
  const body = new URLSearchParams({ text, language, disabledRules: 'UPPERCASE_SENTENCE_START,WHITESPACE_RULE' });
  const r = await fetch(`${server}/v2/check`, { method: 'POST', body });
  if (!r.ok) throw new Error(`LanguageTool answered ${r.status}`);
  return (await r.json()).matches ?? [];
}

let total = 0;
const lines = [];
try {
  for (const file of targets) {
    const json = JSON.parse(readFileSync(file, 'utf8'));
    const lang = json.lang ?? basename(file, '.json');
    const found = [];
    // One request a file: the phrases joined by blank lines, each match traced back to its phrase by offset.
    const items = phrases(json).map(([key, raw]) => [key, fill(raw)]);
    const starts = []; let text = '';
    for (const [, s] of items) { starts.push(text.length); text += s + '\n\n'; }
    for (const m of await check(text, lang)) {
      let i = starts.length - 1; while (i > 0 && starts[i] > m.offset) i--;
      const bit = text.slice(m.offset, m.offset + m.length);
      if (!Object.values(FILL).reduce((s, f) => s.split(f).join(''), bit).trim()) continue; // only slots' fillers
      const fix = m.replacements?.slice(0, 3).map(x => x.value).join(', ');
      found.push(`${items[i][0]}: "${bit}": ${m.message}${fix ? ` (try: ${fix})` : ''}`);
    }
    total += found.length;
    lines.push(md ? `**${basename(file)}** (${lang}): ${found.length} hint${found.length === 1 ? '' : 's'}` : `${basename(file)} (${lang}): ${found.length}`);
    for (const f of found) lines.push(md ? `- ${f}` : `  ${f}`);
    if (md) lines.push('');
  }
} catch (e) {
  console.error(`languagetool: ${e.message} (is the server running at ${server}?)`);
  process.exit(2);
}
if (md) console.log(`### Language hints\n\nLanguageTool's suggestions for the phrase files: warnings only, not a speaker's review.\n\n${lines.join('\n')}`);
else console.log(`${lines.join('\n')}\nlanguagetool: ${total} hint${total === 1 ? '' : 's'} in ${targets.length} file${targets.length === 1 ? '' : 's'}`);
