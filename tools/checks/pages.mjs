// The journey and station pages (tools/pages/build.mjs, docs/DESIGN.md, Journey and station pages): they're there in
// numbers; every link between them lands on a page that exists; each ride button names places the network has; every
// page is under the size budget (100 KB before a picture) with no script but its JSON-LD; each has a title, a
// description and a canonical link, and its facts.json beside it; the sitemap lists only pages above the bar (no
// noindex among them); every language version is linked from the others with an x-default; robots.txt and llms.txt
// are there; every page is valid HTML (html-validate) and no link on the site is broken (linkinator, every page); a journey page
// fits 320 px and loads with no errors; and Lighthouse on a sample (mobile) scores SEO 90 and
// performance 80 or more, accessibility and best practice reported.
// Covers: tools/pages/** tools/pages/strings/*.json src/data/site.json src/data/network/network.json src/data/iconic.json test/skeleton-net.ts src/data/network/corridors/** tools/build.mjs src/ui/styles/tokens.css
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, normalize } from 'node:path';

export default async function ({ ok, root, url, browser, scale }) {
  const site = JSON.parse(readFileSync(join(root, 'src/data/site.json'), 'utf8')), base = (site.base || '').replace(/\/$/, '');
  // (an absolute address under the site's base is a page in dist/)
  const local = h => (base && h.startsWith(base + '/') ? h.slice(base.length + 1) : h);
  // (the network as the page has it before a journey: the built places and the skeleton's stations, which an iconic
  // journey's page on a skeleton line names: test/skeleton-net.ts, the one loader)
  const { register } = await import('tsx/esm/api'); register();
  const { skeletonNet } = await import(join(root, 'test/skeleton-net.ts'));
  const dist = join(root, 'dist'), net = skeletonNet({ countries: [] }).net;
  const pages = [];
  // English at the root, the other languages under their code (tools/pages/strings/)
  const langs = ['', ...readdirSync(join(root, 'tools/pages/strings')).map(f => f.slice(0, -5)).filter(c => c !== 'en' && existsSync(join(dist, c))).map(c => c + '/')];
  for (const lp of langs) for (const d of ['journeys', 'stations', 'lines', 'countries']) { const dir = join(dist, lp + d); if (existsSync(dir)) for (const x of readdirSync(dir)) { const f = join(dir, x, 'index.html'); if (existsSync(f)) pages.push(f); } }
  for (const lp of langs) if (existsSync(join(dist, lp + 'explore/index.html'))) pages.push(join(dist, lp + 'explore/index.html'));
  const count = d => pages.filter(p => p.includes(`/${d}/`)).length;
  ok('pages: there are pages in English and in the places\' own languages', langs.length > 1, langs.join(' '));
  ok('pages: there are journey, station, line and country pages', count('journeys') >= 100 && count('stations') >= 50 && count('lines') >= 10 && count('countries') >= 1, `${count('journeys')} journeys, ${count('stations')} stations, ${count('lines')} lines, ${count('countries')} countries`);
  const broken = [], badRide = [], big = [], noHead = [], noJson = [], scripts = [];
  for (const f of pages) {
    const html = readFileSync(f, 'utf8'), rel = f.slice(dist.length + 1);
    if (Buffer.byteLength(html) > 100 * 1024) big.push(rel);
    if (!/<title>[^<]{10,}<\/title>/.test(html) || !/<meta name="description" content="[^"]{20,}"/.test(html) || !/<link rel="canonical"/.test(html)) noHead.push(rel);
    if (/<script(?![^>]*application\/ld\+json)/.test(html)) scripts.push(rel);
    if ((rel.startsWith('journeys/') || rel.startsWith('stations/')) && !existsSync(join(dirname(f), 'facts.json'))) noJson.push(rel);
    // a page in several languages links each version, and an x-default, and each version is there
    for (const m of html.matchAll(/hreflang="([^"]+)" href="([^"]+)"/g)) { const h = local(m[2]), t = h === m[2] ? normalize(join(dirname(f), h)) : join(dist, h); if (!existsSync(join(t, 'index.html'))) broken.push(`${rel} → ${m[1]} ${m[2]}`); }
    if (/hreflang="(?!x-default)/.test(html) && !/hreflang="x-default"/.test(html)) noHead.push(rel + ' (no x-default)');
    for (const m of html.matchAll(/href="([^"#]+)"/g)) {
      const h = m[1].replace(/&amp;/g, '&'); if (/^(https?:|mailto:)/.test(h) || h === 'facts.json') continue;
      if (h.includes('?')) { const q = new URLSearchParams(h.slice(h.indexOf('?') + 1)); for (const k of ['from', 'to']) if (q.has(k) && !net.places[q.get(k)]) badRide.push(`${rel}: ${q.get(k)}`); continue; }
      const t = normalize(join(dirname(f), h)); const target = h.endsWith('/') || (existsSync(t) && statSync(t).isDirectory()) ? join(t, 'index.html') : t;
      if (!existsSync(target) && normalize(t) !== normalize(dist)) broken.push(`${rel} → ${h}`);
    }
  }
  ok('pages: every link between the pages lands on one', broken.length === 0, `${broken.length} broken ${broken.slice(0, 3).join('; ')}`);
  ok('pages: every ride button names places the network has', badRide.length === 0, badRide.slice(0, 3).join('; '));
  ok('pages: every page is under 100 KB', big.length === 0, big.slice(0, 3).join(', '));
  ok('pages: every page has a title, a description and a canonical link', noHead.length === 0, noHead.slice(0, 3).join(', '));
  ok('pages: no page runs a script (only JSON-LD)', scripts.length === 0, scripts.slice(0, 3).join(', '));
  ok('pages: every journey and station page has its facts.json', noJson.length === 0, noJson.slice(0, 3).join(', '));
  const sitemap = existsSync(join(dist, 'sitemap.xml')) ? readFileSync(join(dist, 'sitemap.xml'), 'utf8') : '';
  const listed = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => local(m[1]).replace(/^https?:\/\/[^/]+\//, ''));
  const noindexListed = listed.filter(p => { const f = join(dist, p, 'index.html'); return !existsSync(f) || /noindex/.test(readFileSync(f, 'utf8')); });
  ok('pages: the sitemap lists only pages that exist and are above the bar', listed.length > 0 && noindexListed.length === 0, `${listed.length} listed, ${noindexListed.length} missing or noindex ${noindexListed.slice(0, 3)}`);
  ok('pages: robots.txt and llms.txt are there', existsSync(join(dist, 'robots.txt')) && existsSync(join(dist, 'llms.txt')));
  // a journey page at 320 px: no errors, nothing wider than the screen
  const first = pages.find(p => p.includes('/journeys/'));
  if (first) {
    const b = await browser, ctx = await b.newContext({ viewport: { width: 320, height: 640 } }), p = scale(await ctx.newPage()), errs = [];
    p.on('pageerror', e => errs.push(e.message));
    try {
      await p.goto(url + first.slice(dist.length + 1).replace(/index\.html$/, ''));
      const w = await p.evaluate(() => document.documentElement.scrollWidth);
      ok('pages: a journey page fits 320 px with no errors', w <= 320 && errs.length === 0, `width ${w}, ${errs.join('; ')}`);
    } finally { await ctx.close(); }
  }
  // html-validate on every page (its recommended rules; the title's length is the owner's shape, so not its rule)
  {
    const { HtmlValidate } = await import('html-validate'), hv = new HtmlValidate({ extends: ['html-validate:recommended'], rules: { 'long-title': 'off' } });
    const bad = {}; let errors = 0;
    for (const f of pages) { const r = await hv.validateFile(f); if (!r.errorCount) continue; errors += r.errorCount; for (const m of r.results.flatMap(x => x.messages)) (bad[m.ruleId] ??= []).push(f.slice(dist.length + 1)); }
    ok('pages: every page is valid HTML (html-validate)', errors === 0, `${pages.length} pages, ${errors} errors ${Object.entries(bad).map(([k, v]) => `${k} ×${v.length} (${v[0]})`).slice(0, 4).join('; ')}`);
  }
  // linkinator over every served page in every language, each link on the site followed (outside hosts left)
  {
    const { LinkChecker } = await import('linkinator'), broken = [];
    // (it recurses only under the starting address's path, so every page is a starting point of its own)
    const res = await new LinkChecker().check({ path: pages.map(f => url + f.slice(dist.length + 1).replace(/index\.html$/, '')), recurse: false, concurrency: 50, linksToSkip: [String.raw`^(?!${url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`] });
    for (const l of res.links) if (l.state === 'BROKEN') broken.push(`${l.url.slice(url.length)} (from ${(l.parent ?? '').slice(url.length)})`);
    ok('pages: no broken link on the site (linkinator, every page)', broken.length === 0, `${res.links.length} links checked, ${broken.length} broken ${broken.slice(0, 3).join('; ')}`);
  }
  // Lighthouse (the owner, 8 December) on a sample of the listed pages, the mobile preset: three journeys in English and
  // one in each other language, and a station; SEO must reach 90 and performance 80, accessibility and best practice
  // reported beside them
  const sample = [...listed.filter(p => p.startsWith('journeys/')).slice(0, 3), ...['de', 'fr'].map(l => listed.find(p => p.startsWith(`${l}/journeys/`))).filter(Boolean), listed.find(p => p.startsWith('stations/'))].filter(Boolean);
  if (sample.length) {
    const { default: lighthouse } = await import('lighthouse'), { launch } = await import('chrome-launcher'), { chromium } = await import('playwright');
    const chrome = await launch({ chromePath: process.env.CHROMIUM_PATH || chromium.executablePath(), chromeFlags: ['--headless=new', '--no-sandbox', '--disable-gpu'] });
    const low = { seo: [], performance: [] }, rows = [];
    try {
      for (const p of sample) {
        const r = await lighthouse(url + p, { port: chrome.port, output: 'json', logLevel: 'error', onlyCategories: ['performance', 'seo', 'accessibility', 'best-practices'], formFactor: 'mobile' });
        const c = r?.lhr?.categories ?? {}, sc = k => Math.round((c[k]?.score ?? 0) * 100);
        rows.push(`${p} perf ${sc('performance')} seo ${sc('seo')} a11y ${sc('accessibility')} bp ${sc('best-practices')}`);
        if (sc('seo') < 90) low.seo.push(`${p} ${sc('seo')}`);
        if (sc('performance') < 80) low.performance.push(`${p} ${sc('performance')}`);
      }
    } finally { await chrome.kill(); }
    ok('pages: Lighthouse SEO is 90 or more on the sample (mobile)', low.seo.length === 0, low.seo.join('; ') || rows.join(' | '));
    ok('pages: Lighthouse performance is 80 or more on the sample (mobile)', low.performance.length === 0, low.performance.join('; ') || `${sample.length} pages`);
  }
}
