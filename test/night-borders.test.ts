// Waking somewhere new (R26 step 4): the night train from München to Roma crosses into Austria and, in the night, into
// Italy; a skeleton line names no borders, so they're placed by rule between the stations either side
// (src/sim/borders.ts, bordersByRule), and the pace holds real time over each; a skeleton train with no language of its
// own speaks its first station's country's (src/sim/skeleton.ts), not its operator's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Journey } from '../src/sim/journey.ts';
import { plan } from '../src/sim/network.ts';
import { paceOf, windowsOf } from '../src/sim/pace.ts';
import { routeOf, skeletonNet } from './skeleton-net.ts';

const sk = skeletonNet({ countries: ['DE', 'AT', 'IT'] });
const roma = () => new Journey(routeOf(sk, 'munchen-hauptbahnhof', 'roma-termini', 13), 1, {});

test('the night train to Roma crosses into Austria and into Italy, each between the stations either side', () => {
  const j = roma(), b = j.leg.borders ?? [], at = (name: string) => j.stops.find(s => s.name === name)!.at;
  assert.equal(j.stops.at(-1)!.name, 'Roma Termini');
  assert.deepEqual(b.map(x => x.to), ['AT', 'IT']);
  // (from the map's boundaries, the skeleton's body: not estimated)
  assert.ok(b.every(x => !x.estimated));
  assert.ok(b[0]!.at > at('Rosenheim') && b[0]!.at < at('Salzburg Hauptbahnhof'), `${b[0]!.at}`);
  assert.ok(b[1]!.at > at('Villach Hauptbahnhof') && b[1]!.at < at('Tarvisio Boscoverde'), `${b[1]!.at}`);
});

test('it speaks German out of München, not its operator\'s Italian', () => {
  const j = roma();
  assert.equal(j.leg.service.lang, 'de-DE');
  const board = j.announcements.find(a => a.where === 'train')!;
  assert.equal(board.lang, 'de-DE', board.text);
  // and Wien's to Hamburg, which spoke Italian too
  const at = skeletonNet({ countries: ['AT', 'DE'] }), w = new Journey(routeOf(at, 'wien-hauptbahnhof', 'hamburg-altona', 13), 1, {});
  assert.ok(w.leg.service.lang.startsWith('de'), `${w.leg.service.operator}: ${w.leg.service.lang}`);
});

test('the pace holds real time over each border in the night, and from the dawn', () => {
  const j = roma(), p = paceOf(j), w = windowsOf(j);
  const borders = w.filter(x => x.why === 'border');
  assert.equal(borders.length, 2);
  for (const x of borders) for (let t = x.from; t < x.to; t += 10) assert.equal(p.rate(t), 1, `${x.name} at ${t}`);
  assert.ok(w.some(x => x.why === 'day' && x.from < j.tArrived), 'a dawn before Roma');
  assert.ok(p.peak > 1 && p.realOf(p.end) < p.end * 0.4, `${Math.round(p.realOf(p.end) / 60)} real minutes`);
});

test('a journey within one country has no borders', () => {
  const gb = skeletonNet({ countries: ['GB'] }), j = new Journey(routeOf(gb, 'london-euston', 'fort-william', 13.9), 1, {});
  assert.equal((j.leg.borders ?? []).length, 0);
});

test('at the border into Italy the welcome is said in Italian, then the train\'s German', () => {
  const j = roma(), t = j.timeAt(j.leg.borders![1]!.at), after = j.announcements.filter(a => a.t > t && a.t < t + 600);
  const it = after.findIndex(a => a.text === 'Siamo ora in Italia. Benvenuti in Italia.'), de = after.findIndex(a => a.text === 'Wir sind jetzt in Italien. Willkommen in Italien.');
  assert.ok(it >= 0 && de > it, JSON.stringify(after.map(a => [a.lang, a.text.slice(0, 40)])));
});

test('in Italy each stop is said in German, then in Italian; in Austria only in German', () => {
  const j = roma(), said = (name: string) => j.announcements.filter(a => a.where === 'train' && a.text.includes(name)).map(a => a.lang);
  for (const name of ['Venezia Mestre', 'Bologna Centrale', 'Firenze Santa Maria Novella']) {
    const l = said(name), de = l.indexOf('de-DE'), it = l.indexOf('it-IT');
    assert.ok(de >= 0 && it > de, `${name}: ${l.join(' ')}`);
  }
  assert.ok(j.announcements.some(a => a.lang === 'it-IT' && a.text === 'Prossima fermata: Roma Termini, capolinea. Si prega di non dimenticare il proprio bagaglio.'));
  assert.ok(!said('Villach Hauptbahnhof').some(l => l.startsWith('it')));
});

test('the sleeper calls the morning in German, then in Italian, before Roma; a day train never does', () => {
  const j = roma(), m = j.events.find(e => e.kind === 'morning');
  assert.ok(m, 'a morning');
  const last = j.stops.at(-1)!;
  assert.ok(m.t <= last.arr - 45 * 60 && m.t > last.arr - 3 * 3600, `${m.t} for ${last.arr}`);
  const said = j.announcements.filter(a => a.t >= m.t && a.t < m.t + 30).map(a => [a.lang, a.text]);
  assert.equal(said[0]![0], 'de-DE'); assert.match(said[0]![1]!, /^Guten Morgen\. Wir erreichen Roma Termini voraussichtlich um \d+ Uhr \d\d\.$/);
  assert.equal(said[1]![0], 'it-IT'); assert.match(said[1]![1]!, /^Buongiorno\. L'arrivo a Roma Termini è previsto alle ore \d+ e \d\d\.$/);
  const gb = skeletonNet({ countries: ['GB'] });
  const cs = new Journey(routeOf(gb, 'london-euston', 'fort-william', 13.9), 1, {}), cm = cs.events.find(e => e.kind === 'morning')!;
  assert.ok(cm && cs.announcements.some(a => a.t === cm.t && a.text.startsWith('Good morning. We expect to arrive in Fort William at')));
  assert.ok(!cs.announcements.some(a => a.t > cm.t && a.t < cm.t + 30 && a.lang !== 'en-GB'));
  const day = new Journey(routeOf(gb, 'london-euston', 'fort-william', 0), 1, {});
  assert.ok(!day.events.some(e => e.kind === 'morning'));
});

test('it runs as ÖBB\'s Nightjet, picking up only in Germany and Austria and setting down only in Italy, and back the other way', () => {
  const j = roma();
  assert.equal(j.leg.service.operator, 'ÖBB Nightjet');
  assert.ok(j.announcements.some(a => a.text.startsWith('Willkommen im ÖBB Nightjet nach Roma Termini.')));
  const ends = new Set(['munchen-hauptbahnhof', 'roma-termini']);
  const p = sk.net.patterns.filter(x => x.service.operator === 'ÖBB Nightjet' && ends.has(x.calls[0]!.place) && ends.has(x.calls[x.calls.length - 1]!.place));
  assert.ok(p.length >= 2, `${p.length} Nightjets`);
  for (const x of p) {
    const south = x.calls[0]!.place === 'munchen-hauptbahnhof';
    for (const [i, c] of x.calls.entries()) {
      if (i === 0 || i === x.calls.length - 1) { assert.equal(c.only, undefined); continue; }
      const italy = sk.net.places[c.place]!.lang.endsWith('-IT');
      assert.equal(c.only, italy === south ? 'set-down' : 'pick-up', `${x.id} at ${c.place}`);
    }
  }
  const nj = (a: string, b: string) => plan(sk.net, a, b, 22 * 3600, 1).some(w => w.rides.some(r => r.from === a && r.to === b && /nightjet|db-fernverkehr-munchen|db-fernverkehr-roma/.test(r.trip)));
  assert.ok(nj('salzburg-hauptbahnhof', 'firenze-santa-maria-novella'), 'Salzburg to Firenze rides it');
  assert.ok(!nj('venezia-mestre', 'roma-termini'), 'Venezia Mestre to Roma doesn\'t');
  assert.ok(!nj('munchen-hauptbahnhof', 'salzburg-hauptbahnhof'), 'München to Salzburg doesn\'t');
});

test('the pace runs at real time over the morning call, so it\'s heard whole', () => {
  const j = roma(), p = paceOf(j), m = j.morningAt()!, w = windowsOf(j).find(x => x.why === 'morning')!;
  assert.ok(w && w.from < m && w.to > m + 20, JSON.stringify(w));
  for (let t = m - 20; t < m + 60; t += 5) assert.equal(p.rate(t), 1, `at ${t - m}`);
});
