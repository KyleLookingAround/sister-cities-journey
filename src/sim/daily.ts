// The Daily journey and its streak (docs/DESIGN.md, The Daily journey). Pure: dates in, plain data out, the same on
// every device.
//   dailyPick(list, date)   one journey a day for everyone: the list's entry at a hash of the UTC date
//   dayOf(ms, offset)       the local date (YYYY-MM-DD) at a moment, for a time zone offset (minutes, as
//                           Date.getTimezoneOffset gives: UTC minus local)
//   streakOf(days, today)   the days in a row the Daily journey's been ridden (by local date), now and at its longest,
//                           a single missed day forgiven at most once a week
//   riddenEnough(...)       whether a ride counts: three quarters of the way from sitting down to arriving

/** FNV-1a: a stable 32-bit hash of a string. */
const hash = (s: string): number => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return h >>> 0; };

/** The Daily journey for a UTC date (YYYY-MM-DD): the list's entry at the date's hash, or null for an empty list. The
 *  list is the iconic journeys the network can plan, in their data's order, so every device with the same network
 *  agrees; a new line built changes the pick only from the next deploy on. */
export function dailyPick<T>(list: readonly T[], date: string): T | null {
  return list.length ? list[hash(`daily:${date}`) % list.length]! : null;
}

/** The local date at a moment (ms since 1970), for a time zone offset in minutes (UTC minus local, as
 *  Date.getTimezoneOffset gives: 60 for UTC-1, -60 for UTC+1). */
export function dayOf(ms: number, offsetMin: number): string {
  return new Date(ms - offsetMin * 60000).toISOString().slice(0, 10);
}

const dayNo = (d: string): number => Math.round(Date.parse(`${d}T00:00:00Z`) / 86400000);
export const FREEZE_EVERY = 7;   // days: a single missed day is forgiven at most once in this many

/** A streak: the days in a row now (0 when broken), the longest ever, whether it was ridden today, and the days a
 *  missed day was forgiven. */
export interface Streak { current: number; longest: number; today: boolean; forgiven: string[] }

/** The streak from the local dates ridden (any order, repeats ignored) as of a local date: consecutive days, where a
 *  single missed day between two ridden ones is forgiven (it keeps the run going but doesn't add to it) if none was
 *  forgiven in the FREEZE_EVERY days before it. The current run is alive while its last day is today or yesterday
 *  (or the day before, when yesterday could be forgiven): it resets quietly, with nothing said. */
export function streakOf(days: readonly string[], today: string): Streak {
  const ns = [...new Set(days.filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).map(dayNo))].filter(n => Number.isFinite(n)).sort((a, b) => a - b);
  const t = dayNo(today), forgiven: number[] = [];
  let longest = 0, run = 0, last = -Infinity, lastFreeze = -Infinity;
  for (const n of ns) {
    if (n > t) break;
    const gap = n - last;
    if (gap === 1) run++;
    else if (gap === 2 && n - 1 - lastFreeze >= FREEZE_EVERY) { run++; lastFreeze = n - 1; forgiven.push(n - 1); }
    else { run = 1; lastFreeze = -Infinity; }
    last = n; longest = Math.max(longest, run);
  }
  const since = t - last, alive = since <= 1 || (since === 2 && t - 1 - lastFreeze >= FREEZE_EVERY);
  const iso = (n: number) => new Date(n * 86400000).toISOString().slice(0, 10);
  return { current: alive ? run : 0, longest, today: since === 0, forgiven: forgiven.map(iso) };
}

/** Whether a ride on the Daily journey counts: on its last train, three quarters of the way from sitting down to
 *  arriving (the journey's times, s), or arrived. */
export function riddenEnough(t: number, tSeated: number, tArrived: number): boolean {
  return t >= tSeated + 0.75 * Math.max(0, tArrived - tSeated);
}
