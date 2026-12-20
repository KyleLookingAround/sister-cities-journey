// A unit built in Blender (the owner's trial, 8 and 13 December 2026: Blender as a build tool only, never at runtime;
// docs/ROADMAP.md, R24): the unit's own spec from src/sim/units.ts (the numbers the sim seats people by, so the model
// and the sim agree), then tools/models/<unit>.py run by headless Blender (bpy) to build it from those measurements and
// export glTF, then gltfpack to compress it (meshopt, decoded by three's own MeshoptDecoder) with a lower-detail copy for
// far cars. Nothing from Blender ships but the .glb files.
//
//    node tools/models/build.mjs <unit> [--python <path>]   e.g. class-323
//
// The unit's service is in UNITS below. Blender's Python: --python, else $BPY_PYTHON, else python3 (with bpy importable:
// pip install bpy==5.3.1, docs/DATA.md). Writes build/models/<unit>.spec.json and <unit>.raw.glb (git-ignored), and
// public/models/<unit>.glb and <unit>-far.glb.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(n); return i < 0 ? d : args[i + 1]; };
/** The services whose units are built in Blender, as src/sim/units.ts unitFor takes them. */
const UNITS = {
  'class-323': { operator: 'Northern', unit: 'Class 323', cars: 3, kind: 'stopping' },
  'class-150': { operator: 'Great Western Railway', unit: 'Class 150 Sprinter', cars: 2, kind: 'regional' },
  'class-195': { operator: 'Northern', unit: 'Class 195', cars: 2, kind: 'regional' },
  'class-331': { operator: 'Northern', unit: 'Class 331', cars: 3, kind: 'regional' },
  'class-802': { operator: 'Great Western Railway', unit: 'Class 802 IET', cars: 5, kind: 'intercity' },
  'class-385': { operator: 'ScotRail', unit: 'Class 385', cars: 3, kind: 'regional' },
  'class-350': { operator: 'London Northwestern Railway', unit: 'Class 350 Desiro', cars: 4, kind: 'regional' },
  'class-730': { operator: 'West Midlands Railway', unit: 'Class 730 Aventra', cars: 5, kind: 'regional' },
  'class-220': { operator: 'CrossCountry', unit: 'Class 220 Voyager', cars: 4, kind: 'intercity' },
  'regiolis': { operator: 'TER Occitanie', unit: 'Régiolis (Coradia Polyvalent)', cars: 4, kind: 'regional', lang: 'fr-FR' },
  'class-156': { operator: 'ScotRail', unit: 'Class 156 Super Sprinter', cars: 2, kind: 'regional' },
  'class-158': { operator: 'Northern', unit: 'Class 158', cars: 2 },
  'class-377': { operator: 'Southern', unit: 'Class 377 Electrostar', cars: 4, kind: 'stopping' },
  'class-390': { operator: 'Avanti West Coast', unit: 'Class 390 Pendolino', cars: 9, kind: 'intercity' },
  'eurostar-e320': { operator: 'Eurostar', unit: 'Class 374 e320', cars: 16, kind: 'high-speed' },
  'rhb-capricorn': { operator: 'RhB', unit: 'Stadler Capricorn', cars: 4 },
  'mark-5-sleeper': { operator: 'Caledonian Sleeper', unit: 'Mark 5 sleeper coaches (Class 92)', cars: 3, kind: 'intercity' },
};
const unit = args.find(a => !a.startsWith('--') && UNITS[a]);
if (!unit) { console.error(`usage: node tools/models/build.mjs <unit> [--python <path>]; units: ${Object.keys(UNITS).join(', ')}`); process.exit(1); }

const out = join(root, 'build/models'), pub = join(root, 'public/models');
mkdirSync(out, { recursive: true }); mkdirSync(pub, { recursive: true });

// 1. the spec, as the sim has it
const specFile = join(out, `${unit}.spec.json`);
const spec = execFileSync(join(root, 'node_modules/.bin/tsx'), ['-e', `import { unitFor } from ${JSON.stringify(join(root, 'src/sim/units.ts'))}; console.log(JSON.stringify(unitFor(${JSON.stringify(UNITS[unit])})));`], { encoding: 'utf8' });
writeFileSync(specFile, spec);
const s = JSON.parse(spec);
console.log(`${unit}: ${s.name ?? s.id}, ${s.cars} cars of ${s.car} m (${specFile})`);

// 2. Blender builds it from the spec
const script = join(root, 'tools/models', `${unit}.py`), raw = join(out, `${unit}.raw.glb`);
if (!existsSync(script)) { console.error(`no ${script} yet`); process.exit(1); }
const python = opt('--python', process.env.BPY_PYTHON ?? 'python3');
execFileSync(python, [script, '--spec', specFile, '--out', raw], { stdio: 'inherit' });

// what the sim reads of the model (tools/models/kit.py, META): where its cab's back wall stands, in src/data/models.json
const meta = raw.replace(/\.glb$/, '.meta.json'), table = join(root, 'src/data/models.json');
if (existsSync(meta)) {
  const all = existsSync(table) ? JSON.parse(readFileSync(table, 'utf8')) : {};
  all[unit] = JSON.parse(readFileSync(meta, 'utf8'));
  writeFileSync(table, JSON.stringify(Object.fromEntries(Object.entries(all).sort(([a], [b]) => a.localeCompare(b))), null, 2) + '\n');
}

// 3. compressed for the page, and a lower-detail copy for far cars (about a quarter of the triangles), keeping the
// parts' node names and the materials' token names, which the page finds them by (src/render/traffic/unit-model.ts)
const pack = (o, extra) => execFileSync(join(root, 'node_modules/.bin/gltfpack'), ['-i', raw, '-o', o, '-cc', '-kn', '-km', ...extra], { stdio: 'inherit' });
const near = join(pub, `${unit}.glb`), far = join(pub, `${unit}-far.glb`);
pack(near, []); pack(far, ['-si', '0.25']);
for (const f of [raw, near, far]) console.log(`  ${f.replace(root + '/', '')}: ${(statSync(f).size / 1024).toFixed(0)} KB`);
