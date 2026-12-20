// Things to do from your seat, joined up: the camera and its viewfinder, the album, the ticket and the guard who comes
// to check it, the local secrets noticed by looking (or photographing, or hearing), and the journal they all go into.
// The page (src/main.ts) makes one, tells it each new journey, calls it once a frame after the eyes are placed and
// again after the frame is drawn, tells it what's announced, and asks it whether Skip should stop for the guard. Its
// buttons join the HUD's tools. Finding a secret is quiet: a small chime, a word by the journal button, and a line in
// the journal. Nothing here changes the journey.
import * as THREE from 'three';
import { h, text, SEAT_ICON } from './dom.ts';
import { buildViewfinder, grab, type Zoom } from './camera.ts';
import { buildAlbum } from './album.ts';
import { buildJournal } from './journal.ts';
import { buildTicket, type TicketInfo } from './ticket.ts';
import { Noticer, spotsFor, viewWords, type Eye, type Spot } from '../sim/secrets.ts';
import { planGuard, guardAt, guardLeaves, type GuardPlan, type GuardPose } from '../sim/guard.ts';
import { hhmm, type Journey, type Snapshot } from '../sim/journey.ts';
import type { RouteDef } from '../sim/types.ts';
import { addPhoto, listPhotos, type Photo } from '../app/album.ts';
import { pageFor, findPage, everFound, noteFound, noteTicket, noteArrived, noteDaily, type JournalPage } from '../app/journal.ts';
import { GuardView } from '../render/people/guard.ts';
import { Sfx } from '../render/sound/sfx.ts';
import './styles/aboard.css';

export interface AboardDeps {
  route: RouteDef; ui: HTMLElement; tools: HTMLElement;
  camera: THREE.PerspectiveCamera; canvas: HTMLCanvasElement;
  heightAt(x: number, z: number): number;
  sound(): boolean; volume(): number;
  rate(): number; setRate(r: 1): void;
  weather(): string;
  /** This ride's address, for "Share this journey" on the ticket (src/app/share.ts). */
  share?(): string;
  ticket: TicketInfo;
}

const OPERATOR_CODE: Record<string, string> = { Northern: 'NT', 'Avanti West Coast': 'VT', CrossCountry: 'XC' };

export function buildAboard(d: AboardDeps) {
  const sfx = new Sfx(d.sound, d.volume);
  const album = buildAlbum(), journal = buildJournal(d.route), ticket = buildTicket(d.ticket, d.share);
  const vf = buildViewfinder({ shoot: () => shoot(), close: () => vf.close(), album: () => { vf.close(); void album.show(id); }, zoom: (z: Zoom) => { zoom = z; } });
  const btn = (label: string, icon: string, on: () => void) => h('button', { class: 'btn icon seat-btn', type: 'button', 'aria-label': label, title: label, html: icon, onclick: on });
  const camBtn = btn('Camera', SEAT_ICON.camera, () => { vf.open(); });
  const jBtn = btn('Journal', SEAT_ICON.journal, () => { jBtn.classList.remove('news'); ticket.close(); void journal.show(id); });
  d.tools.append(camBtn, jBtn);
  const ticketBtn = d.tools.querySelector<HTMLButtonElement>('[aria-label="Ticket"]');
  // the guard's words, written under them as they're said, and the word when a secret is noticed
  const said = h('div', { class: 'panel said', hidden: true, role: 'status' }), saidText = h('q', {}), showBtn = h('button', { class: 'btn primary', type: 'button', onclick: () => ticket.open() }, 'Show ticket');
  said.append(saidText, showBtn);
  const whisper = h('div', { class: 'whisper', 'aria-live': 'polite' });
  d.ui.append(vf.el, album.el, journal.el, ticket.el, said, whisper);
  ticket.onShow = () => show();

  let j: Journey | null = null, id = '', page: JournalPage | null = null, run = '', seed = 0;
  let noticer: Noticer | null = null, plan: GuardPlan | null = null, shownAt: number | null = null, guard: GuardView | null = null, planRev = 0;
  let zoom: Zoom = 1, shotPending = false, lastT = 0, lookAcc = 0, asked = false, thanked = false, whisperUntil = 0, arrivedNoted = false, started = false;
  const pose: GuardPose = { visible: false, u: 0, v: 0, yaw: 0, walking: false, phase: 'away' };
  const eye: Eye = { x: 0, y: 0, z: 0, fx: 0, fy: 0, fz: -1, fov: 60, aspect: 1, inTrain: false, s: 0, dx: 0, dz: -1 };
  const fwd = new THREE.Vector3();
  let snapNow: Snapshot | null = null;

  /** The journal's page for this journey, made the first time there's something to write. */
  const thePage = (): JournalPage => {
    if (!page && j) {
      const svc = j.leg.service, first = j.stops[0]!, last = j.stops[j.stops.length - 1]!;
      page = pageFor({ id, route: d.route.id, run, seed, date: d.route.date, train: `${first.call.dep?.slice(0, 5) ?? hhmm(j.start)} ${svc.operator} to ${svc.headsign}`, from: first.name, to: d.ticket.to }); void last;
    }
    return page!;
  };

  function found(spots: Spot[], s: number, clock: number): void {
    if (!spots.length) return;
    for (const sp of spots) noteFound(thePage(), { id: sp.id, name: sp.name, text: sp.text, s, clock });
    sfx.chime();
    text(whisper, spots.map(x => x.name).join(' · ')); whisper.classList.add('on'); whisperUntil = performance.now() + 3800;
    jBtn.classList.add('news');
  }

  function show(): void {
    if (!j || !plan || shownAt !== null) return;
    shownAt = Math.max(lastT, plan.tReach);
    const code = OPERATOR_CODE[plan.operator] ?? plan.operator.slice(0, 2).toUpperCase(), hm = hhmm(j.start + shownAt);
    sfx.clip(); ticket.stamp(code, hm, true); noteTicket(thePage(), code, j.start + shownAt);
    said.hidden = true; ticketBtn?.classList.remove('asked');
    setTimeout(() => ticket.close(), 1600);
  }

  async function refreshThumb(): Promise<void> {
    const ps = await listPhotos(id), p = ps[ps.length - 1];
    vf.thumb(p ? URL.createObjectURL(p.jpeg) : null);
  }

  /** The station the passenger is at, for a caption: stood at a call, or on the platform before and after. */
  function stopOf(snap: Snapshot): { name: string; platform: string | null } | null {
    if (!j || snap.pax.where === 'world') return null;
    if (snap.at >= 0) { const st = j.stops[snap.at]!; return { name: st.name, platform: st.platform }; }
    if (snap.phase === 'waiting' || snap.phase === 'arriving' || snap.phase === 'boarding') return { name: j.stops[0]!.name, platform: j.frames[snap.pax.frame]?.platform ?? j.stops[0]!.platform };
    if (snap.phase === 'alighting' || snap.phase === 'arrived') { const st = j.stops[j.stops.length - 1]!; return { name: st.name, platform: st.platform }; }
    return null;
  }

  function shoot(): void { if (!shotPending && j) { shotPending = true; sfx.shutter(); } }

  function fillEye(snap: Snapshot): void {
    d.camera.getWorldDirection(fwd);
    eye.x = d.camera.position.x; eye.y = d.camera.position.y; eye.z = d.camera.position.z;
    eye.fx = fwd.x; eye.fy = fwd.y; eye.fz = fwd.z; eye.fov = d.camera.fov; eye.aspect = d.camera.aspect || 1;
    eye.inTrain = snap.pax.where === 'train'; eye.s = snap.s;
    if (j) { const p = j.track.at(Math.max(0, Math.min(j.track.length, snap.s))); eye.dx = p.dx; eye.dz = p.dz; }
  }

  return {
    /** Ridden as the Daily journey: the journal's page gets its stamp, with the day of the streak. */
    daily(day: number): void { noteDaily(thePage(), day); },
    /** A new journey (or the same one resumed): reset the secrets, the guard, the ticket and the journal's page. */
    journey(nj: Journey, runId: string, sd: number): void {
      j = nj; run = runId; seed = sd; id = `${d.route.id}:${runId}:${sd}`; page = findPage(id);
      noticer = new Noticer(spotsFor(d.route, nj.leg), everFound());
      plan = planGuard(nj); planRev = nj.revision; shownAt = null; asked = false; thanked = false; arrivedNoted = false;
      guard?.dispose(); guard = plan ? new GuardView(plan.operator, nj.unit.floor) : null;
      ticket.reset(d.ticket); said.hidden = true; ticketBtn?.classList.remove('asked');
      // resumed after the ticket was checked: it stays clipped, and the guard has been
      if (page?.ticket.checked) { ticket.stamp(page.ticket.by, hhmm(page.ticket.clock), false); if (plan) shownAt = plan.tReach; }
      void refreshThumb();
    },
    /** The journey's begun (Start): the page can be written from now. */
    started(): void { started = true; },
    stopped(): void { started = false; vf.close(); },
    /** Each frame, after the eyes are placed: the viewfinder's zoom, the guard, and what's being looked at. */
    frame(T: number, snap: Snapshot, real: number, carGroup: (k: number) => THREE.Object3D | null): void {
      lastT = T; snapNow = snap;
      if (vf.isOpen() && zoom !== 1) { d.camera.fov = d.camera.fov / zoom; d.camera.updateProjectionMatrix(); }
      if (!j) return;
      // the guard, planned again when the passenger moves (they come to where the passenger is now)
      if (j.revision !== planRev) {
        planRev = j.revision; plan = planGuard(j);
        if (plan && !guard) guard = new GuardView(plan.operator, j.unit.floor);
        if (!plan && guard) { guard.dispose(); guard = null; }
      }
      if (plan && guard) {
        const car = carGroup(plan.car);
        if (car && guard.group.parent !== car) car.add(guard.group);
        guardAt(plan, T, shownAt, pose);
        guard.update(pose, j.unit.floor, real, d.camera.position);
        if (started && pose.phase === 'asking' && !asked && T - plan.tReach < 8) {
          asked = true;
          if (d.rate() > 1) d.setRate(1);
          sfx.speak(plan.ask, plan.lang);
          text(saidText, plan.ask); said.hidden = false; ticketBtn?.classList.add('asked'); ticket.asking(true, plan.ask);
        }
        if (pose.phase === 'asking' && asked && said.hidden && shownAt === null && !ticket.isOpen()) { said.hidden = false; }
        if (pose.phase !== 'asking' && asked && !said.hidden && shownAt === null) { said.hidden = true; ticketBtn?.classList.remove('asked'); ticket.asking(false, ''); }
        if (shownAt !== null && !thanked && T >= shownAt + 1.2 && T < shownAt + 10 && started) { thanked = true; sfx.speak(plan.thanks, plan.lang); }
      }
      if (whisperUntil && performance.now() > whisperUntil) { whisper.classList.remove('on'); whisperUntil = 0; }
      if (!started) return;
      if (snap.phase === 'arrived' && !arrivedNoted && T > j.tArrived) { arrivedNoted = true; noteArrived(thePage(), j.start + j.tArrived); }
      // noticing, ten times a second, while the passenger can see
      lookAcc += real;
      if (lookAcc >= 0.1 && noticer && snap.pax.fade < 0.5) {
        fillEye(snap);
        found(noticer.look(eye, lookAcc, d.heightAt), snap.s, snap.clock);
        if (vf.isOpen()) {
          const w = viewWords(d.route, j.leg, eye, stopOf(snap), [], d.heightAt);
          vf.label(w.where, w.facing);
        }
        lookAcc = 0;
      }
    },
    /** Straight after the frame is drawn: take the photograph if the shutter was pressed. */
    afterRender(): void {
      if (!shotPending || !j || !noticer || !snapNow) return;
      shotPending = false;
      const snap = snapNow, jj = j, n = noticer;
      fillEye(snap);
      const seen = n.photograph(eye, d.heightAt);
      const words = viewWords(d.route, jj.leg, eye, stopOf(snap), seen, d.heightAt);
      const rect = vf.isOpen() ? vf.frame() : d.canvas.getBoundingClientRect();
      vf.flash();
      const fresh = n.take(seen);
      const s = snap.s, clock = snap.clock;
      void grab(d.canvas, rect).then(async g => {
        if (!g) return;
        const p: Photo = { id: `${id}:${Date.now().toString(36)}`, journey: id, clock, date: d.route.date, s, where: words.where, facing: words.facing, inFrame: words.inFrame, weather: d.weather(), secrets: seen.map(x => x.id), w: g.w, h: g.h, jpeg: g.jpeg, taken: Date.now() };
        thePage();
        await addPhoto(p);
        found(fresh, s, clock);
        vf.thumb(URL.createObjectURL(g.jpeg));
      });
    },
    /** An announcement played: its words may find a secret (only when spoken, not at the fastest rates). */
    heard(words: string, rate: number): void {
      if (!started || !noticer || !j || rate > 4) return;
      found(noticer.hear(words), snapNow?.s ?? 0, snapNow?.clock ?? 0);
    },
    /** Where Skip should land instead, so it doesn't jump past the guard asking for the ticket. */
    skipStop(T: number, next: { t: number; name: string } | null): { t: number; name: string } | null {
      if (!plan || shownAt !== null || !next) return next;
      const at = plan.tReach - 6;
      return T < at - 0.5 && next.t > plan.tReach ? { t: at, name: 'Ticket check' } : next;
    },
    openTicket(): void { ticket.open(); },
    closeAll(): void { vf.close(); album.close(); journal.close(); ticket.close(); },
    /** For the checks and shots. */
    debug: {
      get plan() { return plan; }, get shown() { return shownAt; }, get found() { return noticer ? [...noticer.found] : []; },
      get spots() { return noticer?.spots.map(s => ({ id: s.id, how: s.how, x: s.x, z: s.z, from: s.from, to: s.to })) ?? []; },
      heard: () => ({ ...sfx.heard }),
      camera: (open = true) => (open ? vf.open() : vf.close()),
      shoot, show,
      album: () => album.show(id), journal: () => { ticket.close(); return journal.show(id); }, ticket: () => ticket.open(),
      guardPose: () => ({ ...pose }),
      get id() { return id; }, get zoom() { return zoom; },
    },
  };
}

export type Aboard = ReturnType<typeof buildAboard>;
