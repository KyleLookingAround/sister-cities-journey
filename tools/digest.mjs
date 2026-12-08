// The daily digest for the owner (docs/REVIEW-TOOLS.md): one phone-friendly page of what reached main and what's next.
//   node tools/digest.mjs [--since YYYY-MM-DD] [--ref origin/main] [--golden build/golden/report.json] [--out build/digest] [--inline]
// Reads git and the docs only (no build needed) and writes build/digest/index.html (and its pictures in img/), in the
// game's page colours (src/ui/styles/tokens.css), with:
//   - what reached main since --since (yesterday by default): the commits on --ref (origin/main, else main), merges left
//     out, grouped by the part of the game they touch most, and the What's new lines (src/data/whats-new/) since then
//   - players' reports, new since the last digest (tools/reports.mjs)
//   - the hosted storage's size and how soon it reaches the stop line (tools/rawstore.mjs, forecast)
//   - the journey and station pages' count from the last build (build/pages-report.json)
//   - the checks that were flaky since then, worst first (tools/flakes.mjs)
//   - the golden views (tools/golden.mjs) whose references were taken again on main since then, before and after, from
//     git; and, with a report from a run (--golden, build/golden/report.json if there is one), the views that run found
//     changed and not yet taken
//   - each stream's status and what it does next: docs/streams/*.md on the ref (its first heading, the opening of the section
//     whose heading says Status, and the list under Next), else the roadmap's Next, in order
//   - the owner's open questions (docs/ROADMAP.md, Open questions for the owner)
// --inline puts the pictures in the page itself, one file to publish anywhere.
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { esc, git, gitBlob, md, pageTokens, root } from './review/common.mjs';

const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d; };
const yesterday = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
const since = opt('since', yesterday), out = opt('out', join(root, 'build/digest')), inline = argv.includes('--inline');
const ref = opt('ref', git('rev-parse', '--verify', '--quiet', 'origin/main') ? 'origin/main' : 'main');
const goldenReport = opt('golden', join(root, 'build/golden/report.json'));
if (!/^\d{4}-\d{2}-\d{2}$/.test(since)) { console.log('--since takes a date, YYYY-MM-DD'); process.exit(1); }
if (!git('rev-parse', '--verify', '--quiet', ref)) { console.log(`no ${ref} to read`); process.exit(1); }
rmSync(join(out, 'img'), { recursive: true, force: true }); mkdirSync(join(out, 'img'), { recursive: true });
const atRef = path => gitBlob(ref, path)?.toString('utf8') ?? null;
/** A picture for the page: written to img/ (or inline as a data URI); returns its src. */
const picture = (name, bytes) => { if (inline) return `data:image/jpeg;base64,${bytes.toString('base64')}`; writeFileSync(join(out, 'img', name), bytes); return `img/${name}`; };

// ---- what reached main ----
// each commit's area: the part of the game most of its files are in (the first rule a path matches)
const AREAS = [
  ['Lines and places', /^(src\/data\/network\/|tools\/line\/|tools\/build-line|tools\/build-lines|tools\/routes-to|tools\/build-network|tools\/build-transit|data\/batches\/)/],
  ['Sound', /^src\/(render\/(sound|sfx)|data\/soundscape)/],
  ['The world', /^(src\/data\/(regions|world|terrain|coverage)|src\/render\/(world|tier0|terrain|buildings|lineside)|tools\/(osm-|lidar|de-bw|natural-earth|atlas))/],
  ['Culture and people', /^src\/(data\/(packs|countries|crowd|climate)|render\/(decals|art|crowd|avatar|people|guard)|sim\/(crowd|climate|weather|culture))/],
  ['What you see', /^src\/render\//],
  ['The journey', /^src\/sim\//],
  ['Screens and settings', /^(src\/ui\/|src\/app\/|index\.html|public\/|src\/main\.ts|src\/data\/whats-new)/],
  ['Checks and tools', /^(tools\/|test\/|\.github\/|package)/],
  ['Plans and notes', /^(docs\/|CLAUDE\.md|README)/],
];
const areaOf = files => {
  const n = new Map(); for (const f of files) { const a = (AREAS.find(([, re]) => re.test(f)) ?? ['Other'])[0]; n.set(a, (n.get(a) ?? 0) + 1); }
  // a commit that touches code and its docs counts for the code
  const best = [...n].filter(([a]) => a !== 'Plans and notes').sort((x, y) => y[1] - x[1])[0] ?? [...n][0];
  return best?.[0] ?? 'Other';
};
const log = git('log', ref, `--since=${since}T00:00:00`, '--no-merges', '--date=short', '--format=%x1e%h%x1f%ad%x1f%s', '--name-only') ?? '';
const commits = log.split('\x1e').map(s => s.trim()).filter(Boolean).map(s => { const [head, ...files] = s.split('\n'); const [h, date, subject] = head.split('\x1f'); return { h, date, subject, files: files.filter(Boolean) }; })
  // a coordinator's housekeeping isn't news
  .filter(c => !/^(merge|revert "merge)/i.test(c.subject));
const byArea = new Map(); for (const c of commits) { const a = areaOf(c.files); byArea.set(a, [...(byArea.get(a) ?? []), c]); }
const areaOrder = [...AREAS.map(a => a[0]), 'Other'].filter(a => byArea.has(a));
// one file an entry in src/data/whats-new/ (the build joins them), else the joined file of older commits
const newsFiles = (git('ls-tree', '--name-only', ref, 'src/data/whats-new/') ?? '').split('\n').filter(f => f.endsWith('.json'));
const news = newsFiles.length ? newsFiles.map(f => { try { return JSON.parse(atRef(f)); } catch { return null; } }).filter(Boolean) : JSON.parse(atRef('src/data/whats-new.json') ?? '[]');
const whatsNew = news.filter(e => e.date >= since).sort((a, b) => b.date.localeCompare(a.date) || (b.order ?? 0) - (a.order ?? 0));

// ---- golden views: references taken again on main since then, and the last run's changes ----
const G = JSON.parse(atRef('tools/golden.json') ?? readFileSync(join(root, 'tools/golden.json'), 'utf8'));
const titleOf = id => G.views.find(v => v.id === id)?.title ?? id;
const before = git('rev-list', '-1', `--before=${since}T00:00:00`, ref);
const retaken = [];
for (const f of (before ? git('diff', '--name-only', before, ref, '--', 'tools/golden/') ?? '' : '').split('\n').filter(f => f.endsWith('.jpg'))) {
  const id = f.replace(/^.*\//, '').replace(/\.jpg$/, ''), a = gitBlob(before, f), b = gitBlob(ref, f);
  retaken.push({ id, title: titleOf(id), before: a ? picture(`${id}-before.jpg`, a) : null, after: b ? picture(`${id}-after.jpg`, b) : null });
}
let run = null;
if (existsSync(goldenReport)) {
  const r = JSON.parse(readFileSync(goldenReport, 'utf8')), dir = join(goldenReport, '..');
  const shown = r.views.filter(v => ['changed', 'failed', 'slight'].includes(v.status)).slice(0, 12).map(v => {
    const file = d => join(dir, d, `${v.id}.jpg`);
    return { ...v, before: existsSync(file('ref')) ? picture(`${v.id}-ref.jpg`, readFileSync(file('ref'))) : null, after: existsSync(file('current')) ? picture(`${v.id}-now.jpg`, readFileSync(file('current'))) : null };
  });
  run = { ...r, shown };
}

// ---- what each stream does next ----
const sectionOf = (text, re) => {
  const lines = text.split('\n'), i = lines.findIndex(l => /^#{2,3}\s/.test(l) && re.test(l)); if (i < 0) return null;
  const level = lines[i].match(/^#+/)[0].length, body = [];
  for (const l of lines.slice(i + 1)) { const m = l.match(/^(#+)\s/); if (m && m[1].length <= level) break; body.push(l); }
  return body.join('\n').trim();
};
/** A section's list items (a numbered or bulleted list, continuation lines joined), else its paragraphs. */
const itemsOf = body => {
  const items = []; let cur = null;
  for (const l of body.split('\n')) {
    const m = l.match(/^\s*(?:\d+\.|[-*])\s+(.*)$/);
    if (m && !/^\s{2,}/.test(l)) { if (cur) items.push(cur); cur = m[1]; }
    else if (l.trim() && cur !== null) cur += ' ' + l.trim();
    else if (!l.trim() && cur !== null) { items.push(cur); cur = null; }
  }
  if (cur) items.push(cur);
  return items.length ? items : body.split(/\n\s*\n/).map(p => p.replace(/\n/g, ' ').trim()).filter(Boolean);
};
/** The first n sentences (a sentence ends at a stop followed by a space and a capital, so file names keep their dots). */
const firstSentences = (s, n = 2) => { const parts = s.split(/(?<=[.!?])\s+(?=[A-Z(*`"'“])/); return parts.length > n ? parts.slice(0, n).join(' ') + ' …' : s; };
const streamFiles = (git('ls-tree', '--name-only', ref, 'docs/streams/') ?? '').split('\n').filter(f => f.endsWith('.md') && !/README|TEMPLATE/i.test(f));
const streams = streamFiles.map(f => {
  const text = atRef(f) ?? '', name = (text.match(/^#\s+(.+)$/m) ?? [, f.replace(/^.*\/|\.md$/g, '')])[1];
  const next = sectionOf(text, /next/i), status = sectionOf(text, /status/i);
  // the roadmap cards it serves (its `Serves: R1, R3` line, docs/streams/README.md), shown beside its Next
  const serves = (text.match(/^\s*\**Serves:?\**:?\s*(.+)$/mi)?.[1] ?? '').match(/\bR\d+\b/g) ?? [];
  return { name, file: f, serves, status: status ? [firstSentences(status.split(/\n\s*\n/)[0].replace(/\n\s*(?:[-*]|\d+\.)\s+/g, ' ').replace(/\s*\n\s*/g, ' ').trim(), 2)] : [], next: next ? itemsOf(next).slice(0, 5).map(i => firstSentences(i, 3)) : [] };
});
const roadmap = atRef('docs/ROADMAP.md') ?? '';
const roadmapNext = streams.length ? [] : itemsOf(sectionOf(roadmap, /^##\s+Next/) ?? '').map(s => firstSentences(s));
const questions = itemsOf(sectionOf(roadmap, /open questions/i) ?? '');

// ---- the checks that were flaky since then (tools/flakes.mjs: failed, then passed run once more), worst first ----
let flaky = [];
try { flaky = (await import('./flakes.mjs')).flakes(since); } catch { /* no gh here */ }

// ---- the hosted storage: its size, the last week's growth and the days to the stop line (tools/rawstore.mjs) ----
let storage = null;
try {
  const rs = await import('./rawstore.mjs'), f = await rs.forecast();
  if (f.files) storage = `${f.mb.toFixed(0)} MB of the tiles bucket in use (the store ${f.rawMB.toFixed(0)} of its ${rs.BUDGET_MB} MB); the line sets grew ${f.linesWeekMB.toFixed(0)} MB in the last 7 days; at that rate, with the store full, ${Number.isFinite(f.daysToHold) ? `about ${Math.round(f.daysToHold)} days` : 'no date'} to the ${rs.HOLD_MB} MB stop line`;
} catch { /* no access to the bucket here */ }
// without access, the last reading the coordinator's sweep pushed (data/storage.json), with its age
if (!storage) try { const j = JSON.parse(readFileSync(join(root, 'data/storage.json'), 'utf8')); storage = `${j.mb.toFixed(0)} MB of the tiles bucket in use as read ${Math.round((Date.now() - Date.parse(j.at)) / 3600000)} hours ago (the store ${j.rawMB.toFixed(0)} MB); the line sets grew ${j.linesWeekMB.toFixed(0)} MB in the 7 days before; ${j.daysToHold != null ? `about ${j.daysToHold} days` : 'no date'} then to the stop line`; } catch { /* none */ }
// and the published site's size (GitHub Pages holds a site to 1 GB)
try { const z = (await import('./green.mjs')).siteSize(); if (z) storage = `${storage ? storage + '. ' : ''}The published site is ${(z.bytes / 1048576).toFixed(0)} MB as packed for Pages (its limit is 1 GB), at ${z.run.head_sha.slice(0, 7)}`; } catch { /* no gh here */ }

// ---- the live site: said first when its last publish failed or was cancelled (tools/green.mjs) ----
let publish = null;
try { const p = (await import('./green.mjs')).publishVerdict(); if (p.state === 'red') publish = p; } catch { /* no gh here */ }

// ---- players' reports ("Report a problem", tools/reports.mjs, the online stream's): new ones, or null where the backend
// can't be reached from here, said so ----
let reports;
try { reports = await (await import('./reports.mjs')).digestHtml(); } catch { reports = undefined; }

// ---- the journey and station pages' quality, from the last build's count (tools/pages/build.mjs, build/pages-report.json) ----
let pages = null;
try {
  const r = JSON.parse(readFileSync(join(root, 'build/pages-report.json'), 'utf8')), per = r.perLanguage ?? {};
  const listed = Object.values(r.byCountry ?? {}).reduce((a, c) => a + (c.listed ?? 0), 0), all = Object.values(r.byCountry ?? {}).reduce((a, c) => a + (c.journeys ?? 0), 0);
  const top = Object.entries(r.reasons ?? {}).sort((a, b) => b[1] - a[1])[0];
  pages = `${Object.values(per).reduce((a, n) => a + n, 0)} in the sitemap (${Object.entries(per).map(([l, n]) => `${l} ${n}`).join(', ')}); ${listed} of ${all} journeys listed${top ? `; the commonest reason one isn't: ${top[0]} (${top[1]})` : ''}`;
} catch { /* no build here */ }

// ---- the page ----
const day = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const today = new Date().toISOString().slice(0, 10);
const pair = (a, b, cap) => `<div class="pair"><figure>${a ? `<img src="${a}" alt="before" loading="lazy">` : '<div class="none">none</div>'}<figcaption>Before</figcaption></figure><figure>${b ? `<img src="${b}" alt="after" loading="lazy">` : '<div class="none">none</div>'}<figcaption>${cap}</figcaption></figure></div>`;
const html = `<!doctype html><html lang="en-GB"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Window Seat: the day's digest</title>
<style>${pageTokens()}
body{margin:0;background:var(--bg);color:var(--ink);font:var(--text)/1.5 var(--display)}
main{max-width:760px;margin:0 auto;padding:var(--s-4)}
h1{font-size:var(--text-xl);margin:0} h2{font-size:var(--text-lg);margin:var(--s-5) 0 var(--s-2);color:var(--accent)} h3{font-size:var(--text);margin:var(--s-4) 0 var(--s-1)}
a{color:var(--accent)} code{font-family:var(--mono);font-size:var(--text-sm)} .soft{color:var(--soft);font-size:var(--text-sm)}
section{background:var(--surface);border-radius:var(--r);padding:var(--s-3) var(--s-4);margin:var(--s-3) 0}
ul,ol{padding-left:var(--s-5);margin:var(--s-1) 0} li{margin:var(--s-1) 0}
.new li{list-style:none;margin-left:calc(-1 * var(--s-4))} .new li::before{content:"★ ";color:var(--accent)}
.count{display:inline-block;background:var(--surface-2);border-radius:var(--r-pill);padding:0 var(--s-2);font-size:var(--text-xs);color:var(--soft);margin-left:var(--s-1)}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:var(--s-2)} figure{margin:0} img{width:100%;display:block;border-radius:var(--r-sm)}
figcaption{font-size:var(--text-xs);color:var(--soft)} .none{aspect-ratio:16/9;display:grid;place-items:center;background:var(--surface-2);border-radius:var(--r-sm);color:var(--soft)}
details summary{cursor:pointer;color:var(--soft);font-size:var(--text-sm)} .h{color:var(--soft);font-family:var(--mono);font-size:var(--text-xs)}
</style>
<main>
<h1>Window Seat</h1>
<p class="soft">What reached the game since ${day(since)}${since === yesterday ? ' (yesterday)' : ''}, to ${day(today)}. ${commits.length} changes on <code>${esc(ref)}</code> at ${esc(git('rev-parse', '--short', ref))}.</p>

${publish ? `<section><h2>The live site didn't update</h2><p>The last publish, of ${esc(publish.run.head_sha.slice(0, 7))}, ended ${esc(publish.run.conclusion)}: players still have the build before it. <a href="${esc(publish.run.html_url)}">The run</a>.</p></section>` : ''}

${whatsNew.length ? `<section><h2>New for players</h2><ul class="new">${whatsNew.flatMap(e => e.items).map(i => `<li>${md(i)}</li>`).join('')}</ul></section>` : ''}

<section><h2>What changed</h2>${commits.length ? areaOrder.map(a => { const cs = byArea.get(a); return `<h3>${a}<span class="count">${cs.length}</span></h3><ul>${cs.slice(0, 12).map(c => `<li>${md(c.subject)}</li>`).join('')}</ul>${cs.length > 12 ? `<details><summary>and ${cs.length - 12} more</summary><ul>${cs.slice(12).map(c => `<li>${md(c.subject)}</li>`).join('')}</ul></details>` : ''}`; }).join('') : '<p class="soft">Nothing reached main.</p>'}</section>

${reports === undefined ? '' : `<section><h2>Players' reports${reports ? ` <span class="count">${(reports.match(/<li\b/g) ?? []).length}</span>` : ''}</h2>${reports ?? '<p class="soft">Reports not read here (no access to where they are kept).</p>'}</section>`}

${retaken.length || run?.shown.length ? `<section><h2>How it looks</h2>
${retaken.length ? `<p class="soft">Views whose reference was taken again on main (an intended change), before and after.</p>${retaken.map(v => `<h3>${esc(v.title)}</h3>${pair(v.before, v.after, 'After')}`).join('')}` : ''}
${run?.shown.length ? `<p class="soft">From the golden views run on ${esc(run.branch)} at ${esc(run.commit)} (${esc(run.made.slice(0, 10))}): changed and not yet taken as the reference${run.counts ? ` (${run.counts.changed ?? 0} changed, ${run.counts.slight ?? 0} slightly, ${run.counts.same ?? 0} the same)` : ''}.</p>${run.shown.map(v => `<h3>${esc(v.title)} <span class="count">${v.status}${v.share !== null ? `, ${v.share}% changed` : ''}</span></h3>${pair(v.before, v.after, 'Now')}`).join('')}` : ''}
</section>` : ''}

<section><h2>The streams: where they are, what's next</h2>
${streams.length ? streams.map(s => `<h3>${md(s.name)}${s.serves.length ? ` <span class="count">${s.serves.map(esc).join(' · ')}</span>` : ''}</h3>${s.status.length ? `<p class="soft">${s.status.map(md).join(' ')}</p>` : ''}${s.next.length ? `<ul>${s.next.map(i => `<li>${md(i)}</li>`).join('')}</ul>` : '<p class="soft">No next steps written yet.</p>'}`).join('')
  : `<p class="soft">From the roadmap's Next, in order (docs/ROADMAP.md).</p><ol>${roadmapNext.map(i => `<li>${md(i)}</li>`).join('')}</ol>`}
</section>

${storage ? `<section><h2>Storage</h2><p>${esc(storage)}.</p></section>` : ''}

${pages ? `<section><h2>The journey and station pages</h2><p>${esc(pages)}.</p></section>` : ''}

${flaky.length ? `<section><h2>Flaky checks</h2><p class="soft">Failed, then passed when run once more, since ${day(since)}: worst first. Each one's stream has been told.</p><ul>${flaky.slice(0, 10).map(f => `<li><code>${esc(f.group)}</code> ${esc(f.name)}<span class="count">${f.count}×</span></li>`).join('')}</ul></section>` : ''}

<section><h2>Questions for you</h2><p class="soft">Until answered, the work takes the default given.</p><ol>${questions.map(q => `<li>${md(q)}</li>`).join('')}</ol></section>
<p class="soft">Made by <code>node tools/digest.mjs --since ${since}</code> on ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC.</p>
</main></html>`;
writeFileSync(join(out, 'index.html'), html);
console.log(`${commits.length} changes in ${areaOrder.length} areas, ${whatsNew.length} What's new entries, ${retaken.length} views retaken${run ? `, ${run.shown.length} from the last golden run` : ''}, ${streams.length || 'no'} stream files, ${questions.length} questions: ${join(out, 'index.html')}`);
