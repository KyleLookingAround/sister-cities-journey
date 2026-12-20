// A train drawn from its Blender model is in its own operator's colours, whoever the file was built for: the model's
// colours are its build's livery tokens taken as the same parts of the spec's livery (src/sim/units.ts liveryToken), so
// East Midlands' 158s, built from Northern's file, are drawn in East Midlands' purple and LNER's Azumas, from Great
// Western's IET file, in LNER's white. Counted from the drawn model's own vertex colours (window.__view.modelPaint: the
// share of the near shell in a colour, by its proportions, as the shading baked in scales it), not by eye. (Until
// 4e4f0f1f each model drew in the colours it was built in: every operator's IETs in Great Western's green, East
// Midlands' 158s in Northern's.)
// Covers: src/render/traffic/unit-model.ts src/sim/units.ts tools/models/**
const CASES = [
  // the operator's body colour against the one the file was built in
  { from: 'piccadilly', to: 'stockport', unit: /^Class 158/, op: /East Midlands/, want: 'emr-body', built: 'northern-body' },
  { from: 'leeds', to: 'shipley', unit: /^Class 800/, op: /LNER/, want: 'lner-body', built: 'gwr-body' },
];

export default async function ({ open, ok, side, slow = 1 }) {
  await side(...CASES.map(c => async () => {
    const name = `liveries: ${c.want.replace('-body', '')}'s ${c.unit.source.replace(/[\^\\/]/g, '')} in its own colours`;
    const { ctx, page, errs } = await open({ width: 1280, height: 800 }, { seed: 1 });
    try {
      const base = page.url().split('?')[0];
      // the operator's train among the runs offered: a few start hours tried in turn (the runs offered are the next few
      // from the start, and an hourly train can fall outside them)
      let found = { seen: [] };
      for (const at of ['', '09:00', '10:30', '12:00', '13:30', '15:00']) {
        await page.goto(`${base}?from=${c.from}&to=${c.to}${at ? `&at=${at}` : ''}`);
        await page.waitForSelector('html[data-sim="ready"]', { timeout: 180000 * slow });
        await page.evaluate(() => window.__view.ready);
        const f = await page.evaluate(({ u, o }) => {
          const j = window.__journey, ur = new RegExp(u), or = new RegExp(o), seen = [];
          for (const r of j.runs()) { if (r.cancelled) continue; j.choose(r.id); if (ur.test(j.unit) && or.test(j.operator)) return { run: r.id, unit: j.unit, operator: j.operator }; seen.push(`${j.operator}: ${j.unit}`); }
          return { seen };
        }, { u: c.unit.source, o: c.op.source });
        if (f.run) { found = f; break; }
        found.seen = [...new Set([...found.seen, ...f.seen])];
      }
      if (!found.run) { ok(name, false, `no ${c.unit.source} of ${c.op.source} among the runs from ${c.from} to ${c.to}: ${found.seen.join(', ')}`); return; }
      await page.evaluate(() => { const j = window.__journey; j.begin(false); j.pause(true); });
      // the model in: loaded once the world is calm, swapped in where it isn't seen (src/page/trip.ts); counted, not timed
      await page.waitForFunction(() => !!window.__view.model?.(), null, { timeout: 240000 * slow, polling: 1000 });
      const paint = await page.evaluate(t => window.__view.modelPaint(t), [c.want, c.built]);
      const own = paint?.share[c.want] ?? 0, built = paint?.share[c.built] ?? 0;
      ok(name, !!paint && paint.livery.body === c.want && own > 0.05 && own > built, JSON.stringify({ ...found, ...paint }));
      ok(`${name}: no errors`, !errs.length, errs.slice(0, 2).join(' | '));
    } finally { await ctx.close(); }
  }));
}
