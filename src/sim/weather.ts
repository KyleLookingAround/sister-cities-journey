// The day's weather, drawn from the journey's seed and the date's climate (src/data/climate.json: Manchester in late
// November is often overcast, with drizzle or rain, sometimes clear and frosty, now and then foggy), or fixed by the
// player on the start screen (Clear, Rain, Fog). A kind of day (clear, fair, overcast, drizzle, rain, fog) sets how
// much cloud, how hard it rains and how far you can see; the rain comes and goes over the journey in showers and lulls
// (a smooth seeded wave, not a random each frame), and the ground stays wet after it. Frost on a clear morning or night.
// Pure: the same seed, date and choice give the same weather. The view draws it; nothing here changes the journey.
import { rand } from './random.ts';
import climateJson from '../data/climate.json';

export type WeatherKind = 'clear' | 'fair' | 'overcast' | 'drizzle' | 'rain' | 'fog';
export type WeatherChoice = 'seeded' | 'clear' | 'rain' | 'fog';
export const WEATHER_CHOICES: [WeatherChoice, string][] = [['seeded', 'As it comes'], ['clear', 'Clear'], ['rain', 'Rain'], ['fog', 'Fog']];

interface KindLook { cloud: number; rain: number; fog: number }
interface MonthClimate { kinds: Record<WeatherKind, number>; high: number; low: number; frost: number }
interface Climate { places: Record<string, Record<string, MonthClimate>>; kinds: Record<WeatherKind, KindLook> }
const CLIMATE = climateJson as unknown as Climate;

export interface Weather {
  kind: WeatherKind;
  /** Cloud cover 0 to 1, the rain's usual strength 0 to 1, how far you can see (m), how wet the ground is 0 to 1. */
  cloud: number; rain: number; fog: number; wet: number;
  frost: boolean;
  /** The air temperature (°C) round the middle of the day, and the wind across the line (m/s, + from the left). */
  temp: number; wind: number;
  /** The showers' wave: phases and periods (s), seeded. */
  wave: [number, number, number, number];
}

/** The month's climate for a place (the nearest month the file has). */
function climateFor(place: string, month: number): MonthClimate {
  const p = CLIMATE.places[place] ?? Object.values(CLIMATE.places)[0]!;
  return p[String(month)] ?? Object.values(p)[0]!;
}

/** The day's weather from the seed, the ISO date and the clock the journey starts (s after midnight). */
export function drawWeather(seed: number, date: string, clock: number, choice: WeatherChoice = 'seeded', place = 'manchester'): Weather {
  const g = { rngState: ((seed >>> 0) ^ 0x2545f491) || 1 };
  const month = Number(date.slice(5, 7)) || 11, c = climateFor(place, month);
  const r = rand(g), rFrost = rand(g), rWind = rand(g), w: number[] = [rand(g), rand(g), rand(g), rand(g)], rWet = rand(g);
  let kind: WeatherKind;
  if (choice === 'clear') kind = 'clear';
  else if (choice === 'rain') kind = 'rain';
  else if (choice === 'fog') kind = 'fog';
  else {
    const entries = Object.entries(c.kinds) as [WeatherKind, number][], total = entries.reduce((a, [, p]) => a + p, 0);
    let x = r * total; kind = entries[entries.length - 1]![0];
    for (const [k, p] of entries) { x -= p; if (x <= 0) { kind = k; break; } }
  }
  const look = CLIMATE.kinds[kind];
  const h = clock / 3600, nightish = h < 9 || h > 17;
  // a clear sky lets the night's cold in: frost on a clear morning or evening
  const frost = (kind === 'clear' || kind === 'fog') && nightish && rFrost < c.frost * 2;
  const temp = frost ? c.low - 2 + rWind * 2 : c.low + (c.high - c.low) * (nightish ? 0.25 : 0.85);
  // the ground: wet in the rain, damp after a showery night, dry only on a dry clear day
  const wet = look.rain > 0 ? 1 : kind === 'overcast' ? 0.35 + rWet * 0.4 : kind === 'fog' ? 0.5 : kind === 'fair' ? rWet * 0.4 : frost ? 0 : 0.1;
  return { kind, cloud: look.cloud, rain: look.rain, fog: look.fog, wet, frost, temp: Math.round(temp * 10) / 10,
    wind: (rWind - 0.35) * 9, wave: [w[0]! * 6.283, 300 + w[1]! * 400, w[2]! * 6.283, 70 + w[3]! * 90] };
}

/** How hard it's raining at a clock time (0 to 1): the day's rain in showers and lulls. */
export function rainAt(w: Weather, clock: number): number {
  if (w.rain <= 0) return 0;
  const [p1, t1, p2, t2] = w.wave;
  const s = 0.62 + 0.28 * Math.sin(p1 + (clock / t1) * 6.283) + 0.12 * Math.sin(p2 + (clock / t2) * 6.283);
  return Math.max(0.12, Math.min(1, w.rain * s));
}

/** A few words for the start screen and the ticket. */
export function weatherWords(w: Weather): string {
  const k = w.kind === 'fair' ? 'Bright spells' : w.kind === 'clear' ? (w.frost ? 'Clear and frosty' : 'Clear') : w.kind === 'overcast' ? 'Overcast' : w.kind === 'drizzle' ? 'Drizzle' : w.kind === 'rain' ? 'Rain' : 'Fog';
  return `${k}, ${Math.round(w.temp)}°C`;
}
