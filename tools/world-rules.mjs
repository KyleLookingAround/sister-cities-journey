// The world's rules version: a hash of every file whose rules decide what a world square holds (its buildings, cover,
// trees, hedges, walls and the rest), the tools' that build the hosted squares and the page's that build the rest, and
// the style packs they read (docs/streams/world-on-device.md, One world builder, step 1). tools/osm-to-world.mjs
// writes it into each square's head (`rules`); tools/world-stale.mjs lists the hosted squares built under other rules.
// When the one builder lands (src/world/build/) the list becomes its folder and its data.
//    node tools/world-rules.mjs        prints the version and the files it's made from
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
/** The files the rules live in, from the repository's root (a folder: every file in it, sorted). */
export const RULE_FILES = [
  'tools/osm-to-world.mjs', 'tools/line/canopy.mjs', 'tools/line/chm.mjs', 'tools/line/bounds.mjs', 'tools/line/barriers.mjs',
  'tools/line/junctions.mjs', 'tools/line/coast.mjs',
  'src/render/tier0/osm.ts', 'src/render/tier0/scenery.ts', 'src/render/canopy-rule.ts', 'src/render/world/bounds.ts', 'src/render/device/overture.ts',
  'src/world/build', 'src/data/packs',
];
const files = () => RULE_FILES.flatMap(f => {
  const p = join(root, f);
  try { return readdirSync(p, { recursive: true }).map(String).filter(n => /\.(json|ts|mjs)$/.test(n)).sort().map(n => join(p, n)); } catch { return [p]; }
});
/** The rules version: the first 12 hex digits of the files' SHA-256, each file's path and text in turn. */
export function rulesVersion() {
  const h = createHash('sha256');
  for (const f of files()) h.update(relative(root, f)).update('\0').update(readFileSync(f)).update('\0');
  return h.digest('hex').slice(0, 12);
}

if (process.argv[1] && relative(process.argv[1], fileURLToPath(import.meta.url)) === '') {
  console.log(rulesVersion());
  for (const f of files()) console.log('  ' + relative(root, f));
}
