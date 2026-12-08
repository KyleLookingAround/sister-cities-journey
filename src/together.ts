// The page's hooks for riding with others, kept out of main.ts: the Solo / With others panels (always built; they make
// no network call), and in With others mode the shared departure (src/sim/shared.ts) with its clock, the account and
// live channels (src/app/online.ts: the departure's, the car's while aboard, or the party's own), the others drawn
// (src/render/others.ts, through the crowd's view), the seats they hold left free, where this player rides told to the server every few seconds
// (for "join a player"), Skip as a hop to an earlier departure, a full train opening another copy, and the travelling
// party: a player who joins another's journey follows their departure, copy and train until they leave the party, and
// a lead may take the party onto its own clock (where the faster rates and Skip work as in Solo) and back.
// Solo is the default and stays exactly as it was: no Together is made, so nothing here runs.
import type * as THREE from 'three';
import type { CrowdView } from './render/crowd.ts';
import { frameXZ, type Journey, type Snapshot } from './sim/journey.ts';
import type { Plan } from './sim/day.ts';
import type { RouteDef } from './sim/types.ts';
import {
  KEEPALIVE, PHRASES, TOKEN, carChannel, catchable, channelName, copyFull, encodePresence, hopBack, joinSlot, lerpSpot, matchSlot, nameOk, party, partyChannel,
  partyTime, presenceDue, seatsTaken, sharedClock, slot as slotOf, slotAt, type PartyClock, type Presence, type Slot, type Spot,
} from './sim/shared.ts';
import { Online, dropRide, loadMode, loadRide, othersOffered, saveGuest, saveMode, saveRide, loadOpen, saveOpen, type Mode, type Whereabouts } from './app/online.ts';
import { load, save, drop } from './app/storage.ts';
import { OtherPlayers, type OtherView } from './render/others.ts';
import type { TrainView, Ground } from './render/train.ts';
import { buildAccount, type AccountUi } from './ui/account.ts';
import { buildFriends } from './ui/friends.ts';
import { h } from './ui/dom.ts';

const JUMP_KEY = 'twin-towns-jump-v1', PARTY_KEY = 'twin-towns-party-v1';
// (WHERE_EVERY: the server counts a player as riding for two minutes after their last word, so a word every 50 s
// keeps them findable at a sixth of the calls a word every 10 s made; a change is still told at once)
const TICK = 0.25, WHERE_EVERY = 50, RETRY = 10, SEATS_EVERY = 1, FOLLOW_EVERY = 30, CLOCK_EVERY = 1, LISTEN = 3, PRUNE = 12000, SAY_FOR = 4000, QUIET = 6000;
type Jump = Whereabouts;

export { loadMode };

/** The panels, in either mode: the switch for the start screen and settings, and (With others) the account sheet. */
export function buildTogetherUi(t: Together | null, ui: HTMLElement, journey: { route: string; from: string; to: string }): AccountUi {
  // switched off for players (src/app/online.ts, othersOffered): nothing of it on the page
  if (!othersOffered()) return { ...buildAccount0(), start: h('div', { hidden: true }), settings: h('div', { hidden: true }) };
  // with friends, by a link (strangers are off): no account, the party is the mode
  const ride = loadRide();
  const leaveRide = async () => {
    dropRide();
    if (t) await Promise.race([t.online.leave(), new Promise(r => setTimeout(r, 1500))]);
    location.reload();
  };
  const friends = buildFriends({
    riding: !!ride, mine: !!ride?.mine, name: t?.online.name ?? null,
    begin: () => { saveRide({ token: newToken(), dep: slotAt(journey.route, Date.now()).index, mine: true }); location.reload(); },
    leave: () => { void leaveRide(); },
    setName: n => { saveGuest(n); if (t) { t.online.name = n; t.signedIn(); } },
    link: () => inviteLink(location.href, journey, ride),
    say: i => t?.say(i),
  });
  ui.append(friends.sheet.el, friends.pill);
  if (t) t.attach(friends);
  return friends;
}

/** A party's token: 24 characters from 36, random (about 124 bits): the key to its channel. */
export function newToken(): string { return Array.from(crypto.getRandomValues(new Uint8Array(24)), b => (b % 36).toString(36)).join(''); }

/** The link that brings a friend to this party: the same journey, the party's token and its departure; the page's
 *  other choices (the tier, the switch that turns riding with friends on for a look) are kept, a moment's are not. */
export function inviteLink(href: string, journey: { from: string; to: string }, ride: { token: string; dep: number } | null): string {
  const u = new URL(href), q = u.searchParams;
  for (const k of ['route', 'seed', 'run', 'step', 't', 'when', 'weather', 'season', 'q', 'walk', 'yaw', 'pitch', 'out', 'hold', 'way', 'date']) q.delete(k);
  q.set('from', journey.from); q.set('to', journey.to);
  if (ride) { q.set('with', ride.token); q.set('dep', String(ride.dep)); }
  u.hash = '';
  return u.toString();
}

/** The panels as they were with accounts and public departures (kept while friends by a link replaces them). */
function buildAccount0(): AccountUi {
  return buildAccount({ mode: 'solo', name: null, setMode: () => {}, signIn: async () => null, signUp: async () => null, signOut: async () => {}, say: () => {}, open: true, setOpen: () => {}, join: async () => null, leaveParty: () => {}, setPrivate: () => {} });
}
/** (The accounts' panels: unused while riding with others is friends only.) */
export function buildAccountUi(t: Together | null, ui: HTMLElement): AccountUi {
  const mode = loadMode();
  const leave = async (m: Mode) => {
    saveMode(m);
    if (t) await Promise.race([Promise.all([t.online.clearWhere(), t.online.leave()]), new Promise(r => setTimeout(r, 1500))]);
    location.reload();
  };
  const acct = buildAccount({
    mode, name: t?.online.name ?? null,
    setMode: m => { void leave(m); },
    signIn: async (n, p) => { const e = t ? await t.online.signIn(n, p) : 'Choose With others first.'; if (!e) t?.signedIn(); return e; },
    signUp: async (n, p) => { const e = t ? await t.online.signUp(n, p) : 'Choose With others first.'; if (!e) t?.signedIn(); return e; },
    signOut: async () => { if (t) { await t.online.signOut(); t.signedOut(); } },
    say: i => t?.say(i),
    open: loadOpen(), setOpen: v => { saveOpen(v); t?.whereNow(); },
    join: async n => (t ? t.jumpTo(n) : 'Choose With others first.'),
    leaveParty: () => t?.leaveParty(),
    setPrivate: v => t?.setPrivate(v),
  });
  ui.append(acct.sheet.el, acct.pill);
  if (t) t.attach(acct);
  return acct;
}

export class Together {
  slot: Slot;
  /** Which copy of the departure's train (a full one opens another). */
  copy = 0;
  readonly online = new Online();
  /** The train asked for (by a jump, by following the lead, or picked on the board), and a seat to sit near. */
  private want: string | null = null;
  private near: number | undefined;
  /** Whose journey this player has joined, or null. */
  lead: string | null = load<string>(PARTY_KEY);
  /** In a friend's party by their link: follows whoever leads it (heard on the party's channel), never sets the pace. */
  readonly following: boolean = false;
  /** A party made on this device: it leads. */
  readonly mine: boolean = false;
  /** Whether the lead's clock is running (the journey started), as last heard or as this lead last said. */
  running = false;
  /** The party's own clock: its channel's token while on it (null on the public clock), and the lead's last word. */
  token: string | null = null;
  private clock: PartyClock | null = null;
  avoid: number[] = [];
  /** Set by the page: plan the day again (the seats to leave free have changed, or the lead's train). */
  onReplan: () => void = () => {};
  /** The clock jumped (a hop, or back to the public clock): the page asks once, after the next t(), so nothing said
   *  already is said again. */
  private jumped = false;
  takeJump(): boolean { const k = this.jumped; this.jumped = false; return k; }
  private acct: AccountUi | null = null;
  private others: OtherPlayers | null = null;
  private views: OtherView[] = [];
  private says = new Map<string, { wave: number; at: number }>();
  private wave_ = 0; private say_ = 0;
  /** This player's own look, packed (src/sim/avatar.ts): sent in presence so the others see it. */
  look = -1;
  private me: Presence = { name: '', run: '', seat: -1, wave: 0, say: 0, lead: '', spot: { kind: 'away' }, look: -1 };
  private acc = { tick: 0, since: 0, sinceDep: 0, where: 0, seats: 0, follow: 0, clock: 0, live: 0, retry: 0 };
  private lastKey = ''; private lastWhere = ''; private lastSeat = -2; private lastRun = '';
  private carTopic: string | null = null;
  private resettle = false;
  private leadHere = false;
  private lastNow = 0;
  /** Seconds between lookups of a lead who's gone quiet: doubling while nothing changes, up to FOLLOW_EVERY. */
  private gap = QUIET / 1000;
  private onTrain = 0;
  private T = 0;
  /** For the checks: added to the real time, to move a shared departure on without waiting. */
  private skew = 0;
  private now = () => Date.now() + this.skew;

  /** The Daily journey: departures every `every` slots, and its lobby (src/sim/shared.ts, dailyChannel): this player
   *  present there while on it (`riding`), and the count of everyone there heard by `onCount` (others only; -1 once
   *  signed out, when there's no count). */
  private daily: { topic: string; riding: boolean; onCount: (others: number) => void } | null = null;
  private every = 1;

  constructor(private route: RouteDef, plan: (seed: number) => Plan[], nowMs = Date.now(), opts: { every?: number } = {}) {
    this.every = Math.max(1, opts.every ?? 1);
    const t = this;
    const jump = load<Jump>(JUMP_KEY); drop(JUMP_KEY);
    const cur = slotAt(route.id, nowMs), ride = loadRide();
    if (ride) {
      // with friends: the party's own channel and clock from the start, everyone on its departure's morning
      this.slot = slotOf(route.id, ride.dep); this.token = ride.token; this.mine = ride.mine; this.following = !ride.mine;
      if (ride.mine) { this.lead = null; drop(PARTY_KEY); }
    } else if (jump && jump.route === route.id && jump.slot <= cur.index + 1 && jump.slot >= cur.index - 30) {
      this.slot = slotOf(route.id, jump.slot); this.want = jump.run; this.near = jump.seat >= 0 ? jump.seat : undefined;
      this.copy = jump.copy ?? 0; this.token = jump.party && TOKEN.test(jump.party) ? jump.party : null;
    } else this.slot = joinSlot(route, nowMs, plan, this.every).slot;
    this.online.onClock = c => this.heardClock(c);
    document.body.classList.add('shared');
    (window as unknown as { __together: unknown }).__together = {
      get status() { return t.online.status; }, get name() { return t.online.name; }, get lead() { return t.lead; }, get slot() { return t.slot.name; },
      get copy() { return t.copy; }, get private() { return !!t.token; }, get channels() { return t.online.joined(); }, get error() { return t.online.lastError; },
      get seat() { return t.me.seat; }, get run() { return t.me.run; }, get onTrain() { return t.onTrain; }, get following() { return t.following; }, get running() { return t.running; }, get T() { return t.T; },
      others: () => [...t.online.others.values()].map(x => ({ name: x.next.name, run: x.next.run, seat: x.next.seat, kind: x.next.spot.kind, lead: x.next.lead, saying: t.views.find(v => v.name === x.next.name)?.saying ?? null })),
      party: () => party([...t.online.others.values()].map(x => x.next), t.online.name ?? ''),
      skew: (ms: number) => { t.skew += ms; },
    };
  }

  attach(acct: AccountUi): void {
    this.acct = acct;
    void this.online.restore().then(n => { acct.setName(n); if (n) this.signedIn(); });
  }
  signedIn(): void {
    this.acct?.setName(this.online.name);
    void this.joinMain();
    this.lastWhere = ''; this.acc.where = WHERE_EVERY;
    if (this.lead) this.acc.follow = FOLLOW_EVERY - 5;
  }
  signedOut(): void { this.acct?.setName(null); this.leaveParty(); this.daily?.onCount(-1); }

  private depTopic(): string { return channelName(this.route.id, this.slot, this.copy); }
  /** The main channel: the party's own while on its clock, else the departure's (the car's comes and goes aboard). */
  private async joinMain(): Promise<void> {
    // one move at a time: a second (back from a party's own clock straight after going onto it) waits for the first
    this.moving = this.moving.then(async () => {
      await this.online.leave(); this.carTopic = null; this.acc.live = 0; this.lastKey = '';
      await this.online.join(this.token ? partyChannel(this.token) : this.depTopic(), true);
      await this.joinDaily();
    }).catch(() => {});
    return this.moving;
  }
  private moving: Promise<void> = Promise.resolve();

  /** Follow the Daily journey's lobby: present there while riding it, and hearing how many others are. */
  watchDaily(topic: string, riding: boolean, onCount: (others: number) => void): void {
    this.daily = { topic, riding, onCount };
    if (this.online.name) void this.moving.then(() => this.joinDaily());
  }
  private async joinDaily(): Promise<void> {
    const d = this.daily; if (!d || !this.online.name) return;
    const me = this.online.name.toLowerCase();
    await this.online.join(d.topic, false, { track: d.riding, onCount: keys => d.onCount(keys.filter(k => k !== me).length) });
  }

  /** The day's options this mode adds: the seats to leave free, and the seat to sit near. */
  dayOpts(): { avoid: number[]; near?: number } { return { avoid: this.avoid, ...(this.near !== undefined ? { near: this.near } : {}) }; }

  /** Which train to put the player on, given the one asked for: the lead's when following; else one still to catch. */
  pick(plans: Plan[], id: string | undefined, nowMs = this.now()): string | undefined {
    const ok = (r: string | null | undefined) => !!r && plans.some(p => p.state.id === r && p.journey);
    if (this.lead && ok(this.want)) return this.want!;
    const clock = this.token ? -Infinity : sharedClock(this.route, this.slot, nowMs);
    if (id && id !== this.want && plans.some(p => p.state.id === id && catchable(p, clock))) { this.want = id; this.near = undefined; return id; }
    if (ok(this.want)) return this.want!;
    return plans.find(p => catchable(p, clock))?.state.id ?? id;
  }

  /** Whether this player sets their own pace: a party on its own clock, and not following someone. */
  canSpeed(): boolean { return !!this.token && !this.lead && !this.following; }

  /** The journey's time now: the shared clock; on a party's own clock, the player's own time (`own`, which the page
   *  runs at the chosen rate) for the lead and the lead's last word for the others. */
  t(j: Journey, own: number, nowMs = this.now()): number {
    const max = j.tArrived + 300;
    if (this.canSpeed()) this.T = own;
    // (a friend who hasn't heard the lead yet waits where they are: on the platform, at the start)
    else if (this.token) this.T = this.clock ? partyTime(this.clock, nowMs, max) : this.following ? this.T : this.T || own;
    else this.T = Math.max(0, Math.min(max, sharedClock(this.route, this.slot, nowMs) - j.start));
    return this.T;
  }

  /** A line for the start screen about the departure. */
  slotWords(nowMs = this.now()): string {
    if (this.token) return this.lead ? `On ${this.lead}'s own clock` : 'Your party\'s own clock';
    const wait = Math.ceil((this.slot.startsMs - nowMs) / 1000), copy = this.copy ? ` (train ${this.copy + 1})` : '';
    if (wait > 0) return `Next shared departure in ${Math.floor(wait / 60)}:${String(wait % 60).padStart(2, '0')}`;
    return `Shared departure ${this.slot.name.slice(11)} UTC${copy}`;
  }

  say(i: number): void { this.wave_ = (this.wave_ + 1) & 0xffff; this.say_ = Math.max(0, Math.min(PHRASES.length - 1, i)); this.lastKey = ''; this.acc.since = KEEPALIVE; }
  whereNow(): void { this.lastWhere = ''; this.acc.where = WHERE_EVERY; }

  /** Skip on the public clock: hop to the departure that left that much earlier, at the matching point, never past
   *  the stop the passenger gets off at; true if it hopped. The party's members hop with their lead. */
  hop(j: Journey, t: number, target: number): boolean {
    if (this.token || this.lead) return false;
    const last = j.stops[j.stops.length - 1]!.arr - 10, to = hopBack(this.route.id, this.slot, t, target, last, this.every);
    if (to.index === this.slot.index) return false;
    this.tellParty({ hop: to.index });
    this.moveTo(to, 0, j.seat);
    return true;
  }
  private moveTo(to: Slot, copy: number, near?: number): void {
    this.gap = QUIET / 1000;
    this.slot = to; this.copy = copy; this.near = near; this.resettle = true; this.whereNow();
    // a moment's grace, so a word to the party on the old channel goes before it's left
    setTimeout(() => void this.joinMain(), 300);
    this.jumped = true;
  }

  /** A lead takes the party onto its own clock (strangers no longer see them), or back to the public one: the
   *  departure whose clock now is nearest where the party had got to. */
  setPrivate(v: boolean): void {
    if (this.lead || v === !!this.token) return;
    if (v) {
      const token = newToken();
      this.tellParty({ party: token });
      this.token = token; this.clock = null; this.moveTo(this.slot, this.copy, this.me.seat >= 0 ? this.me.seat : undefined);
    } else this.toPublic(matchSlot(this.route, this.slot, this.jStart + this.T, this.now()));
  }
  private toPublic(to: Slot): void {
    this.tellParty({ public: to.index });
    this.token = null; this.clock = null; this.moveTo(to, 0, this.me.seat >= 0 ? this.me.seat : undefined);
  }
  private jStart = 0;

  /** A word from this player, as a party's lead, to its members on the main channel. */
  private tellParty(c: Record<string, unknown>): void {
    // after any move under way, so it goes to the channel the party is on (members who miss it find the lead by name)
    void this.moving.then(() => { const top = this.online.main; if (top && this.online.name) this.online.sendClock(top, { n: this.online.name, ...c }); });
  }
  /** A word from the lead: the party's clock, or a move (a hop, onto its own clock, back to the public one, a copy). */
  private heardClock(c: Record<string, unknown>): void {
    // by a friend's link: whoever keeps the party's clock is its lead (only the one who made it sends one)
    if (this.following && !this.lead && typeof c.n === 'string' && nameOk(c.n) && typeof c.t === 'number') { this.lead = c.n; save(PARTY_KEY, c.n); }
    if (!this.lead || typeof c.n !== 'string' || c.n.toLowerCase() !== this.lead.toLowerCase()) return;
    const int = (x: unknown) => typeof x === 'number' && Number.isInteger(x) && x >= 0;
    if (int(c.hop) && !this.token) this.moveTo(slotOf(this.route.id, c.hop as number), 0, this.near);
    else if (int(c.copy) && !this.token && (c.copy as number) <= 99) this.moveTo(this.slot, c.copy as number, this.near);
    else if (typeof c.party === 'string' && TOKEN.test(c.party)) { this.token = c.party; this.clock = null; this.moveTo(this.slot, this.copy, this.near); }
    else if (int(c.public) && this.token) { this.token = null; this.clock = null; this.moveTo(slotOf(this.route.id, c.public as number), 0, this.near); }
    else if (this.token && typeof c.t === 'number' && typeof c.rate === 'number' && Number.isFinite(c.t) && c.rate >= 0 && c.rate <= 16) {
      // the lead has gone back to the platform (Ride again): a friend goes with them, from a fresh page
      if (this.following && this.clock && c.t + 60 < this.clock.t && c.rate === 0) { location.reload(); return; }
      this.clock = { t: c.t, rate: c.rate, atMs: this.now() }; this.running = c.rate > 0;
      if (typeof c.run === 'string' && c.run !== this.want) { this.want = c.run; this.onReplan(); }
    }
  }

  /** Join another player's journey: their departure, copy and train (or their party's own clock), seated as near them
   *  as the car allows. */
  async jumpTo(name: string): Promise<string | null> {
    if (this.online.name && name.toLowerCase() === this.online.name.toLowerCase()) return 'That\'s you.';
    const w = await this.online.find(name);
    if (typeof w === 'string') return w;
    if (w.route !== this.route.id) return 'Not found or not riding just now.';
    save(JUMP_KEY, w satisfies Jump);
    save(PARTY_KEY, name);
    location.reload();
    return null;
  }
  leaveParty(): void {
    if (this.following || this.mine) { dropRide(); location.reload(); return; }
    const was = this.lead;
    this.lead = null; drop(PARTY_KEY); this.near = undefined; this.acct?.setParty(null, []);
    // off a party's own clock, a member rejoins the public departure nearest where the party had got to
    if (was && this.token) this.toPublic(matchSlot(this.route, this.slot, this.jStart + this.T, this.now()));
  }

  /** Each frame: ease and draw the others, and now and then tell them (and the server) where this player is. */
  frame(o: { j: Journey; run: string; snap: Snapshot; train: TrainView; ground: Ground; people: CrowdView | null; camera: THREE.PerspectiveCamera; forward: THREE.Vector3; ui: HTMLElement; real: number; rate: number }): void {
    const now = performance.now(), j = o.j;
    this.jStart = j.start;
    if (!this.others) { const names = h('div', { class: 'names' }); o.ui.prepend(names); this.others = new OtherPlayers(names); }
    this.online.prune(now, PRUNE);
    // the others, eased between their last two updates
    let n = 0;
    for (const x of this.online.others.values()) {
      const k = Math.min(1, (now - x.nextAt) / Math.max(60, x.nextAt - x.prevAt));
      const w = this.says.get(x.key);
      if (!w) this.says.set(x.key, { wave: x.next.wave, at: -1e9 }); else if (w.wave !== x.next.wave) { w.wave = x.next.wave; w.at = now; }
      const v = this.views[n] ?? (this.views[n] = { name: '', run: '', spot: { kind: 'away' }, saying: null, look: -1 });
      v.look = x.next.look; v.name = x.next.name; v.run = x.next.run; v.spot = lerpSpot(x.prev.spot, x.next.spot, k);
      v.saying = now - (this.says.get(x.key)?.at ?? -1e9) < SAY_FOR ? PHRASES[x.next.say] ?? null : null;
      n++;
    }
    this.views.length = n;
    this.onTrain = this.others.update(this.views, j, o.run, o.train, o.ground, o.camera, o.people);

    const live = this.online.name && this.online.status === 'live';
    // the network's timers run on the wall clock (a slow frame mustn't slow them), at most a few seconds a frame
    const wall = Math.min(5, Math.max(0, (now - (this.lastNow || now)) / 1000)); this.lastNow = now;
    for (const k of ['since', 'sinceDep', 'where', 'seats', 'follow', 'clock', 'live', 'retry'] as const) this.acc[k] += wall;
    if (!live) this.acc.live = 0;
    // a channel that failed (a lost signal, a refused join): try again every ten seconds
    if (this.online.name && this.online.status === 'error' && this.acc.retry >= RETRY) { this.acc.retry = 0; void this.joinMain(); }
    // the car's channel while aboard on the public clock
    const aboard = o.snap.pax.where === 'train' && !this.token;
    const car = aboard ? carChannel(this.route.id, this.slot, this.copy, o.run, j.car) : null;
    if (live && car !== this.carTopic) {
      if (this.carTopic) void this.online.leave(this.carTopic);
      this.carTopic = car; if (car) void this.online.join(car);
    }

    // where this player is: on a change, at most four times a second (once when still), and now and then anyway
    this.acc.tick += wall;
    if (live && this.acc.tick >= TICK) {
      this.acc.tick = 0;
      const me = this.me;
      me.name = this.online.name!; me.run = o.run; me.seat = j.seat; me.wave = this.wave_; me.say = this.say_; me.lead = this.lead ?? ''; me.look = this.look;
      me.spot = spotOf(j, o.snap, o.forward);
      const key = encodePresence(me).join(), changed = key !== this.lastKey;
      const still = me.spot.kind === 'seat' || (me.spot.kind !== 'away' && !o.snap.pax.walking);
      if (presenceDue(changed, still, this.acc.since)) {
        const main = this.online.main!;
        if (this.carTopic) this.online.send(this.carTopic, me);
        // the departure hears those aboard only now and then, and at once when their seat or train changes
        if (!this.carTopic || this.acc.sinceDep >= KEEPALIVE || me.seat !== this.lastSeat || o.run !== this.lastRun) { this.online.send(main, me); this.acc.sinceDep = 0; }
        this.acc.since = 0; this.lastKey = key; this.lastSeat = me.seat; this.lastRun = o.run;
      }
    }
    // a party's lead on its own clock tells the members its time once a second
    if (live && this.canSpeed() && this.acc.clock >= CLOCK_EVERY) { this.acc.clock = 0; this.running = o.rate > 0; this.tellParty({ t: this.T, rate: o.rate, run: o.run }); }
    const key = `${this.slot.index}:${this.copy}:${this.token}:${o.run}:${j.seat}:${loadOpen()}`;
    if (live && (this.acc.where >= WHERE_EVERY || key !== this.lastWhere)) {
      this.acc.where = 0; this.lastWhere = key;
      void this.online.where({ route: this.route.id, slot: this.slot.index, run: o.run, seat: j.seat, open: loadOpen(), copy: this.copy, party: this.token });
    }
    if (this.acc.seats >= SEATS_EVERY) { this.acc.seats = 0; this.seats(j, o.run, o.snap); }
    // following: look the lead up now and then, and soon when they've gone from the departure or the party's own clock
    // has gone quiet (they may have moved)
    const quiet = (this.acc.live >= LISTEN || this.online.status === 'error') && (this.token ? !this.clock || this.now() - this.clock.atMs > QUIET : !this.leadHere);
    if (this.lead && !this.following && (this.acc.follow >= FOLLOW_EVERY || (quiet && this.acc.follow >= this.gap))) { this.acc.follow = 0; void this.follow(); }
  }

  /** Once a second: the panels' words, the seats to leave free, a full train, and the lead's train while there's time. */
  private seats(j: Journey, run: string, snap: Snapshot): void {
    const list = [...this.online.others.values()].map(x => x.next), mine = this.online.name ?? '';
    const lead = this.lead ? list.find(p => p.name.toLowerCase() === this.lead!.toLowerCase()) : undefined;
    this.leadHere = !!lead;
    this.acct?.setCount(this.onTrain, this.online.others.size, this.online.name ? this.online.status : 'off');
    this.acct?.setParty(this.lead, party(list, mine));
    this.acct?.setSlot(this.slotWords());
    this.acct?.setClock(!!this.token, this.canSpeed(), this.running);
    const before = snap.t < j.stops[0]!.arr - 5;
    if (!before && !this.resettle) return;
    // a full train: the next player (not in a party) rides in another copy of it, and their party with them
    if (before && !this.lead && !this.token && this.acc.live >= LISTEN && this.copy < 99) {
      const held = list.filter(p => p.run === run && p.seat >= 0 && p.lead.toLowerCase() !== mine.toLowerCase()).length;
      if (copyFull(held, j.seats.length)) { this.tellParty({ copy: this.copy + 1 }); this.moveTo(this.slot, this.copy + 1, undefined); return; }
    }
    let change = false;
    if (lead && before && (lead.run !== run || (lead.seat >= 0 && lead.seat !== this.near))) {
      change = lead.run !== run || this.near === undefined;
      this.want = lead.run; this.near = lead.seat >= 0 ? lead.seat : this.near;
    }
    // the seat: leave free what others on this train hold, if they sat first or their name comes first
    const avoid = seatsTaken(list.filter(p => p.spot.kind === 'seat' || p.name.toLowerCase() < mine.toLowerCase()), run);
    if (this.resettle && this.acc.live >= LISTEN) { this.resettle = false; if (avoid.includes(j.seat)) change = true; }
    if (avoid.join() !== this.avoid.join()) { this.avoid = avoid; if (before) change = true; }
    if (change) this.onReplan();
  }

  /** While following: if the lead isn't on this departure any more, find where they are and go there. */
  private async follow(): Promise<void> {
    if (this.following) return;   // a friend by a link stays on the party's channel: there's nobody to look up
    if (!this.lead || (!this.token && [...this.online.others.values()].some(x => x.next.name.toLowerCase() === this.lead!.toLowerCase()))) return;
    const w = await this.online.find(this.lead);
    if (typeof w === 'string' || w.route !== this.route.id) return;
    const seat = w.seat >= 0 ? w.seat : undefined;
    this.gap = Math.min(FOLLOW_EVERY, this.gap * 2);
    if (w.party) { if (w.party !== this.token) { this.token = w.party; this.clock = null; this.moveTo(slotOf(this.route.id, w.slot), w.copy, seat); } return; }
    if (this.token) { this.token = null; this.clock = null; this.moveTo(slotOf(this.route.id, w.slot), w.copy, seat); return; }
    if (w.slot !== this.slot.index || w.copy !== this.copy) this.moveTo(slotOf(this.route.id, w.slot), w.copy, seat);
  }
}

/** Where the passenger is, for the others: a seat, a spot in the train, a spot on foot, or out of sight. */
function spotOf(j: Journey, snap: Snapshot, forward: THREE.Vector3): Spot {
  const p = snap.pax;
  if (p.fade > 0.5) return { kind: 'away' };
  if (p.where === 'train') return p.seated && snap.phase === 'seated' ? { kind: 'seat', car: j.car, seat: j.seat } : { kind: 'aboard', u: p.u, v: p.v, yaw: p.yaw };
  const yaw = Math.atan2(-forward.z, forward.x);
  if (p.where === 'world') return { kind: 'foot', x: p.u, z: p.v, yaw };
  const f = j.frames[p.frame] ?? j.frames[0]!, xz = frameXZ(f, p.u, p.v);
  return { kind: 'foot', x: xz.x, z: xz.z, yaw };
}
