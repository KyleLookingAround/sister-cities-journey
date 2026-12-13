// The data files made from others, never committed (each is git-ignored): src/data/coverage.json and
// src/data/coverage/ (tools/coverage.mjs), src/data/whats-new.json (tools/whats-new.mjs) and src/data/packs-index.json
// (tools/packs-index.mjs). Written at the start of
// every build (tools/build.mjs), by npm run types and npm run dev (vite.config.ts), and by the checks if missing.
//   node tools/generate.mjs
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { write as coverage } from './coverage.mjs';
import { write as whatsNew } from './whats-new.mjs';
import { write as packsIndex } from './packs-index.mjs';

export function generate() { whatsNew(); coverage(); packsIndex(); }

if (process.argv[1] && relative(process.argv[1], fileURLToPath(import.meta.url)) === '') { generate(); console.log('generate: coverage, What\'s new and the packs index written'); }
