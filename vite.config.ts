import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { defineConfig, type Plugin } from 'vite';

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
        const ref = this.emitFile({ type: 'asset', name: (tracks ? 'tracks-' : 'terrain-') + k + '.json', source: JSON.stringify(strip(c)) });
        return `${JSON.stringify(k)}: import.meta.ROLLUP_FILE_URL_${ref}`;
      }).join(',\n');
      return `export default { meta: { ...${JSON.stringify(meta)}, ...${JSON.stringify(empty)} }, size: ${JSON.stringify(tracks ? TRACK_CELL : CHUNK)}, chunks: {\n${list}\n} };`;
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
    target: 'es2020', sourcemap: false, chunkSizeWarningLimit: 800,
    // world and terrain tiles are fetched as the train comes near: never inline the small ones into the script
    assetsInlineLimit: file => (file.endsWith('.txt') ? false : undefined),
    // two pages: the game and the Coverage page, which has its own script and styles and adds nothing to the game's
    rollupOptions: { input: { main: fileURLToPath(new URL('index.html', import.meta.url)), coverage: fileURLToPath(new URL('coverage.html', import.meta.url)) }, output: { manualChunks: id => (id.includes('/node_modules/three/') ? 'three' : undefined) } },
  },
  plugins: [generated(), chunkedBases(), dropNotes()],
});
