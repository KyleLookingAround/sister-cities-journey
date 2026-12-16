// Waking somewhere new (R26 step 4): the night train from München to Roma crosses into Austria and, in the night, into
// Italy; a skeleton line names no borders, so they're placed by rule between the stations either side
// (src/sim/borders.ts, bordersByRule), and the pace holds real time over each; a skeleton train with no language of its
// own speaks its first station's country's (src/sim/skeleton.ts), not its operator's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Journey } from '../src/sim/journey.ts';
import { paceOf, windowsOf } from '../src/sim/pace.ts';
import { routeOf, skeletonNet } from './skeleton-net.ts';

const sk = skeletonNet({ countries: ['DE', 'AT', 'IT'] });
const roma = () => new Journey(routeOf(sk, 'munchen-hauptbahnhof', 'roma-termini', 13), 1, {});

test('the night train to Roma crosses into Austria and into Italy, each between the stations either side', () => {
  const j = roma(), b = j.leg.borders ?? [], at = (name: string) => j.stops.find(s => s.name === name)!.at;
  assert.equal(j.stops.at(-1)!.name, 'Roma Termini');
  assert.deepEqual(b.map(x => x.to), ['AT', 'IT']);
  assert.ok(b.every(x => x.estimated));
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
