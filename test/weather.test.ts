// The weather (src/sim/weather.ts, src/sim/climate.ts): the same seed gives the same weather, the player's choice
// fixes it; the seeded days follow each place's climate (Manchester grey and wet in November, the Languedoc sunny in
// summer, snow lying high in the Alps in winter, Franconia foggier in autumn than the coast); neighbours share a day
// while a long journey passes from one weather into another smoothly; and the rain comes and goes within its bounds.
// node:test, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drawWeather, rainAt, MANCHESTER, type WeatherPlace } from '../src/sim/weather.ts';
import { climateAt, LAPSE } from '../src/sim/climate.ts';

const DATE = '2026-11-28', NINE = 9 * 3600;
const BEZIERS: WeatherPlace = { lat: 43.34, lon: 3.22, height: 15 }, ST_MORITZ: WeatherPlace = { lat: 46.5, lon: 9.84, height: 1775 };
const FUERTH: WeatherPlace = { lat: 49.46, lon: 10.86, height: 295 };
const tally = (date: string, at: WeatherPlace, n = 1500) => {
  const c: Record<string, number> = {};
  for (let s = 1; s <= n; s++) { const k = drawWeather(s, date, NINE, 'seeded', at).kind; c[k] = (c[k] ?? 0) + 1; }
  return (k: string) => (c[k] ?? 0) / n;
};

test('weather: the same seed gives the same weather, and the choice fixes it', () => {
  assert.deepEqual(drawWeather(9, DATE, NINE), drawWeather(9, DATE, NINE));
  assert.deepEqual(drawWeather(9, DATE, NINE, 'seeded', BEZIERS, 'FR'), drawWeather(9, DATE, NINE, 'seeded', BEZIERS, 'FR'));
  assert.equal(drawWeather(9, DATE, NINE, 'rain').kind, 'rain');
  assert.equal(drawWeather(9, DATE, NINE, 'clear').kind, 'clear');
  const fog = drawWeather(9, DATE, NINE, 'fog');
  assert.equal(fog.kind, 'fog'); assert.ok(fog.fog < 600);
});

test('weather: Manchester in November is grey and wet more often than clear, and rarely foggy', () => {
  const p = tally(DATE, MANCHESTER), grey = p('overcast') + p('drizzle') + p('rain');
  assert.ok(grey > 0.55, `grey ${grey}`); assert.ok(p('clear') < 0.25, `clear ${p('clear')}`); assert.ok(p('fog') < 0.2, `fog ${p('fog')}`);
});

test('weather: the Languedoc is sunny in summer, far sunnier than Manchester in November', () => {
  const b = tally('2026-07-15', BEZIERS), m = tally(DATE, MANCHESTER), sun = (f: typeof b) => f('clear') + f('fair');
  assert.ok(sun(b) > 0.7, `Béziers in July ${sun(b)}`); assert.ok(sun(b) > sun(m) + 0.3, `${sun(b)} against ${sun(m)}`);
  assert.ok(b('rain') < 0.15, `rain ${b('rain')}`);
});

test('weather: snow lies high in the Alps in winter, and none in summer; what falls there in January is snow', () => {
  const jan = drawWeather(4, '2027-01-20', 11 * 3600, 'rain', ST_MORITZ, 'CH');
  assert.ok(jan.cover > 0.5, `cover ${jan.cover}`); assert.ok(jan.snow > 0.5, `snow ${jan.snow}`); assert.ok(jan.temp <= 1, `temp ${jan.temp}`);
  const jul = drawWeather(4, '2026-07-20', 11 * 3600, 'rain', ST_MORITZ, 'CH');
  assert.equal(jul.cover, 0); assert.equal(jul.snow, 0);
  // and the valley below in November sees less of it than the pass
  let valley = 0, pass = 0;
  for (let s = 1; s <= 40; s++) { valley += drawWeather(s, DATE, 11 * 3600, 'seeded', { ...ST_MORITZ, height: 700 }, 'CH').cover; pass += drawWeather(s, DATE, 11 * 3600, 'seeded', ST_MORITZ, 'CH').cover; }
  assert.ok(pass > valley + 4, `${pass / 40} against ${valley / 40}`);
});

test('weather: Franconia is foggier in autumn than the Languedoc in summer', () => {
  const f = tally('2026-11-10', FUERTH), b = tally('2026-07-15', BEZIERS);
  assert.ok(f('fog') > b('fog') + 0.04, `Fürth ${f('fog')} against Béziers ${b('fog')}`);
});

test('weather: neighbours share a day, and a long journey changes weather smoothly', () => {
  // Stockport and Manchester Piccadilly, 9 km apart: the same kind of day nearly always
  let same = 0;
  for (let s = 1; s <= 300; s++) if (drawWeather(s, DATE, NINE, 'seeded', MANCHESTER).kind === drawWeather(s, DATE, NINE, 'seeded', { lat: 53.477, lon: -2.231, height: 40 }).kind) same++;
  assert.ok(same > 270, `same ${same} of 300`);
  // London to Paris over two and a half hours: no jump in the cloud from one kilometre to the next, but the weather
  // at the end isn't simply the weather at the start
  let changed = 0;
  for (let s = 1; s <= 60; s++) {
    let prev = drawWeather(s, DATE, 10 * 3600, 'seeded', { lat: 51.53, lon: -0.13 });
    const n = 450;
    for (let k = 1; k <= n; k++) {
      const f = k / n, w = drawWeather(s, DATE, 10 * 3600 + f * 9000, 'seeded', { lat: 51.53 + (48.88 - 51.53) * f, lon: -0.13 + (2.35 + 0.13) * f });
      assert.ok(Math.abs(w.cloud - prev.cloud) < 0.2, `seed ${s} at ${k}: ${prev.cloud} to ${w.cloud}`);
      assert.ok(Math.abs(w.rain - prev.rain) < 0.3, `seed ${s} at ${k}: rain ${prev.rain} to ${w.rain}`);
      if (k === n && w.kind !== drawWeather(s, DATE, 10 * 3600, 'seeded', { lat: 51.53, lon: -0.13 }).kind) changed++;
      prev = w;
    }
  }
  assert.ok(changed >= 10, `changed on ${changed} of 60`);
});

test('climate: the anchors blended smoothly, cooler higher up, the nearest far from all of them', () => {
  const a = climateAt(53.4, -2.16, 11), b = climateAt(53.41, -2.15, 11);
  assert.ok(Math.abs(a.high - b.high) < 0.2, 'smooth between places');
  for (let k = 0; k <= 50; k++) { const f = k / 50, c = climateAt(53.48 + (48.86 - 53.48) * f, -2.24 + (2.35 + 2.24) * f, 4), d = climateAt(53.48 + (48.86 - 53.48) * (f + 0.02), -2.24 + (2.35 + 2.24) * (f + 0.02), 4); assert.ok(Math.abs(c.kinds.clear - d.kinds.clear) < 0.03 && Math.abs(c.high - d.high) < 0.5, `step ${k}`); }
  const sum = Object.values(a.kinds).reduce((x, y) => x + y, 0);
  assert.ok(Math.abs(sum - 1) < 0.05, `odds add to ${sum}`);
  const low = climateAt(46.5, 9.84, 1, 500), high = climateAt(46.5, 9.84, 1, 2000);
  assert.ok(Math.abs((low.high - high.high) - 1500 * LAPSE) < 1e-6, 'the lapse rate');
  assert.ok(high.frost >= low.frost && high.snow >= low.snow, 'more frost and snow up high');
  assert.ok(climateAt(43.3, 3.2, 7).high > climateAt(53.4, -2.2, 7).high + 4, 'the south warmer');
  const far = climateAt(68, 40, 6), fsum = Object.values(far.kinds).reduce((x, y) => x + y, 0);
  assert.ok(Number.isFinite(far.high) && Math.abs(fsum - 1) < 0.05, 'far from every anchor, still a climate');
  // the seasons read between their middle months: February between January and April
  const jan = climateAt(53.48, -2.24, 1), feb = climateAt(53.48, -2.24, 2), apr = climateAt(53.48, -2.24, 4);
  assert.ok(feb.high > jan.high && feb.high < apr.high, `${jan.high} ${feb.high} ${apr.high}`);
});

test('weather: the rain comes and goes within its bounds, and none falls on a dry day', () => {
  const w = drawWeather(3, DATE, NINE, 'rain');
  let lo = 1, hi = 0;
  for (let c = NINE; c < NINE + 1800; c += 10) { const r = rainAt(w, c); lo = Math.min(lo, r); hi = Math.max(hi, r); assert.ok(r >= 0 && r <= 1); }
  assert.ok(hi - lo > 0.15, 'showers and lulls');
  assert.equal(rainAt(drawWeather(3, DATE, NINE, 'clear'), NINE), 0);
  assert.ok(drawWeather(3, DATE, NINE, 'rain').wet >= 0.9);
});

test('weather: the Storm choice is a full gale, and a seeded gale comes only on a wet, windy winter day', () => {
  const dawlish = { lat: 50.58, lon: -3.46, height: 10 };
  const s = drawWeather(7, '2026-01-15', 9 * 3600, 'storm', dawlish);
  assert.equal(s.gale, 1); assert.equal(s.kind, 'rain'); assert.ok(Math.abs(s.wind) >= 20, 'a severe gale across the line');
  assert.equal(drawWeather(7, '2026-01-15', 9 * 3600, 'storm', dawlish).wind, s.wind, 'the same seed, the same storm');
  let jan = 0, jul = 0;
  for (let k = 1; k <= 600; k++) { if (drawWeather(k, '2026-01-15', 9 * 3600, 'seeded', dawlish).gale > 0.5) jan++; if (drawWeather(k, '2026-07-15', 9 * 3600, 'seeded', dawlish).gale > 0.5) jul++; }
  assert.ok(jan > 6 && jan < 90, `Dawlish in January: ${jan} gales in 600 days`);
  assert.equal(jul, 0, 'none in a Devon July');
  for (const w of ['seeded', 'clear', 'fog'] as const) assert.equal(drawWeather(3, '2026-07-15', 9 * 3600, w, dawlish).gale, 0);
});
