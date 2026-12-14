#!/usr/bin/env node
// Which hosted world squares were built under other rules than the repository's now (tools/world-rules.mjs): each line
// set's squares' heads read by range (the first few KB of each, nothing else), and per set how many carry today's
// rules, other rules, or none (built before squares recorded them). Report only for now; the check that fails on a
// stale square comes once the lines are rebuilt by the one builder (docs/streams/world-on-device.md, step 1).
//    node tools/world-stale.mjs [set ...] [--sample N]   (N squares a set, spread along it; all by default)
//    prints one line a set and a total, and writes build/world-stale.json
import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rulesVersion } from './world-rules.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), at = args.indexOf('--sample'), sample = at >= 0 ? Number(args[at + 1]) : 0;
const named = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--sample');
const now = rulesVersion(), regions = join(root, 'src/data/regions');
const sets = (named.length ? named : readdirSync(regions)).filter(s => existsSync(join(regions, s, 'tiles.json')));

/** A square's head: its first line, from the first range that holds it. */
async function head(url) {
  for (const n of [4095, 32767]) {
    for (let tries = 0; tries < 3; tries++) {
      const r = await fetch(url, { headers: { range: `bytes=0-${n}` } }).catch(() => null);
      if (!r) { await new Promise(res => setTimeout(res, 1000 * (tries + 1))); continue; }
      if (!r.ok) return null;
      const t = await r.text(), nl = t.indexOf('\n');
      if (nl >= 0) { try { return JSON.parse(t.slice(0, nl)); } catch { return null; } }
      break;
    }
  }
  return null;
}

const out = { rules: now, sets: {} };
let all = 0, current = 0, other = 0, none = 0, missing = 0;
for (const set of sets) {
  const m = JSON.parse(readFileSync(join(regions, set, 'tiles.json'), 'utf8'));
  if (!m.url || !m.world?.length) continue;
  const keys = sample > 0 && m.world.length > sample ? m.world.filter((_, i) => i % Math.ceil(m.world.length / sample) === 0) : m.world;
  const base = `${m.url.replace(/\/$/, '')}/${m.worldDir ?? 'world'}`, row = { squares: m.world.length, read: keys.length, current: 0, other: 0, none: 0, missing: 0, versions: {} };
  for (let k = 0; k < keys.length; k += 12) {
    const heads = await Promise.all(keys.slice(k, k + 12).map(key => head(`${base}/${key}.txt`)));
    for (const h of heads) {
      if (!h) row.missing++;
      else if (!h.rules) row.none++;
      else if (h.rules === now) row.current++;
      else { row.other++; row.versions[h.rules] = (row.versions[h.rules] ?? 0) + 1; }
    }
  }
  out.sets[set] = row; all += row.read; current += row.current; other += row.other; none += row.none; missing += row.missing;
  console.log(`${set}: ${row.read} of ${row.squares} read, ${row.current} current, ${row.other} under other rules, ${row.none} with none recorded${row.missing ? `, ${row.missing} unread` : ''}`);
}
console.log(`rules ${now}: ${all} squares read, ${current} current, ${other} under other rules, ${none} with none recorded${missing ? `, ${missing} unread` : ''}`);
mkdirSync(join(root, 'build'), { recursive: true });
writeFileSync(join(root, 'build/world-stale.json'), JSON.stringify(out, null, 1));
