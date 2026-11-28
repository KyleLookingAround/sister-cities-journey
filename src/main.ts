// The page: joins the sim, the world and the panels. It draws the morning's departures from the seed (src/sim/day.ts),
// builds the scene, the world (src/render/world.ts) and the line (src/render/line.ts), puts the chosen train on its
// track, and runs the loop: the clock moves the journey on, the train and the passenger's eyes follow it, the sound
// and the HUD are told. The start screen sits over the live platform until Start. A reload carries on where it was
// (twin-towns-save-v1). For the checks and shots: window.__seed seeds it, window.__alter (or ?alter=1) forces the
// platform alteration, and window.__journey moves it about; data-sim="ready" goes on once the first frame is drawn.
import './ui/styles/tokens.css';
import './ui/styles/ride.css';
import * as THREE from 'three';
import routeJson from './data/routes/stockport-piccadilly.json';
import type { RouteDef } from './sim/types.ts';
import { blankSnapshot, frameXZ, hhmm, secs, SAVE_VERSION, type Journey, type JourneySave, type Snapshot } from './sim/journey.ts';
import { planDay, boardStatus, dayAnnouncements, type Plan } from './sim/day.ts';
import { freshSeed } from './sim/random.ts';
import { PLATFORM, type SeatPref } from './sim/units.ts';
import { Clock, type Rate } from './app/clock.ts';
import { loadPrefs, savePrefs, wantsShadows, pixelCap, type Prefs } from './app/prefs.ts';
import { load, save, drop, SAVE_KEY } from './app/storage.ts';
import { createScene } from './render/scene.ts';
import { Sky } from './render/sky.ts';
import { TrainView, PlatformPeople, type Ground } from './render/train.ts';
import { EyeRig } from './render/camera.ts';
import { Sound } from './render/sound.ts';
import { createWorld, type World } from './render/world.ts';
import { buildLine } from './render/line.ts';
import { h } from './ui/dom.ts';
import { buildStart } from './ui/start.ts';
import { buildHud, type HudInfo } from './ui/hud.ts';
import { buildBoard, calling } from './ui/board.ts';
import { arrivedSheet, creditsSheet, settingsSheet, ticketSheet } from './ui/sheets.ts';
import { Together, buildTogetherUi, loadMode } from './together.ts';

declare global {
  interface Window { __seed?: number; __alter?: boolean; __journey?: unknown; __view?: unknown; __frameT?: number }
}

const route = routeJson as unknown as RouteDef;
const prefs: Prefs = loadPrefs();
const saved = load<JourneySave>(SAVE_KEY);
// riding with others (src/together.ts): only when the player chose it; solo makes none and runs as it always has
const together = loadMode() === 'shared' ? new Together(route, s => planDay(route, s, { seat: prefs.seat }).plans) : null;
const resumable = !together && saved && saved.v === SAVE_VERSION && saved.route === route.id ? saved : null;
const params = new URLSearchParams(location.search);
const forceAlter = window.__alter ?? (params.has('alter') ? params.get('alter') !== '0' : undefined);
let seed = together ? together.slot.seed : typeof window.__seed === 'number' ? window.__seed >>> 0 : resumable?.seed ?? freshSeed();

// ---- the scene ----
const canvas = document.getElementById('gl') as HTMLCanvasElement;
const parts = createScene(canvas, { quality: prefs.quality, shadows: wantsShadows(prefs), pixelCap: pixelCap(prefs) });
const { renderer, scene, camera } = parts;
const origin = route.origin;
const sky = new Sky(scene, route.date, origin.lat, origin.lon);
// the sky's reflection, for the glass and the paint: the dome drawn once into an environment map
let env: THREE.Texture | null = null;
try {
  const envScene = new THREE.Scene(), envSky = new Sky(envScene, route.date, origin.lat, origin.lon);
  envSky.setClock(secs(route.start) + 600); envSky.update(new THREE.PerspectiveCamera(), 0);
  const pm = new THREE.PMREMGenerator(renderer); env = pm.fromScene(envScene, 0.02, 0.1, 6000).texture; pm.dispose();
} catch { env = null; }

let world: World | null = null;
try { world = createWorld(route, { quality: prefs.quality }); scene.add(world.group); } catch (e) { console.warn('the world could not be built', e); }
const flat = 40;
const ground: Ground = {
  heightAt: (x, z) => (world ? world.heightAt(x, z) : flat),
  railLevel: (x, z) => { const y = world ? world.railLevel(x, z) : flat; return Number.isFinite(y) ? y : flat; },
};
// the line reads the ground once (the viaduct's piers, the bridges' ends), so it waits for the start's tiles (a while at most)
const lineReady = Promise.race([world ? world.ready : Promise.resolve(), new Promise<void>(r => setTimeout(r, 20000))])
  .then(() => { try { scene.add(buildLine(route, ground)); } catch (e) { console.warn('the line could not be built', e); } });

// ---- the morning, the journey and the train ----
let plans: Plan[] = [], plan!: Plan, j!: Journey, train: TrainView | null = null;
const dayOpts = () => ({ seat: prefs.seat, ...(forceAlter !== undefined ? { alter: forceAlter } : {}), ...together?.dayOpts() });
let day = planDay(route, seed, dayOpts());
let sayDay = dayAnnouncements(route, day.day);
const people = new PlatformPeople(scene, 200);
const snap: Snapshot = blankSnapshot();
let T = 0;

function choose(id: string | undefined): void {
  if (together) id = together.pick(plans, id);
  const pick = plans.find(p => p.state.id === id && p.journey) ?? plans.filter(p => p.journey).sort((a, b) => a.journey!.start - b.journey!.start)[0]!;
  plan = pick; j = pick.journey!;
  train?.dispose();
  train = new TrainView(j.unit, env, wantsShadows(prefs)); scene.add(train.group);
  T = 0; nextSay = 0; nextDay = 0; arrivedShown = false;
  arrived.close();
  j.at(T, snap);
}
function replan(keepRun = true): void {
  const was = keepRun && plan ? plan.state.id : undefined;
  day = planDay(route, seed, dayOpts());
  sayDay = dayAnnouncements(route, day.day);
  plans = day.plans;
  choose(was);
}
plans = day.plans;

// ---- the panels ----
const ui = h('div', { class: 'ui' });
document.body.append(h('div', { class: 'vignette' }), ui);
const clock = new Clock();
const sound = new Sound(prefs.sound, prefs.volume);
const rig = new EyeRig(camera, canvas);
let started = false, showBoard = innerWidth >= 700, arrivedShown = false, nextSay = 0, nextDay = 0;

const credits = creditsSheet();
const start = buildStart({
  title: 'Twin Towns Express', route: 'Stockport to Manchester Piccadilly',
  when: new Date(route.date + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }) + ' · Stockport station',
  plans, seat: prefs.seat,
  pick: id => { choose(id); refreshStart(); },
  seatChange: (s: SeatPref) => { prefs.seat = s; savePrefs(prefs); replan(); refreshStart(); },
  start: () => begin(true), fresh: () => restart(), credits: () => credits.open(),
  extra: h('div', { class: 'together-slot' }),
});
function refreshStart(): void {
  // the board's rows belong to the plans they were built from: rebuild it when the plans change
  const fresh = buildBoard(plans, id => { choose(id); refreshStart(); });
  start.board.el.replaceWith(fresh.el); Object.assign(start.board, fresh);
  start.board.update(j.start + T, plan.state.id);
}
const hud = buildHud({
  rate: r => { if (together && !together.canSpeed()) return; clock.rate = r; tick(); },
  skip: () => skip(),
  ticket: () => ticket.open(), settings: () => settings.open(), board: () => { showBoard = !showBoard; tick(); },
});
let mini = buildBoard(plans, null, true);
const ticket = ticketSheet({ from: route.places[railLeg().from]?.name ?? 'Stockport', to: 'Manchester Stns', date: route.date, number: `TTE ${String(seed % 100000).padStart(5, '0')} ${route.date.slice(8, 10)}${route.date.slice(5, 7)}` });
const settings = settingsSheet(prefs, {
  sound: v => { prefs.sound = v; savePrefs(prefs); sound.setOn(v); },
  volume: v => { prefs.volume = v; savePrefs(prefs); sound.setVolume(v); },
  quality: q => { if (q === prefs.quality) return; prefs.quality = q; savePrefs(prefs); persist(); location.reload(); },
  restart: () => restart(),
});
const arrived = arrivedSheet(() => restart());
ui.append(start.el, hud.el, ticket.el, settings.el, credits.el, arrived.el);
const account = buildTogetherUi(together, ui);
start.el.querySelector('.together-slot')?.replaceWith(account.start);
settings.el.querySelector('.credits')?.before(account.settings);
if (together) { together.onReplan = () => { replan(); refreshStart(); }; }
function railLeg() { return route.legs.find(l => l.kind === 'rail')!; }

// ---- resuming, starting, skipping ----
if (resumable) { choose(resumable.run); T = Math.max(0, Math.min(resumable.t, j.tArrived)); start.setResume(T > 1); nextSay = j.announcements.findIndex(a => a.t > T); } else choose(undefined);
refreshStart();

function begin(withSound: boolean): void {
  if (started) return;
  started = true; start.hide(); hud.show(true);
  if (withSound && prefs.sound) sound.start();
  mini = buildBoard(plans, null, true); hud.mini.replaceChildren(mini.el);
  skipSays(); tick();
}
function restart(): void {
  if (together) { location.reload(); return; }   // with others: the next shared departure
  seed = freshSeed(); drop(SAVE_KEY);
  arrived.close(); sound.stopSpeech();
  started = false; replan(false); start.setResume(false); refreshStart();
  hud.show(false); start.show();
}
function jumpTo(t: number): void { if (together && !together.canSpeed()) return; T = Math.max(0, Math.min(t, j.tArrived + 300)); sound.stopSpeech(); skipSays(); }
function skip(): void {
  const s = j.skip(T);
  // with others on the public clock, Skip hops to an earlier departure at the matching point (src/together.ts)
  if (s && together && !together.canSpeed()) together.hop(j, T, s.t); else if (s) jumpTo(s.t);
  tick();
}
/** After a jump, nothing that's already been said is said again. */
function skipSays(): void {
  nextSay = j.announcements.findIndex(a => a.t > T); if (nextSay < 0) nextSay = j.announcements.length;
  nextDay = sayDay.findIndex(a => a.clock > j.start + T); if (nextDay < 0) nextDay = sayDay.length;
}
function persist(): void { if (started && !together) save(SAVE_KEY, { v: SAVE_VERSION, route: route.id, run: plan.state.id, seed, seat: prefs.seat, alter: forceAlter ?? null, t: T } satisfies JourneySave); }

// ---- the HUD's words ----
const info: HudInfo = { snap, line1: '', line2: '', status: null, skip: null, notice: '', toast: '', rate: 1, board: false, boardOpen: false };
function tick(): void {
  const st = plan.state, clockNow = j.start + T, first = j.stops[0]!, svc = j.leg.service;
  const onPlatform = snap.phase === 'waiting' || snap.phase === 'arriving' || snap.phase === 'boarding';
  if (onPlatform) {
    info.line1 = `${st.dep.slice(0, 5)} ${svc.headsign}`;
    info.line2 = `Plat ${first.platform ?? '–'} · ${j.unit.cars} coaches · ${calling(plan)}`;
    info.status = boardStatus(st, clockNow);
  } else if (snap.phase === 'seated') {
    const nx = j.stops[snap.next] ?? j.stops[j.stops.length - 1]!, rest = j.stops.slice(snap.next + 1).map(s => s.name);
    info.line1 = snap.at >= 0 ? nx.name : `Next: ${nx.name}`;
    info.line2 = rest.length ? `Then ${rest.length > 1 ? rest.slice(0, -1).join(', ') + ' and ' + rest[rest.length - 1] : rest[0]}` : 'This train terminates here';
    const exp = j.start + nx.arr;
    info.status = snap.delay >= 60 ? { text: `Exp ${hhmm(exp)}`, late: true } : { text: 'On time', late: false };
  } else {
    const end = j.stops[j.stops.length - 1]!;
    info.line1 = end.name; info.line2 = snap.phase === 'arrived' ? 'This train terminates here' : 'Please take all your belongings'; info.status = null;
  }
  const alt = j.alteration;
  info.notice = alt && T >= alt.t && T < first.arr ? `<b>Platform alteration</b> · now platform ${alt.to}` : j.hold && T >= j.hold.from && T < j.hold.to + 5 ? `Held at a red signal outside ${j.stops[j.stops.length - 1]!.name}` : '';
  info.skip = j.skip(T)?.name ?? null;
  info.toast = started && rig.moves === 0 && T < 25 && !snap.caption ? 'Drag to look round' : '';
  info.rate = clock.rate; info.board = onPlatform; info.boardOpen = showBoard;
  hud.update(info);
  if (onPlatform) mini.update(clockNow, plan.state.id);
  if (snap.phase === 'arrived' && !arrivedShown && T > j.tArrived + 1.5) {
    arrivedShown = true;
    const end = j.stops[j.stops.length - 1]!, mins = Math.round((end.arr - first.dep) / 60), late = Math.round((end.arr - end.ttArr) / 60);
    arrived.set(end.name, hhmm(j.start + end.arr), `${mins} minutes from ${first.name} · ${late >= 1 ? `${late} min late` : 'on time'}`);
    arrived.open(); drop(SAVE_KEY);
  }
}

// ---- the loop ----
const tmpV = new THREE.Vector3(), DEG = Math.PI / 180;
let lastDoors = 0, lastBeep = false, braked = false, hudAcc = 0, saveAcc = 0, peopleAcc = 1, skyAcc = 1, drawn = false, idle = 0;
const place = (frame: number, u: number, v: number, out: THREE.Vector3) => {
  const f = j.frames[frame] ?? j.frames[0]!, p = frameXZ(f, u, v);
  out.set(p.x, ground.railLevel(p.x, p.z) + PLATFORM, p.z); return p;
};

function frame(now: number): void {
  requestAnimationFrame(frame);
  const real = clock.real(window.__frameT ?? now);
  const dt = started ? clock.sim(real) : 0;
  if (together && !together.canSpeed() && clock.rate !== 1) clock.rate = 1;   // the public world runs at true pace
  T = together ? together.t(j, Math.min(T + dt, j.tArrived + 300)) : Math.min(T + dt, j.tArrived + 300);
  if (together?.takeJump()) { sound.stopSpeech(); skipSays(); }
  j.at(T, snap);
  const tv = train!;
  // the train, its doors and who's aboard
  tv.group.visible = snap.visible;
  tv.place(j.track, snap.s, ground, camera.position);
  tv.setDoors(snap.doors, snap.doorSide); tv.riders(j, T);
  peopleAcc += real; if (peopleAcc > 0.1 || dt > 1) { peopleAcc = 0; people.update(j, T, place); }
  // the eyes: a natural look for each place, kept where the player leaves it
  const p = snap.pax, seat = j.seats[j.seat]!;
  const placeName = p.where === 'world' || snap.phase === 'boarding' || snap.phase === 'alighting' ? 'walk' : snap.phase === 'seated' ? 'seated' : snap.phase === 'arrived' ? 'arrived' : 'platform';
  const side = j.frames[p.frame]?.side === 'right' ? 1 : -1;
  const rest = placeName === 'platform' ? { yaw: side * 70 * DEG, pitch: -2 * DEG } : placeName === 'seated' ? { yaw: -Math.sign(seat.v) * seat.facing * (seat.byWindow ? 30 : 50) * DEG, pitch: -6 * DEG } : { yaw: 0, pitch: -4 * DEG };
  rig.settle(placeName, rest);
  if (!started) { idle += real; if (rig.moves === 0) rig.setLook(rest.yaw + Math.sin(idle * 0.12) * 0.12, rest.pitch); }
  const car = tv.cars[j.car]!;
  rig.update(p, j.frames, car.group, car.mid, j.unit.floor, ground, snap.v, real);
  // the sky, the sun, the fog, the world round the camera
  skyAcc += real; if (skyAcc > 1 || dt > 2) { skyAcc = 0; sky.setClock(snap.clock); }
  sky.update(camera, real);
  parts.setSun(sky.dir, camera.position, sky.daylight);
  parts.fog.color.copy(sky.horizon); (scene.background as THREE.Color).copy(sky.horizon);
  if (world) {
    const d = j.track.at(Math.max(0, Math.min(j.track.length, snap.s)));
    const along = p.where === 'train' || snap.phase === 'waiting' || snap.phase === 'arriving';
    world.update(camera.position.x, camera.position.z, along ? d.dx : rig.forward.x, along ? d.dz : rig.forward.z);
  }
  // the subway: dark while out of sight
  hud.fade(p.fade, snap.caption);
  parts.resize();
  together?.frame({ j, run: plan.state.id, snap, train: tv, ground, scene, camera, forward: rig.forward, ui, real, rate: clock.rate });
  renderer.render(scene, camera);
  if (!drawn) { drawn = true; document.documentElement.dataset.sim = 'ready'; }
  if (!started) return;

  // what's heard
  const inside = p.where === 'train';
  tmpV.copy(car.group.position);
  const f = snap.feature >= 0 ? j.leg.features[snap.feature] : null;
  sound.update({ speed: snap.v, accel: snap.a, inside, viaduct: f?.kind === 'viaduct', dist: inside ? 0 : tmpV.distanceTo(camera.position), station: snap.phase !== 'seated' || snap.doors > 0, rate: clock.rate }, real);
  if (snap.doors > 0 && lastDoors === 0 && dt < 2) sound.doors(true, inside);
  if (snap.doors < lastDoors && lastDoors >= 0.999 && dt < 2) sound.doors(false, inside);
  if (snap.beeping && !lastBeep && dt < 2) sound.beep(3.2 / clock.rate);
  lastDoors = snap.doors; lastBeep = snap.beeping;
  if (snap.v < 4 && snap.v > 0.3 && snap.a < -0.3 && !braked) { braked = true; sound.brakes(); }
  if (snap.v > 6) braked = false;
  // what's said: each announcement as its moment passes (not those a skip jumped over)
  while (nextSay < j.announcements.length && j.announcements[nextSay]!.t <= T) {
    const a = j.announcements[nextSay++]!;
    if (T - a.t < 4 * clock.rate) sound.announce(a, clock.rate);
  }
  const onStation = snap.phase !== 'seated' && snap.phase !== 'alighting' && snap.phase !== 'arrived';
  while (nextDay < sayDay.length && sayDay[nextDay]!.clock <= j.start + T) {
    const a = sayDay[nextDay++]!;
    if (onStation && j.start + T - a.clock < 4 * clock.rate) sound.announce({ t: T, lang: a.lang, text: a.text, where: 'platform', operator: '' }, clock.rate);
  }
  hudAcc += real; if (hudAcc > 0.25) { hudAcc = 0; tick(); }
  saveAcc += real; if (saveAcc > 3) { saveAcc = 0; persist(); }
}
requestAnimationFrame(frame);
addEventListener('pagehide', persist);
addEventListener('resize', () => parts.resize());

// ---- for the checks and shots ----
window.__journey = {
  get t() { return T; }, get phase() { return snap.phase; }, get seed() { return seed; }, get run() { return plan.state.id; }, get rate() { return clock.rate; },
  get duration() { return j.tArrived; }, get alteration() { return j.alteration; }, get unit() { return j.unit.name; },
  snapshot: () => ({ ...snap, pax: { ...snap.pax } }),
  events: () => j.events.map(e => ({ ...e })),
  runs: () => plans.map(p => ({ id: p.state.id, dep: p.state.dep, status: boardStatus(p.state, j.start).text, arrives: p.arrives ? hhmm(p.arrives) : null, cancelled: !p.journey })),
  stops: () => j.stops.map(s => ({ id: s.id, name: s.name, arr: s.arr, dep: s.dep, platform: s.platform })),
  begin: (withSound = false) => begin(withSound),
  choose: (id: string) => { choose(id); refreshStart(); },
  skip, jumpTo,
  /** Jump to a few seconds before an event (by id or name), or `offset` seconds from it. */
  jumpToEvent: (key: string, offset?: number) => { const e = j.events.find(e => e.id === key || e.name === key); if (e) jumpTo(offset === undefined ? e.land : e.t + offset); return !!e; },
  setRate: (r: Rate) => { clock.rate = r; },
  pause: (v = true) => { clock.paused = v; },
  look: (yawDeg: number, pitchDeg = 0) => rig.setLook(yawDeg * DEG, pitchDeg * DEG),
  hud: () => ({ ...info, snap: undefined }),
};
window.__view = {
  ready: lineReady,
  stats: () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, world: world?.stats() ?? null }),
  heard: () => ({ ...sound.heard }),
  where: () => { const c = train!.cars[j.car]!; return { cam: camera.position.toArray(), car: c.group.position.toArray(), rot: c.group.rotation.toArray(), inside: c.inside[0]!.visible, visible: train!.group.visible, pax: { ...snap.pax }, fov: camera.fov }; },
};
