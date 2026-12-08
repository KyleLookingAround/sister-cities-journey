// The clocks, by rule for every country (src/data/countries/zones.json: each country's offset from UTC and its summer
// time rule, and for a country on several, its regions' zones: the USA's, Canada's, Australia's). A journey keeps one
// clock, its base: the time where it starts (the start's clock, clockKey, on the journey's date), so every time in the
// sim, the timetable and the save is in that one base. What's shown is local: the base moved by the difference between
// the base's clock and the one the passenger is on (the HUD, the boards, the arrival). A train crossing onto other
// clocks, at a border or inside a country (Chicago to Denver), says so once (timeChangeWords). Pure: the rules are
// worked out here, never the browser's time zones.
import ZONES from '../data/countries/zones.json';

interface Zone { utc: number; dst?: string; name?: string; regions?: Record<string, string> }
/** A summer time rule's change: [month (1 to 12), the nth Sunday (or -1, the last), hour, in UTC or local standard
 *  ('std') or summer ('dst') time]. */
type Change = [number, number, number, 'utc' | 'std' | 'dst'];
interface Rule { start?: Change; end?: Change }
const Z = ZONES as unknown as { default: Zone; countries: Record<string, Zone>; iana: Record<string, Zone>; rules: Record<string, Rule>; said: Record<string, string> };

/** A clock's zone: an IANA zone's ("America/Chicago") or a country's ("GB"), else Central European Time. */
const zoneOf = (key: string): Zone => (key.includes('/') ? Z.iana[key] : Z.countries[key.toUpperCase()]) ?? Z.default;

/** The clock a place keeps, by its country and region: its region's zone where the country is on several clocks
 *  (Illinois's America/Chicago), else its country's code. What every shift and offset below takes. */
export function clockKey(country: string, region?: string): string {
  const cc = country.toUpperCase();
  return (region && Z.countries[cc]?.regions?.[region]) || cc;
}

/** The nth Sunday (or the last, -1) of a month (1 to 12) in a year, as a day of the month. */
const sunday = (y: number, month: number, n: number): number => {
  if (n < 0) { const last = new Date(Date.UTC(y, month, 0)); return last.getUTCDate() - last.getUTCDay(); }
  const first = new Date(Date.UTC(y, month - 1, 1)).getUTCDay(); return 1 + ((7 - first) % 7) + (n - 1) * 7;
};
/** A change's moment in a year, ms UTC, for a zone `utc` hours ahead. */
const changeAt = (y: number, [m, n, h, as]: Change, utc: number): number => Date.UTC(y, m - 1, sunday(y, m, n)) + (h - (as === 'utc' ? 0 : as === 'std' ? utc : utc + 1)) * 3600e3;

/** Whether a summer time rule is on for an ISO date at a UTC hour (by default the EU's, for a zone `utc` hours
 *  ahead): a northern rule between its start and end, a southern one (Australia's, New Zealand's) outside them. */
export function summerTime(date: string, utcHour = 12, rule = 'eu', utc = 0): boolean {
  const r = Z.rules[rule]; if (!r?.start || !r.end) return false;
  const [y = 2026, m = 1, d = 1] = date.split('-').map(Number);
  const t = Date.UTC(y, m - 1, d) + utcHour * 3600e3, a = changeAt(y, r.start, utc), b = changeAt(y, r.end, utc);
  return a < b ? t >= a && t < b : t >= a || t < b;
}

/** A clock's offset from UTC on a date, in seconds (east positive): a country's code or a place's clockKey. */
export function utcOffset(key: string, date: string, utcHour = 12): number {
  const z = zoneOf(key);
  return Math.round((z.utc + (z.dst && summerTime(date, utcHour, z.dst, z.utc) ? 1 : 0)) * 3600);
}

/** What to add to a base clock to show it on another clock, in seconds. */
export function shiftTo(base: string, key: string, date: string): number {
  return utcOffset(key, date) - utcOffset(base, date);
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

/** A clock's name as the clocks file has it: a country's ("the United Kingdom") or a zone's ("Central time"), else
 *  the key. */
export const countryName = (code: string): string => zoneOf(code).name ?? code;

const NUM = ['no', 'one', 'two', 'three', 'four', 'five', 'six'];
/** A difference in hours in words: "one hour", "half an hour", "two and a half hours" (India's and Newfoundland's
 *  half hours). */
export function hoursWords(h: number): string {
  const n = Math.abs(h), whole = Math.floor(n), half = n - whole >= 0.25;
  if (!whole) return half ? 'half an hour' : 'no time';
  return `${NUM[whole] ?? String(whole)}${half ? ' and a half' : ''} ${whole === 1 && !half ? 'hour' : 'hours'}`;
}

/** What a train says crossing into a country on other clocks: the local time now, in the train's language (and the
 *  English says how far and which way), from the clocks file; none if the clocks are the same, or the language has
 *  no words. `clock` is the base clock at the moment. */
export function timeChangeWords(from: string, to: string, date: string, clock: number, base: string, lang: string): { lang: string; text: string } | null {
  const dh = (utcOffset(to, date) - utcOffset(from, date)) / 3600;
  if (!dh) return null;
  const tmpl = Z.said[lang.split('-')[0]!] ?? null; if (!tmpl) return null;
  // (the time as the language says it: French "15 h", "15 h 05")
  const t24 = hm(clock + shiftTo(base, to, date)), [th = '0', tm = '00'] = t24.split(':');
  const time = lang.startsWith('fr') ? `${Number(th)} h${tm === '00' ? '' : ` ${tm}`}` : t24;
  const text = tmpl.replace('{time}', time).replace('{n} {hours}', hoursWords(dh))
    .replace('{way}', dh > 0 ? 'ahead of' : 'behind').replace('{country}', countryName(from));
  return { lang, text };
}
