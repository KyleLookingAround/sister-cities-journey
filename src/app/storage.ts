// The device's storage, wrapped: localStorage can be missing, full or blocked (a private window, a preview), and the
// page must work without it, so every read and write is guarded and a failure just means nothing is kept.

export function load<T>(key: string): T | null {
  try { const s = localStorage.getItem(key); return s ? (JSON.parse(s) as T) : null; } catch { return null; }
}
export function save(key: string, value: unknown): void {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* nothing kept */ }
}
export function drop(key: string): void {
  try { localStorage.removeItem(key); } catch { /* nothing kept */ }
}

/** The journey in progress, so a reload carries on where it was. */
export const SAVE_KEY = 'twin-towns-save-v1';
