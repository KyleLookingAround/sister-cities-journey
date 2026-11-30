#!/usr/bin/env node
// The world along a line the route builder built (tools/build-line.mjs): every kilometre square within 900 m of its
// corridors' tracks that its region doesn't have yet, by tools/osm-to-world.mjs (--line), with the Environment
// Agency's LIDAR in England and by rule elsewhere (heights from OSM or by what a building is, trees from OSM, the
// country's palette). The squares go to the line's tile set (data/tiles/<line>/world/ to host, or bundled).
//    node tools/line/world.mjs --line <id> [--corridor 900] [--fresh] [--extract <file.osm.pbf>]...   (from bulk extracts:
//    tools/osm-extract.mjs; a long line wants them, the API's polite rate takes days over hundreds of squares)
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i < 0 ? d : args[i + 1]; };
const line = opt('--line'); if (!line) { console.error('usage: node tools/line/world.mjs --line <id> [--corridor 900] [--fresh]'); process.exit(1); }
execFileSync(process.execPath, [join(root, 'tools/osm-to-world.mjs'), '--line', line, '--corridor', opt('--corridor', '900'), '--extend', '400', ...(args.includes('--fresh') ? ['--fresh'] : []), ...args.flatMap((a, i) => a === '--extract' ? ['--extract', args[i + 1]] : [])], { stdio: 'inherit' });
