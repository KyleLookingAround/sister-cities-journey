// "Report a problem": what a report may hold and when one is let in. Pure (no network, no database), so the function,
// the tests and the check's stand-in all run the same rules (docs/decisions/ADR-2026-12-07-reports.md).

export const KINDS = ['looks', 'sounds', 'stuck', 'fact', 'idea'] as const;
export type Kind = (typeof KINDS)[number];

export const CAPS = {
  /** The whole request, in characters (a picture is two thirds of it). */
  body: 72000,
  /** The note, in characters. */
  note: 500,
  /** The moment, as JSON, in characters; and how deep and how long its parts may be. */
  ctx: 6000, depth: 5, text: 900, keys: 40, list: 12,
  /** The note and the moment together as stored, in bytes. */
  stored: 8000,
  /** A picture, in bytes. */
  picture: 40000,
  /** Sends from one device in a day, and from everyone. */
  perDevice: 10, perDay: 200,
  /** Rows kept in all, the bytes of their notes and moments, and the bytes of their pictures. */
  rows: 2000, bytes: 8_000_000, pictureBytes: 10_000_000,
} as const;

export interface Clean { kind: Kind; note: string; ctx: Record<string, unknown>; bytes: number; picture: Uint8Array | null }

/** A string without control characters or the marks that reorder text (a new line and a tab are kept in a note), cut to length. */
export function tidy(s: string, max: number, lines = false): string {
  let out = '';
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    const control = c < 0x20 || (c >= 0x7f && c <= 0x9f) || c === 0x2028 || c === 0x2029 || (c >= 0x202a && c <= 0x202e) || (c >= 0x2066 && c <= 0x2069);
    if (control && !(lines && (c === 0x0a || c === 0x09))) continue;
    if (out.length + ch.length > max) break;
    out += ch;
  }
  return out;
}

/** The moment, copied part by part: plain values only, nothing deeper, longer or wider than the caps. */
function plain(x: unknown, depth: number): unknown {
  if (x === null || typeof x === 'boolean') return x;
  if (typeof x === 'number') return Number.isFinite(x) ? x : null;
  if (typeof x === 'string') return tidy(x, CAPS.text);
  if (depth >= CAPS.depth || typeof x !== 'object') return null;
  if (Array.isArray(x)) return x.slice(0, CAPS.list).map(v => plain(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(x as Record<string, unknown>).slice(0, CAPS.keys)) if (/^[A-Za-z][A-Za-z0-9_]{0,23}$/.test(k)) out[k] = plain(v, depth + 1);
  return out;
}

function fromBase64(s: string): Uint8Array | null {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(s) || s.length % 4) return null;
  try { const bin = atob(s), out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; } catch { return null; }
}

/** A request's text made into a report, or the reason it isn't one. Nothing in it is trusted. */
export function clean(text: string): Clean | { error: string } {
  if (text.length > CAPS.body) return { error: 'too big' };
  let body: unknown;
  try { body = JSON.parse(text); } catch { return { error: 'not a report' }; }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'not a report' };
  const b = body as Record<string, unknown>;
  if (typeof b.kind !== 'string' || !(KINDS as readonly string[]).includes(b.kind)) return { error: 'not a report' };
  if (b.note !== undefined && typeof b.note !== 'string') return { error: 'not a report' };
  if (typeof b.note === 'string' && b.note.length > CAPS.note * 2) return { error: 'too big' };
  const note = tidy((b.note as string | undefined) ?? '', CAPS.note, true).trim();
  if (!b.ctx || typeof b.ctx !== 'object' || Array.isArray(b.ctx)) return { error: 'not a report' };
  const ctx = plain(b.ctx, 0) as Record<string, unknown>, json = JSON.stringify(ctx);
  if (json.length > CAPS.ctx) return { error: 'too big' };
  let picture: Uint8Array | null = null;
  if (b.picture !== undefined && b.picture !== null) {
    if (typeof b.picture !== 'string') return { error: 'not a report' };
    picture = fromBase64(b.picture);
    // a JPEG and nothing else: it starts FF D8 FF and ends FF D9
    if (!picture || picture.length < 4 || picture[0] !== 0xff || picture[1] !== 0xd8 || picture[2] !== 0xff || picture[picture.length - 2] !== 0xff || picture[picture.length - 1] !== 0xd9) return { error: 'not a picture' };
    if (picture.length > CAPS.picture) return { error: 'too big' };
  }
  const bytes = new TextEncoder().encode(json).length + new TextEncoder().encode(note).length;
  if (bytes > CAPS.stored) return { error: 'too big' };
  return { kind: b.kind as Kind, note, ctx, bytes, picture };
}

/** What's kept so far. */
export interface Totals { on: boolean; mine: number; today: number; rows: number; bytes: number; pictureBytes: number }

/** Whether a report is let in now, and with its picture: closed (the switch), slow (this device's day, or everyone's),
 *  full (the rows or bytes kept). A picture that would pass its own cap is left out and the report still kept. */
export function admit(t: Totals, r: { bytes: number; picture: number }): { ok: true; picture: boolean } | { ok: false; why: 'closed' | 'slow' | 'full' } {
  if (!t.on) return { ok: false, why: 'closed' };
  if (t.mine >= CAPS.perDevice || t.today >= CAPS.perDay) return { ok: false, why: 'slow' };
  if (t.rows >= CAPS.rows || t.bytes + r.bytes > CAPS.bytes) return { ok: false, why: 'full' };
  return { ok: true, picture: r.picture > 0 && t.pictureBytes + r.picture <= CAPS.pictureBytes };
}

/** What the page is told: never anything about anyone else's reports. */
export const ANSWER = {
  closed: { status: 503, error: 'Reports are closed just now.' },
  slow: { status: 429, error: 'That\'s plenty for today, thank you. Please try again tomorrow.' },
  full: { status: 507, error: 'We have all the reports we can hold just now.' },
  'too big': { status: 413, error: 'That report is too big to send.' },
  'not a report': { status: 400, error: 'Something went wrong. Please try again.' },
  'not a picture': { status: 400, error: 'Something went wrong. Please try again.' },
} as const;
