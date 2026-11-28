// The album: photographs taken from your seat, kept on the device in IndexedDB (a JPEG each, with its caption), never
// sent anywhere. IndexedDB can be missing or blocked (a private window, a preview), so every call is guarded; when it
// fails the photos are kept in memory for this visit only, and the page carries on.

export interface Photo {
  id: string;
  /** The journey it was taken on (src/app/journal.ts), and when: the journey's clock (s after midnight) and date. */
  journey: string; clock: number; date: string;
  /** Where along the run (chainage, m), for placing it on the journal's map. */
  s: number;
  /** The caption: where, which way, and what's in the frame; the weather. */
  where: string; facing: string; inFrame: string[]; weather: string;
  /** The secrets it found. */
  secrets: string[];
  w: number; h: number;
  jpeg: Blob;
  /** Real time it was taken (ms since 1970), for ordering. */
  taken: number;
}

const DB = 'twin-towns', STORE = 'photos', VERSION = 1;
const memory: Photo[] = [];
let dbp: Promise<IDBDatabase | null> | null = null;

function open(): Promise<IDBDatabase | null> {
  if (dbp) return dbp;
  dbp = new Promise(resolve => {
    try {
      if (typeof indexedDB === 'undefined') { resolve(null); return; }
      const req = indexedDB.open(DB, VERSION);
      req.onupgradeneeded = () => { const db = req.result; if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' }).createIndex('journey', 'journey'); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch { resolve(null); }
  });
  return dbp;
}

function run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  return open().then(db => new Promise<T | null>(resolve => {
    if (!db) { resolve(null); return; }
    try {
      const req = f(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result); req.onerror = () => resolve(null);
    } catch { resolve(null); }
  }));
}

/** Keep a photograph. Resolves true if it's on the device, false if only in memory for this visit. */
export async function addPhoto(p: Photo): Promise<boolean> {
  memory.push(p);
  return (await run('readwrite', s => s.put(p))) !== null;
}

/** The photographs of one journey, or all of them, oldest first. */
export async function listPhotos(journey?: string): Promise<Photo[]> {
  const kept = (await run<Photo[]>('readonly', s => (journey ? s.index('journey').getAll(journey) : s.getAll()))) ?? [];
  const ids = new Set(kept.map(p => p.id));
  const all = [...kept, ...memory.filter(p => !ids.has(p.id) && (!journey || p.journey === journey))];
  return all.sort((a, b) => a.taken - b.taken);
}

/** Throw one away. */
export async function dropPhoto(id: string): Promise<void> {
  const i = memory.findIndex(p => p.id === id); if (i >= 0) memory.splice(i, 1);
  await run('readwrite', s => s.delete(id));
}

/** A file name for saving a photograph: twin-towns-2026-11-28-0916-stockport-viaduct.jpg */
export function fileName(p: Photo): string {
  const hm = `${String(Math.floor(p.clock / 3600) % 24).padStart(2, '0')}${String(Math.floor(p.clock / 60) % 60).padStart(2, '0')}`;
  const slug = p.where.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
  return `twin-towns-${p.date}-${hm}${slug ? '-' + slug : ''}.jpg`;
}
