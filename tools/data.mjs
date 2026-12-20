// The generated data as one versioned bundle (docs/DATA.md, The data bundle; docs/streams/pipeline.md, data plan step
// 4): the folders of src/data the data tools write (BUNDLED) packed into a tar.gz published as a GitHub release asset,
// pinned by data/version.json (the content's hash, the asset's address, its own sha256 and size). The bundle is what
// the tools last wrote, not rebuilt from raw/ (the skeleton's country extracts are never stored). Until the folders
// leave the tree (step 4c), the tree is the source and `check` says whether it matches the pin.
//
//    node tools/data.mjs hash             the tree's content hash (every file's path and sha256, sorted)
//    node tools/data.mjs check [--pin]    the tree against data/version.json (and data/incoming, unless --pin): exit 1 if
//                                         they differ
//    node tools/data.mjs pack [<out>]     a deterministic tar.gz of the folders (GNU tar), its hashes printed
//    node tools/data.mjs pin <out> <url>  write data/version.json for a packed bundle published at <url>
//    node tools/data.mjs fetch            (npm run data) the pinned bundle into src/data, with data/incoming applied over
//                                         it, when the tree differs from that; checked by sha256 and content; nothing
//                                         while the folders are in git
//    node tools/data.mjs here             exit 1 with one line if a bundled folder is missing or empty (rules, the tests and
//                                         the build run it first: without the data they'd report a crowd of false faults)
//    node tools/data.mjs stage            once they've left git: the files that differ from the pin (data/manifest.txt)
//                                         into data/incoming/<same path>, removals in data/incoming/removed.txt, to commit
//
// A writer builds as now, stages and commits data/incoming; the branch's own Check runs on pin + incoming, and once it
// lands, the Data workflow packs pin + incoming, publishes it, pins it and deletes data/incoming in the same commit.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const DATA = join(root, 'src/data');
export const VERSION = join(root, 'data/version.json');
/** The pin's files, one `sha256  path` line each (what the content hash hashes), so staging needs no download. */
export const MANIFEST = join(root, 'data/manifest.txt');
/** A branch's staged data, over the pin: files at their bundle paths, and removed.txt (one path a line). */
export const INCOMING = join(root, 'data/incoming');
const REMOVED = 'removed.txt';
/** The folders under src/data the bundle holds: what the data tools write. */
export const BUNDLED = ['network/skeleton', 'network/tracks', 'network/corridors', 'regions', 'descriptions'];

const sha = b => createHash('sha256').update(b).digest('hex');

/** Every file under the bundled folders of `base`, relative to it, sorted (byte order, as tar --sort=name). */
export function filesOf(base = DATA, folders = BUNDLED) {
  const out = [];
  const walk = rel => { for (const e of readdirSync(join(base, rel), { withFileTypes: true })) { const r = `${rel}/${e.name}`; if (e.isDirectory()) walk(r); else if (e.isFile()) out.push(r); } };
  for (const f of folders) if (existsSync(join(base, f))) walk(f);
  return out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** Each bundled file of `base` as a `sha256  path` line, sorted by path, and their bytes. */
export function linesOf(base = DATA, folders = BUNDLED) {
  let bytes = 0;
  const lines = filesOf(base, folders).map(f => { const b = readFileSync(join(base, f)); bytes += b.length; return `${sha(b)}  ${f}`; });
  return { lines, bytes };
}
const hashLines = lines => sha(lines.join('\n') + '\n');

/** The content hash of the bundled folders of `base`: each file's path and sha256, one per line, hashed. */
export function contentHash(base = DATA, folders = BUNDLED) {
  const { lines, bytes } = linesOf(base, folders);
  return { hash: hashLines(lines), files: lines.length, bytes, lines };
}

/** The staged data in `dir`: its files (bundle paths) and the paths it removes. */
export function incoming(dir = INCOMING, folders = BUNDLED) {
  if (!existsSync(dir)) return { dir, files: [], removed: [] };
  const r = join(dir, REMOVED);
  return { dir, files: filesOf(dir, folders), removed: existsSync(r) ? readFileSync(r, 'utf8').split('\n').filter(Boolean) : [] };
}
const readManifest = (file = MANIFEST) => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean) : null);

/** The content hash the tree should have: the pin's, with the staged files applied over its manifest. */
export function expectedHash(pin, inc, manifest = readManifest()) {
  if (!inc.files.length && !inc.removed.length) return pin.hash;
  if (!manifest || hashLines(manifest) !== pin.hash) throw new Error('data: data/manifest.txt is missing or isn\'t the pin\'s, so staged data can\'t be checked: run the Data workflow to pin again');
  const m = new Map(manifest.map(l => [l.slice(66), l.slice(0, 64)]));
  for (const f of inc.removed) m.delete(f);
  for (const f of inc.files) m.set(f, sha(readFileSync(join(inc.dir, f))));
  const paths = [...m.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return hashLines(paths.map(f => `${m.get(f)}  ${f}`));
}

/** Copy the staged files over `base` and delete the removed ones. */
export function applyIncoming(inc, base = DATA) {
  for (const f of inc.removed) rmSync(join(base, f), { force: true });
  for (const f of inc.files) { mkdirSync(dirname(join(base, f)), { recursive: true }); copyFileSync(join(inc.dir, f), join(base, f)); }
}

/** Stage `base` against the pin's manifest into `dir` (emptied first; removed when nothing differs). */
export function stage(manifest, base = DATA, dir = INCOMING, folders = BUNDLED) {
  const pinned = new Map(manifest.map(l => [l.slice(66), l.slice(0, 64)]));
  const now = new Map(linesOf(base, folders).lines.map(l => [l.slice(66), l.slice(0, 64)]));
  const changed = [...now].filter(([f, h]) => pinned.get(f) !== h).map(([f]) => f), removed = [...pinned.keys()].filter(f => !now.has(f));
  rmSync(dir, { recursive: true, force: true });
  if (!changed.length && !removed.length) return { changed, removed };
  for (const f of changed) { mkdirSync(dirname(join(dir, f)), { recursive: true }); copyFileSync(join(base, f), join(dir, f)); }
  if (removed.length) writeFileSync(join(dir, REMOVED), removed.join('\n') + '\n');
  return { changed, removed };
}

/** Whether the bundled folders are still in git (before step 4c): then the tree is the source, never overwritten. */
export function tracked(folders = BUNDLED) {
  try { return execFileSync('git', ['ls-files', '--', ...folders.map(f => `src/data/${f}`)], { cwd: root, maxBuffer: 2 ** 28 }).length > 0; } catch { return false; }
}

/** Bring src/data to pin + incoming (step 4c on): fetch the pin unless the tree already is it, then apply incoming. */
export async function materialise(pin, inc = incoming(), base = DATA, get, manifest = readManifest()) {
  // (hashed over the pin's folders and any bundled since, so a branch can stage a new folder: a folder that isn't there
  // adds nothing, so the pin's own hash is unchanged)
  const folders = [...new Set([...(pin.folders ?? BUNDLED), ...BUNDLED])];
  const want = expectedHash(pin, inc, manifest), have = contentHash(base, folders).hash;
  if (have === want) return { fetched: false, hash: want };
  let fetched = false;
  if (contentHash(base, pin.folders).hash !== pin.hash) { for (const f of pin.folders) rmSync(join(base, f), { recursive: true, force: true }); await fetchBundle(pin, base, get); fetched = true; }
  // (a folder the pin doesn't bundle holds only what's staged now)
  for (const f of folders) if (!(pin.folders ?? BUNDLED).includes(f)) rmSync(join(base, f), { recursive: true, force: true });
  applyIncoming(inc, base);
  const got = contentHash(base, folders).hash;
  if (got !== want) throw new Error(`data: with data/incoming applied, the content hash is ${got}, expected ${want}`);
  return { fetched, hash: want };
}

/** A deterministic tar.gz of the bundled folders (sorted, fixed times and owners, gzip without a name or time). */
export function pack(out, base = DATA, folders = BUNDLED) {
  const tar = execFileSync('tar', ['--sort=name', '--mtime=2000-01-01 00:00Z', '--owner=0', '--group=0', '--numeric-owner', '--format=gnu', '-cf', '-', '-C', base, ...folders.filter(f => existsSync(join(base, f)))], { maxBuffer: 2 ** 31 });
  const gz = execFileSync('gzip', ['-n', '-9'], { input: tar, maxBuffer: 2 ** 31 });
  mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, gz);
  return { ...contentHash(base, folders), sha256: sha(gz), size: gz.length };
}

/** The bundled folders missing or empty in `base` (none before anything's pinned): a clone that hasn't run npm run data. */
export function missing(pin = readPin(), base = DATA) {
  if (!pin) return [];
  return (pin.folders ?? BUNDLED).filter(f => { try { return readdirSync(join(base, f)).length === 0; } catch { return true; } });
}
/** Stop with one line when the generated data isn't here (rules, the tests and the build call it before anything else). */
export function needData() {
  const gone = missing();
  if (gone.length) { console.error(`the generated data isn't here (src/data/${gone[0]}${gone.length > 1 ? ` and ${gone.length - 1} more` : ''}): run npm run data`); process.exit(1); }
}

export const readPin = () => (existsSync(VERSION) ? JSON.parse(readFileSync(VERSION, 'utf8')) : null);

/** Fetch the pinned bundle and unpack it into `base` (the tree's copies of the bundled folders are replaced). */
export async function fetchBundle(pin, base = DATA, get = u => fetch(u)) {
  const res = await get(pin.url);
  if (!res.ok) throw new Error(`data: ${res.status} for ${pin.url}`);
  const gz = Buffer.from(await res.arrayBuffer());
  if (sha(gz) !== pin.sha256) throw new Error(`data: the bundle's sha256 is ${sha(gz)}, the pin says ${pin.sha256}`);
  mkdirSync(base, { recursive: true });
  execFileSync('tar', ['-xzf', '-', '-C', base], { input: gz, maxBuffer: 2 ** 31 });
  const got = contentHash(base, pin.folders);
  if (got.hash !== pin.hash) throw new Error(`data: unpacked, the content hash is ${got.hash}, the pin says ${pin.hash}`);
  return got;
}

if (process.argv[1] && relative(process.argv[1], fileURLToPath(import.meta.url)) === '') {
  const [cmd = 'check', a, b] = process.argv.slice(2), mb = n => `${(n / 1048576).toFixed(1)} MB`;
  if (cmd === 'here') { needData(); }
  else if (cmd === 'hash') { const h = contentHash(); console.log(`data: ${h.hash} (${h.files} files, ${mb(h.bytes)})`); }
  else if (cmd === 'check') {
    const pin = readPin(), h = contentHash(DATA, pin?.folders);
    if (!pin) { console.log(`data: no pin (data/version.json); the tree is ${h.hash}`); process.exit(1); }
    const inc = a === '--pin' ? { files: [], removed: [] } : incoming(), want = expectedHash(pin, inc), plus = inc.files.length || inc.removed.length ? ` with data/incoming (${inc.files.length} files, ${inc.removed.length} removed)` : '';
    if (h.hash === want) console.log(`data: the tree matches the pinned bundle ${pin.hash.slice(0, 12)}${plus} (${h.files} files, ${mb(h.bytes)})`);
    else { console.log(`data: the tree (${h.hash.slice(0, 12)}, ${h.files} files) differs from the pinned bundle (${pin.hash.slice(0, 12)}, ${pin.files} files)${plus}: ${tracked() ? 'pack and publish it (the Data workflow)' : 'stage it (node tools/data.mjs stage), or run npm run data'}`); process.exit(1); }
  } else if (cmd === 'pack') {
    const out = a ?? join(root, 'build/data/data.tar.gz'), r = pack(out);
    console.log(`data: packed ${r.files} files (${mb(r.bytes)}) into ${relative(root, out)}, ${mb(r.size)}; content ${r.hash}, sha256 ${r.sha256}`);
  } else if (cmd === 'pin') {
    if (!a || !b) { console.error('data: pin <packed file> <url>'); process.exit(2); }
    const gz = readFileSync(a), h = contentHash();
    writeFileSync(MANIFEST, h.lines.join('\n') + '\n');
    writeFileSync(VERSION, JSON.stringify({ hash: h.hash, url: b, sha256: sha(gz), size: gz.length, files: h.files, bytes: h.bytes, folders: BUNDLED }, null, 2) + '\n');
    console.log(`data: pinned ${h.hash.slice(0, 12)} at ${b}`);
  } else if (cmd === 'fetch') {
    const pin = readPin();
    if (!pin?.url) { console.log('data: nothing pinned yet; the tree is the source'); process.exit(0); }
    if (tracked()) { console.log('data: the generated folders are in git, so the tree is the source; nothing fetched'); process.exit(0); }
    console.log(`data: bringing src/data to ${pin.hash.slice(0, 12)}${existsSync(INCOMING) ? ' with data/incoming' : ''} (the bundle is ${mb(pin.size)} if it's fetched)`);
    const r = await materialise(pin);
    console.log(`data: ${r.fetched ? 'fetched; ' : ''}src/data is ${r.hash.slice(0, 12)}`);
  } else if (cmd === 'stage') {
    if (tracked()) { console.error('data: the generated folders are still in git: commit them as usual'); process.exit(1); }
    const pin = readPin(), manifest = readManifest();
    if (!pin || !manifest || hashLines(manifest) !== pin.hash) { console.error('data: data/manifest.txt is missing or isn\'t the pin\'s: run npm run data on an up-to-date branch first'); process.exit(1); }
    const r = stage(manifest);
    console.log(r.changed.length || r.removed.length ? `data: staged ${r.changed.length} files and ${r.removed.length} removals in data/incoming: commit it` : 'data: the tree matches the pin; nothing staged');
  } else { console.error(`data: unknown command ${cmd}`); process.exit(2); }
}
