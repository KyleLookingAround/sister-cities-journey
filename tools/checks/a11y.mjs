// Accessibility of every panel (axe-core, the owner's approval of 8 December 2026): the start screen, the From and To
// picker, the seat sheet, the settings, Report a problem, the riding HUD, the card on arriving with its onward trains, and
// a journey of several legs (its start screen and the HUD on a walk between trains, src/ui/legs.ts),
// each checked by axe for WCAG 2.1 A and AA where it's open. A serious or critical issue fails (but those listed in KNOWN,
// found when the group began and sent to their owners, which warn until fixed); a moderate or minor one
// is listed as a warning (passing, with what and where), so the panel's owner (docs/owners/) can take it up. The 3D view
// itself (the canvas) is left out: axe has nothing to say about a WebGL scene.
// Covers: @page src/ui/** src/ui/styles/** src/main.ts index.html src/render/legs.ts
import { join } from 'node:path';

const AXE = 'node_modules/axe-core/axe.min.js';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
/** Serious issues found when the group began (8 December 2026), each sent to its panel's owner: listed as warnings, not
 *  failures, until fixed (then take them out here), so that only a new serious issue turns a Check red. */
const KNOWN = {
  'the start screen': { 'label-content-name-mismatch': 'artwork (the page shell): the From and To buttons\' names lack their visible text' },
  'the start screen of a journey of several legs': { 'label-content-name-mismatch': 'artwork (the page shell): the From and To buttons\' names lack their visible text' },
  'the From and To picker': { 'label-content-name-mismatch': 'artwork (the page shell): the picker sheet\'s name lacks its visible text' },
  'the riding HUD': { 'scrollable-region-focusable': 'artwork (the page shell): the board\'s corner (.mini) scrolls but can\'t be reached by keyboard' },
};

export default async function ({ open, ok, side, root }) {
  const tap = (page, sel) => page.evaluate(q => { const e = document.querySelector(q); if (!e) throw new Error('no ' + q); e.focus(); e.click(); }, sel);
  const settle = async page => { await page.waitForTimeout(250); await page.waitForFunction(() => !document.getAnimations().some(a => a.playState === 'running'), null, { timeout: 8000, polling: 100 }).catch(() => {}); };
  /** axe on one panel: serious and critical issues fail, the rest are warnings. */
  async function check(page, name, sel) {
    await page.addScriptTag({ path: join(root, AXE) }).catch(() => {});
    const r = await page.evaluate(async ([sel, tags]) => {
      if (!document.querySelector(sel)) return null;
      const res = await window.axe.run({ include: [sel], exclude: ['canvas'] }, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] });
      return res.violations.map(v => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.slice(0, 3).map(n => n.target.join(' ')) }));
    }, [sel, TAGS]);
    if (r === null) { ok(`a11y: ${name} is there to check`, false, `nothing matches ${sel}`); return; }
    const known = KNOWN[name] ?? {}, serious = r.filter(v => v.impact === 'serious' || v.impact === 'critical');
    const bad = serious.filter(v => !known[v.id]), soft = r.filter(v => !bad.includes(v));
    const say = vs => vs.map(v => `${v.id} (${v.impact}${known[v.id] ? `, known: ${known[v.id]}` : ''}): ${v.help} at ${v.nodes.join(', ')}`).join(' | ');
    ok(`a11y: ${name} has no serious or critical issue`, !bad.length, say(bad));
    ok(`a11y: ${name}, the lesser issues (a warning)`, true, soft.length ? say(soft) : 'none');
  }
  await side(
    // a journey of several legs: its panels on the start screen (the way to go, where there's a choice) and the HUD's
    // words while walking to the next train (src/ui/legs.ts)
    async () => {
      const { ctx, page, errs } = await open({ width: 844, height: 390 }, { seed: 1, touch: true });
      try {
        await ctx.addInitScript(() => { window.__from = 'london-euston'; window.__to = 'paris-gare-du-nord'; });
        await page.reload();
        await page.waitForFunction(() => document.documentElement.dataset.sim === 'ready' && window.__from === 'london-euston', null, { timeout: 120000, polling: 250 }).catch(() => {});
        await page.waitForSelector('.start:not(.gone)', { timeout: 60000 }).catch(() => {}); await settle(page);
        await check(page, 'the start screen of a journey of several legs', '.start');
        await page.evaluate(() => { const j = window.__journey; j.begin(false); j.pause(true); });
        await page.waitForSelector('.hud:not(.gone)', { timeout: 60000 }).catch(() => {}); await settle(page);
        await check(page, 'the HUD on a walk between trains', '.hud');
        ok('a11y: no errors on the journey of several legs', !errs.length, errs.slice(0, 2).join(' | '));
      } finally { await ctx.close(); }
    },
    async () => {
      const { ctx, page, errs } = await open({ width: 390, height: 844 }, { seed: 1, touch: true });
      try {
        await page.waitForSelector('.start:not(.gone)', { timeout: 60000 }).catch(() => {}); await settle(page);
        await check(page, 'the start screen', '.start');
        await tap(page, '.start [data-pick="from"]'); await settle(page);
        await check(page, 'the From and To picker', '[data-picker]:not(.gone)');
        await page.keyboard.press('Escape'); await settle(page);
        await tap(page, '.start .seat:not(.sky) .btn').catch(() => {}); await settle(page);
        await check(page, 'the seat sheet', '.sheet:not(.gone)');
        await page.keyboard.press('Escape'); await settle(page);
        await tap(page, '.start [data-report]').catch(() => {}); await settle(page);
        await check(page, 'Report a problem', '.sheet.for-report:not(.gone)');
        ok('a11y: no errors on the start screen\'s page', !errs.length, errs.slice(0, 2).join(' | '));
      } finally { await ctx.close(); }
    },
    async () => {
      const { ctx, page, errs } = await open({ width: 844, height: 390 }, { seed: 1, touch: true });
      try {
        await page.evaluate(() => window.__journey.begin(false));
        await page.waitForSelector('.hud:not(.gone)', { timeout: 60000 }); await settle(page);
        await check(page, 'the riding HUD', '.hud');
        await tap(page, '.hud [aria-label="Settings"]'); await settle(page);
        await check(page, 'the settings', '.sheet.for-settings:not(.gone)');
        await page.keyboard.press('Escape'); await settle(page);
        // arrived: the card with the onward trains
        // (the last half minute of the last step, as the chain group does, then the card in the board's corner)
        await page.evaluate(() => { const j = window.__journey; j.setRate(16); j.pause(false); j.jumpToStep(j.steps().length - 1, -30); });
        await page.waitForSelector('.mini-slot:not([hidden]) .onward', { timeout: 120000 }).catch(() => {}); await settle(page);
        await check(page, 'the card on arriving, with the onward trains', '.mini-slot:not([hidden]) .onward');
        ok('a11y: no errors on the riding page', !errs.length, errs.slice(0, 2).join(' | '));
      } finally { await ctx.close(); }
    },
  );
}
