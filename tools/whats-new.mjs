// What's new, combined: each change a player can see or hear adds one small file, src/data/whats-new/<id>.json
// ({ date, id, order, items }, the id starting with the date, e.g. 2026-12-01-snow), so two branches never edit the same
// file. This writes them into src/data/whats-new.json (git-ignored), newest first: by date, then by order (the time the
// entry was written, as HHMM in UTC; higher is newer), then by id. The page reads that file (src/app/whatsnew.ts). Runs
// at the start of every build (tools/generate.mjs). Refuses a file that isn't the shape, a repeated id, or a file
// whose name doesn't match its id.
//   node tools/whats-new.mjs        writes src/data/whats-new.json
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), dir = join(root, 'src/data/whats-new');

/** The entries, newest first, and what's wrong with any file. */
export function entries() {
  const out = [], bad = [], seen = new Set();
  for (const f of readdirSync(dir).filter(f => f.endsWith('.json')).sort()) {
    let e; try { e = JSON.parse(readFileSync(join(dir, f), 'utf8')); } catch (err) { bad.push(`${f}: not JSON (${err.message})`); continue; }
    const why = !e || typeof e !== 'object' ? 'not an object'
      : !/^\d{4}-\d{2}-\d{2}$/.test(e.date ?? '') ? 'date must be YYYY-MM-DD'
      : typeof e.id !== 'string' || !e.id ? 'no id'
      : !Array.isArray(e.items) || !e.items.length || e.items.some(i => typeof i !== 'string' || !i.trim()) ? 'items must be a list of lines'
      : e.order !== undefined && !Number.isFinite(e.order) ? 'order must be a number'
      : f !== `${e.id.startsWith(e.date) ? e.id : `${e.date}-${e.id}`}.json` ? `the file should be named ${e.id.startsWith(e.date) ? e.id : `${e.date}-${e.id}`}.json`
      : seen.has(e.id) ? `id ${e.id} used twice` : null;
    if (why) { bad.push(`src/data/whats-new/${f}: ${why}`); continue; }
    seen.add(e.id); out.push(e);
  }
  out.sort((a, b) => b.date.localeCompare(a.date) || (b.order ?? 0) - (a.order ?? 0) || b.id.localeCompare(a.id));
  return { list: out.map(({ date, id, items }) => ({ date, id, items })), bad };
}

export function write() {
  const { list, bad } = entries();
  if (bad.length) throw new Error("What's new: " + bad.join('; '));
  writeFileSync(join(root, 'src/data/whats-new.json'), JSON.stringify(list, null, 2) + '\n');
  return list;
}

if (process.argv[1] && relative(process.argv[1], fileURLToPath(import.meta.url)) === '') console.log(`What's new: ${write().length} entries`);
