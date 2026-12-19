#!/usr/bin/env node
// A line's hosted tiles (the fine ground and the world squares tools/line/terrain.mjs and tools/line/world.mjs write to
// data/tiles/<line>/, git-ignored): the manifest the page reads (src/data/regions/<line>/tiles.json: which tiles there
// are and where they're hosted), and the upload to Supabase Storage (the owner's decision, 29 November 2026): a public
// bucket, window-seat-tiles, in the house-reno project, each line's tiles under its own folder. Only that bucket is
// touched; the project's other buckets, tables, policies and users are left alone. The Management API (api.supabase.com,
// its token from SUPABASE_ACCESS_TOKEN or the session's proxy) gives the project's service key for the Storage API; the
// key is used in memory and never printed or written.
//    node tools/line/tiles.mjs manifest <line>      the manifest, with the url if the line was uploaded
//    node tools/line/tiles.mjs upload <line>        create the bucket if need be, upload, write the manifest
//    node tools/line/tiles.mjs put-world <line> [--skip-later]   a rebuild's world squares over the hosted ones, in place
//                                                   (--skip-later: not those marked lidarLater)
//    node tools/line/tiles.mjs sizes                what every line's tiles weigh, against the free plan's 1 GB
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { gzipSync } from 'node:zlib';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const REF = 'akxxnonhxipldvwsadna', BUCKET = 'window-seat-tiles';
const STORAGE = `https://${REF}.supabase.co/storage/v1`, PUBLIC = `${STORAGE}/object/public/${BUCKET}`;
const TOKEN = process.env.SUPABASE_ACCESS_TOKEN || 'dummy';
const [cmd, line] = process.argv.slice(2);

const listTiles = l => {
  const dir = join(root, 'data/tiles', l), out = { fine: [], world: [], bytes: 0, gz: 0, files: [] };
  for (const [kind, sub] of [['fine', 'terrain/fine'], ['world', 'world']]) {
    const d = join(dir, sub); if (!existsSync(d)) continue;
    for (const f of readdirSync(d).filter(f => f.endsWith('.txt')).sort()) {
      const p = join(d, f), buf = readFileSync(p); out[kind].push(f.slice(0, -4)); out.bytes += buf.length; out.gz += gzipSync(buf).length; out.files.push({ path: `${l}/${sub}/${f}`, file: p });
    }
  }
  return out;
};
const recOf = l => JSON.parse(readFileSync(join(root, 'data/lines', l + '.json'), 'utf8'));
const writeRec = (l, r) => writeFileSync(join(root, 'data/lines', l + '.json'), JSON.stringify(r, null, 1) + '\n');
function writeManifest(l, url) {
  const t = listTiles(l), rec = recOf(l);
  if (rec.tiles === 'bundled') { console.log(`${l}: its tiles are bundled with the page (src/data/regions/${l}/)`); return; }
  const man = { ...(url ? { url } : {}), fine: t.fine, world: t.world, bytes: t.bytes, gzip: t.gz,
    note: `The line ${l}'s hosted tiles (tools/line/tiles.mjs): ${t.fine.length} fine terrain tiles and ${t.world.length} world squares, ${(t.bytes / 1048576).toFixed(2)} MB (${(t.gz / 1048576).toFixed(2)} MB gzipped)${url ? ', in Supabase Storage' : ', not uploaded yet (the page draws the base terrain only until they are)'}.` };
  mkdirSync(join(root, 'src/data/regions', l), { recursive: true });
  writeFileSync(join(root, 'src/data/regions', l, 'tiles.json'), JSON.stringify(man) + '\n');
  rec.sizes = { fine: t.fine.length, world: t.world.length, bytes: t.bytes, gzip: t.gz }; if (url) rec.tileBase = url; writeRec(l, rec);
  console.log(`${l}: manifest written (${t.fine.length} fine, ${t.world.length} world, ${(t.bytes / 1048576).toFixed(2)} MB, ${(t.gz / 1048576).toFixed(2)} MB gzipped)${url ? ` at ${url}` : ''}`);
}

/** The project's service key, from the Management API (never printed). */
function serviceKey() {
  const out = execFileSync('curl', ['-sS', '-H', `Authorization: Bearer ${TOKEN}`, `https://api.supabase.com/v1/projects/${REF}/api-keys?reveal=true`], { encoding: 'utf8' });
  const keys = JSON.parse(out), k = keys.find(x => x.name === 'service_role')?.api_key ?? keys.find(x => x.type === 'secret')?.api_key;
  if (!k || k.includes('·')) throw new Error('no service key from the Management API');
  return k;
}
async function storage(key, method, path, body, headers = {}) {
  const r = await fetch(`${STORAGE}${path}`, { method, headers: { Authorization: `Bearer ${key}`, apikey: key, ...headers }, body });
  const text = await r.text(); return { ok: r.ok, status: r.status, text };
}

if (cmd === 'manifest' && line) writeManifest(line, recOf(line).tileBase);
else if (cmd === 'upload' && line) {
  const key = serviceKey();
  // the bucket: public, text tiles only, each at most 2 MB
  const have = await storage(key, 'GET', `/bucket/${BUCKET}`);
  if (!have.ok) {
    const made = await storage(key, 'POST', '/bucket', JSON.stringify({ id: BUCKET, name: BUCKET, public: true, file_size_limit: 2 * 1048576, allowed_mime_types: ['text/plain'] }), { 'content-type': 'application/json' });
    if (!made.ok) throw new Error(`could not create the bucket: ${made.status} ${made.text.slice(0, 200)}`);
    console.log(`created the public bucket ${BUCKET}`);
  }
  const t = listTiles(line); let n = 0, failed = 0;
  for (const f of t.files) {
    for (let tries = 0; ; tries++) {
      const r = await storage(key, 'POST', `/object/${BUCKET}/${f.path}`, readFileSync(f.file), { 'content-type': 'text/plain', 'x-upsert': 'true', 'cache-control': 'max-age=604800' });
      if (r.ok) break;
      if (tries >= 3) { failed++; console.log(`  ${f.path}: ${r.status} ${r.text.slice(0, 120)}`); break; }
      await new Promise(res => setTimeout(res, 1500 * (tries + 1)));
    }
    if (++n % 25 === 0) process.stdout.write(`${n}/${t.files.length} `);
  }
  console.log(`\nuploaded ${n - failed} of ${t.files.length} tiles to ${BUCKET}/${line}/`);
  if (failed) process.exit(1);
  // one back, to be sure the public URL serves it
  const probe = t.files[0] && await fetch(`${PUBLIC}/${t.files[0].path}`);
  if (probe && !probe.ok) throw new Error(`the public URL answered ${probe.status}`);
  writeManifest(line, `${PUBLIC}/${line}`);
} else if (cmd === 'put-world' && line) {
  // a rebuild's world squares (data/tiles/<line>/world/, tools/osm-to-world.mjs --rebuild) written over the ones the
  // manifest serves, in place (its worldDir); only squares the manifest already lists, so nothing new and nothing left
  // behind; the manifest's sizes moved by the difference
  const manFile = join(root, 'src/data/regions', line, 'tiles.json'), man = JSON.parse(readFileSync(manFile, 'utf8')), folder = man.worldDir ?? 'world';
  if (!man.url?.startsWith(PUBLIC)) throw new Error(`${line}: its squares aren't in ${BUCKET} (${man.url})`);
  // (--skip-later: not the squares built by rule while the EA LIDAR refused, lidarLater in their head, whose hosted
  // copies were built with it: they stay as they are until they're built again with it)
  const dir = join(root, 'data/tiles', line, 'world'), later = process.argv.includes('--skip-later');
  const keys = readdirSync(dir).filter(f => f.endsWith('.txt')).map(f => f.slice(0, -4)).filter(k => !later || !readFileSync(join(dir, `${k}.txt`), 'utf8').slice(0, 400).includes('"lidarLater"')).sort();
  const listed = new Set(man.world ?? []), stray = keys.filter(k => !listed.has(k));
  if (stray.length) throw new Error(`${line}: ${stray.length} squares the manifest doesn't list (${stray.slice(0, 5).join(' ')}): not put`);
  const key = serviceKey(); let n = 0, failed = 0, dBytes = 0, dGz = 0;
  for (const k of keys) {
    const path = `${line}/${folder}/${k}.txt`, now = readFileSync(join(dir, `${k}.txt`)), was = await fetch(`${PUBLIC}/${path}`);
    if (!was.ok) throw new Error(`${path}: hosted answered ${was.status}, not put (in place only)`);
    const old = Buffer.from(await was.arrayBuffer());
    for (let tries = 0; ; tries++) {
      const r = await storage(key, 'PUT', `/object/${BUCKET}/${path}`, now, { 'content-type': 'text/plain', 'x-upsert': 'true', 'cache-control': 'max-age=604800' });
      if (r.ok) { dBytes += now.length - old.length; dGz += gzipSync(now).length - gzipSync(old).length; break; }
      if (tries >= 3) { failed++; console.log(`  ${path}: ${r.status} ${r.text.slice(0, 120)}`); break; }
      await new Promise(res => setTimeout(res, 1500 * (tries + 1)));
    }
    if (++n % 25 === 0) process.stdout.write(`${n}/${keys.length} `);
  }
  man.bytes += dBytes; man.gzip += dGz; writeFileSync(manFile, JSON.stringify(man) + '\n');
  const rec = recOf(line); rec.sizes = { ...(rec.sizes ?? {}), bytes: man.bytes, gzip: man.gzip }; writeRec(line, rec);
  console.log(`\n${line}: put ${n - failed} of ${keys.length} squares in place in ${BUCKET}/${line}/${folder}/ (${dBytes >= 0 ? '+' : ''}${(dBytes / 1048576).toFixed(2)} MB, ${dGz >= 0 ? '+' : ''}${(dGz / 1048576).toFixed(2)} MB gzipped)`);
  if (failed) process.exit(1);
} else if (cmd === 'sizes') {
  let all = 0, gz = 0;
  for (const f of existsSync(join(root, 'data/lines')) ? readdirSync(join(root, 'data/lines')) : []) {
    const r = JSON.parse(readFileSync(join(root, 'data/lines', f), 'utf8')), s = r.sizes; if (!s) continue;
    const base = join(root, 'src/data/regions', r.id, 'terrain/base.json'), b = existsSync(base) ? statSync(base).size : 0;
    console.log(`${r.id}: ${s.fine} fine + ${s.world} world tiles, ${(s.bytes / 1048576).toFixed(2)} MB hosted (${(s.gzip / 1048576).toFixed(2)} MB gzipped); base ${(b / 1024).toFixed(0)} KB bundled${r.tileBase ? '' : ' (not uploaded)'}`);
    all += s.bytes; gz += s.gzip;
  }
  console.log(`in all ${(all / 1048576).toFixed(2)} MB hosted (${(gz / 1048576).toFixed(2)} MB gzipped) of the free plan's 1 GB of storage`);
} else { console.error('usage: node tools/line/tiles.mjs manifest <line> | upload <line> | put-world <line> | sizes'); process.exit(1); }
