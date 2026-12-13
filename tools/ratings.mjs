// The ratings' tool (src/data/ratings.json, docs/DESIGN.md, Rating lines and journeys):
//   node tools/ratings.mjs stale [--write]   every rating whose line's or region's files, or whose journey's golden
//                                            views, changed after it was made: when, and whether it still counts (a
//                                            stale rating counts for 7 days, then stops: a hidden journey, an unlisted
//                                            page). --write marks each with `stale: "<the first change's date>"` (and
//                                            clears it where nothing changed), so the gate and the pages need no git.
//   node tools/ratings.mjs auto <corridor>   the rating's automatic part for a built line: its journey end to end plans
//                                            and runs, arriving at every stop within 5 minutes of the timetable (the
//                                            sim, seeds 1 and 2), and no open area-review finding names it, its region
//                                            or one of its stations.
//                                            The phone budgets and the pictures are the browser's (tools/perf.mjs,
//                                            tools/golden.mjs) and are said so, not run here.
//   --json for tools. Exit 1 when `auto` fails, or `stale` finds a rating past its 7 days.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const FILE = join(root, 'src/data/ratings.json'), GRACE = 7;
const read = p => JSON.parse(readFileSync(join(root, p), 'utf8'));
const net = read('src/data/network/network.json');

/** The data lines' records (data/lines/*.json): which tile set holds a corridor. */
const lines = existsSync(join(root, 'data/lines')) ? readdirSync(join(root, 'data/lines')).filter(f => f.endsWith('.json') && !f.startsWith('_')).map(f => ({ set: f.slice(0, -5), rec: read(`data/lines/${f}`) })) : [];
const setsOf = id => {
  const c = net.corridors[id], ids = [id, c?.twin].filter(Boolean);
  const out = new Set(lines.filter(l => ids.some(i => (l.rec.owns?.corridors ?? []).includes(i) || Object.keys(l.rec.kept ?? {}).includes(i))).map(l => l.set));
  const r = c && net.regions[c.region]; if (r?.tiles && !out.size) out.add(r.tiles);
  return [...out].filter(s => existsSync(join(root, 'src/data/regions', s)));
};
/** The files a line's rating rests on: its corridor and track data (and its twin's), and its tile sets' indexes. */
export function lineFiles(id) {
  const c = net.corridors[id], ids = [id, c?.twin].filter(Boolean), out = [];
  for (const i of ids) for (const p of [`src/data/network/corridors/${i}.json`, `src/data/network/tracks/${i}.json`]) if (existsSync(join(root, p))) out.push(p);
  for (const s of setsOf(id)) for (const p of [`src/data/regions/${s}/tiles.json`, `src/data/regions/${s}/terrain/base.json`]) if (existsSync(join(root, p))) out.push(p);
  return out;
}
/** A region's: every line in it. */
const regionFiles = r => Object.entries(net.corridors).filter(([, c]) => c.region === r).flatMap(([id]) => lineFiles(id));
/** A journey's: its lines' and its hero views' references (tools/golden/<id>.jpg). */
const journeyFiles = j => [...(j.lines ?? []).flatMap(lineFiles), ...(j.hero ?? []).map(v => `tools/golden/${v}.jpg`).filter(p => existsSync(join(root, p)))];

/** The first day after `date` any of `files` changed in git, or null. */
function changedAfter(files, date) {
  if (!files.length) return null;
  const out = execFileSync('git', ['log', '--format=%cs', `--after=${date}T23:59:59`, '--', ...files], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
  return out.length ? out[out.length - 1] : null;
}
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
/** Whether a rating counts on `today`: not stale, or stale no more than GRACE days (the gate's and the pages' rule). */
export const counts = (r, today = new Date().toISOString().slice(0, 10)) => !r.stale || daysBetween(r.stale, today) <= GRACE;

function stale(write) {
  const R = JSON.parse(readFileSync(FILE, 'utf8')), today = new Date().toISOString().slice(0, 10), rows = [];
  const look = (kind, id, r, files) => {
    const when = changedAfter(files, r.date);
    if (when) rows.push({ kind, id, rated: r.date, changed: when, counts: daysBetween(when, today) <= GRACE, days: daysBetween(when, today) });
    if (write) { if (when) r.stale = when; else delete r.stale; }
  };
  for (const [id, r] of Object.entries(R.lines ?? {})) look('line', id, r, lineFiles(id));
  for (const [id, r] of Object.entries(R.regions ?? {})) look('region', id, r, regionFiles(id));
  for (const [id, r] of Object.entries(R.journeys ?? {})) look('journey', id, r, journeyFiles(r));
  if (write) writeFileSync(FILE, JSON.stringify(R, null, 2) + '\n');
  return rows;
}

/** The open findings (docs/streams/area-review.md's Found list, "Open findings" lines) that name a region or a line. */
function openFindingsFor(id) {
  const c = net.corridors[id];
  // the line by its ids, region, name and tile sets, and by its stations' names (a finding names a place: "Dawlish")
  const st = Object.values(c?.paths ?? {}).flatMap(p => p.stations ?? []).map(x => x.place ?? x), stations = [...new Set(st)].map(p => net.places[p]?.name ?? p);
  const names = [id, c?.twin, c?.region, c?.name, ...setsOf(id), ...stations].filter(Boolean).map(s => s.toLowerCase());
  const text = readFileSync(join(root, 'docs/streams/area-review.md'), 'utf8'), open = text.split(/Open findings/)[1]?.split(/\n## /)[0] ?? '';
  return open.split('\n').filter(l => l.startsWith('- ') && names.some(n => n.length > 3 && l.toLowerCase().includes(n))).map(l => l.slice(2, 160));
}

async function auto(id) {
  const c = net.corridors[id]; if (!c) return { id, ok: false, why: [`no corridor ${id} in the network`] };
  const { register } = await import('tsx/esm/api'); register();
  const { routeOf } = await import('../test/net.ts');
  const { Journey } = await import('../src/sim/journey.ts');
  const st = Object.values(c.paths ?? {})[0]?.stations ?? [], from = st[0]?.place ?? st[0], to = st[st.length - 1]?.place ?? st[st.length - 1];
  const why = [], res = { id, from, to };
  let journey = true;
  for (const seed of [1, 2]) {
    try {
      const route = routeOf(from, to);
      const j = new Journey(route, seed), late = j.stops.slice(1).map(s => (s.arr - s.ttArr) / 60), worst = Math.max(0, ...late.filter(Number.isFinite));
      const ends = j.stops[j.stops.length - 1]?.id === to;
      if (!ends) { journey = false; why.push(`seed ${seed}: ends at ${j.stops[j.stops.length - 1]?.id}, not ${to}`); }
      if (worst >= 5) { journey = false; why.push(`seed ${seed}: ${worst.toFixed(1)} min late at worst`); }
      res[`seed${seed}`] = { stops: j.stops.length, worstLate: Math.round(worst * 10) / 10 };
    } catch (e) { journey = false; why.push(`seed ${seed}: doesn't plan or run (${String(e.message ?? e).slice(0, 100)})`); }
  }
  const findings = openFindingsFor(id);
  if (findings.length) why.push(...findings.map(f => `open finding: ${f}`));
  return { ...res, ok: journey && !findings.length, checks: { journey, findings: !findings.length, phone: 'the browser: node tools/perf.mjs', picture: 'the browser: node tools/golden.mjs' }, why };
}

if (process.argv[1] && relative(process.argv[1], fileURLToPath(import.meta.url)) === '') {
  const argv = process.argv.slice(2), json = argv.includes('--json'), [cmd, arg] = argv.filter(a => !a.startsWith('--'));
  if (cmd === 'stale') {
    const rows = stale(argv.includes('--write'));
    if (json) console.log(JSON.stringify(rows, null, 1));
    else if (!rows.length) console.log('ratings: none stale');
    else for (const r of rows) console.log(`${r.counts ? 'stale' : 'EXPIRED'}: ${r.kind} ${r.id}, rated ${r.rated}, its files changed ${r.changed} (${r.days} days ago${r.counts ? `, counts ${GRACE - r.days} more` : ', no longer counts: rate it again'})`);
    process.exit(rows.some(r => !r.counts) ? 1 : 0);
  } else if (cmd === 'auto' && arg) {
    const r = await auto(arg);
    if (json) console.log(JSON.stringify(r, null, 1));
    else { console.log(`${r.ok ? 'pass' : 'FAIL'}: ${arg}${r.from ? ` (${r.from} to ${r.to})` : ''}`); for (const w of r.why ?? []) console.log(`  ${w}`); for (const [k, v] of Object.entries(r.checks ?? {})) console.log(`  ${k}: ${v}`); }
    process.exit(r.ok ? 0 : 1);
  } else { console.log('usage: node tools/ratings.mjs stale [--write] [--json] | auto <corridor> [--json]'); process.exit(2); }
}
