#!/usr/bin/env node
// Which seeds give a kind of weather at a place and a moment: for pinning a golden view (tools/golden.json `seed`) to
// the sky it needs, such as broken cloud under a low sun for the sunbeams, without a weather setting made only for it.
// Walks seeds 1 up, draws the weather as the page does (src/sim/weather.ts drawWeather, 'As it comes'), and prints those
// of the kind asked.
//   node tools/weather-seeds.mjs --date 2026-11-28 --clock 118200 --at 56.8,-4.7 [--kind fair] [--base GB] [--count 10]
// --clock is the journey's base clock (s after the date's midnight in the base country's time; a sleeper's morning runs
// past 86400), as golden.json's `depart` plus the moment's t.
import { register } from 'tsx/esm/api';

register();
const { drawWeather } = await import('../src/sim/weather.ts');

const args = process.argv.slice(2);
const valueOf = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : d; };
const date = valueOf('date', '2026-11-28'), clock = +valueOf('clock', 12 * 3600), kind = valueOf('kind', 'fair');
const [lat, lon] = valueOf('at', '53.48,-2.24').split(',').map(Number), base = valueOf('base', 'GB'), count = +valueOf('count', 10);

let found = 0;
for (let seed = 1; seed <= 20000 && found < count; seed++) {
  const w = drawWeather(seed, date, clock, 'seeded', { lat, lon }, base);
  if (w.kind !== kind) continue;
  found++;
  console.log(`seed ${seed}: ${w.kind}, cloud ${w.cloud.toFixed(2)}, rain ${w.rain.toFixed(2)}, fog ${Math.round(w.fog)} m, snow ${w.snow.toFixed(2)}, ${w.temp} °C`);
}
if (!found) console.log(`no seed up to 20000 gives ${kind} there and then`);
