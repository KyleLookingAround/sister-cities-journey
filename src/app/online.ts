// Riding with others, the network side: the Solo / With others choice (kept on the device, Solo unless the player
// picks otherwise), the game account (a username and a password; sign up through the game's own function, sign in
// with supabase-js, the session kept on the device by supabase-js), and the live channel of a shared departure
// (src/sim/shared.ts), a car's and a party's, where each player's presence goes (at most a few times a second) and the
// others' come back.
// Nothing here touches the network until the player chooses With others: supabase-js is imported lazily, so a solo
// player never downloads it, no client is made and no socket opened. The game works fully signed out and offline;
// a failure here just means riding alone. Only the account and live presence leave the device; saves never do.
// The backend: docs/decisions/ADR-2026-11-28-shared-world-on-supabase.md.
import type { SupabaseClient, RealtimeChannel } from '@supabase/supabase-js';
import { load, save } from './storage.ts';
import { NAME, decodePresence, encodePresence, type Presence } from '../sim/shared.ts';

export const SUPABASE_URL = 'https://akxxnonhxipldvwsadna.supabase.co';
/** The project's publishable key: public by design (what it may do is set by the database's policies). */
export const SUPABASE_KEY = 'sb_publishable_E0xA6gHtdzBXfFSMFSpA9g_Qra8VBNu';
const SIGNUP = `${SUPABASE_URL}/functions/v1/twin-towns-signup`;
const DOMAIN = 'players.twin-towns.invalid';
/** Where supabase-js keeps the session on the device. */
const AUTH_KEY = 'twin-towns-auth';

const WHERE = `${SUPABASE_URL}/functions/v1/twin-towns-where`;

export type Mode = 'solo' | 'shared';
export const MODE_KEY = 'twin-towns-mode-v1';
/** Riding with others is switched off for players for now (the owner, 7 December 2026: "turn multiplayer off for now
 *  till we're happy with it"). This is the one setting: false hides it everywhere (the switch on the start screen and
 *  in the settings, the account, the Daily journey's count, joining by name) and every device rides Solo, whatever it
 *  chose before, making no request to the backend. For a look: add ?others=1 to the address (it stays through the
 *  page's own reloads); the checks set window.__others. */
export const OTHERS_OFFERED = false;
declare global { interface Window { __others?: boolean } }
export function othersOffered(): boolean {
  if (typeof window === 'undefined') return OTHERS_OFFERED;
  if (typeof window.__others === 'boolean') return window.__others;
  const q = new URLSearchParams(location.search).get('others');
  return q === null ? OTHERS_OFFERED : q !== '0';
}
export const loadMode = (): Mode => (othersOffered() && load<string>(MODE_KEY) === 'shared' ? 'shared' : 'solo');
export const saveMode = (m: Mode): void => save(MODE_KEY, m);

/** "Others can join me": Anyone (the default) or No one. Kept on the device, sent with where this player rides. */
export const OPEN_KEY = 'twin-towns-joinable-v1';
export const loadOpen = (): boolean => load<boolean>(OPEN_KEY) !== false;
export const saveOpen = (v: boolean): void => save(OPEN_KEY, v);

/** Where a player rides, as the where function keeps it: route, departure (slot index), train, seat, the copy of the
 *  departure's train, and their party's own-clock token (or null). */
export interface Whereabouts { route: string; slot: number; run: string; seat: number; copy: number; party: string | null }

/** The made-up address an account signs in with: never shown, never mailed. */
export const emailFor = (name: string): string => `${name.toLowerCase()}@${DOMAIN}`;

/** The username of the account kept on this device, read without the network (or null). */
export function storedName(): string | null {
  const s = load<{ user?: { user_metadata?: { username?: unknown } } }>(AUTH_KEY);
  const n = s?.user?.user_metadata?.username;
  return typeof n === 'string' && NAME.test(n) ? n : null;
}

/** Someone else on the departure, as last heard: two presences and when each came, to ease between. */
export interface Other { key: string; prev: Presence; next: Presence; prevAt: number; nextAt: number }

export class Online {
  name: string | null = storedName();
  /** 'off' (no channel), 'joining', 'live', or 'error'. */
  status: 'off' | 'joining' | 'live' | 'error' = 'off';
  readonly others = new Map<string, Other>();
  private client: SupabaseClient | null = null;
  private channels = new Map<string, RealtimeChannel>();
  private loading: Promise<SupabaseClient> | null = null;

  /** The client, made on first use (supabase-js loaded then, not before). */
  private sb(): Promise<SupabaseClient> {
    if (this.client) return Promise.resolve(this.client);
    return (this.loading ??= import('@supabase/supabase-js').then(({ createClient }) => {
      this.client = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { storageKey: AUTH_KEY, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } });
      return this.client;
    }));
  }

  /** Check the session kept on the device is still good (refreshing it if need be); null when signed out. */
  async restore(): Promise<string | null> {
    if (!storedName()) { this.name = null; return null; }
    try {
      const sb = await this.sb(), { data } = await sb.auth.getSession();
      const n = data.session?.user.user_metadata?.username;
      this.name = typeof n === 'string' ? n : null;
    } catch { /* offline: keep the name, the channel will say if it fails */ }
    return this.name;
  }

  async signUp(name: string, password: string): Promise<string | null> {
    if (!NAME.test(name)) return 'Names are 3 to 20 letters, digits, _ or -.';
    if (password.length < 8) return 'Passwords are at least 8 characters.';
    try {
      const r = await fetch(SIGNUP, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY }, body: JSON.stringify({ username: name, password }) });
      const body = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) return body.error ?? 'Something went wrong. Please try again.';
    } catch { return "Couldn't reach the server. Check your connection."; }
    return this.signIn(name, password);
  }

  async signIn(name: string, password: string): Promise<string | null> {
    if (!NAME.test(name) || !password) return 'That name and password don\'t match.';
    try {
      const sb = await this.sb(), { data, error } = await sb.auth.signInWithPassword({ email: emailFor(name), password });
      if (error || !data.user) return error?.status === 429 ? 'Too many tries. Please wait a minute.' : 'That name and password don\'t match.';
      const n = data.user.user_metadata?.username;
      this.name = typeof n === 'string' ? n : name;
      return null;
    } catch { return "Couldn't reach the server. Check your connection."; }
  }

  async signOut(): Promise<void> {
    await this.clearWhere();
    await this.leave();
    try { if (this.client) await this.client.auth.signOut(); } catch { /* signed out on the device all the same */ }
    try { localStorage.removeItem(AUTH_KEY); } catch { /* nothing kept */ }
    this.name = null;
  }

  private async call(body: Record<string, unknown>): Promise<{ status: number; body: Record<string, unknown> }> {
    const sb = await this.sb(), { data } = await sb.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return { status: 401, body: {} };
    const r = await fetch(WHERE, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY, Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
    return { status: r.status, body: (await r.json().catch(() => ({}))) as Record<string, unknown> };
  }

  /** Tell the server where this player rides (every few seconds, and when it changes), or that they've stopped. */
  async where(w: Whereabouts & { open: boolean }): Promise<void> {
    if (!this.name) return;
    try { await this.call({ op: 'set', ...w }); } catch { /* tried again shortly */ }
  }
  async clearWhere(): Promise<void> {
    if (!this.name) return;
    try { await this.call({ op: 'clear' }); } catch { /* it lapses in two minutes anyway */ }
  }

  /** Where the player with exactly this name rides, if they're riding now and let others join; or a reason not. */
  async find(name: string): Promise<Whereabouts | string> {
    const none = 'Not found or not riding just now.';
    if (!this.name) return 'Sign in first.';
    if (!NAME.test(name.trim())) return none;
    try {
      const r = await this.call({ op: 'find', name: name.trim() });
      if (r.status === 429) return 'Too many tries. Please wait a few minutes.';
      const f = r.body.found as Whereabouts | null | undefined;
      return f && typeof f.slot === 'number' && typeof f.run === 'string' ? { ...f, copy: typeof f.copy === 'number' ? f.copy : 0, party: typeof f.party === 'string' ? f.party : null } : none;
    } catch { return "Couldn't reach the server. Check your connection."; }
  }

  /** Join a live channel (private: only signed-in game players). The main one (a departure, or a party's own channel)
   *  gives `status`; a car's channel rides alongside it. `track: false` listens without being counted there;
   *  `onCount` hears who's present (their keys) whenever it changes (the Daily journey's lobby). */
  async join(topic: string, main = false, opts: { track?: boolean; onCount?: (keys: string[]) => void } = {}): Promise<void> {
    if (!this.name || this.channels.has(topic)) return;
    if (main) { this.main = topic; this.status = 'joining'; }
    try {
      const sb = await this.sb();
      await sb.realtime.setAuth();
      // supabase-js hands back a channel of the same name it hasn't finished removing (back on a departure just
      // left): remove that first, so this one is fresh
      for (const old of sb.getChannels()) if (old.topic === `realtime:${topic}`) await sb.removeChannel(old);
      const ch = sb.channel(topic, { config: { private: true, broadcast: { self: false }, presence: { key: this.name.toLowerCase() } } });
      ch.on('broadcast', { event: 'p' }, ({ payload }) => this.heard(payload as { a?: unknown }));
      ch.on('broadcast', { event: 'c' }, ({ payload }) => this.onClock(payload as Record<string, unknown>));
      ch.on('presence', { event: 'leave' }, ({ key }) => { if (main) this.others.delete(String(key)); });
      if (opts.onCount) { const hear = opts.onCount; ch.on('presence', { event: 'sync' }, () => hear(Object.keys(ch.presenceState()))); }
      this.channels.set(topic, ch);
      ch.subscribe((s: string, err?: Error) => {
        if (err) this.lastError = `${topic.split(':')[1]} ${s}: ${err.message}`.slice(0, 200);
        if (s === 'SUBSCRIBED') { if (main && this.main === topic) this.status = 'live'; if (opts.track !== false) void ch.track({ n: this.name }); }
        else if (main && this.main === topic && (s === 'CHANNEL_ERROR' || s === 'TIMED_OUT')) this.status = 'error';
      });
    } catch { if (main && this.main === topic) this.status = 'error'; }
  }

  /** Leave one channel, or every channel (and forget the others) when none is named. */
  async leave(topic?: string): Promise<void> {
    const list = topic ? [topic] : [...this.channels.keys()];
    if (!topic) { this.others.clear(); this.status = 'off'; this.main = null; }
    for (const t of list) {
      const ch = this.channels.get(t); this.channels.delete(t);
      if (ch && this.client) { try { await this.client.removeChannel(ch); } catch { /* gone anyway */ } }
    }
  }
  /** The channels joined now. */
  joined(): string[] { return [...this.channels.keys()]; }
  /** The last channel failure, for the checks (no names in it). */
  lastError = '';
  /** The main channel joined now, or null. */
  main: string | null = null;

  /** Tell the others on a channel where this player is (the caller decides how often: presenceDue). */
  send(topic: string, p: Presence): void {
    const ch = this.channels.get(topic);
    if (this.status !== 'live' || !ch) return;
    void ch.send({ type: 'broadcast', event: 'p', payload: { a: encodePresence(p) } });
  }
  /** A party's lead tells its members the party's clock. */
  sendClock(topic: string, c: Record<string, unknown>): void {
    // a word to the party mustn't be lost while the channel is still joining: supabase-js sends it over HTTP then
    const ch = this.channels.get(topic);
    if (!ch) return;
    void ch.send({ type: 'broadcast', event: 'c', payload: c });
  }
  /** Set by the page: a party clock heard from the lead. */
  onClock: (c: Record<string, unknown>) => void = () => {};

  private heard(payload: { a?: unknown }): void {
    const p = decodePresence(payload?.a);
    if (!p || (this.name && p.name.toLowerCase() === this.name.toLowerCase())) return;
    const key = p.name.toLowerCase(), now = performance.now(), o = this.others.get(key);
    if (o) { o.prev = o.next; o.prevAt = o.nextAt; o.next = p; o.nextAt = now; }
    else this.others.set(key, { key, prev: p, next: p, prevAt: now, nextAt: now });
  }

  /** Forget anyone not heard from for a while (closed the page, lost the signal). */
  prune(now: number, after = 6000): void {
    for (const [k, o] of this.others) if (now - o.nextAt > after) this.others.delete(k);
  }
}
