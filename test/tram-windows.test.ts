// The window seat on a tram, a metro and a suspension railway (src/sim/units.ts, src/render/traffic/train.ts): every seat in a
// cab car, the front row behind the driver too, sits beside a window that's drawn, so the Window view looks out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unitFor } from '../src/sim/units.ts';
import { windowsDrawn, straightBody } from '../src/render/traffic/train.ts';

for (const [unit, operator, lang] of [['Tram', 'Metrolink', 'en-GB'], ['Tram', 'Blackpool Transport', 'en-GB'], ['Tram', 'VAG', 'de-DE'], ['Suspended car', 'WSW', 'de-DE'], ['Metro', 'RATP', 'fr-FR']] as const) {
  test(`${unit} (${operator}): every seat of a cab car is by a window that's drawn`, () => {
    const spec = unitFor({ unit, operator, lang, cars: 0 }), [xa, xb] = straightBody(spec), wins = windowsDrawn(spec, xa, xb);
    for (const r of spec.rows) assert.ok(wins.some(([a, b]) => r.u >= a - 0.2 && r.u <= b + 0.2), `row at ${r.u.toFixed(2)}: windows ${JSON.stringify(wins.map(w => w.map(x => +x.toFixed(2))))}`);
  });
}
