// The hosted storage against its report lines, for the daily digest's workflow (.github/workflows/digest.yml): the tiles
// bucket past REPORT_MB (600 MB, tools/rawstore.mjs) or the published site past SITE_MB (500 MB as packed, of Pages' 1 GB)
// opens or updates the issue "Storage past its report line"; both back under closes it. The bucket's size needs the
// Supabase key (SUPABASE_ACCESS_TOKEN, or a session's proxy); without it only the site is weighed, and it says so.
//   node tools/storage-watch.mjs [--dry-run]
import { issueClose, issueUpsert } from './land.mjs';
import { siteSize } from './green.mjs';

export const TITLE = 'Storage past its report line', SITE_MB = 500;
const rs = await import('./rawstore.mjs');
let bucket = null, site = null;
try { const f = await rs.forecast(); if (f.files) bucket = f; } catch { /* no key here */ }
try { site = siteSize(); } catch { /* no gh here */ }
const lines = [], over = [];
if (bucket) { lines.push(`The tiles bucket: ${bucket.mb.toFixed(0)} MB (report line ${rs.REPORT_MB}, stop line ${rs.HOLD_MB}); the store ${bucket.rawMB.toFixed(0)} of its ${rs.BUDGET_MB} MB; about ${Number.isFinite(bucket.daysToHold) ? Math.round(bucket.daysToHold) : '—'} days to the stop line.`); if (bucket.mb > rs.REPORT_MB) over.push('the tiles bucket'); }
else lines.push('The tiles bucket: not weighed here (no Supabase key in this run).');
if (site) { const mb = site.bytes / 1048576; lines.push(`The published site: ${mb.toFixed(0)} MB as packed (report line ${SITE_MB}, Pages' limit 1 GB), at ${site.run.head_sha.slice(0, 7)}.`); if (mb > SITE_MB) over.push('the published site'); }
for (const l of lines) console.log(l);
if (over.length) issueUpsert(TITLE, [`Past its report line: ${over.join(' and ')}.`, '', ...lines.map(l => `- ${l}`), '', 'What could go first: `node tools/rawstore.mjs shrink` (a proposal; nothing is deleted without the owner\'s word).', '', 'Kept by the Digest workflow (tools/storage-watch.mjs); it closes when both are back under their lines.'].join('\n'));
else if (bucket && site) issueClose(TITLE, 'Both are back under their report lines.');
