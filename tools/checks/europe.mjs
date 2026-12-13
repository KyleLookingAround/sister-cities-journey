// Europe on the skeleton (tier 0, docs/decisions/ADR-2026-11-29-tiers.md): journeys across the countries plan with
// sensible changes and ride end to end on the page, long stretches condensed: Manchester Piccadilly to Fürth, Stockport
// to Zirndorf (onto the built Fürth line), London to Zürich, Paris to Béziers (onto the built Béziers line) and Brussels
// to Amsterdam, and on the later stages' lines Zürich to Milan, Madrid to Barcelona, Prague to Vienna, Dublin to Cork, Bratislava to Košice, Helsinki to Tampere, Vienna to Budapest, Zagreb to Split, Athens to Thessaloniki, Tallinn to Tartu and Vilnius to Kaunas. Each loads only the skeleton lines of the countries it goes through, and what it fetches of the
// skeleton (the index, those countries' lines, the regions' line bodies it rides) stays within budget, gzipped as
// GitHub Pages serves it.
// Covers: tools/build-network.mjs tools/line/skeleton-osm.mjs src/sim/skeleton.ts src/sim/network.ts src/sim/condense.ts src/app/network.ts src/boot.ts src/data/network/skeleton/**
import { gzipSync } from 'node:zlib';

// [from, to, the names the start screen shows, the countries whose lines it loads (every one on a shortest way between
// its ends' countries: Britain to Germany by France, Belgium or the Netherlands, Eurostar running to all three)]
const JOURNEYS = [
  ['piccadilly', 'furth-bayern-hauptbahnhof', /Piccadilly/, /F.rth/, ['BE', 'DE', 'FR', 'GB', 'NL']],
  ['stockport', 'zirndorf', /Stockport/, /Zirndorf/, ['BE', 'DE', 'FR', 'GB', 'NL']],
  ['london-st-pancras-international', 'zurich-hauptbahnhof', /St\.? Pancras/, /Z.rich/, ['BE', 'CH', 'FR', 'GB', 'NL']],
  ['gare-de-lyon', 'beziers', /Gare de Lyon/, /B.ziers/, ['FR']],
  ['bruxelles-midi-brussel-zuid', 'amsterdam-centraal', /Bruxelles-Midi/, /Amsterdam Centraal/, ['BE', 'NL']],
  ['zurich-hauptbahnhof', 'milano-centrale', /Z.rich/, /Milano Centrale/, ['CH', 'IT']],
  ['madrid-puerta-de-atocha-almudena-grandes', 'barcelona-sants', /Madrid/, /Barcelona/, ['ES']],
  ['praha-hlavni-nadrazi', 'wien-hauptbahnhof', /Praha/, /Wien/, ['AT', 'CZ']],
  ['dublin-heuston', 'cork-kent', /Heuston/, /Cork/, ['IE']],
  ['bratislava-hlavna-stanica', 'kosice', /Bratislava/, /Ko.ice/, ['SK']],
  ['helsinki', 'tampere', /Helsinki/, /Tampere/, ['FI']],
  ['wien-hauptbahnhof', 'budapest-keleti', /Wien/, /Budapest/, ['AT', 'HU']],
  ['zagreb-glavni-kolodvor', 'split', /Zagreb/, /Split/, ['HR']],
  ['athina', 'thessaloniki', /Αθήνα/, /Θεσσαλονίκη/, ['GR']],
  ['tallinn', 'tartu', /Tallinn/, /Tartu/, ['EE']],
  ['vilnius', 'kaunas', /Vilnius/, /Kaunas/, ['LT']],
];
// the most of the skeleton one journey fetches, gzipped (the index, its countries' lines, its regions' bodies); until
// 13 December 2026 only the index was counted (the lines' and regions' chunks weren't recognised), so the five
// countries of Piccadilly to Fürth (1699 KB) were over the 1600 set then without anything having grown
const BUDGET_KB = 1800;

export default async function ({ open, ok, side }) {
  await side(...JOURNEYS.map(([from, to, fromName, toName, ccs]) => async () => {
    const { ctx, page, errs } = await open({ width: 1280, height: 800 }, { seed: 1 });
    const got = new Map();
    page.on('response', async r => { const u = r.url(); if (/\/assets\/.*\.(js|json)$/.test(u)) { try { got.set(u, await r.body()); } catch { /* gone */ } } });
    try {
      await ctx.addInitScript(([f, t]) => { window.__from = f; window.__to = t; }, [from, to]);
      got.clear();
      await page.reload(); await page.waitForFunction(() => document.documentElement.dataset.sim === 'ready', null, { timeout: 120000 }).catch(() => {});
      const s = await page.evaluate(() => {
        const j = window.__journey; if (!j) return null;
        return { from: document.querySelector('.start [data-pick="from"] b')?.textContent, to: document.querySelector('.start [data-pick="to"] b')?.textContent,
          steps: j.steps().map(x => ({ kind: x.kind, from: x.from, to: x.to, tier: x.tier, label: x.label ?? x.name ?? '' })), duration: j.duration, countries: window.__skeleton?.countries?.() ?? null };
      });
      const rails = s?.steps.filter(x => x.kind === 'rail') ?? [];
      ok(`europe: ${from} to ${to} plans and loads`, !!s && rails.length >= 1 && fromName.test(s.from ?? '') && toName.test(s.to ?? ''), JSON.stringify(s && { from: s.from, to: s.to, steps: s.steps.map(x => `${x.kind}:${x.from ?? ''}>${x.to ?? ''}`), countries: s.countries }));
      // (a world that failed to build once rode unseen: the train in empty space)
      ok(`europe: ${from} to ${to} builds its world`, await page.evaluate(() => !!window.__view?.stats().world), '');
      if (s?.countries) ok(`europe: ${from} to ${to} loads the lines of ${ccs.join(', ')} only`, JSON.stringify(s.countries) === JSON.stringify(ccs), JSON.stringify(s.countries));
      // what it fetched of the skeleton: the chunks made from its JSON (the index, lines and region files)
      let raw = 0, gz = 0; const names = [];
      // (data files under assets/d/network/skeleton/, src/app/data.ts: the index, lines/ and regions/, not the transit runs)
      for (const [u, b] of got) { const m = /\/d\/network\/skeleton\/((?:index-|lines\/|regions\/).*)$/.exec(u); if (!m) continue; const n = m[1]; raw += b.length; gz += gzipSync(b).length; names.push(n); }
      ok(`europe: ${from} to ${to} fetches ${(gz / 1024).toFixed(0)} KB of the skeleton gzipped (${(raw / 1024).toFixed(0)} KB), within ${BUDGET_KB} KB`, gz / 1024 <= BUDGET_KB, names.join(' '));
      if (s && rails.length) {
        // ride it end to end: each step in turn, then to the arrival
        const r = await page.evaluate(async () => {
          const j = window.__journey; j.begin(false); j.pause(true);
          const seen = [];
          for (let k = 0; k < j.steps().length; k++) { j.jumpToStep(k, 5); await new Promise(res => setTimeout(res, 300)); seen.push(j.step); }
          j.jumpToStep(j.steps().length - 1, -0.5); j.pause(false);
          return seen;
        });
        const card = await page.waitForFunction(() => !!document.querySelector('.mini-slot:not([hidden]) .onward'), null, { timeout: 120000, polling: 500 }).then(() => true, () => false);
        // read from the card that's up (no wait: it's there), its headline if it has one
        const cardText = card ? await page.evaluate(() => { const a = document.querySelector('.mini-slot:not([hidden]) .onward'); return (a?.querySelector('.ow-at') ?? a)?.textContent ?? ''; }) : '';
        ok(`europe: ${from} to ${to} rides to the end`, card && r.length === s.steps.length && (cardText ?? '').includes(s.to ?? '?'), JSON.stringify({ r, cardText }));
      }
      ok(`europe: no errors on ${from} to ${to}`, !errs.length, errs.slice(0, 2).join(' | '));
    } finally { await ctx.close(); }
  }));
}
