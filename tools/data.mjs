// The generated data as one versioned bundle (docs/DATA.md, The data bundle; docs/streams/pipeline.md, data plan step
// 4): the folders of src/data the data tools write (BUNDLED) packed into a tar.gz published as a GitHub release asset,
// pinned by data/version.json (the content's hash, the asset's address, its own sha256 and size). The bundle is what
// the tools last wrote, not rebuilt from raw/ (the skeleton's country extracts are never stored). Until the folders
// leave the tree (step 4c), the tree is the source and `check` says whether it matches the pin.
//
//    node tools/data.mjs hash             the tree's content hash (every file's path and sha256, sorted)
//    node tools/data.mjs check            the tree against data/version.json: exit 1 if they differ
//    node tools/data.mjs pack [<out>]     a deterministic tar.gz of the folders (GNU tar), its hashes printed
//    node tools/data.mjs pin <out> <url>  write data/version.json for a packed bundle published at <url>
//    node tools/data.mjs fetch            (npm run data) fetch the pinned bundle into src/data when the tree differs
//                                         from the pin; checked by its sha256, unpacked with the system tar
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const DATA = join(root, 'src/data');
export const VERSION = join(root, 'data/version.json');
/** The folders under src/data the bundle holds: what the data tools write. */
export const BUNDLED = ['network/skeleton', 'network/tracks', 'network/corridors', 'regions'];

const sha = b => createHash('sha256').update(b).digest('hex');

/** Every file under the bundled folders of `base`, relative to it, sorted (byte order, as tar --sort=name). */
export function filesOf(base = DATA, folders = BUNDLED) {
  const out = [];
  const walk = rel => { for (const e of readdirSync(join(base, rel), { withFileTypes: true })) { const r = `${rel}/${e.name}`; if (e.isDirectory()) walk(r); else if (e.isFile()) out.push(r); } };
  for (const f of folders) if (existsSync(join(base, f))) walk(f);
  return out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** The content hash of the bundled folders of `base`: each file's path and sha256, one per line, hashed. */
export function contentHash(base = DATA, folders = BUNDLED) {
  const files = filesOf(base, folders);
  let bytes = 0;
  const lines = files.map(f => { const b = readFileSync(join(base, f)); bytes += b.length; return `${sha(b)}  ${f}`; });
  return { hash: sha(lines.join('\n') + '\n'), files: files.length, bytes };
}

/** A deterministic tar.gz of the bundled folders (sorted, fixed times and owners, gzip without a name or time). */
export function pack(out, base = DATA, folders = BUNDLED) {
  const tar = execFileSync('tar', ['--sort=name', '--mtime=2000-01-01 00:00Z', '--owner=0', '--group=0', '--numeric-owner', '--format=gnu', '-cf', '-', '-C', base, ...folders.filter(f => existsSync(join(base, f)))], { maxBuffer: 2 ** 31 });
  const gz = execFileSync('gzip', ['-n', '-9'], { input: tar, maxBuffer: 2 ** 31 });
  mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, gz);
  return { ...contentHash(base, folders), sha256: sha(gz), size: gz.length };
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
  if (cmd === 'hash') { const h = contentHash(); console.log(`data: ${h.hash} (${h.files} files, ${mb(h.bytes)})`); }
  else if (cmd === 'check') {
    const pin = readPin(), h = contentHash(DATA, pin?.folders);
    if (!pin) { console.log(`data: no pin (data/version.json); the tree is ${h.hash}`); process.exit(1); }
    if (h.hash === pin.hash) console.log(`data: the tree matches the pinned bundle ${pin.hash.slice(0, 12)} (${h.files} files, ${mb(h.bytes)})`);
    else { console.log(`data: the tree (${h.hash.slice(0, 12)}, ${h.files} files) differs from the pinned bundle (${pin.hash.slice(0, 12)}, ${pin.files} files): pack and publish it (the Data workflow), or run npm run data`); process.exit(1); }
  } else if (cmd === 'pack') {
    const out = a ?? join(root, 'build/data/data.tar.gz'), r = pack(out);
    console.log(`data: packed ${r.files} files (${mb(r.bytes)}) into ${relative(root, out)}, ${mb(r.size)}; content ${r.hash}, sha256 ${r.sha256}`);
  } else if (cmd === 'pin') {
    if (!a || !b) { console.error('data: pin <packed file> <url>'); process.exit(2); }
    const gz = readFileSync(a), h = contentHash();
    writeFileSync(VERSION, JSON.stringify({ hash: h.hash, url: b, sha256: sha(gz), size: gz.length, files: h.files, bytes: h.bytes, folders: BUNDLED }, null, 2) + '\n');
    console.log(`data: pinned ${h.hash.slice(0, 12)} at ${b}`);
  } else if (cmd === 'fetch') {
    const pin = readPin();
    if (!pin?.url) { console.log('data: nothing pinned yet; the tree is the source'); process.exit(0); }
    if (contentHash(DATA, pin.folders).hash === pin.hash) { console.log(`data: up to date (${pin.hash.slice(0, 12)})`); process.exit(0); }
    console.log(`data: fetching ${pin.url} (${mb(pin.size)})`);
    const got = await fetchBundle(pin);
    console.log(`data: ${got.files} files in src/data, ${pin.hash.slice(0, 12)}`);
  } else { console.error(`data: unknown command ${cmd}`); process.exit(2); }
}
