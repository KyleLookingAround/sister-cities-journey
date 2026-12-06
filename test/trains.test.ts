// The train by rule (src/sim/units.ts, src/data/countries/trains.json): every country's services get a unit and livery
// of their own from the country, the operator, the kind of service, the wires, the line speed and the gauge, with no
// British train abroad, and every livery the rule can give has its colours in the tokens. node:test, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { trainRule, unitFor, lineFacts } from '../src/sim/units.ts';
import TRAINS from '../src/data/countries/trains.json';
import LIVERIES from '../src/data/countries/liveries.json';

const svc = (unit: string, operator: string, lang: string, cars = 0) => ({ unit, operator, lang, cars });

test('the train by rule: kind, body and livery by country, operator and service', () => {
  const cases: [ReturnType<typeof svc>, string, string, string][] = [
    [svc('Class 323', 'Northern', 'en-GB'), 'stopping', 'suburban', 'northern'],
    [svc('Class 195', 'Northern', 'en-GB'), 'regional', 'railcar', 'northern'],
    [svc('Class 390 Pendolino', 'Avanti West Coast', 'en-GB'), 'intercity', 'intercity', 'avanti'],
    [svc('Class 323', 'LNER', 'en-GB'), 'intercity', 'intercity', 'lner'],
    [svc('Régiolis', 'TER Occitanie', 'fr-FR'), 'regional', 'regional', 'ter'],
    [svc('Intercités', 'Intercités', 'fr-FR'), 'intercity', 'intercity', 'intercites'],
    [svc('TGV inOui', 'SNCF Voyageurs', 'fr-FR'), 'high-speed', 'high-speed', 'inoui'],
    [svc('', 'SNCF Voyageurs', 'fr-FR'), 'regional', 'regional', 'ter'],
    [svc('OUIGO', 'OUIGO', 'fr-FR'), 'high-speed', 'duplex', 'ouigo'],
    [svc('AM08 Desiro', 'SNCB', 'fr-BE'), 'stopping', 'regional', 'sncb'],
    [svc('SLT', 'NS', 'nl-NL'), 'stopping', 'regional', 'ns'],
    [svc('VIRM', 'NS', 'nl-NL'), 'intercity', 'double-deck', 'ns'],
    [svc('Stadler KISS', 'SBB', 'de-CH'), 'regional', 'kiss', 'sbb'],
    [svc('Stadler Capricorn', 'RhB', 'de-CH'), 'metre', 'metre', 'rhb'],
    [svc('Stadler Capricorn', 'MGB', 'de-CH'), 'metre', 'metre', 'mgb'],
    [svc('Siemens Desiro ML Cityjet', 'ÖBB', 'de-AT'), 'stopping', 'regional', 'obb'],
    [svc('ÖBB Railjet', 'ÖBB', 'de-AT'), 'intercity', 'intercity', 'railjet'],
    [svc('Stadler FLIRT 3', 'DB Regio Mittelfranken', 'de-DE'), 'regional', 'regional', 'dbregio'],
    [svc('Alstom Coradia LINT', 'DB Regio AG - Regio Bayern', 'de-DE'), 'regional', 'railcar', 'dbregio'],
    [svc('ICE 4', 'DB Fernverkehr', 'de-DE'), 'high-speed', 'intercity', 'ice'],
    [svc('Stadler FLIRT 3', 'Go-Ahead Baden-Württemberg', 'de-DE'), 'regional', 'regional', 'bwegt'],
  ];
  for (const [s, kind, shape, livery] of cases) {
    const r = trainRule(s);
    assert.deepEqual([r.kind, r.shape, r.livery], [kind, shape, livery], `${s.operator} ${s.unit}`);
  }
  // the TGV's Duplex from the registry's decks, and the high-speed train in SNCF's colours
  assert.equal(trainRule({ ...svc('TGV inOui', 'SNCF Voyageurs', 'fr-FR'), decks: 2 }).shape, 'duplex');
});

test('the train by rule: the line decides where the name and operator say nothing', () => {
  // off the wires: the diesel body; a fast line: the intercity is a high-speed train; metre gauge: the metre unit
  assert.equal(trainRule(svc('', 'TER', 'fr-FR'), { wired: false }).shape, 'railcar');
  assert.ok(unitFor(svc('', 'TER', 'fr-FR'), 'upper', { wired: false }).diesel);
  assert.equal(trainRule(svc('Giruno', 'SBB', 'de-CH'), { vmax: 155 }).kind, 'high-speed');
  assert.equal(trainRule(svc('', 'SBB', 'de-CH'), { gauge: 1000 }).kind, 'metre');
  assert.deepEqual(lineFacts({ speeds: [[0, 60], [500, 100]], electrified: [[0, true], [950, false]] }), { vmax: 100, wired: true });
  assert.equal(lineFacts({ electrified: [[0, false], [200, true]], speeds: [[0, 50], [1000, 50]] }).wired, false);
});

test('the train by rule: a private German operator keeps one look on every line, not DB\'s', () => {
  const a = trainRule(svc('Stadler FLIRT 3', 'agilis', 'de-DE')), b = trainRule(svc('Alstom Coradia LINT', 'agilis', 'de-DE'));
  assert.equal(a.liveryFrom, 'private'); assert.equal(a.livery, b.livery); assert.notEqual(a.livery, 'dbregio');
  assert.ok(TRAINS.private.de.liveries.includes(a.livery));
});

test('the train by rule: no British train abroad, and every livery has its colours', () => {
  for (const lang of ['fr-FR', 'fr-BE', 'nl-NL', 'de-DE', 'de-CH', 'de-AT', 'it-IT', 'es-ES', 'pt-PT', 'da-DK', 'sv-SE', 'nb-NO', 'fi-FI', 'en-IE', 'pl-PL', 'cs-CZ', 'sk-SK', 'hu-HU', 'sl-SI', 'hr-HR', 'el-GR', 'ro-RO', 'bg-BG', 'sr-RS', 'et-EE', 'lv-LV', 'lt-LT', 'lb-LU']) for (const unit of ['', 'electric unit', 'diesel']) {
    const r = trainRule(svc(unit, '', lang));
    assert.ok(!['northern', 'avanti', 'xc'].includes(r.livery), `${lang} ${unit}: ${r.livery}`);
  }
  const css = readFileSync(new URL('../src/ui/styles/tokens.css', import.meta.url), 'utf8');
  const prefixes = new Set<string>([...Object.values(LIVERIES.operators), ...TRAINS.operators.flatMap(o => ('livery' in o && o.livery ? [o.livery] : [])),
    ...Object.values(TRAINS.countries).flatMap(c => Object.values(c).map(e => e.livery)), ...Object.values(TRAINS.private).flatMap(p => p.liveries)]);
  for (const p of prefixes) for (const part of ['body', 'lower', 'band', 'door']) assert.ok(css.includes(`--map-${p}-${part}:`), `--map-${p}-${part}`);
});
