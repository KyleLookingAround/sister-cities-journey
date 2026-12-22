// The ride's loop, every frame: the clock moves the journey on, the train, the passenger's eyes and the people follow
// it, the sky, the weather and the world round the camera are told, what's heard and said is played, and the HUD and
// the save are refreshed on timers. A walk or a coach step is the legs view's (legsFrame). Streaming ahead of the
// train holds the fast-forward when the world falls behind. It reads and sets the page's live parts (src/page/page.ts).
import * as THREE from 'three';
import type { Journey } from '../sim/journey.ts';
import { hhmm, secs } from '../sim/journey.ts';
import { boardStatus } from '../sim/day.ts';
import { riddenEnough, streakOf } from '../sim/daily.ts';
import { toLatLon } from '../sim/geo.ts';
import { buildStyleAt } from '../sim/packs.ts';
import { RateHold, type Rate } from '../app/clock.ts';
import { PACKS } from '../app/packs.ts';
import { beat, frameSpread } from '../app/vitals.ts';
import { Governor } from '../app/governor.ts';
import { pixelCap, wantsShadows } from '../app/prefs.ts';
import { SURFACE } from '../render/scene.ts';
import { followLand } from '../render/landcover.ts';
import { TunnelDark, hallsOf } from '../render/line/tunnels.ts';
import { mapColor } from '../render/palette.ts';
import { SHELL_LAYER, insideUnderpass } from '../render/line/underpass.ts';
import { tickBoards } from '../render/line/boards.ts';
import { updateCrossings } from '../render/line/junctions.ts';
import { sheetsOpen } from '../ui/sheet.ts';
import { paceOf, type Pace } from '../sim/pace.ts';
import { NET } from '../app/network.ts';
import type { WeatherView } from '../render/weather.ts';
import type { CrowdUpdate } from '../render/people/crowd.ts';
import type { Hearing } from '../render/sound/sound.ts';
import type { Together } from '../together.ts';
import type { Page } from './page.ts';
import { carUnder } from '../sim/units.ts';

/** Whether the idle look round is held still (window.__stillLook, set by tools/golden.mjs and the checks' pictures). */
/** ms between looks at whether the world keeps up with the train (holdForWorld). */
const HOLD_MS = 200;
const stillLook = (): boolean => !!(globalThis as { __stillLook?: boolean }).__stillLook;

/** The loop: `frame` for requestAnimationFrame, and what the hooks and the HUD read of it. */
/** A sleeper's journey: its service pattern sells no short hops (minRide, src/sim/types.ts). */
const sleeper = (j: Journey): boolean => !!j.run.pattern && !!NET.patterns.find(p => p.id === j.run.pattern)?.minRide;

export function rideLoop(pg: Page): { frame(now: number): void; readonly heldRate: Rate | null; readonly tunnels: TunnelDark | null; readonly drawn: boolean; readonly overShown: boolean; pose: number[] | null } {
  /** How dark the tunnels along the passenger's train's track are, made again for each train (src/render/line/tunnels.ts;
   *  the bores themselves are drawn with the line). */
  let tunnels: TunnelDark | null = null, tunnelsOf: Journey | null = null;
  const TUNNEL_DARK = mapColor('tunnel-dark', '#0d0d0c').clone();
  /** Behind everything inside a subway's shell: its tiles' colour, so a chink where two ways meet at an angle reads as wall. */
  const SHELL_BG = mapColor('subway-wall', '#ebe7dc').clone().multiplyScalar(0.85);
  function tunnelsFor(jj: Journey): TunnelDark {
    if (tunnels && tunnelsOf === jj) return tunnels;
    tunnels = new TunnelDark(jj.leg.features ?? [], hallsOf(jj.leg)); tunnelsOf = jj;
    return tunnels;
  }
  /** Inside a subway's shell the camera draws only what's in it (src/render/line/underpass.ts SHELL_LAYER): the subway and its
   *  stairs, the people, their posters and the lights. Nothing outside can show through or poke in (the track's bed over
   *  the ceiling, the station building's walls down to the street), whatever the distance culler shows or hides. */
  let overShown = true;
  function showOverShell(on: boolean): void {
    if (on === overShown) return;
    if (!on) pg.scene.traverse(o => {
      // (marked afresh each time in: a long line's sections and the crowd's meshes come and go)
      if ((o as THREE.Light).isLight || o.name === 'crowd' || o.name === 'underpass' || o.name === 'decals') o.traverse(c => c.layers.enable(SHELL_LAYER));
    });
    pg.camera.layers.set(on ? 0 : SHELL_LAYER); overShown = on;
  }
  let moorKey = '';
  /** Now and then: the sun and the weather for where the passenger is and the clock (src/sim/sun.ts, src/sim/weather.ts). */
  function follow(clock: number): void {
    const at = toLatLon(pg.camera.position.x, pg.camera.position.z, pg.origin);
    pg.sky.setPlace(at.lat, at.lon); pg.sky.setClock(clock);
    pg.weather = pg.weatherAt(clock, { lat: at.lat, lon: at.lon, height: pg.camera.position.y }); pg.weatherView.setWeather(pg.weather); pg.sky.setCloud(pg.cloudOf());
    // the moorland's height where the camera is (the style packs' `moor`), by 5 km square
    const mk = `${Math.round(at.lat * 20)}_${Math.round(at.lon * 20)}`;
    if (mk !== moorKey) { moorKey = mk; SURFACE.moor.value = buildStyleAt(PACKS, at).moor?.above ?? 1e5; }
    // CORINE's classes round the camera for the ground's moor, bog and rock where the map is silent (src/render/landcover.ts)
    followLand(pg.camera.position.x, pg.camera.position.z, (x, z) => toLatLon(x, z, pg.origin));
  }
  const outsideAt = new THREE.Vector3(), tmpV = new THREE.Vector3(), camDir = new THREE.Vector3(), carHalf = new THREE.Vector3(), DEG = Math.PI / 180;
  // (one argument each for what's told every frame, filled afresh: no object made per frame; nothing told keeps it)
  const wa = {} as Parameters<WeatherView['update']>[0], ca = {} as CrowdUpdate, ha = {} as Hearing, ta = {} as Parameters<Together['frame']>[0];
  /** A fixed camera for screenshots (window.__view.pose): x, y, z, then the point looked at; null in normal play. */
  let pose: number[] | null = null;
  let lastDoors = 0, lastBeep = false, braked = false, hudAcc = 0, saveAcc = 0, skyAcc = 1, drawn = false, idle = 0;

  /** Streaming ahead of the train (docs/DESIGN.md, Loading): the world fetches what lies a minute and a half ahead at
   *  the current speed and rate; when the train outruns it (what the ground round the camera needs isn't in yet) the
   *  fast-forward drops to real time, with a word on the HUD, until it is, and goes back to the rate chosen. Never a
   *  loading screen once the journey has started. */
  const hold = new RateHold(); let holdAt = -Infinity;
  function holdForWorld(now: number): void {
    // (a few times a second is enough, by the clock: every 15th frame was 7 s at two frames a second, 3 km of line at the
    // night's pace, and the train ran on into empty ground, 20 December)
    if (!pg.world || now - holdAt < HOLD_MS) return; holdAt = now;
    pg.world.setAhead(Math.max(4000, (pg.snap.v || 30) * Math.max(pg.clock.rate, pg.clock.ran) * 90));
    const behind = pg.started && pg.world.behind();
    // the night's pace eases down to what the world keeps up with and back (src/app/clock.ts), never cut in a frame: the
    // squares behind, or a section of the line within sight still to build (window.__lineWaiting, src/page/line.ts)
    pg.clock.worldBehind = behind || ((window as { __lineWaiting?: number }).__lineWaiting ?? 0) > 0;
    // (the chosen rate held at real time while the world catches up, and given back after; left alone while the
    // night's pace governs, src/app/clock.ts)
    if (hold.update(pg.clock, behind, pg.T)) pg.tick();
  }
  /** Under a sheet during the ride the view is behind the panels: about 20 frames a second is enough there (a
   *  phone's battery and heat). Timed by the real clock, and never while a tool holds or steps the page's clock
   *  (window.__hold, window.__frameT: the golden views and the trailer). */
  const CALM_MS = 1000 / 20;
  let calmAt = -Infinity;
  // (only once the world and the line round the camera are in: the squares and the line's sections are built a few a
  // frame, so fewer frames there would leave a backlog that follows the train out; and not on the start screen, where
  // it left the Channel Tunnel's bore coming in after the train had left it, the crossing group, 14 December; asked once
  // a second)
  let settled = false, settledAt = -Infinity;
  function calm(): boolean {
    const w = window as { __hold?: number; __frameT?: number; __lineWaiting?: number };
    if (!drawn || !pg.started || !sheetsOpen() || w.__frameT !== undefined || w.__hold !== undefined) return false;
    const t = performance.now();
    if (t - settledAt > 1000) { settledAt = t; settled = !!pg.world && pg.world.progress() >= 1 && pg.world.stats().pending === 0 && !w.__lineWaiting; }
    if (!settled) return false;
    calmLast = t; if (t - calmAt < CALM_MS - 2) return true;
    calmAt = t; return false;
  }
  /** The resolution governor (src/app/governor.ts), asked once a second while the journey runs: fewer pixels on a phone
   *  that can't keep up, judged by its frame times. Off for the tools (an automated browser, unless window.__governor is true; or
   *  window.__governor = false), and blind while paused, under a sheet, and for a few seconds after the calm frames
   *  (they'd read as slow). */
  let paceFor: Journey | null = null, nightPace: Pace | null = null;
  let governor: Governor | null = null, govAcc = 0, calmLast = -Infinity;
  function govern(real: number): void {
    const w = window as { __governor?: boolean };
    if (w.__governor === false || (navigator.webdriver && w.__governor !== true)) return;
    govAcc += real; if (govAcc < 1) return; govAcc = 0;
    governor ??= new Governor(pixelCap(pg.prefs), window.devicePixelRatio || 1);
    const now = performance.now(), blind = pg.clock.paused || sheetsOpen() || now - calmLast < 4500;
    const r = governor.update(now, blind ? null : frameSpread());
    if (r !== null) pg.parts.setQuality({ quality: pg.prefs.quality, shadows: wantsShadows(pg.prefs), pixelCap: r });
  }
  function frame(now: number): void {
    requestAnimationFrame(frame);
    if (calm()) return;
    beat(now); pg.systems.frame();
    const real = pg.clock.real(window.__frameT ?? now);
    // (the night's pace for a sleeper's journey, worked out once a journey: src/sim/pace.ts)
    // (the player's 1×, the night chip or the setting off: eased back to real time, and kept there for this journey)
    if (pg.j !== paceFor) { paceFor = pg.j; nightPace = pg.onRail() && sleeper(pg.j) ? paceOf(pg.j) : null; pg.nightOff = false; }
    const want = pg.prefs.nightPace !== false && !pg.nightOff ? nightPace : null;
    if (want && pg.clock.pace !== want) pg.clock.pace = want; else if (!want && pg.clock.pace) pg.clock.dropPace();
    const dt = pg.started && !pg.swapping ? pg.clock.step(pg.T, real) : 0;
    if (pg.together && !pg.together.canSpeed() && pg.clock.rate !== 1) pg.clock.rate = 1;   // the public world runs at true pace
    holdForWorld(now);
    pg.T = pg.together ? pg.together.t(pg.j, pg.advance(pg.T + dt)) : pg.advance(pg.T + dt);
    if (pg.together?.takeJump()) { pg.sound.stopSpeech(); pg.skipSays(); }
    if (!pg.onRail()) { pg.roads.setTrain(null); pg.roads.update(pg.camera.position.x, pg.camera.position.z, pg.snap.clock); legsFrame(real, dt); return; }
    // (a walk's or a coach's fade and its card, cleared once the train's step begins: the hidden walk to a platform hands
    // over faded out, and nothing else would lift it)
    if (pg.legs.fade || pg.legs.caption) { pg.legs.fade = 0; pg.legs.caption = ''; pg.hud.fade(0, ''); }
    pg.j.at(pg.T, pg.snap);
    const tv = pg.train!;
    // the train, its doors and who's aboard
    tv.group.visible = pg.snap.visible;
    pg.systems.begin('train'); tv.place(pg.j.track, pg.snap.s, pg.ground, pg.camera.position); pg.systems.end();
    // the road traffic, after the train is placed: it waits behind it where they share a street
    pg.systems.begin('traffic'); pg.roads.setTrain(pg.j.track, pg.snap.s, pg.j.length); pg.roads.update(pg.camera.position.x, pg.camera.position.z, pg.snap.clock); pg.systems.end();
    tv.setDoors(pg.snap.doors, pg.snap.doorSide);
    // how dark it is where the passenger's car is, in a tunnel (src/render/line/tunnels.ts): where the camera is, so the outside
    // views keep the daylight and the hillside the train has gone into
    const tn = tunnelsFor(pg.j);
    // (on a platform underground, a metro's station hall: its own light, and the world above hidden)
    // (the car they're in: where they walk along the train takes them, Walk the train)
    const inCar = pg.snap.pax.where === 'train' ? carUnder(pg.j.unit, pg.snap.pax.u) : pg.j.car;
    const sHere = pg.snap.pax.where === 'train' ? pg.snap.s + (tv.cars[inCar]?.mid ?? 0) : pg.j.frames[pg.snap.pax.frame]?.at ?? pg.snap.s, inHall = tn.inHall(sHere);
    const dark = pg.snap.pax.where === 'world' && !inHall ? 0 : tn.dark(sHere) * (1 - pg.outside.blend);
    // the eyes: a natural look for each place, kept where the player leaves it
    const p = pg.snap.pax, seat = pg.j.seatHere(pg.T);
    // (up from their seat on the way, Walk the train: standing, looking the way they face, the aisle or the cab door's
    // window at an end of the train)
    const placeName = p.where === 'world' || (pg.stepI === 0 && pg.T < pg.j.tReady - 0.8) || pg.snap.phase === 'boarding' || pg.snap.phase === 'alighting' ? 'walk' : pg.snap.phase === 'seated' ? (p.seated || p.where !== 'train' ? 'seated' : 'standing') : pg.snap.phase === 'arrived' ? 'arrived' : 'platform';
    const side = pg.j.frames[p.frame]?.side === 'right' ? 1 : -1;
    const seated = placeName === 'seated', wSign = -Math.sign(seat.v || 1) * seat.facing;
    // (in the best seat, the front row of the leading car, UnitSpec.best: straight ahead, through the windscreen)
    let frontU = -Infinity; if (pg.j.frontKept >= 0) for (const q of pg.j.seats) frontU = Math.max(frontU, q.u);
    const best = seated && pg.j.frontKept === seat.car && seat.facing > 0 && seat.u > frontU - 0.5;
    const restYaw = placeName === 'platform' ? side * 70 * DEG : best ? 0 : seated ? wSign * (seat.byWindow ? 30 : 50) * DEG : 0;
    const restPitch = placeName === 'platform' ? -2 * DEG : best ? -3 * DEG : seated ? -6 * DEG : -4 * DEG;
    // window and ahead, for double-tap and the HUD: the window is the track from the platform, the glass when seated
    pg.rig.context(placeName, restYaw, restPitch, seated ? wSign * 78 * DEG : side * 70 * DEG, seated ? -3 * DEG : -2 * DEG, seated ? wSign : side, seat.byWindow);
    // (the idle look round before the start, by the real time: held still where a picture's taken, window.__stillLook, so
    // the golden views at a journey's start don't turn by up to half a degree with how long they took to set up)
    if (!pg.started) { idle += real; if (pg.rig.moves === 0) pg.rig.setLook(restYaw + (stillLook() ? 0 : Math.sin(idle * 0.12) * 0.12), restPitch); }
    const car = tv.cars[inCar]!;
    // (the cab of the car they're in seen through from inside it: the view back from the rear window, ahead from the front)
    tv.openCab(p.where === 'train' && !pg.outside.on && !pg.outside.active ? inCar : -1);
    if (p.where === 'world') pg.walkDeckFor(pg.j);
    pg.rig.update(p, pg.j.frames, car.group, car.mid, pg.j.unit.floor, p.where === 'world' ? pg.walkInGround(pg.j) : pg.ground, pg.snap.v, real);
    // the player's own figure, where the eyes are, for the outside view (never in first person)
    const showMe = pg.outside.on || pg.outside.active;
    if (showMe) {
      if (p.where === 'train') pg.avatar.onTrain(pg.j, pg.snap, real);
      else pg.avatar.onFoot(pg.camera.position.x, pg.camera.position.y - p.h, pg.camera.position.z, pg.rig.bodyYaw + Math.PI / 2, p.walking);
    } else pg.avatar.hide();
    if (pg.people) pg.people.me = showMe ? pg.avatar.entry : null;
    // the outside view: round the train (or the passenger) instead of the eyes
    // (the track where the train is, looked up once a frame: its heading for the outside view, the weather, the world
    // ahead and the sound, and the level crossings and the checks by where it is, trainAt)
    const here = pg.j.track.at(Math.max(0, Math.min(pg.j.track.length, pg.snap.s)), pg.trainAt), heading0 = here;
    if (pg.outside.on || pg.outside.active) {
      if (p.where === 'train') { outsideAt.copy(car.group.position); pg.outside.apply(pg.camera, outsideAt, heading0.dx, heading0.dz, true, pg.ground, real, pg.clearance); }
      else { outsideAt.copy(pg.camera.position); outsideAt.y -= 0.5; pg.outside.apply(pg.camera, outsideAt, pg.rig.forward.x, pg.rig.forward.z, false, pg.ground, real, pg.clearance); }
    }
    if (pose) { pg.camera.position.set(pose[0]!, pose[1]!, pose[2]!); pg.camera.lookAt(pose[3]!, pose[4]!, pose[5]!); }
    pg.aboard.frame(pg.T, pg.snap, real, k => tv.cars[k]?.group ?? null);
    pg.followPapers(pg.T);
    // the Daily journey ridden far enough (on its last train, three quarters of the way, src/sim/daily.ts): a day of the streak
    if (pg.onDaily && pg.started && !pg.dailyNoted && pg.lastStep() && riddenEnough(pg.T, pg.j.tSeated, pg.j.tArrived)) {
      pg.dailyNoted = true;
      const day = pg.localDay(); pg.prefs.dailyDays = [...new Set([...(pg.prefs.dailyDays ?? []), day])].sort().slice(-800); pg.keepPrefs();
      pg.aboard.daily(streakOf(pg.prefs.dailyDays, day).current);
    }
    pg.overheard.frame(pg.T, pg.started && p.where === 'train' && pg.snap.phase === 'seated', pg.clock.rate);
    // the sky, the sun, the fog, the world round the camera
    skyAcc += real; if (skyAcc > 1 || dt > 2) { skyAcc = 0; follow(pg.snap.clock); }
    tickBoards(pg.snap.clock);
    pg.systems.begin('light'); pg.sky.update(pg.camera, real);
    pg.regionLook.update(pg.camera.position.x, pg.camera.position.z, performance.now(), real, pg.ground.heightAt(pg.camera.position.x, pg.camera.position.z));   // cosmetic: when to look
    pg.parts.setSun(pg.sky.dir, pg.camera.position, pg.sky.daylight * (1 - dark)); pg.systems.end();
    pg.parts.fog.color.copy(pg.sky.horizon).lerp(TUNNEL_DARK, dark); (pg.scene.background as THREE.Color).copy(pg.parts.fog.color);
    // the weather and the night over that, and the other trains
    const heading = here;
    carHalf.set(pg.j.unit.car / 2, pg.j.unit.floor + pg.j.unit.ceiling + 0.75, pg.j.unit.halfW + 0.06);
    wa.clock = pg.snap.clock; wa.t = pg.T; wa.sky = pg.sky; wa.cam = pg.camera.position; wa.speed = pg.snap.v; wa.dirX = heading.dx; wa.dirZ = heading.dz;
    wa.inside = p.where === 'train' && pg.outside.blend < 0.5; wa.onPlatform = p.where === 'platform'; wa.car = car.group; wa.carHalf = carHalf; wa.real = real; wa.dark = dark;
    pg.systems.begin('weather'); pg.weatherView.update(wa); pg.systems.end();
    pg.traffic.setNight(pg.weatherView.night, 0.15 + 0.85 * Math.min(1, pg.sky.daylight * 1.3));
    if (pg.people) pg.people.group.visible = true;
    pg.systems.begin('people'); if (pg.people) { ca.t = pg.T; ca.real = real; ca.cam = pg.camera.position; ca.frames = pg.j.frames; ca.cars = tv.cars; ca.train = tv.group; ca.rain = pg.weatherView.rain; pg.people.update(ca); } pg.systems.end();
    pg.systems.begin('traffic'); pg.traffic.update(pg.snap.clock, pg.camera.position, pg.ground, real); pg.systems.end();
    // (and not inside a station's subway, src/render/line/underpass.ts: nor the station buildings over it, whose walls come
    // down to the street the subway runs under)
    const inShell = pg.outside.blend < 0.5 && insideUnderpass(pg.camera.position.x, pg.camera.position.y, pg.camera.position.z);
    if (pg.world) pg.world.group.visible = dark < 0.98 && !(inHall && pg.outside.blend < 0.5) && !inShell;
    // (the sky too, deep in a tunnel and inside the subway: its background shows through the windows and the ends)
    pg.sky.shown = dark < 0.98 && !inShell;
    showOverShell(!inShell); if (inShell) (pg.scene.background as THREE.Color).copy(SHELL_BG);
    pg.systems.begin('ground'); pg.worldDecals.update(pg.camera.position);
    if (pg.world) {
      const d = here;
      const along = p.where === 'train' || (p.where === 'platform' && (pg.snap.phase === 'waiting' || pg.snap.phase === 'arriving'));
      if (pg.outside.active) pg.world.update(pg.outside.focus.x, pg.outside.focus.z, along ? d.dx : pg.rig.forward.x, along ? d.dz : pg.rig.forward.z);
      else pg.world.update(pg.camera.position.x, pg.camera.position.z, along ? d.dx : pg.rig.forward.x, along ? d.dz : pg.rig.forward.z);
    }
    // the level crossings' barriers and lamps, by where the passenger's train is
    pg.systems.end();
    pg.systems.begin('line'); updateCrossings(pg.trainAt.x, pg.trainAt.z, real, now / 1000); pg.systems.end();
    // the subway: dark while out of sight
    pg.hud.fade(p.fade, pg.snap.caption);
    pg.systems.begin('line'); pg.lineTick(pg.camera.position.x, pg.camera.position.z, real); pg.systems.end();
    pg.systems.begin('view'); pg.culler.update(pg.camera.position, real); pg.systems.end();
    if (pg.together) { ta.j = pg.j; ta.run = pg.plan.state.id; ta.snap = pg.snap; ta.train = tv; ta.ground = pg.ground; ta.people = pg.people; ta.camera = pg.camera; ta.forward = pg.rig.forward; ta.ui = pg.ui; ta.real = real; ta.rate = pg.started && !pg.clock.paused ? pg.clock.rate : 0; pg.together.frame(ta); }
    pg.systems.begin('render'); if (pg.draw()) pg.renderer.render(pg.scene, pg.camera); pg.systems.end();
    pg.aboard.afterRender();
    if (!drawn) { drawn = true; pg.mark('frame'); document.documentElement.dataset.sim = 'ready'; pg.firstFrame(); if (pg.showWhatsNew) setTimeout(() => { if (!pg.started) pg.news.open(); }, 700); }
    if (!pg.started) return;
    govern(real);

    // what's heard
    const inside = p.where === 'train' && pg.outside.blend < 0.5;
    tmpV.copy(car.group.position);
    const f = pg.snap.feature >= 0 ? pg.j.leg.features[pg.snap.feature] : null;
    pg.camera.getWorldDirection(camDir);
    const pl = inside ? (pg.snap.phase === 'seated' && p.seated ? 'carriage' : 'vestibule') : p.where === 'platform' ? 'platform' : p.where === 'train' ? 'outside' : pg.legs.hasConcourse && pg.T < pg.j.tPlatform ? 'concourse' : 'street';
    ha.speed = pg.snap.v; ha.accel = pg.snap.a; ha.inside = inside; ha.viaduct = f?.kind === 'viaduct'; ha.dist = inside ? 0 : tmpV.distanceTo(pg.camera.position); ha.station = pg.snap.phase !== 'seated' || pg.snap.doors > 0; ha.rate = pg.clock.rate;
    ha.place = pg.outside.blend >= 0.5 ? 'outside' : pl; ha.x = pg.camera.position.x; ha.z = pg.camera.position.z; ha.fx = camDir.x; ha.fz = camDir.z; ha.unit = pg.j.unit.id;
    ha.track = pg.j.track; ha.net = pg.j.leg.network; ha.s = pg.snap.s; ha.hx = heading.dx; ha.hz = heading.dz; ha.feature = f?.kind ?? null; ha.doors = pg.snap.doors; ha.night = pg.weatherView.night; ha.wind = pg.weather.wind; ha.rain = pg.weatherView.rain;
    pg.systems.begin('sound'); pg.sound.update(ha, real); pg.systems.end();
    for (const pb of pg.traffic.passes) if (dt < 2) pg.sound.passBy(pb.dur, pb.speed, inside);
    if (pg.snap.doors > 0 && lastDoors === 0 && dt < 2) pg.sound.doors(true, inside);
    if (pg.snap.doors < lastDoors && lastDoors >= 0.999 && dt < 2) pg.sound.doors(false, inside);
    if (pg.snap.beeping && !lastBeep && dt < 2) pg.sound.beep(3.2 / pg.clock.rate);
    lastDoors = pg.snap.doors; lastBeep = pg.snap.beeping;
    if (pg.snap.v < 4 && pg.snap.v > 0.3 && pg.snap.a < -0.3 && !braked) { braked = true; pg.sound.brakes(); }
    if (pg.snap.v > 6) braked = false;
    // what's said: each announcement as its moment passes (not those a skip jumped over)
    while (pg.nextSay < pg.j.announcements.length && pg.j.announcements[pg.nextSay]!.t <= pg.T) {
      const a = pg.j.announcements[pg.nextSay++]!;
      if (pg.T - a.t < 4 * pg.clock.rate) {
        pg.sound.announce(a, pg.clock.rate); pg.aboard.heard(a.text, pg.clock.rate);
        // (the last few said, for the checks: window.__said)
        const w = window as { __said?: { t: number; lang: string; text: string }[] }, said = (w.__said ??= []);
        said.push({ t: a.t, lang: a.lang, text: a.text }); if (said.length > 24) said.shift();
      }
    }
    const onStation = pg.snap.phase !== 'seated' && pg.snap.phase !== 'alighting' && pg.snap.phase !== 'arrived';
    while (pg.nextDay < pg.sayDay.length && pg.sayDay[pg.nextDay]!.clock <= pg.j.start + pg.T) {
      const a = pg.sayDay[pg.nextDay++]!;
      if (onStation && pg.j.start + pg.T - a.clock < 4 * pg.clock.rate) pg.sound.announce({ t: pg.T, lang: a.lang, text: a.text, where: 'platform', operator: '' }, pg.clock.rate);
    }
    pg.traffic.passes.length = 0;
    hudAcc += real; if (hudAcc > 0.25) { hudAcc = 0; pg.tick(); }
    saveAcc += real; if (saveAcc > 3) { saveAcc = 0; pg.persist(); }
    if (pg.stepI === 0 && p.where === 'world') { boardAcc += real; if (boardAcc > 2) { boardAcc = 0; walkInBoards(); } }
  }
  /** The concourse's boards on the walk in: the morning's trains from here, as the board on the HUD has them. */
  let boardAcc = 99;
  function walkInBoards(): void {
    if (!pg.legs.hasConcourse) return;
    const clockNow = pg.j.start + pg.T;
    pg.legs.departures(pg.plans.filter(pl => secs(pl.state.dep) + boardStatus(pl.state, clockNow).delay > clockNow - 30).sort((a, b) => secs(a.state.dep) - secs(b.state.dep)).slice(0, 8)
      .map(pl => { const s = boardStatus(pl.state, clockNow); return { time: hhmm(secs(pl.state.dep)), dest: pl.state.headsign, plat: pl.journey?.frames[pl.journey.alteration && clockNow < pl.journey.start + pl.journey.alteration.t ? pl.journey.frames.length - 1 : 0]?.platform ?? '', exp: s.text, late: s.late }; }));
  }
  /** A frame of a walk or a bus step: the legs view places the eyes and the bus; the sky, the world and the HUD as for a train. */
  function legsFrame(real: number, dt: number): void {
    if (pg.train) pg.train.group.visible = false;
    if (pg.people) pg.people.group.visible = false;
    const clockNow = pg.legs.frame(pg.T, real, pg.rig, pg.camera, pg.started ? pg.sound : null, pg.clock.rate, pg.started);
    // a walk can be seen from outside too: the player's figure alone, on the street or the concourse
    const showMe = pg.legs.walking && (pg.outside.on || pg.outside.active);
    if (showMe && pg.people) {
      const p = pg.legs.pax;
      pg.avatar.onFoot(pg.camera.position.x, pg.camera.position.y - p.h, pg.camera.position.z, pg.rig.bodyYaw + Math.PI / 2, p.walking);
      outsideAt.copy(pg.camera.position); outsideAt.y -= 0.5;
      pg.outside.apply(pg.camera, outsideAt, pg.rig.forward.x, pg.rig.forward.z, false, pg.legs.ground_, real);
      pg.people.me = pg.avatar.entry; pg.people.live.length = 0; pg.people.group.visible = true;
      pg.people.update({ t: pg.T, real, cam: pg.camera.position, frames: [], cars: [], train: pg.people.group, rain: pg.weatherView.rain, solo: true });
    } else { pg.avatar.hide(); if (pg.people) pg.people.me = null; }
    // (a fixed camera for screenshots holds on a bus, a walk or a ferry too)
    if (pose) { pg.camera.position.set(pose[0]!, pose[1]!, pose[2]!); pg.camera.lookAt(pose[3]!, pose[4]!, pose[5]!); }
    if (!pg.started) { idle += real; if (pg.rig.moves === 0) pg.rig.setLook(stillLook() ? 0 : Math.sin(idle * 0.12) * 0.12, -4 * DEG); }
    skyAcc += real; if (skyAcc > 1 || dt > 2) { skyAcc = 0; follow(clockNow); }
    tickBoards(clockNow);
    pg.sky.update(pg.camera, real); pg.sky.shown = true;
    pg.parts.setSun(pg.sky.dir, pg.camera.position, pg.sky.daylight);
    pg.parts.fog.color.copy(pg.sky.horizon); (pg.scene.background as THREE.Color).copy(pg.sky.horizon);
    if (pg.world) { const inShell = pg.outside.blend < 0.5 && insideUnderpass(pg.camera.position.x, pg.camera.position.y, pg.camera.position.z); pg.world.group.visible = !inShell; showOverShell(!inShell); if (inShell) (pg.scene.background as THREE.Color).copy(SHELL_BG); const a = pg.legs.ahead(pg.rig); pg.world.update(pg.camera.position.x, pg.camera.position.z, a.x, a.z); }
    pg.hud.fade(pg.legs.fade, pg.legs.caption);
    pg.lineTick(pg.camera.position.x, pg.camera.position.z, real);
    pg.culler.update(pg.camera.position, real);
    if (pg.draw()) pg.renderer.render(pg.scene, pg.camera);
    if (!drawn) { drawn = true; pg.mark('frame'); document.documentElement.dataset.sim = 'ready'; pg.firstFrame(); if (pg.showWhatsNew) setTimeout(() => { if (!pg.started) pg.news.open(); }, 700); }
    if (!pg.started) return;
    govern(real);
    hudAcc += real; if (hudAcc > 0.25) { hudAcc = 0; pg.tick(); }
    saveAcc += real; if (saveAcc > 3) { saveAcc = 0; pg.persist(); }
  }
  return { frame, get heldRate() { return hold.held; }, get tunnels() { return tunnels; }, get drawn() { return drawn; }, get overShown() { return overShown; }, get pose() { return pose; }, set pose(v) { pose = v; } };
}
