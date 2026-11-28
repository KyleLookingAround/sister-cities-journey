// The page's hooks for riding with others, kept out of main.ts: the Solo / With others panels (always built; they make
// no network call), and in With others mode the shared departure (src/sim/shared.ts) with its clock, the account and
// live channel (src/app/online.ts), the others drawn (src/render/others.ts), the seats they hold left free, where this
// player rides told to the server every few seconds (for "join a player"), and the travelling party: a player who
// joins another's journey follows their departure and train until they leave the party.
// Solo is the default and stays exactly as it was: no Together is made, so nothing here runs.
import type * as THREE from 'three';
import { frameXZ, type Journey, type Snapshot } from './sim/journey.ts';
import type { Plan } from './sim/day.ts';
import type { RouteDef } from './sim/types.ts';
import { catchable, channelName, joinSlot, lerpSpot, party, seatsTaken, sharedClock, slot as slotOf, slotAt, type Presence, type Slot, type Spot } from './sim/shared.ts';
import { Online, loadMode, saveMode, loadOpen, saveOpen, type Mode } from './app/online.ts';
import { load, save, drop } from './app/storage.ts';
import { OtherPlayers, type OtherView } from './render/others.ts';
import type { TrainView, Ground } from './render/train.ts';
import { buildAccount, type AccountUi } from './ui/account.ts';
import { h } from './ui/dom.ts';

const JUMP_KEY = 'twin-towns-jump-v1', PARTY_KEY = 'twin-towns-party-v1';
const SEND = 0.25, WHERE_EVERY = 10, SEATS_EVERY = 1, FOLLOW_EVERY = 60;
interface Jump { route: string; slot: number; run: string; seat: number }

export { loadMode };

/** The panels, in either mode: the switch for the start screen and settings, and (With others) the account sheet. */
export function buildTogetherUi(t: Together | null, ui: HTMLElement): AccountUi {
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
    wave: () => t?.wave(),
    open: loadOpen(), setOpen: v => { saveOpen(v); t?.whereNow(); },
    join: async n => (t ? t.jumpTo(n) : 'Choose With others first.'),
    leaveParty: () => t?.leaveParty(),
  });
  ui.append(acct.sheet.el, acct.pill);
  if (t) t.attach(acct);
  return acct;
}

export class Together {
  readonly slot: Slot;
  readonly online = new Online();
  /** The train asked for (by a jump, by following the lead, or picked on the board), and a seat to sit near. */
  private want: string | null = null;
  private near: number | undefined;
  /** Whose journey this player has joined, or null. */
  lead: string | null = load<string>(PARTY_KEY);
  avoid: number[] = [];
  /** Set by the page: plan the day again (the seats to leave free have changed, or the lead's train). */
  onReplan: () => void = () => {};
  private acct: AccountUi | null = null;
  private others: OtherPlayers | null = null;
  private views: OtherView[] = [];
  private waves = new Map<string, { wave: number; at: number }>();
  private wave_ = 0;
  private me: Presence = { name: '', run: '', seat: -1, wave: 0, lead: '', spot: { kind: 'away' } };
  private acc = { send: 0, where: 0, seats: 0, follow: 0 };
  private lastWhere = '';
  private onTrain = 0;
  /** For the checks: added to the real time, to move a shared departure on without waiting. */
  private skew = 0;
  private now = () => Date.now() + this.skew;

  constructor(private route: RouteDef, plan: (seed: number) => Plan[], nowMs = Date.now()) {
    const t = this;
    const jump = load<Jump>(JUMP_KEY); drop(JUMP_KEY);
    const cur = slotAt(route.id, nowMs);
    if (jump && jump.route === route.id && jump.slot <= cur.index + 1 && jump.slot >= cur.index - 5) {
      this.slot = slotOf(route.id, jump.slot); this.want = jump.run; this.near = jump.seat >= 0 ? jump.seat : undefined;
    } else this.slot = joinSlot(route, nowMs, plan).slot;
    document.body.classList.add('shared');
    (window as unknown as { __together: unknown }).__together = {
      get status() { return t.online.status; }, get name() { return t.online.name; }, get lead() { return t.lead; }, get slot() { return t.slot.name; },
      get seat() { return t.me.seat; }, get run() { return t.me.run; }, get onTrain() { return t.onTrain; },
      others: () => [...t.online.others.values()].map(x => ({ name: x.next.name, run: x.next.run, seat: x.next.seat, kind: x.next.spot.kind, lead: x.next.lead, waving: t.views.some(v => v.name === x.next.name && v.waving) })),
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
    void this.online.join(channelName(this.route.id, this.slot));
    this.lastWhere = ''; this.acc.where = WHERE_EVERY;
    if (this.lead) this.acc.follow = FOLLOW_EVERY - 5;
  }
  signedOut(): void { this.acct?.setName(null); this.leaveParty(); }

  /** The day's options this mode adds: the seats to leave free, and the seat to sit near. */
  dayOpts(): { avoid: number[]; near?: number } { return { avoid: this.avoid, ...(this.near !== undefined ? { near: this.near } : {}) }; }

  /** Which train to put the player on, given the one asked for: the lead's when following; else one still to catch. */
  pick(plans: Plan[], id: string | undefined, nowMs = this.now()): string | undefined {
    const ok = (r: string | null | undefined) => !!r && plans.some(p => p.state.id === r && p.journey);
    if (this.lead && ok(this.want)) return this.want!;
    const clock = sharedClock(this.route, this.slot, nowMs);
    if (id && id !== this.want && plans.some(p => p.state.id === id && catchable(p, clock))) { this.want = id; this.near = undefined; return id; }
    if (ok(this.want)) return this.want!;
    return plans.find(p => catchable(p, clock))?.state.id ?? id;
  }

  /** The journey's time now, from the shared clock. */
  t(j: Journey, nowMs = this.now()): number {
    return Math.max(0, Math.min(j.tArrived + 300, sharedClock(this.route, this.slot, nowMs) - j.start));
  }

  /** A line for the start screen about the departure. */
  slotWords(nowMs = this.now()): string {
    const wait = Math.ceil((this.slot.startsMs - nowMs) / 1000);
    if (wait > 0) return `Next shared departure in ${Math.floor(wait / 60)}:${String(wait % 60).padStart(2, '0')}`;
    return `Shared departure ${this.slot.name.slice(11)} UTC`;
  }

  wave(): void { this.wave_ = (this.wave_ + 1) & 0xffff; this.acc.send = SEND; }
  whereNow(): void { this.lastWhere = ''; this.acc.where = WHERE_EVERY; }

  /** Join another player's journey: their departure and train, seated as near them as the car allows. */
  async jumpTo(name: string): Promise<string | null> {
    if (this.online.name && name.toLowerCase() === this.online.name.toLowerCase()) return 'That\'s you.';
    const w = await this.online.find(name);
    if (typeof w === 'string') return w;
    if (w.route !== this.route.id) return 'Not found or not riding just now.';
    save(JUMP_KEY, { route: w.route, slot: w.slot, run: w.run, seat: w.seat } satisfies Jump);
    save(PARTY_KEY, name);
    location.reload();
    return null;
  }
  leaveParty(): void { this.lead = null; drop(PARTY_KEY); this.near = undefined; this.acct?.setParty(null, []); }

  /** Each frame: ease and draw the others, and now and then tell them (and the server) where this player is. */
  frame(o: { j: Journey; run: string; snap: Snapshot; train: TrainView; ground: Ground; scene: THREE.Scene; camera: THREE.PerspectiveCamera; forward: THREE.Vector3; ui: HTMLElement; real: number }): void {
    const now = performance.now();
    if (!this.others) { const names = h('div', { class: 'names' }); o.ui.prepend(names); this.others = new OtherPlayers(o.scene, names); }
    this.online.prune(now);
    // the others, eased between their last two updates
    let n = 0;
    for (const x of this.online.others.values()) {
      const k = Math.min(1, (now - x.nextAt) / Math.max(60, x.nextAt - x.prevAt));
      const w = this.waves.get(x.key);
      if (!w) this.waves.set(x.key, { wave: x.next.wave, at: -1e9 }); else if (w.wave !== x.next.wave) { w.wave = x.next.wave; w.at = now; }
      const v = this.views[n] ?? (this.views[n] = { name: '', run: '', spot: { kind: 'away' }, waving: false });
      v.name = x.next.name; v.run = x.next.run; v.spot = lerpSpot(x.prev.spot, x.next.spot, k); v.waving = now - (this.waves.get(x.key)?.at ?? -1e9) < 3000;
      n++;
    }
    this.views.length = n;
    this.onTrain = this.others.update(this.views, o.j, o.run, o.train, o.ground, o.camera);

    // where this player is, a few times a second
    this.acc.send += o.real;
    if (this.acc.send >= SEND && this.online.name) {
      this.acc.send = 0;
      const me = this.me, p = o.snap.pax;
      me.name = this.online.name; me.run = o.run; me.seat = o.j.seat; me.wave = this.wave_; me.lead = this.lead ?? '';
      me.spot = spotOf(o.j, o.snap, o.forward);
      this.online.send(me);
      void p;
    }
    this.acc.where += o.real; this.acc.seats += o.real; this.acc.follow += o.real;
    const key = `${this.slot.index}:${o.run}:${o.j.seat}:${loadOpen()}`;
    if (this.online.name && this.online.status === 'live' && (this.acc.where >= WHERE_EVERY || key !== this.lastWhere)) {
      this.acc.where = 0; this.lastWhere = key;
      void this.online.where({ route: this.route.id, slot: this.slot.index, run: o.run, seat: o.j.seat, open: loadOpen() });
    }
    if (this.acc.seats >= SEATS_EVERY) { this.acc.seats = 0; this.seats(o.j, o.run, o.snap); }
    if (this.lead && this.acc.follow >= FOLLOW_EVERY) { this.acc.follow = 0; void this.follow(); }
  }

  /** Once a second: the panels' words, the seats to leave free and the lead's train, while there's time to change. */
  private seats(j: Journey, run: string, snap: Snapshot): void {
    const list = [...this.online.others.values()].map(x => x.next), mine = this.online.name ?? '';
    const lead = this.lead ? list.find(p => p.name.toLowerCase() === this.lead!.toLowerCase()) : undefined;
    this.acct?.setCount(this.onTrain, this.online.others.size, this.online.name ? this.online.status : 'off');
    this.acct?.setParty(this.lead, party(list, mine));
    this.acct?.setSlot(this.slotWords());
    const before = snap.t < j.stops[0]!.arr - 5;
    if (!before) return;
    let change = false;
    if (lead && (lead.run !== run || (lead.seat >= 0 && lead.seat !== this.near))) {
      change = lead.run !== run || this.near === undefined;
      this.want = lead.run; this.near = lead.seat >= 0 ? lead.seat : this.near;
    }
    // the seat: leave free what others on this train hold, if they sat first or their name comes first
    const avoid = seatsTaken(list.filter(p => p.spot.kind === 'seat' || p.name.toLowerCase() < mine.toLowerCase()), run);
    if (avoid.join() !== this.avoid.join()) { this.avoid = avoid; change = true; }
    if (change) this.onReplan();
  }

  /** While following: if the lead isn't on this departure any more, find where they are and go there. */
  private async follow(): Promise<void> {
    if (!this.lead || [...this.online.others.values()].some(x => x.next.name.toLowerCase() === this.lead!.toLowerCase())) return;
    const w = await this.online.find(this.lead);
    if (typeof w === 'string' || w.route !== this.route.id || w.slot === this.slot.index) return;
    save(JUMP_KEY, { route: w.route, slot: w.slot, run: w.run, seat: w.seat } satisfies Jump);
    location.reload();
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
