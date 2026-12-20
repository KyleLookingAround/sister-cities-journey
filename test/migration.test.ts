// The network plays today's journeys as the route files did (test/fixtures/old-journeys.json, recorded from them
// before they were folded into src/data/network/): Stockport to Piccadilly, on to Oxford Road (with the coach when the
// line's blocked, and the missed connection) and Neckarsulm to Heilbronn, in the morning and at dusk, give the same
// trains, the same morning's states, and the same calls, timings, seats and events for the same seed. Run ids now
// carry their time (northern-stopper-0912), so they're compared without it. At dusk the route files' runs kept their
// morning ids (castlefield-0944 for the 16:44), which seeded the connecting train; the network's name the real time,
// so there the connection's trains are compared by id shifted to the hour, and the train after it only by kind (its
// crowd and its walk are seeded from its id). The Oxford Road connection's morning journeys were recorded again when its
// diesel trains became 2+2 railcars by the train by rule (30 November 2026), and the long-distance trains' seats and
// the time to sit in them when their cars took places on board (src/data/aboard.json: the crowd's seats are drawn over
// every car's, so a café's or first class's changes who sits where; 20 December 2026). node:test, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planDay } from '../src/sim/day.ts';
import { Trip } from '../src/sim/legs.ts';
import type { Journey } from '../src/sim/journey.ts';
import { stockport, oxfordRoad, heilbronn } from './net.ts';

const old = JSON.parse(readFileSync(new URL('./fixtures/old-journeys.json', import.meta.url), 'utf8')) as Record<string, unknown>;
const bare = (id: string) => id.replace(/-\d{4}$/, '');
const r1 = (x: number) => Math.round(x * 10) / 10;
const jj = (j: Journey) => JSON.parse(JSON.stringify({ run: bare(j.run.id), leg: j.leg.service.operator, start: j.start, tSeen: r1(j.tSeen), tSeated: r1(j.tSeated), tArrived: r1(j.tArrived), seat: j.seat, car: j.car,
  altered: j.alteration ? [j.alteration.from, j.alteration.to] : null,
  stops: j.stops.map(s => [s.id, s.platform, r1(s.at), r1(s.arr), r1(s.dep), s.side]),
  events: j.events.map(e => [e.id, r1(e.t)]), says: j.announcements.length, trips: j.passengers.trips.length })) as unknown;
const oldRun = (x: unknown): unknown => JSON.parse(JSON.stringify(x), (k, v) => k === 'run' && typeof v === 'string' ? bare(v) : v);

for (const [name, make] of [['stockport', stockport], ['heilbronn', heilbronn]] as const) for (const [when, hours] of [['morning', 0], ['dusk', 7]] as const) {
  test(`migration: ${name} ${when}: the morning's trains and journeys are the route file's`, () => {
    const route = make(hours);
    for (const seed of [1, 2, 3, 42]) {
      const { day, plans } = planDay(route, seed, {});
      const was = old[`${name}:${when}:${seed}:day`] as { line: unknown; runs: unknown[][]; plans: unknown[] };
      // the trains the route file had are offered as they were; the network has more since (the through trains from Crewe
      // and Hazel Grove, tools/line/through.mjs), offered beside them
      const had = new Set(was.runs.map(r => bare(r[0] as string))), keep = day.runs.map(r => had.has(bare(r.id)));
      assert.deepEqual(day.line, was.line, `seed ${seed}: the line`);
      assert.deepEqual(day.runs.filter((_, i) => keep[i]).map(r => [bare(r.id), r.dep, r.status, r.delay, r.cars, r.alter]), was.runs.map(r => [bare(r[0] as string), ...r.slice(1)]), `seed ${seed}: the runs`);
      // boarded as before: the train, when it's seen and the passenger seated, the seat, its stops and platforms (its
      // arrival can move: a train due at the same platform since may hold it outside)
      const board = (x: unknown) => { const o = x as Record<string, unknown> | null; return o && { run: o.run, leg: o.leg, start: o.start, tSeen: o.tSeen, tSeated: o.tSeated, seat: o.seat, car: o.car, altered: o.altered, stops: (o.stops as unknown[][]).map(st => st.slice(0, 2)) }; };
      assert.deepEqual(plans.filter((_, i) => keep[i]).map(p => board(p.journey ? jj(p.journey) : null)), (oldRun(was.plans) as unknown[]).map(board), `seed ${seed}: the journeys`);
    }
  });
}

for (const [when, hours] of [['morning', 0], ['dusk', 7]] as const) test(`migration: ${when}: the ways by train, on to Oxford Road, the coach and the missed connection are the route file's`, () => {
  for (const seed of [1, 2, 3, 42]) for (const way of ['train', 'oxford-road'] as const) for (const blocked of [false, true]) for (const miss of [false, true]) {
    if (miss && way === 'train') continue;
    const route = way === 'train' ? stockport(hours) : oxfordRoad(hours);
    const { plans } = planDay(route, seed, {});
    const first = plans.filter(p => p.journey).sort((a, b) => a.journey!.start - b.journey!.start)[0]!.journey!;
    const t = new Trip(route, route.ways![0]!.id, seed, first, { blocked, miss });
    const key = `stockport:${when}:${seed}:${way}:${blocked ? 'blocked' : 'open'}:${miss ? 'miss' : 'make'}`;
    const was = old[key] as { steps: unknown[][]; connection: unknown };
    const steps = t.steps.map(s => [s.kind, r1(s.start), r1(s.end), s.kind === 'rail' ? jj(s.journey) : null]), wasSteps = oldRun(was.steps.map(s => [s[0], ...s.slice(2)])) as unknown[][];
    // (a through train made since, tools/line/through.mjs, can be the better one now: Piccadilly through Oxford Road to
    // Blackpool North after the coach; the route files had none, so there's nothing of theirs to compare)
    if (steps.some(x => x[0] === 'rail' && /through/.test(String((x[3] as { run?: string } | null)?.run))) && !JSON.stringify(wasSteps).includes('through')) continue;
    if (!hours) assert.deepEqual(steps, wasSteps, key);
    else { assert.deepEqual(steps.slice(0, 1), wasSteps.slice(0, 1), key); assert.deepEqual(steps.map(s => s[0]), wasSteps.map(s => s[0]), key); }
    const shift = (id: string) => id.replace(/-(\d\d)(\d\d)$/, (_, h: string, m: string) => `-${String(Number(h) - hours).padStart(2, '0')}${m}`);
    // (the connection's departures as the route file had them; the through trains since, tools/line/through.mjs, beside them)
    const c = t.connection, wc = was.connection as { missed: boolean; reach: number; deps: string[] } | null;
    assert.deepEqual(c ? { planned: shift(c.planned.id), taken: shift(c.taken.id), missed: c.missed, ...(hours ? {} : { reach: r1(c.reach) }), deps: c.departures.map(d => shift(d.id)).filter(id => !wc || wc.deps.includes(id)) } : null,
      wc && hours ? (({ reach: _, ...rest }) => rest)(wc) : wc, key + ': the connection');
  }
});
