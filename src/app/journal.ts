// The travel journal: one page per journey (the date, the train, the ticket and whether it was checked, the secrets
// found and where), kept on the device in localStorage across journeys ('twin-towns-journal-v1'); the photographs
// themselves are in the album (src/app/album.ts). No score: it records what happened. Every read and write is guarded
// (src/app/storage.ts), so without storage the journal lasts the visit.
import { load, save } from './storage.ts';

export const JOURNAL_KEY = 'twin-towns-journal-v1';
const VERSION = 1, MAX_PAGES = 60;

export interface Found { id: string; name: string; text: string; s: number; clock: number }
export interface JournalPage {
  /** The journey: route, run (train), seed, and its date. */
  id: string; route: string; run: string; seed: number; date: string;
  /** "09:12 Northern to Manchester Piccadilly", from and to. */
  train: string; from: string; to: string;
  /** The ticket: checked by whom at what clock, or not. */
  ticket: { checked: boolean; by: string; clock: number };
  /** The secrets first found on this journey, where (chainage) and when. */
  found: Found[];
  /** The journey's clock at arrival, once arrived. */
  arrived: number | null;
  /** Real time it was started (ms since 1970). */
  started: number;
  /** Ridden as the Daily journey: the day of the streak it made (1 on its own). */
  daily?: number;
}
interface Book { v: number; pages: JournalPage[] }

let book: Book = read();
function read(): Book {
  const b = load<Book>(JOURNAL_KEY);
  return b && b.v === VERSION && Array.isArray(b.pages) ? b : { v: VERSION, pages: [] };
}
function write(): void { save(JOURNAL_KEY, book); }

/** The page for a journey, made if it's new. */
export function pageFor(p: Omit<JournalPage, 'ticket' | 'found' | 'arrived' | 'started'>): JournalPage {
  let page = book.pages.find(x => x.id === p.id);
  if (!page) {
    page = { ...p, ticket: { checked: false, by: '', clock: 0 }, found: [], arrived: null, started: Date.now() };
    book.pages.push(page);
    if (book.pages.length > MAX_PAGES) book.pages.splice(0, book.pages.length - MAX_PAGES);
    write();
  }
  return page;
}

/** The page for a journey if there is one already. */
export function findPage(id: string): JournalPage | null { return book.pages.find(x => x.id === id) ?? null; }

/** Every secret found on any journey so far (so one is found only once). */
export function everFound(): Set<string> { return new Set(book.pages.flatMap(p => p.found.map(f => f.id))); }

export function noteFound(page: JournalPage, f: Found): void { if (!page.found.some(x => x.id === f.id)) { page.found.push(f); write(); } }
export function noteTicket(page: JournalPage, by: string, clock: number): void { page.ticket = { checked: true, by, clock }; write(); }
export function noteDaily(page: JournalPage, day: number): void { if (!page.daily) { page.daily = day; write(); } }
export function noteArrived(page: JournalPage, clock: number): void { if (page.arrived === null) { page.arrived = clock; write(); } }

/** The pages, newest first. */
export function pages(): JournalPage[] { return book.pages.slice().reverse(); }
/** Whether a page has anything on it besides the train (photos are the album's to say). */
export const hasNews = (p: JournalPage): boolean => p.arrived !== null || p.found.length > 0 || p.ticket.checked || !!p.daily;

/** Forget the journal (from the settings, or a check). */
export function clearJournal(): void { book = { v: VERSION, pages: [] }; write(); }
