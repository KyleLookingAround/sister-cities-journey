#!/usr/bin/env node
// Lines built in a batch, by region (docs/decisions/ADR-2026-11-29-any-journey-anywhere.md: coverage grows by running
// tools): a batch file (data/batches/<id>.json) lists lines in order, each as tools/build-line.mjs takes one; they're
// built one after another, so each finds the stations the lines before it made (and their tiles: a square or fine tile
// the region already has isn't made again); then the trains that run on from one line's corridors to another's are laid
// over them (tools/line/through.mjs); then a summary of what was made: kilometres, places, trains, tiles, megabytes a
// kilometre against the 1 GB of storage, and the time each took (data/batches/<id>.built.json).
//    (a batch's "extracts": bulk OSM extracts in data/raw/extracts/ its world reads instead of the API)
//    node tools/build-lines.mjs data/batches/<id>.json [--only a,b] [--from <line>] [--upload] [--no-terrain] [--no-world] [--fresh]
//    node tools/build-lines.mjs data/batches/<id>.json --summary       (the summary again, building nothing)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = n => { const i = args.indexOf(n); return i < 0 ? undefined : args[i + 1]; }, has = n => args.includes(n);
const file = args.find(a => a.endsWith('.json'));
if (!file) { console.error('usage: node tools/build-lines.mjs data/batches/<id>.json [--only a,b] [--from <line>] [--upload] [--no-terrain] [--no-world] [--fresh] [--summary]'); process.exit(1); }
const batch = JSON.parse(readFileSync(join(root, file), 'utf8'));
const only = opt('--only')?.split(','), from = opt('--from');
let lines = batch.lines.filter(l => !only || only.includes(l.id));
if (from) lines = lines.slice(Math.max(0, lines.findIndex(l => l.id === from)));
const builtFile = join(root, 'data/batches', `${batch.id}.built.json`);
const built = existsSync(builtFile) ? JSON.parse(readFileSync(builtFile, 'utf8')) : { id: batch.id, lines: {} };

if (!has('--summary')) {
  for (const l of lines) {
    const t0 = Date.now();
    const a = [join(root, 'tools/build-line.mjs'), '--id', l.id, '--stations', l.stations.join(', '), '--region', l.region ?? batch.region, ...(l.regionName ?? batch.regionName ? ['--region-name', l.regionName ?? batch.regionName] : []), ...(l.country ?? batch.country ? ['--country', l.country ?? batch.country] : []),
      ...(l.both ? ['--both'] : []), '--write', ...['--upload', '--no-terrain', '--no-world', '--fresh'].filter(has),
      // the bulk extracts the batch's world reads instead of the API (data/raw/extracts/, tools/osm-extract.mjs)
      ...(batch.extracts ?? []).flatMap(f => ['--extract', join(root, 'data/raw/extracts', f)])];
    console.log(`\n=== ${l.id} (${l.stations.length} stations${l.both ? ', both ways' : ''})`);
    const r = spawnSync(process.execPath, a, { stdio: 'inherit' });
    const secs = Math.round((Date.now() - t0) / 1000);
    if (r.status !== 0) { console.log(`${l.id} failed after ${secs} s`); built.lines[l.id] = { ...(built.lines[l.id] ?? {}), failed: true }; writeFileSync(builtFile, JSON.stringify(built, null, 1) + '\n'); process.exit(r.status ?? 1); }
    // (merged with the file as it is now: another batch may have written it meanwhile; a run without the tiles keeps
    // the time the tiles took)
    const now = existsSync(builtFile) ? JSON.parse(readFileSync(builtFile, 'utf8')) : built; Object.assign(built.lines, now.lines);
    const tilesToo = !has('--no-terrain') || !has('--no-world');
    built.lines[l.id] = tilesToo || !built.lines[l.id]?.seconds ? { seconds: secs, at: new Date().toISOString().slice(0, 16) } : built.lines[l.id];
    writeFileSync(builtFile, JSON.stringify(built, null, 1) + '\n');
  }
  console.log('\n=== the trains that run on from one line to the next');
  const r = spawnSync(process.execPath, [join(root, 'tools/line/through.mjs'), '--region', batch.region], { stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

// ---- the summary ----
const net = JSON.parse(readFileSync(join(root, 'src/data/network/network.json'), 'utf8'));
const hav = (a, b) => { const R = 6371000, r = Math.PI / 180, dl = (b[0] - a[0]) * r, dn = (b[1] - a[1]) * r, x = Math.sin(dl / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dn / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
const km = id => { const c = JSON.parse(readFileSync(join(root, 'src/data/network/corridors', id + '.json'), 'utf8')), t = c.paths[c.ref].track; let s = 0; for (let i = 1; i < t.length; i++) s += hav(t[i - 1], t[i]); return s / 1000; };
const rows = []; let tot = { km: 0, bytes: 0, gzip: 0, base: 0, places: 0, secs: 0 };
for (const l of batch.lines) {
  const f = join(root, 'data/lines', l.id + '.json'); if (!existsSync(f)) { rows.push({ id: l.id, missing: true }); continue; }
  const rec = JSON.parse(readFileSync(f, 'utf8')), cs = rec.owns.corridors, lineKm = km(cs[0]);
  const baseF = join(root, 'src/data/regions', l.id, 'terrain/base.json'), base = existsSync(baseF) ? readFileSync(baseF).length : 0;
  const s = rec.sizes ?? { bytes: 0, gzip: 0, fine: 0, world: 0 };
  const row = { id: l.id, km: +lineKm.toFixed(1), corridors: cs.length, places: rec.owns.places.length, patterns: net.patterns.filter(p => cs.includes(p.corridor)).length,
    fine: s.fine, world: s.world, mb: +(s.bytes / 1048576).toFixed(2), gzipMb: +(s.gzip / 1048576).toFixed(2), baseKb: Math.round(base / 1024), mbPerKm: +(s.bytes / 1048576 / lineKm).toFixed(3),
    uploaded: !!rec.tileBase, seconds: built.lines[l.id]?.seconds };
  rows.push(row); tot.km += lineKm; tot.bytes += s.bytes; tot.gzip += s.gzip; tot.base += base; tot.places += row.places; tot.secs += row.seconds ?? 0;
}
const through = net.patterns.filter(p => p.then?.length).length;
console.log(`\n${'line'.padEnd(26)} ${'km'.padStart(6)} places trains  fine world   MB hosted  MB/km  base KB  minutes`);
for (const r of rows) console.log(r.missing ? `${r.id.padEnd(26)} (not built)` : `${r.id.padEnd(26)} ${String(r.km).padStart(6)} ${String(r.places).padStart(6)} ${String(r.patterns).padStart(6)} ${String(r.fine).padStart(5)} ${String(r.world).padStart(5)} ${String(r.mb).padStart(7)} ${String(r.mbPerKm).padStart(6)} ${String(r.baseKb).padStart(8)} ${r.seconds ? String(Math.round(r.seconds / 60)).padStart(8) : '       -'}${r.uploaded ? '' : '  (not uploaded)'}`);
console.log(`in all ${tot.km.toFixed(0)} km, ${tot.places} new places, ${through} through trains; ${(tot.bytes / 1048576).toFixed(1)} MB hosted (${(tot.gzip / 1048576).toFixed(1)} MB gzipped, ${(tot.bytes / 1048576 / Math.max(1, tot.km)).toFixed(3)} MB/km) of the plan's 1 GB; ${(tot.base / 1048576).toFixed(1)} MB of terrain bases bundled; ${Math.round(tot.secs / 60)} minutes`);
built.summary = { km: +tot.km.toFixed(1), places: tot.places, through, hostedMb: +(tot.bytes / 1048576).toFixed(1), gzipMb: +(tot.gzip / 1048576).toFixed(1), mbPerKm: +(tot.bytes / 1048576 / Math.max(1, tot.km)).toFixed(3), baseMb: +(tot.base / 1048576).toFixed(1), minutes: Math.round(tot.secs / 60), lines: rows };
writeFileSync(builtFile, JSON.stringify(built, null, 1) + '\n');
