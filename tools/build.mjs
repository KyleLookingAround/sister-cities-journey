// The build: refuses on a broken rule (tools/rules.mjs) or a type error (tsc, tsconfig.json), then Vite builds the site into dist/.
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { problems } from './rules.mjs';
import { generate } from './generate.mjs';
import { needData } from './data.mjs';

// without the generated data (a clone that hasn't run npm run data) every check below would fail for that one reason
needData();

// the generated data (tools/generate.mjs): the Coverage page's numbers from the data as it stands, and What's new
// combined from its files
generate();
const bad = await problems();
// (a refused build takes the last one away, so nothing serves a stale dist/ as if it were this one)
const stale = () => rmSync(new URL('../dist', import.meta.url), { recursive: true, force: true });
if (bad.length) { for (const b of bad) console.log('FAIL  ' + b); console.log(`build: ${bad.length} broken rule${bad.length === 1 ? '' : 's'}; not building (dist/ removed)`); stale(); process.exit(1); }
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const types = spawnSync(npx, ['tsc'], { stdio: 'inherit' });
if (types.status !== 0) { console.log('build: type errors; not building (dist/ removed)'); stale(); process.exit(types.status ?? 1); }
const r = spawnSync(npx, ['vite', 'build'], { stdio: 'inherit' });
if (r.status !== 0) process.exit(r.status ?? 1);
// the journey and station pages, their facts, the sitemap, robots.txt and llms.txt (tools/pages/build.mjs) into dist/
const pages = spawnSync(process.execPath, ['tools/pages/build.mjs'], { stdio: 'inherit' });
process.exit(pages.status ?? 1);
