// What's new: the entries of src/data/whats-new.json (combined from src/data/whats-new/ at build time by tools/whats-new.mjs, newest first) and which one this device last saw, kept on the
// device (localStorage 'window-seat-whatsnew-v1', guarded: nothing kept when storage is blocked). A device with no
// saved prefs yet is on its very first visit: it has seen nothing older, so it is just marked up to date.
import entries from '../data/whats-new.json';
import { load, save } from './storage.ts';
import { PREFS_KEY } from './prefs.ts';

export interface Entry { date: string; id: string; items: string[] }
export const ENTRIES: Entry[] = entries;
const KEY = 'window-seat-whatsnew-v1';

/** Whether to show the newest entry now: this device has seen an older one. Marks the newest seen on a first visit. Call before prefs are first saved. */
export function whatsNewDue(): boolean {
  const newest = ENTRIES[0]; if (!newest) return false;
  const seen = load<string>(KEY);
  if (seen === newest.id) return false;
  const prefs = load<Record<string, unknown>>(PREFS_KEY);   // the checks write only shadows and sharp: still a first visit
  if (seen === null && (prefs === null || !('sound' in prefs))) { markSeen(); return false; }
  return true;
}
export function markSeen(): void { const n = ENTRIES[0]; if (n) save(KEY, n.id); }
