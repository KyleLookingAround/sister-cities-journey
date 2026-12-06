// The clocks, by rule for every country (src/data/countries/zones.json: each country's offset from UTC and its summer
// time rule). A journey keeps one clock, its base: the time where it starts (the start's country, on the journey's
// date), so every time in the sim, the timetable and the save is in that one base. What's shown is local: the base
// moved by the difference between the base's country and the country the passenger is in (the HUD, the boards, the
// arrival). A train crossing into a country on other clocks says so once (timeChangeWords). Pure.
import ZONES from '../data/countries/zones.json';

interface Zone { utc: number; dst?: string; name?: string }
const Z = ZONES as unknown as { default: Zone; countries: Record<string, Zone>; said: Record<string, string> };

const zoneOf = (code: string): Zone => Z.countries[code.toUpperCase()] ?? Z.default;

/** The last Sunday of a month (0-based) in a year, as a day of the month. */
const lastSunday = (y: number, month: number): number => { const last = new Date(Date.UTC(y, month + 1, 0)); return last.getUTCDate() - last.getUTCDay(); };

/** Whether the EU's summer time is on for an ISO date (and, on the day of a change, a UTC hour: it changes at 01:00
 *  UTC on the last Sunday of March and of October). */
export function summerTime(date: string, utcHour = 12): boolean {
  const [y = 2026, m = 1, d = 1] = date.split('-').map(Number);
  const start = lastSunday(y, 2), end = lastSunday(y, 9), md = m * 100 + d;
  if (md === 300 + start) return utcHour >= 1;
  if (md === 1000 + end) return utcHour < 1;
  return md > 300 + start && md < 1000 + end;
}

/** A country's offset from UTC on a date, in seconds (east positive). */
export function utcOffset(country: string, date: string, utcHour = 12): number {
  const z = zoneOf(country);
  return (z.utc + (z.dst === 'eu' && summerTime(date, utcHour) ? 1 : 0)) * 3600;
}

/** What to add to a base clock (the base country's) to show it in another country's local time, in seconds. */
export function shiftTo(base: string, country: string, date: string): number {
  return utcOffset(country, date) - utcOffset(base, date);
}

/** Seconds after midnight to "HH:MM", wrapping through midnight. */
export function hm(sec: number): string {
  const m = Math.floor(sec / 60), h = ((Math.floor(m / 60) % 24) + 24) % 24;
  return String(h).padStart(2, '0') + ':' + String(((m % 60) + 60) % 60).padStart(2, '0');
}

/** A base "HH:MM" (or "HH:MM:SS") shown in local time by a shift in seconds: "HH:MM". */
export function shiftHm(base: string, shift: number): string {
  // (always on the 24-hour clock: a timetable's times run past 24:00 on a journey into the next day, 31:09 is 07:09)
  const [h = 0, m = 0] = base.split(':').map(Number);
  return hm(h * 3600 + m * 60 + shift);
}

/** The country's name as the clocks file has it ("the United Kingdom"), else its code. */
export const countryName = (code: string): string => zoneOf(code).name ?? code;

const NUM = ['no', 'one', 'two', 'three', 'four'];

/** What a train says crossing into a country on other clocks: the local time now, in the train's language (and the
 *  English says how far and which way), from the clocks file; none if the clocks are the same, or the language has
 *  no words. `clock` is the base clock at the moment. */
export function timeChangeWords(from: string, to: string, date: string, clock: number, base: string, lang: string): { lang: string; text: string } | null {
  const dh = (utcOffset(to, date) - utcOffset(from, date)) / 3600;
  if (!dh) return null;
  const tmpl = Z.said[lang.split('-')[0]!] ?? null; if (!tmpl) return null;
  const n = Math.abs(dh), time = hm(clock + shiftTo(base, to, date));
  const text = tmpl.replace('{time}', time).replace('{n}', NUM[n] ?? String(n)).replace('{hours}', n === 1 ? 'hour' : 'hours')
    .replace('{way}', dh > 0 ? 'ahead of' : 'behind').replace('{country}', countryName(from));
  return { lang, text };
}
