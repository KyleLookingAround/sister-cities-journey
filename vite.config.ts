import { fileURLToPath } from 'node:url';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { defineConfig, type Plugin } from 'vite';
import { compactLines } from './src/sim/compact.ts';

// The data's notes (`note`, `sourceNote` and the like) say where a number came from, for whoever edits the data; the
// page never reads them, so they're left out of what it loads. The tests, checks and tools read the files themselves.
function dropNotes(): Plugin {
  const strip = (o: unknown): unknown => Array.isArray(o) ? o.map(strip)
    : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).filter(([k]) => !/note$/i.test(k)).map(([k, v]) => [k, strip(v)])) : o;
  return {
    name: 'twin-towns-drop-notes', enforce: 'pre',
    transform(code, id) { return /[\\/]src[\\/]data[\\/].*\.json$/.test(id) ? { code: JSON.stringify(strip(JSON.parse(code))), map: null } : null; },
  };
}

// A big file the page streams in pieces (docs/DESIGN.md, Loading): a region's terrain base (base.json, up to several MB
// for a long line) imported with ?chunked becomes a small index (its grid's sizes and the fine tiles there are, every
// field but the tiles, blocks and rail) and one chunk per CHUNK m square of the frame, each its own file the page
// fetches as the train nears it. A corridor's tracks (tracks/<corridor>.json, OSM's track pieces and switches, drawn
// only) the same way: one chunk per TRACK_CELL degrees of latitude and longitude (about 9 km), each piece in every
// chunk it crosses and each switch in the one it's in. Done here, by rule, for every region and line, so the data
// tools write one file as before.
const quantise = (o: unknown): unknown => typeof o === 'number' ? Math.round(o * 1e6) / 1e6 : Array.isArray(o) ? o.map(quantise) : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, quantise(v)])) : o;
const CHUNK = 8192, TRACK_CELL: [number, number] = [0.08, 0.12];
type Tracks = { pieces: { points: [number, number][] }[]; nodes: { at: [number, number] }[]; [k: string]: unknown };
const trackKey = (lat: number, lon: number) => `${Math.floor(lat / TRACK_CELL[0])}_${Math.floor(lon / TRACK_CELL[1])}`;
function splitTracks(t: Tracks): Map<string, { pieces: Tracks['pieces']; nodes: Tracks['nodes'] }> {
  const out = new Map<string, { pieces: Tracks['pieces']; nodes: Tracks['nodes'] }>();
  const at = (k: string) => { let c = out.get(k); if (!c) { c = { pieces: [], nodes: [] }; out.set(k, c); } return c; };
  for (const p of t.pieces) { const ks = new Set(p.points.map(([la, lo]) => trackKey(la, lo))); for (const k of ks) at(k).pieces.push(p); }
  for (const n of t.nodes) at(trackKey(n.at[0], n.at[1])).nodes.push(n);
  return out;
}
type Base = { tiles?: Record<string, string>; near?: Record<string, string>; sea?: { far?: Record<string, string>; near?: Record<string, string>; level?: number; note?: string }; rail?: { leg: string; step: number; xyz: number[] }[]; cell: number; tile: number; block: number; [k: string]: unknown };
function chunkedBases(): Plugin {
  const PREFIX = '\0chunked:', parsed = new Map<string, Map<string, unknown>>();
  const notes = (k: string) => /note$/i.test(k);
  const split = (file: string, b: Base) => {
    type Chunk = { tiles: Record<string, string>; near: Record<string, string>; rail: NonNullable<Base['rail']>; sea?: { far: Record<string, string>; near: Record<string, string> } };
    const out = new Map<string, Chunk>();
    const at = (x: number, z: number) => { const k = `${Math.floor(x / CHUNK)}_${Math.floor(z / CHUNK)}`; let c = out.get(k); if (!c) { c = { tiles: {}, near: {}, rail: [] }; out.set(k, c); } return c; };
    // (a tile's or block's sea, tools/line/junctions.mjs --sea, goes with it)
    const seaOf = (c: Chunk) => c.sea ??= { far: {}, near: {} };
    const far = b.cell * b.tile, near = b.cell * b.block;
    for (const [key, t] of Object.entries(b.tiles ?? {})) { const [i, j] = key.split(',').map(Number) as [number, number]; const c = at(i * far + 1, j * far + 1); c.tiles[key] = t; const sf = b.sea?.far?.[key]; if (sf) seaOf(c).far[key] = sf; }
    for (const [key, t] of Object.entries(b.near ?? {})) { const [i, j] = key.split(',').map(Number) as [number, number]; const c = at(i * near + 1, j * near + 1); c.near[key] = t; const sn = b.sea?.near?.[key]; if (sn) seaOf(c).near[key] = sn; }
    // each leg's rail cut where it crosses into another chunk, the point before carried over so no segment is lost
    for (const r of b.rail ?? []) {
      let cur: number[] | null = null, ck = '';
      for (let q = 0; q < r.xyz.length; q += 3) {
        const x = r.xyz[q]! / 10, z = r.xyz[q + 1]! / 10, k = `${Math.floor(x / CHUNK)}_${Math.floor(z / CHUNK)}`;
        if (k !== ck) { const prev: number[] = cur && cur.length >= 3 ? cur.slice(-3) : []; cur = [...prev]; at(x, z).rail.push({ leg: r.leg, step: r.step, xyz: cur }); ck = k; }
        cur!.push(r.xyz[q]!, r.xyz[q + 1]!, r.xyz[q + 2]!);
      }
    }
    parsed.set(file, out); return out;
  };
  let serve = false;
  return {
    name: 'twin-towns-chunked-bases', enforce: 'pre',
    configResolved(c) { serve = c.command === 'serve'; },
    resolveId(id, importer) {
      if (id.startsWith(PREFIX)) return id;
      if (!id.endsWith('?chunked')) return null;
      const path = id.slice(0, -'?chunked'.length), abs = path.startsWith('/src/') ? fileURLToPath(new URL('.' + path, import.meta.url)) : importer ? fileURLToPath(new URL(path, 'file://' + importer)) : path;
      return PREFIX + abs + '|index';
    },
    load(id) {
      if (!id.startsWith(PREFIX)) return null;
      const [file, part] = id.slice(PREFIX.length).split('|') as [string, string];
      this.addWatchFile(file);
      const b = JSON.parse(readFileSync(file, 'utf8')) as Base & Partial<Tracks>, tracks = Array.isArray(b.pieces);
      const chunks: Map<string, unknown> = tracks ? splitTracks(b as unknown as Tracks) : parsed.get(file) ?? split(file, b);
      const empty = tracks ? { pieces: [], nodes: [] } : { tiles: {}, near: {}, rail: [] };
      if (part !== 'index') return `export default ${JSON.stringify(chunks.get(part) ?? empty)};`;
      const meta = Object.fromEntries(Object.entries(b).filter(([k]) => !notes(k) && !(k in empty) && k !== 'sea'));
      // built: each chunk a JSON file fetched (so a failed fetch can be tried again); served live: a module
      const strip = (o: unknown): unknown => Array.isArray(o) ? o.map(strip) : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).filter(([k]) => !notes(k)).map(([k, v]) => [k, strip(v)])) : o;
      const list = [...chunks.entries()].map(([k, c]) => {
        if (serve) return `${JSON.stringify(k)}: () => import(${JSON.stringify(PREFIX + file + '|' + k)}).then(m => m.default)`;
        // (a track's points to 1e-6 degrees, a tenth of a metre: drawn only, never read by the sim; then compact, as dataFiles)
        const source = tracks ? JSON.stringify(compactLines(quantise(strip(c)))) : JSON.stringify(strip(c));
        const ref = this.emitFile({ type: 'asset', name: (tracks ? 'tracks-' : 'terrain-') + k + '.json', source });
        return `${JSON.stringify(k)}: import.meta.ROLLUP_FILE_URL_${ref}`;
      }).join(',\n');
      return `export default { meta: { ...${JSON.stringify(meta)}, ...${JSON.stringify(empty)} }, size: ${JSON.stringify(tracks ? TRACK_CELL : CHUNK)}, chunks: {\n${list}\n} };`;
    },
  };
}

// The data the page fetches as files, not code (docs/DESIGN.md, Loading; src/app/data.ts): every JSON file under
// these folders of src/data (but the tracks, chunked above, and network.json, which the page imports) becomes a file of
// its own, assets/d/<folder>/<name>-<hash>.json, its notes left out, and the module virtual:data a manifest of them
// (folder → name → hash) with urlOf(folder, name). Served live, each is the file itself under /src/data/.
// (and the sights' descriptions, a file per country, src/app/descriptions.ts: fetched only when one is wanted)
const DATA = ['network', 'builtup', 'packs', 'descriptions'];
const dataSkip = (rel: string) => rel.startsWith('network/tracks/') || rel === 'network/network.json';
function dataFiles(): Plugin {
  const ID = 'virtual:data', RID = '\0' + ID, root = fileURLToPath(new URL('src/data/', import.meta.url));
  const strip = (o: unknown): unknown => Array.isArray(o) ? o.map(strip)
    : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).filter(([k]) => !/note$/i.test(k)).map(([k, v]) => [k, strip(v)])) : o;
  const list = (dir: string): string[] => readdirSync(root + dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
    .flatMap(e => e.isDirectory() ? list(`${dir}/${e.name}`) : e.name.endsWith('.json') ? [`${dir}/${e.name}`] : []);
  let serve = false, base = '/';
  return {
    name: 'twin-towns-data-files',
    configResolved(c) { serve = c.command === 'serve'; base = c.base; },
    resolveId(id) { return id === ID ? RID : null; },
    load(id) {
      if (id !== RID) return null;
      const manifest: Record<string, Record<string, string>> = {};
      for (const rel of DATA.filter(d => existsSync(root + d)).flatMap(list)) {
        if (dataSkip(rel)) continue;
        const cut = rel.lastIndexOf('/'), dir = rel.slice(0, cut), name = rel.slice(cut + 1, -5);
        let hash = '';
        if (!serve) {
          // (its exact lines as compact polylines, src/sim/compact.ts: lossless, expanded on load)
          const source = JSON.stringify(compactLines(strip(JSON.parse(readFileSync(root + rel, 'utf8')))));
          hash = createHash('sha256').update(source).digest('base64url').slice(0, 10);
          this.emitFile({ type: 'asset', fileName: `assets/d/${dir}/${name}-${hash}.json`, source });
        }
        (manifest[dir] ??= {})[name] = hash;
      }
      const url = serve ? '`/src/data/${dir}/${name}.json`' : `\`${base}assets/d/\${dir}/\${name}-\${manifest[dir][name]}.json\``;
      return `export const manifest = ${JSON.stringify(manifest)};\nexport const urlOf = (dir, name) => ${url};\n`;
    },
  };
}

// The generated data (tools/generate.mjs: the coverage numbers, What's new combined) for npm run dev; a build has written
// it already (tools/build.mjs)
function generated(): Plugin {
  const tool = './tools/generate.mjs';
  return {
    name: 'twin-towns-generated',
    async configResolved(c) { if (c.command === 'serve') ((await import(/* @vite-ignore */ tool)) as { generate: () => void }).generate(); },
  };
}

// The page's main code (src/main.ts, imported by src/boot.ts once the journey's terrain is in) fetched from the start, at
// low priority, as a modulepreload in index.html: on a phone's connection its download (about 200 KB) was on the critical
// path, a couple of seconds after the terrain, before anything could run. Only the game's page; nothing is run early.
function preloadMain(): Plugin {
  let base = '/';
  return {
    name: 'twin-towns-preload-main', apply: 'build',
    configResolved(c) { base = c.base; },
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        if (!ctx.bundle || !/index\.html$/.test(ctx.filename)) return html;
        const chunks = Object.values(ctx.bundle).filter((c): c is Extract<typeof c, { type: 'chunk' }> => c.type === 'chunk');
        const main = chunks.find(c => c.facadeModuleId?.endsWith('/src/main.ts')); if (!main) return html;
        // (its own chunk only: what it imports boot fetches itself first, the world and three, at full priority)
        const files = [main.fileName].filter(f => !html.includes(f));
        return { html, tags: files.map(f => ({ tag: 'link', attrs: { rel: 'modulepreload', crossorigin: true, fetchpriority: 'low', href: base + f }, injectTo: 'head' as const })) };
      },
    },
  };
}

// GitHub Pages serves the site under /sister-cities-journey/
// the commit the page is built from, for "Report a problem" (src/app/report.ts): CI's, else the checkout's, else 'dev'
const commit = (): string => {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 12);
  try { return execFileSync('git', ['rev-parse', '--short=12', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || 'dev'; } catch { return 'dev'; }
};

export default defineConfig({
  define: { __BUILD__: JSON.stringify(commit()) },
  // each JSON module as JSON.parse("…"), not an object literal: the bundler builds no syntax tree for 100 MB of data
  // (a 7 GB build becomes 1.5 GB) and the page parses it faster
  json: { stringify: true },
  base: process.env.GITHUB_ACTIONS ? '/sister-cities-journey/' : '/',
  build: {
    reportCompressedSize: false,
    // (dist/.vite/manifest.json: each source's chunk and what it imports, for tools/bundle.mjs's first load)
    manifest: true,
    target: 'es2020', sourcemap: false, chunkSizeWarningLimit: 800,
    // world and terrain tiles are fetched as the train comes near: never inline the small ones into the script
    assetsInlineLimit: file => (file.endsWith('.txt') ? false : undefined),
    // two pages: the game and the Coverage page, which has its own script and styles and adds nothing to the game's
    rollupOptions: { input: { main: fileURLToPath(new URL('index.html', import.meta.url)), coverage: fileURLToPath(new URL('coverage.html', import.meta.url)) }, output: { manualChunks: id => (id.includes('/node_modules/three/') ? 'three' : undefined) } },
  },
  plugins: [generated(), chunkedBases(), dropNotes(), dataFiles(), preloadMain()],
});
