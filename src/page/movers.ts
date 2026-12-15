// Everything moving on the line but the passenger's own train: the day's other trains on their lanes
// (src/sim/traffic.ts), the trains on the board not chosen on their runs, and on a tram line the other trams held at
// the street's lights and behind the tram ahead (src/render/traffic/tram-hold.ts). Read from the page's live parts.
import { planStand, trafficAt } from '../sim/traffic.ts';
import { modelKey, ruleKey, type Mover } from '../render/traffic/traffic.ts';
import { TramHold } from '../render/traffic/tram-hold.ts';
import type { Page } from './page.ts';

/** The movers: `set` gives the traffic view them for the train chosen now. */
export function moversOf(pg: Page): { set(): void; readonly tramHold: TramHold | null } {
  /** The other trams of a tram line held at the lights and behind each other (null on any other line). */
  let tramHold: TramHold | null = null;
  /** Everything to draw but the passenger's own train: the traffic on its lanes, and the trains not chosen on their runs. */
  function set(): void {
    const ms: Mover[] = pg.trains.map(tr => ({ id: tr.id, model: modelKey(tr.unit, tr.livery), cars: tr.cars, path: pg.lanes.get(tr.lane)!, dir: tr.dir, at: (c: number, o: { s: number; v: number; on: boolean }) => { trafficAt(tr, c, o); } }));
    const stand = planStand(pg.plans);
    // a tram line's other trams also stop at the street's lights and keep behind the tram ahead (src/render/traffic/tram-hold.ts)
    const tmp0 = { s: 0, v: 0, a: 0 }, trams = pg.j.leg.mode === 'tram' ? new TramHold(pg.plans.flatMap(p => {
      const pj = p.journey; if (!pj) return []; const st = stand(p);
      return [{ id: 'plan:' + p.state.id, track: pj.track, length: pj.length, dep: pj.start + pj.stops[0]!.dep, own: p === pg.plan,
        s: (c: number) => pj.train(c - pj.start, tmp0).s, on: (c: number) => { const t = c - pj.start; return t >= pj.tSeen && t <= pj.tArrived + st; } }];
    // (where the leg carries the street's lights the trams' journeys wait at them already: only keeping behind is drawn)
    }), track => (pg.j.leg.streetSignals?.length ? { version: 0, lights: [] } : pg.roads.lightsAlong(track))) : null;
    tramHold = trams;
    // and the road's lights at the street's lights the passenger's tram waits at: its stage red for as long
    pg.roads.setTramWaits(pg.j.leg.mode === 'tram' ? pg.j.track : null, pg.j.signalWaits.map(w => ({ s: w.s, from: pg.j.start + w.from, to: pg.j.start + w.to })));
    for (const p of pg.plans) {
      const pj = p.journey; if (!pj || p === pg.plan) continue;
      const tmp = { s: 0, v: 0, a: 0 }, st = stand(p), id = 'plan:' + p.state.id;
      ms.push({ id, model: ruleKey(pj.leg.service), cars: pj.unit.cars, path: { track: pj.track, chain: (s: number) => s }, dir: 1,
        at: (c, o) => {
          const t = c - pj.start; o.on = t >= pj.tSeen && t <= pj.tArrived + st; pj.train(t, tmp); o.s = tmp.s; o.v = tmp.v;
          const h = trams?.at(id, c); if (h != null && h !== tmp.s) { o.v = h < tmp.s ? 0 : tmp.v; o.s = h; }
        } });
    }
    pg.traffic.setMovers(ms);
  }  return { set, get tramHold() { return tramHold; } };
}
