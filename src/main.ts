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
import { blankSnapshot, hhmm, secs, SAVE_VERSION, type Journey, type JourneySave, type Snapshot } from './sim/journey.ts';
import { planDay, boardStatus, dayAnnouncements, type Plan } from './sim/day.ts';
import { freshSeed } from './sim/random.ts';
import type { SeatPref } from './sim/units.ts';
import { Clock, type Rate } from './app/clock.ts';
import { loadPrefs, savePrefs, wantsShadows, pixelCap, type Prefs } from './app/prefs.ts';
import { load, save, drop, SAVE_KEY } from './app/storage.ts';
import { createScene } from './render/scene.ts';
import { Sky } from './render/sky.ts';
import { TrainView, type Ground } from './render/train.ts';
import { CrowdView } from './render/crowd.ts';
import { EyeRig } from './render/camera.ts';
import { OutsideRig, type Preset } from './render/outside.ts';
import { Sound } from './render/sound.ts';
import { createWorld, type World } from './render/world.ts';
import { buildLine } from './render/line.ts';
import { h } from './ui/dom.ts';
import { buildStart } from './ui/start.ts';
import { buildHud, type HudInfo } from './ui/hud.ts';
import { buildBoard, calling } from './ui/board.ts';
import { arrivedSheet, creditsSheet, settingsSheet } from './ui/sheets.ts';
import { buildAboard } from './ui/aboard.ts';
import { routeAt, WHENS, type When } from './sim/timeofday.ts';
import { drawWeather, weatherWords, WEATHER_CHOICES, type WeatherChoice } from './sim/weather.ts';
import { buildLanes, drawTraffic, planObstacles, trafficAt, meetings, boardOthers, PLAN_STAND, type TrafficTrain } from './sim/traffic.ts';
import { TrafficView, modelKey, liveryOf, type Mover } from './render/traffic.ts';
import { WeatherView } from './render/weather.ts';

declare global {
  interface Window { __seed?: number; __alter?: boolean; __journey?: unknown; __view?: unknown; __frameT?: number; __when?: When; __weather?: WeatherChoice }
}

const prefs: Prefs = loadPrefs();
// the route as it runs at the time of day chosen (src/sim/timeofday.ts): every time in it moved by whole hours
const baseRoute = routeJson as unknown as RouteDef;
if (window.__when) prefs.when = window.__when;
if (window.__weather) prefs.weather = window.__weather;
let route = routeAt(baseRoute, prefs.when);
const saved = load<JourneySave>(SAVE_KEY);
const resumable = saved && saved.v === SAVE_VERSION && saved.route === route.id ? saved : null;
const params = new URLSearchParams(location.search);
const forceAlter = window.__alter ?? (params.has('alter') ? params.get('alter') !== '0' : undefined);
let seed = typeof window.__seed === 'number' ? window.__seed >>> 0 : resumable?.seed ?? freshSeed();

// ---- the scene ----
const canvas = document.getElementById('gl') as HTMLCanvasElement;
const parts = createScene(canvas, { quality: prefs.quality, shadows: wantsShadows(prefs), pixelCap: pixelCap(prefs) });
const { renderer, scene, camera } = parts;
const origin = route.origin;
const sky = new Sky(scene, route.date, origin.lat, origin.lon);
// the day's weather (src/sim/weather.ts), from the seed and the date's climate, or as chosen
let weather = drawWeather(seed, route.date, secs(route.start), prefs.weather);
const cloudOf = () => (weather.kind === 'fog' ? 1 : weather.cloud);
sky.setCloud(cloudOf()); sky.setClock(secs(route.start));
// the sky's reflection, for the glass and the paint: the dome drawn once into an environment map
function makeEnv(): THREE.Texture | null {
  try {
    const envScene = new THREE.Scene(), envSky = new Sky(envScene, route.date, origin.lat, origin.lon);
    envSky.setClock(secs(route.start) + 600); envSky.setCloud(cloudOf()); envSky.update(new THREE.PerspectiveCamera(), 0);
    const pm = new THREE.PMREMGenerator(renderer), t = pm.fromScene(envScene, 0.02, 0.1, 6000).texture; pm.dispose(); return t;
  } catch { return null; }
}
let env: THREE.Texture | null = makeEnv();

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
// the other trains on the line (src/sim/traffic.ts), and the weather and the night (src/render/weather.ts)
const lanes = buildLanes(route);
const traffic = new TrafficView(env); scene.add(traffic.group);
const weatherView = new WeatherView(scene, parts, route, ground, weather, env, prefs.quality);
let trains: TrafficTrain[] = [];
let day = planDay(route, seed, { seat: prefs.seat, ...(forceAlter !== undefined ? { alter: forceAlter } : {}) });
let sayDay = dayAnnouncements(route, day.day);
let people: CrowdView | null = null;
const snap: Snapshot = blankSnapshot();
let T = 0;

function choose(id: string | undefined): void {
  const pick = plans.find(p => p.state.id === id && p.journey) ?? plans.filter(p => p.journey).sort((a, b) => a.journey!.start - b.journey!.start)[0]!;
  plan = pick; j = pick.journey!;
  train?.dispose();
  train = new TrainView(j.unit, env, wantsShadows(prefs)); scene.add(train.group);
  weatherView.hookTrain(train.glass, train.paint);
  people?.dispose();
  people = new CrowdView(scene, j.passengers, j.unit, ground, { quality: prefs.quality, pointAt: j.events.find(e => e.id === 'feature:stockport-viaduct')?.t });
  setMovers();
  T = 0; nextSay = 0; nextDay = 0; arrivedShown = false;
  arrived.close();
  j.at(T, snap);
  aboard.journey(j, pick.state.id, seed);
}
function replan(keepRun = true): void {
  const was = keepRun && plan ? plan.state.id : undefined;
  day = planDay(route, seed, { seat: prefs.seat, ...(forceAlter !== undefined ? { alter: forceAlter } : {}) });
  sayDay = dayAnnouncements(route, day.day);
  plans = day.plans;
  drawTrains();
  choose(was);
}
plans = day.plans;
/** The day's other trains, kept clear of the trains the passenger can choose. */
function drawTrains(): void { const t0 = secs(route.start); trains = drawTraffic(route, seed, t0, t0 + 2400, lanes, planObstacles(plans)); }
drawTrains();
/** Everything to draw but the passenger's own train: the traffic on its lanes, and the trains not chosen on their runs. */
function setMovers(): void {
  const ms: Mover[] = trains.map(tr => ({ id: tr.id, model: modelKey(tr.unit, tr.livery), cars: tr.cars, path: lanes.get(tr.lane)!, dir: tr.dir, at: (c: number, o: { s: number; v: number; on: boolean }) => { trafficAt(tr, c, o); } }));
  for (const p of plans) {
    const pj = p.journey; if (!pj || p === plan) continue;
    const tmp = { s: 0, v: 0, a: 0 };
    ms.push({ id: 'plan:' + p.state.id, model: modelKey(pj.leg.service.unit, liveryOf(pj.leg.service.operator)), cars: pj.unit.cars, path: { track: pj.track, chain: (s: number) => s }, dir: 1,
      at: (c, o) => { const t = c - pj.start; o.on = t >= pj.tSeen && t <= pj.tArrived + PLAN_STAND; pj.train(t, tmp); o.s = tmp.s; o.v = tmp.v; } });
  }
  traffic.setMovers(ms);
}
/** A new time of day or weather from the start screen: the route's times, the day, the sky and its reflection. */
function setSky(when: string, choice: string): void {
  const w = WHENS.find(x => x.id === when)?.id ?? prefs.when, c = WEATHER_CHOICES.find(x => x[0] === choice)?.[0] ?? prefs.weather;
  const moved = w !== prefs.when;
  prefs.when = w; prefs.weather = c; savePrefs(prefs);
  if (moved) { route = routeAt(baseRoute, w); replan(); }
  weather = drawWeather(seed, route.date, secs(route.start), prefs.weather); weatherView.setWeather(weather);
  sky.setCloud(cloudOf()); sky.setClock(j.start + T);
  const old = env; env = makeEnv();
  if (train) { train.glass.envMap = env; train.glass.needsUpdate = true; for (const m of train.paint) { m.envMap = env; m.needsUpdate = true; } }
  traffic.setEnv(env); weatherView.setEnv(env); old?.dispose();
  start.setSky(skyWords()); refreshStart();
}
/** The other trains on Stockport's board: the next few leaving in the quarter of an hour from the start. */
const others = (n: number) => { const t0 = secs(route.start); return boardOthers(route, trains, railLeg().from).filter(o => o.exp >= t0 && o.dep < t0 + 900).slice(0, n); };
const skyWords = () => `${WHENS.find(x => x.id === prefs.when)?.name ?? ''} · ${weatherWords(weather)}`;

// ---- the panels ----
const ui = h('div', { class: 'ui' });
document.body.append(h('div', { class: 'vignette' }), ui);
const clock = new Clock();
const sound = new Sound(prefs.sound, prefs.volume);
const rig = new EyeRig(camera, canvas);
const outside = new OutsideRig(); rig.outside = outside;
rig.prefs.sens = prefs.lookSens; rig.prefs.invert = prefs.lookInvert; rig.gyro = prefs.gyro;
const setOutside = (on: boolean) => { outside.set(on); hud.setView(on); hud.setFree(outside.free); };
rig.onView = () => setOutside(!outside.on);
rig.onPreset = k => { hud.setLook(k); hud.setFree(outside.free); };
let started = false, showBoard = innerWidth >= 700, arrivedShown = false, nextSay = 0, nextDay = 0;

const credits = creditsSheet();
const start = buildStart({
  title: 'Twin Towns Express', route: 'Stockport to Manchester Piccadilly',
  when: new Date(route.date + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }) + ' · Stockport station',
  plans, seat: prefs.seat,
  pick: id => { choose(id); refreshStart(); },
  seatChange: (s: SeatPref) => { prefs.seat = s; savePrefs(prefs); replan(); refreshStart(); },
  start: () => begin(true), fresh: () => restart(), credits: () => credits.open(),
  sky: { whens: WHENS.map(w => [w.id, w.name] as [string, string]), when: prefs.when, weathers: WEATHER_CHOICES, weather: prefs.weather, words: skyWords(), change: (w, c) => setSky(w, c) },
});
function refreshStart(): void {
  // the board's rows belong to the plans they were built from: rebuild it when the plans change
  const fresh = buildBoard(plans, id => { choose(id); refreshStart(); }, false, others(3));
  start.board.el.replaceWith(fresh.el); Object.assign(start.board, fresh);
  // the start screen's board shows the platform as the passenger finds it, whichever train is picked: the earliest
  // moment any of the day's journeys begins, so picking a later train never hides the earlier ones
  const firstSeen = Math.min(...plans.flatMap(p => p.journey ? [p.journey.start] : []), secs(route.start));
  start.board.update(started ? j.start + T : firstSeen, plan.state.id);
}
const hud = buildHud({
  rate: r => { clock.rate = r; tick(); },
  skip: () => skip(),
  ticket: () => aboard.openTicket(), settings: () => settings.open(), board: () => { showBoard = !showBoard; tick(); },
  view: () => setOutside(!outside.on), preset: p => { outside.preset(p as Preset); hud.setFree(false); },
  look: k => rig.to(k), free: () => { hud.setFree(outside.toggleFree()); },
});
let mini = buildBoard(plans, null, true);
// things to do from the seat: the camera, the album, the ticket and the guard, the secrets and the journal
const aboard = buildAboard({
  route, ui, tools: hud.el.querySelector('.tools') as HTMLElement, camera, canvas,
  heightAt: (x, z) => ground.heightAt(x, z), sound: () => prefs.sound, volume: () => prefs.volume,
  rate: () => clock.rate, setRate: r => { clock.rate = r; tick(); },
  weather: () => (sky.daylight < 0.2 ? 'After dark' : Math.asin(Math.max(-1, Math.min(1, sky.dir.y))) < 0.3 ? 'Sunny spells, a low winter sun' : 'Sunny spells'),
  // the fare is the illustrative off-peak single, printed as texture as on a real ticket
  ticket: { from: route.places[railLeg().from]?.name ?? 'Stockport', to: 'Manchester Stns', date: route.date, number: `${10000 + seed % 90000} ${String(seed % 1000000).padStart(6, '0')}`, price: '£5.30' },
});
const settings = settingsSheet(prefs, {
  sound: v => { prefs.sound = v; savePrefs(prefs); sound.setOn(v); },
  volume: v => { prefs.volume = v; savePrefs(prefs); sound.setVolume(v); },
  quality: q => { if (q === prefs.quality) return; prefs.quality = q; savePrefs(prefs); persist(); location.reload(); },
  sens: v => { prefs.lookSens = v; rig.prefs.sens = v; savePrefs(prefs); },
  invert: v => { prefs.lookInvert = v; rig.prefs.invert = v; savePrefs(prefs); },
  gyro: async v => { const on = await rig.setGyro(v); prefs.gyro = on; savePrefs(prefs); return on; },
  restart: () => restart(),
  voice: () => sound.voiceFor('en-GB')?.name ?? null,
});
const arrived = arrivedSheet(() => restart());
ui.append(start.el, hud.el, settings.el, credits.el, arrived.el);
function railLeg() { return route.legs.find(l => l.kind === 'rail')!; }

// ---- resuming, starting, skipping ----
if (resumable) { choose(resumable.run); T = Math.max(0, Math.min(resumable.t, j.tArrived)); start.setResume(T > 1); nextSay = j.announcements.findIndex(a => a.t > T); } else choose(undefined);
refreshStart();

function begin(withSound: boolean): void {
  if (started) return;
  started = true; start.hide(); hud.show(true); aboard.started();
  if (withSound && prefs.sound) sound.start();
  mini = buildBoard(plans, null, true, others(2)); hud.mini.replaceChildren(mini.el);
  skipSays(); tick();
}
function restart(): void {
  seed = freshSeed(); drop(SAVE_KEY);
  arrived.close(); sound.stopSpeech(); aboard.stopped(); aboard.closeAll();
  started = false; replan(false); weather = drawWeather(seed, route.date, secs(route.start), prefs.weather); weatherView.setWeather(weather); sky.setCloud(cloudOf()); start.setSky(skyWords());
  start.setResume(false); refreshStart();
  hud.show(false); start.show();
}
function jumpTo(t: number): void { rig.cut(); T = Math.max(0, Math.min(t, j.tArrived + 300)); sound.stopSpeech(); skipSays(); }
function skip(): void { const s = aboard.skipStop(T, j.skip(T)); if (s) jumpTo(s.t); tick(); }
/** After a jump, nothing that's already been said is said again. */
function skipSays(): void {
  nextSay = j.announcements.findIndex(a => a.t > T); if (nextSay < 0) nextSay = j.announcements.length;
  nextDay = sayDay.findIndex(a => a.clock > j.start + T); if (nextDay < 0) nextDay = sayDay.length;
}
function persist(): void { if (started) save(SAVE_KEY, { v: SAVE_VERSION, route: route.id, run: plan.state.id, seed, seat: prefs.seat, alter: forceAlter ?? null, t: T } satisfies JourneySave); }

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
  info.skip = aboard.skipStop(T, j.skip(T))?.name ?? null;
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
const outsideAt = new THREE.Vector3(), tmpV = new THREE.Vector3(), carHalf = new THREE.Vector3(), DEG = Math.PI / 180;
let lastDoors = 0, lastBeep = false, braked = false, hudAcc = 0, saveAcc = 0, skyAcc = 1, drawn = false, idle = 0;

function frame(now: number): void {
  requestAnimationFrame(frame);
  const real = clock.real(window.__frameT ?? now);
  const dt = started ? clock.sim(real) : 0;
  T = Math.min(T + dt, j.tArrived + 300);
  j.at(T, snap);
  const tv = train!;
  // the train, its doors and who's aboard
  tv.group.visible = snap.visible;
  tv.place(j.track, snap.s, ground, camera.position);
  tv.setDoors(snap.doors, snap.doorSide);
  // the eyes: a natural look for each place, kept where the player leaves it
  const p = snap.pax, seat = j.seats[j.seat]!;
  const placeName = p.where === 'world' || snap.phase === 'boarding' || snap.phase === 'alighting' ? 'walk' : snap.phase === 'seated' ? 'seated' : snap.phase === 'arrived' ? 'arrived' : 'platform';
  const side = j.frames[p.frame]?.side === 'right' ? 1 : -1;
  const seated = placeName === 'seated', wSign = -Math.sign(seat.v || 1) * seat.facing;
  const restYaw = placeName === 'platform' ? side * 70 * DEG : seated ? wSign * (seat.byWindow ? 30 : 50) * DEG : 0;
  const restPitch = placeName === 'platform' ? -2 * DEG : seated ? -6 * DEG : -4 * DEG;
  // window and ahead, for double-tap and the HUD: the window is the track from the platform, the glass when seated
  rig.context(placeName, restYaw, restPitch, seated ? wSign * 78 * DEG : side * 70 * DEG, seated ? -3 * DEG : -2 * DEG, seated ? wSign : side, seat.byWindow);
  if (!started) { idle += real; if (rig.moves === 0) rig.setLook(restYaw + Math.sin(idle * 0.12) * 0.12, restPitch); }
  const car = tv.cars[j.car]!;
  rig.update(p, j.frames, car.group, car.mid, j.unit.floor, ground, snap.v, real);
  // the outside view: round the train (or the passenger) instead of the eyes
  const heading0 = j.track.at(Math.max(0, Math.min(j.track.length, snap.s)));
  if (outside.on || outside.active) {
    if (p.where === 'train') { outsideAt.copy(car.group.position); outside.apply(camera, outsideAt, heading0.dx, heading0.dz, true, ground, real); }
    else { outsideAt.copy(camera.position); outsideAt.y -= 0.5; outside.apply(camera, outsideAt, rig.forward.x, rig.forward.z, false, ground, real); }
  }
  aboard.frame(T, snap, real, car.group);
  // the sky, the sun, the fog, the world round the camera
  skyAcc += real; if (skyAcc > 1 || dt > 2) { skyAcc = 0; sky.setClock(snap.clock); }
  sky.update(camera, real);
  parts.setSun(sky.dir, camera.position, sky.daylight);
  parts.fog.color.copy(sky.horizon); (scene.background as THREE.Color).copy(sky.horizon);
  // the weather and the night over that, and the other trains
  const heading = j.track.at(Math.max(0, Math.min(j.track.length, snap.s)));
  carHalf.set(j.unit.car / 2, j.unit.floor + j.unit.ceiling + 0.75, j.unit.halfW + 0.06);
  weatherView.update({ clock: snap.clock, t: T, sky, cam: camera.position, speed: snap.v, dirX: heading.dx, dirZ: heading.dz, inside: p.where === 'train' && outside.blend < 0.5, onPlatform: p.where === 'platform', car: car.group, carHalf, real });
  traffic.setNight(weatherView.night, 0.15 + 0.85 * Math.min(1, sky.daylight * 1.3));
  people?.update({ t: T, real, cam: camera.position, frames: j.frames, cars: tv.cars, train: tv.group, rain: weatherView.rain });
  traffic.update(snap.clock, camera.position, ground, real);
  if (world) {
    const d = j.track.at(Math.max(0, Math.min(j.track.length, snap.s)));
    const along = p.where === 'train' || snap.phase === 'waiting' || snap.phase === 'arriving';
    if (outside.active) world.update(outside.focus.x, outside.focus.z, along ? d.dx : rig.forward.x, along ? d.dz : rig.forward.z);
    else world.update(camera.position.x, camera.position.z, along ? d.dx : rig.forward.x, along ? d.dz : rig.forward.z);
  }
  // the subway: dark while out of sight
  hud.fade(p.fade, snap.caption);
  parts.resize();
  renderer.render(scene, camera);
  aboard.afterRender();
  if (!drawn) { drawn = true; document.documentElement.dataset.sim = 'ready'; }
  if (!started) return;

  // what's heard
  const inside = p.where === 'train' && outside.blend < 0.5;
  tmpV.copy(car.group.position);
  const f = snap.feature >= 0 ? j.leg.features[snap.feature] : null;
  sound.update({ speed: snap.v, accel: snap.a, inside, viaduct: f?.kind === 'viaduct', dist: inside ? 0 : tmpV.distanceTo(camera.position), station: snap.phase !== 'seated' || snap.doors > 0, rate: clock.rate }, real);
  sound.setRain(weatherView.rain, inside);
  for (const pb of traffic.passes) if (dt < 2) sound.passBy(pb.dur, pb.speed, inside);
  if (snap.doors > 0 && lastDoors === 0 && dt < 2) sound.doors(true, inside);
  if (snap.doors < lastDoors && lastDoors >= 0.999 && dt < 2) sound.doors(false, inside);
  if (snap.beeping && !lastBeep && dt < 2) sound.beep(3.2 / clock.rate);
  lastDoors = snap.doors; lastBeep = snap.beeping;
  if (snap.v < 4 && snap.v > 0.3 && snap.a < -0.3 && !braked) { braked = true; sound.brakes(); }
  if (snap.v > 6) braked = false;
  // what's said: each announcement as its moment passes (not those a skip jumped over)
  while (nextSay < j.announcements.length && j.announcements[nextSay]!.t <= T) {
    const a = j.announcements[nextSay++]!;
    if (T - a.t < 4 * clock.rate) { sound.announce(a, clock.rate); aboard.heard(a.text, clock.rate); }
  }
  const onStation = snap.phase !== 'seated' && snap.phase !== 'alighting' && snap.phase !== 'arrived';
  while (nextDay < sayDay.length && sayDay[nextDay]!.clock <= j.start + T) {
    const a = sayDay[nextDay++]!;
    if (onStation && j.start + T - a.clock < 4 * clock.rate) sound.announce({ t: T, lang: a.lang, text: a.text, where: 'platform', operator: '' }, clock.rate);
  }
  traffic.passes.length = 0;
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
  outside: (on: boolean, preset?: string, dist?: number) => { setOutside(on); if (preset) outside.preset(preset as Preset); if (dist) { outside.train = dist; outside.walk = dist; } },
  look: (yawDeg: number, pitchDeg = 0) => rig.setLook(yawDeg * DEG, pitchDeg * DEG),
  eyes: {
    look: () => ({ yaw: rig.look.yaw / DEG, pitch: rig.look.pitch / DEG }), fov: () => camera.fov, moves: () => rig.moves, seen: () => ({ ...rig.seen }),
    zoom: () => rig.zoomNow, zoomWanted: () => rig.zoomWanted, gliding: () => rig.glidingNow, limits: () => { const l = rig.limitsNow(); return { yawMin: l.yawMin / DEG, yawMax: l.yawMax / DEG, pitchMin: l.pitchMin / DEG, pitchMax: l.pitchMax / DEG }; },
    orbit: () => ({ on: outside.on, free: outside.free, rel: outside.rel / DEG, pitch: outside.pitch / DEG, dist: outside.dist, focus: outside.focus.toArray() }),
    tilt: (a: number, b: number, g: number) => { rig.gyro = true; rig.tilt(a, b, g); },
    aim: () => rig.forward.toArray(), prefs: () => ({ sens: rig.prefs.sens, invert: rig.prefs.invert, gyro: rig.gyro }),
    preset: (k: 'window' | 'forward') => rig.to(k), nearer: () => rig.nearer(), scroll: () => ({ x: scrollX, y: scrollY, h: document.documentElement.scrollHeight - innerHeight }),
  },
  hud: () => ({ ...info, snap: undefined }),
  aboard: aboard.debug,
};
window.__view = {
  ready: lineReady,
  stats: () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, world: world?.stats() ?? null, traffic: { calls: traffic.drawn, triangles: traffic.tris } }),
  weather: () => ({ ...weather, rain: weatherView.rain, night: weatherView.night, when: prefs.when }),
  /** The other trains passing the passenger's, from boarding to arrival: when (journey t), where (s), and which. */
  meetings: () => { const tmp = { s: 0, v: 0, a: 0 }; return meetings(lanes, trains, j.track, c => j.train(c - j.start, tmp), j.start + j.tSeated, j.start + j.tArrived).map(m => ({ t: m.clock - j.start, s: m.s, id: m.id, closing: m.closing })); },
  trains: () => trains.map(t => ({ id: t.id, lane: t.lane, t0: t.t0 - j.start, t1: t.t1 - j.start })),
  heard: () => ({ ...sound.heard }),
  crowd: () => ({ visible: j.passengers.at(T).length, aboard: j.passengers.aboardAt(T), drawn: people?.drawn ?? 0 }),
  where: () => { const c = train!.cars[j.car]!; return { cam: camera.position.toArray(), car: c.group.position.toArray(), rot: c.group.rotation.toArray(), inside: c.inside[0]!.visible, visible: train!.group.visible, pax: { ...snap.pax }, fov: camera.fov }; },
};
