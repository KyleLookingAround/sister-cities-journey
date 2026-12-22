// The page's hooks for the checks, the shots and the tools (tools/checks/*, tools/shots.mjs, tools/linestrip.mjs,
// tools/golden.mjs): window.__journey moves the journey about and reads it, window.__view reads and poses what's drawn.
// Nothing a player sees uses them. They read the page's live parts (src/page/page.ts).
import * as THREE from 'three';
import { boardStatus } from '../sim/day.ts';
import { hhmm } from '../sim/journey.ts';
import { toXZ, toLatLon } from '../sim/geo.ts';
import { meetings, planStand } from '../sim/traffic.ts';
import type { Rate } from '../app/clock.ts';
import { SURFACE } from '../render/scene.ts';
import type { Preset } from '../render/view/outside.ts';
import { insideUnderpass, underpassClearance, underpassShells } from '../render/line/underpass.ts';
import { perfReport } from '../render/perf.ts';
import { crossingsInScene } from '../render/line/junctions.ts';
import { lineInventory, lineOwners } from '../render/line/line.ts';
import { GROUND } from '../render/land.ts';
import { mapColor } from '../render/palette.ts';
import { placeOnScreen } from './walk-train.ts';
import { unitsOf } from '../sim/units.ts';
import type { Page } from './page.ts';

const DEG = Math.PI / 180;

/** m from a rail in so far within which its level counts as the rail's here: further, the stretch isn't streamed in
 *  yet and the nearest rail in is somewhere else (RailLine.level). */
const RAIL_NEAR = 30;

/** window.__journey and window.__view, reading the page's live parts. */
/** The way a camera faces, as a compass yaw (0 along +z, turning toward +x) and a pitch above level, in degrees. */
function facing(camera: THREE.Camera): { yaw: number; pitch: number } {
  const d = camera.getWorldDirection(new THREE.Vector3());
  return { yaw: Math.atan2(d.x, d.z) / DEG, pitch: Math.asin(Math.max(-1, Math.min(1, d.y))) / DEG };
}

export function installHooks(pg: Page): void {
  /** The rail's level by (x, z) from its profile, or null with none in within RAIL_NEAR. */
  const railNear = (x: number, z: number): number | null => { const y = pg.world?.railLevel(x, z, RAIL_NEAR) ?? NaN; return Number.isFinite(y) ? y : null; };
  /** A fixed camera whose heights are over the rail: set now from the rail's profile where it's in (and the nearest
   *  rail in where it isn't, as the world draws it), then set again each frame until every height is the profile's, so
   *  a camera asked for before the world round it came in doesn't keep a stand-in height (a picture's camera inside
   *  the hill at Box Tunnel, 18 December). Another pose, or none, ends it. */
  let poseGen = 0, poseKnown = true;
  const holdPose = (make: (level: (x: number, z: number) => number) => number[]): void => {
    const gen = ++poseGen;
    const once = (): boolean => { let all = true; pg.pose = make((x, z) => { const y = railNear(x, z); if (y === null) { all = false; return pg.ground.railLevel(x, z); } return y; }); return all; };
    const again = () => { if (gen !== poseGen) return; poseKnown = once(); if (!poseKnown) requestAnimationFrame(again); };
    poseKnown = once(); if (!poseKnown) requestAnimationFrame(again);
  };
  /** Hold the camera over the ground at a point, its height read again each frame while it's held: the ground comes in late
   *  and in finer steps. Known once the world has looked round from there (its `behind` is still the last place's at
   *  first) and has nothing to come. The ground is the higher of its heights and what's drawn, so a coarse block's
   *  slope never covers the camera. */
  const holdGround = (x: number, z: number, make: (ground: number) => number[]): boolean => {
    const gen = ++poseGen, t0 = performance.now(), POSE_LOOK = 1000;   // ms for the world to look round from the new place
    poseKnown = false;
    const again = (): void => {
      if (gen !== poseGen) return;
      const g = pg.ground.heightAt(x, z); pg.pose = make(Math.max(g, pg.world?.drawnAt(x, z) ?? g));
      poseKnown = performance.now() - t0 > POSE_LOOK && !pg.world?.behind(); requestAnimationFrame(again);
    };
    again(); return poseKnown;
  };
  const setPose = (p: number[] | null): void => { poseGen++; poseKnown = true; pg.pose = p; };
  window.__journey = {
    get started() { return pg.started; },
    get t() { return pg.T; }, get phase() { return pg.snap.phase; }, get seed() { return pg.seed; }, get run() { return pg.plan.state.id; }, get rate() { return pg.clock.rate; },
    get duration() { return pg.j.tArrived; }, get alteration() { return pg.j.alteration; }, get unit() { return pg.j.unit.name; }, get operator() { return pg.j.leg.service.operator; },
    /** Walk the train (src/sim/journey.ts moveTo): walk now to a free seat (its index in its car) or a spot to stand (its
     *  id, Journey.spotsIn), in the car they're in or another of their unit (`car`); the seats free now in a car (theirs
     *  if not given); the places to stand in one; the car they're in now; where they are now. */
    moveTo: (to: ({ seat: number } | { spot: number }) & { car?: number }) => pg.j.moveTo(pg.T, to),
    freeSeats: (k = pg.j.carAt(pg.T)) => pg.j.freeAt(pg.T, k).map(i => ({ i, ...pg.j.seatsIn(k)[i]! })),
    spots: (k = pg.j.carAt(pg.T)) => pg.j.spotsIn(k),
    carNow: () => pg.j.carAt(pg.T),
    /** The train's places on board, car by car (src/sim/aboard.ts): first class, the café, the galley, the quiet coach. */
    onBoard: () => (pg.j.unit.aboard ?? []).map(p => ({ ...p })),
    /** The train's coupled units, cars in each from the rear (src/sim/units.ts unitsOf). */
    formation: () => unitsOf(pg.j.unit),
    seatNow: () => ({ i: pg.j.seatAt(pg.T), ...pg.j.seatHere(pg.T) }),
    /** Where they are now, from the one source (Journey.placeAt): the car, and the seat's index in it or the spot's id. */
    placeNow: () => { const p = pg.j.placeAt(pg.T); return 'seat' in p ? { car: p.seat.car, seat: pg.j.seatsIn(p.seat.car).indexOf(p.seat) } : { car: p.car, spot: p.id }; },
    /** Their moves so far; where seat i of a car (theirs if not given) is on the canvas (CSS px), for a check to tap it. */
    moved: () => pg.j.moved,
    seatOnScreen: (i: number, k = pg.j.carAt(pg.T)) => { const s = pg.j.seatsIn(k)[i]; return s ? placeOnScreen(pg, k, s.u, 0.5, s.v) : null; },
    /** The walk in through the station (src/sim/walkin.ts): where from and how, when it reaches the platform and when they stand there. */
    walkIn: () => (pg.j.walkIn ? { from: pg.j.walkIn.from, by: pg.j.walkIn.by, kinds: pg.j.walkIn.kinds, length: pg.j.walkIn.walk?.length ?? 0, tPlatform: pg.j.tPlatform, tReady: pg.j.tReady, platform: pg.j.walkTarget } : null),
    snapshot: () => ({ ...pg.snap, pax: { ...pg.snap.pax } }),
    /** The night's pace (src/sim/pace.ts, applied by src/app/clock.ts), for the checks: its rate now, the rate the last
     *  frame ran at, whether it's easing back to real time, whether the world is behind and how fast it lets the pace run (the cap), whether the pace governs (the chosen rate
     *  kept but not run),
     *  and the next moment at or after `from` it speeds up. */
    night: (from = pg.T) => {
      const p = pg.clock.pace; if (!p) return null;
      let ramp: number | null = null; for (let t = Math.max(0, from); t < p.end; t += 5) if (p.rate(t) > 1) { ramp = t; break; }
      return { rate: p.rate(pg.T), ran: pg.clock.ran, dropping: pg.clock.dropping, behind: pg.clock.worldBehind, cap: pg.clock.capNow, pacing: pg.clock.pacing(pg.T), peak: p.peak, end: p.end, ramp };
    },
    events: () => pg.j.events.map(e => ({ ...e })),
    runs: () => pg.plans.map(p => ({ id: p.state.id, dep: p.state.dep, status: boardStatus(p.state, pg.j.start).text, arrives: p.arrives ? hhmm(p.arrives) : null, cancelled: !p.journey })),
    stops: () => pg.j.stops.map(s => ({ id: s.id, name: s.name, arr: s.arr, dep: s.dep, platform: s.platform, side: s.side })),
    begin: (withSound = false) => pg.begin(withSound),
    choose: (id: string) => { pg.choose(id); pg.refreshStart(); },
    skip: pg.skip, jumpTo: (t: number) => { pg.jumpTo(t); if (pg.onRail()) pg.j.at(pg.T, pg.snap); pg.tick(); },
    /** Jump to a few seconds before an event (by id or name), or `offset` seconds from it. */
    jumpToEvent: (key: string, offset?: number) => { const e = pg.j.events.find(e => e.id === key || e.name === key); if (e) pg.jumpTo(offset === undefined ? e.land : e.t + offset); return !!e; },
    /** The journey's time when the train is nearest a point (lat, lon), plus `offset` seconds (the shots of a place by the line). */
    timeNear: (lat: number, lon: number, offset = 0) => { const p = toXZ(lat, lon, pg.route.origin); return pg.j.timeAt(pg.j.track.nearest(p.x, p.z).s) + offset; },
    setRate: (r: Rate) => { pg.clock.rate = r; },
    pause: (v = true) => { pg.clock.paused = v; },
    outside: (on: boolean, preset?: string, dist?: number) => { pg.setOutside(on); if (preset) pg.outside.preset(preset as Preset); if (dist) { pg.outside.train = dist; pg.outside.walk = dist; } },
    look: (yawDeg: number, pitchDeg = 0) => pg.rig.setLook(yawDeg * DEG, pitchDeg * DEG),
    eyes: {
      look: () => ({ yaw: pg.rig.look.yaw / DEG, pitch: pg.rig.look.pitch / DEG }), fov: () => pg.camera.fov, moves: () => pg.rig.moves, seen: () => ({ ...pg.rig.seen }),
      zoom: () => pg.rig.zoomNow, zoomWanted: () => pg.rig.zoomWanted, gliding: () => pg.rig.glidingNow, limits: () => { const l = pg.rig.limitsNow(); return { yawMin: l.yawMin / DEG, yawMax: l.yawMax / DEG, pitchMin: l.pitchMin / DEG, pitchMax: l.pitchMax / DEG }; },
      orbit: () => ({ on: pg.outside.on, free: pg.outside.free, rel: pg.outside.rel / DEG, pitch: pg.outside.pitch / DEG, dist: pg.outside.dist, focus: pg.outside.focus.toArray() }),
      tilt: (a: number, b: number, g: number) => { pg.rig.gyro = true; pg.rig.tilt(a, b, g); },
      aim: () => pg.rig.forward.toArray(), prefs: () => ({ sens: pg.rig.prefs.sens, invert: pg.rig.prefs.invert, gyro: pg.rig.gyro }),
      preset: (k: 'window' | 'forward') => pg.rig.to(k), nearer: () => pg.rig.nearer(), scroll: () => ({ x: scrollX, y: scrollY, h: document.documentElement.scrollHeight - innerHeight }),
    },
    hud: () => ({ ...pg.info, snap: undefined }),
    /** The train's shorter journey (src/sim/condense.ts): its seams, and how much it hurries at a chainage. */
    condensed: () => (pg.j.condensed ? { seams: pg.j.condensed.seams.map(m => ({ ...m })), hurry: (s: number) => pg.j.condensed!.hurry(s) } : null),
    announcements: () => pg.j.announcements.map(a => ({ t: a.t, lang: a.lang, text: a.text, where: a.where })),
    /** Where the journey's line crosses into another country, journey time (for the checks). */
    borders: () => (pg.j.leg.borders ?? []).map(b => ({ to: b.to, t: pg.j.timeAt(b.at), estimated: !!b.estimated })),
    morning: () => pg.j.morningAt(),
    aboard: pg.aboard.debug,
    // the trip's legs (src/sim/legs.ts)
    get way() { return pg.wayId; }, get step() { return pg.stepI; },
    steps: () => pg.trip.steps.map(s => ({ kind: s.kind, leg: s.leg.id, start: s.start, end: s.end, ...(s.kind === 'bus' ? { events: s.ride.events.map(e => ({ ...e })), cut: s.ride.cut } : {}) })),
    connection: () => (pg.trip.connection ? { ...pg.trip.connection, departures: undefined } : null),
    blocked: () => ({ ...pg.trip.blocked }),
    chooseWay: (id: string) => { pg.wayId = id; pg.makeTrip(); pg.refreshStart(); },
    /** Jump to step i at t (from its start; a negative t counts back from its end). */
    jumpToStep: (i: number, t = 0) => { pg.enterStep(i); pg.jumpTo(t < 0 ? pg.trip.steps[pg.stepI]!.end + t : t); if (pg.onRail()) pg.j.at(pg.T, pg.snap); pg.tick(); },
    legs: () => ({ bus: { ...pg.legs.bus, pax: { ...pg.legs.bus.pax } }, pax: { ...pg.legs.pax }, fade: pg.legs.fade, caption: pg.legs.caption }),
  };
  window.__view = {
    // (the road traffic drawn now: src/render/traffic/roads.ts)
    roads: () => pg.roads.drawn,
    /** (how many of them stand where the passenger's train is: none, they wait behind it) */
    roadClash: () => pg.roads.clashes(),
    /** (the level crossings down near the camera, each with the vehicles queued on either side of the line) */
    roadQueues: () => pg.roads.queues().map(q => ({ ...q, ...toLatLon(q.x, q.z, pg.route.origin) })),
    /** (the parked cars drawn now: in the car parks and at the kerbs) */
    parked: () => pg.roads.parkedDrawn,
    /** (the parked cars in car parks and at kerbs, and any on a track: none) */
    parkedStats: () => pg.roads.parkedStats(),
    oneWay: () => pg.roads.oneWay(),
    roadJunctions: () => pg.roads.junctions(),
    streetsNear: (lat: number, lon: number, r?: number) => { const p = toXZ(lat, lon, pg.route.origin); return pg.roads.streetsNear(p.x, p.z, r); },
    tramLights: () => ({ ...pg.roads.tramHeld(), waits: pg.j.signalWaits.length, first: pg.j.signalWaits[0] ? { from: pg.j.signalWaits[0].from, to: pg.j.signalWaits[0].to } : null }),
    tramHold: () => pg.tramHold ? { ...pg.tramHold.last, lights: pg.roads.lightsAlong(pg.j.track).lights.length } : null,
    ready: pg.lineReady,
    /** The ground's colours where the camera is (src/render/land.ts GROUND, for the shots and checks). */
    land: () => ({ grass: '#' + GROUND.uGrass.value.getHexString(), plot: '#' + GROUND.uPlot.value.getHexString(), arable: +GROUND.uArable.value.toFixed(2), vines: +GROUND.uVines.value.toFixed(2), y: Math.round(pg.ground.heightAt(pg.camera.position.x, pg.camera.position.z)) }),
    /** The player's own figure and whether it was drawn (for the checks). */
    avatar: () => ({ drawn: !!pg.people?.me && pg.people.group.visible, where: pg.avatar.entry.where, u: pg.avatar.entry.u, v: pg.avatar.entry.v, y: pg.avatar.entry.y ?? null, sit: pg.avatar.entry.sit, seat: pg.avatar.entry.seat, cam: pg.camera.position.toArray(), h: pg.onRail() ? pg.snap.pax.h : pg.legs.pax.h, count: pg.people?.drawn ?? 0 }),
    /** The tunnel round the train (src/render/line/tunnels.ts): drawn or not, how dark it is, and whether the world is hidden. */
    /** What the world and the line draw over the journey's rails within r m of chainage s, every 4 m: anything from 0.4 m
     *  over the rail to `clear` m over it (a road deck, a beam, a roof) by name, at its height over the rail (the
     *  junctions group: Preston's Fishergate deck once crossed the sleeper's coach, 20 December). The wires and the
     *  overhead line's own steel, set over the train by design, are left out. */
    gauge: (s: number, r: number, clear = 4.8): { n: number; hits: { s: number; y: number; name: string }[] } => {
      const roots = pg.scene.children.filter(o => o.name === 'world' || o.name === 'line'), ray = new THREE.Raycaster(), up = new THREE.Vector3(0, 1, 0), hits: { s: number; y: number; name: string }[] = [];
      const skip = (o: THREE.Object3D): boolean => { for (let p: THREE.Object3D | null = o; p; p = p.parent) if (/^(wires|ole|mast|portal-ole)/.test(p.name)) return true; return false; };
      let n = 0;
      for (let q = Math.max(0, s - r); q <= Math.min(pg.j.track.length, s + r); q += 4) {
        const p = pg.j.track.at(q), y0 = pg.ground.railLevel(p.x, p.z); if (!Number.isFinite(y0)) continue;
        n++; ray.set(new THREE.Vector3(p.x, y0 + 0.4, p.z), up); ray.far = clear - 0.4; ray.camera = pg.camera;
        const h = ray.intersectObjects(roots, true).find(i => i.object.visible && !skip(i.object));
        if (h) hits.push({ s: Math.round(q), y: Math.round((h.point.y - y0) * 10) / 10, name: `${h.object.parent?.name ?? ''}/${h.object.name}` });
      }
      return { n, hits };
    },
    /** The world squares drawn now (src/render/world.ts; tools/checks/order.mjs). */
    squares: (): string[] => pg.world?.drawn() ?? [],
    /** The trees within r m of chainage s on the journey's line whose base stands more than `over` m off the ground as
     *  drawn now (TerrainLayer.drawnAt), and how many there are (tools/checks/order.mjs: floating crowns at a tunnel's mouth). */
    treesOff: (s: number, r: number, over = 1): { n: number; off: number[][] } => {
      const p = pg.j.track.at(Math.max(0, Math.min(pg.j.track.length, s))), t = pg.world?.treeBases(p.x, p.z, r) ?? [], off: number[][] = [];
      for (let k = 0; k < t.length; k += 3) { const g = pg.world!.drawnAt(t[k]!, t[k + 2]!), d = t[k + 1]! - g; if (Math.abs(d) > over) off.push([Math.round(t[k]!), Math.round(t[k + 2]!), Math.round(d * 10) / 10]); }
      return { n: t.length / 3, off };
    },
    tunnel: () => ({ drawn: !!pg.tunnels && pg.onRail() && pg.tunnels.inside(pg.snap.s) && pg.scene.getObjectByName('tunnel') !== undefined, dark: pg.tunnels && pg.onRail() ? pg.tunnels.dark(pg.snap.s + (pg.train?.cars[pg.j.carAt(pg.T)]?.mid ?? 0)) * (1 - pg.outside.blend) : 0, world: pg.world?.group.visible ?? null }),
    /** The passenger's train's model built in Blender, once it's in (src/render/traffic/unit-model.ts), else null. */
    /** Each car's plainer seats' vertex count (built after the first frame, a few at a time: TrainView.farSeats). */
    farSeats: (): number[] => pg.train?.cars.map(c => c.seatsLo.geometry.getAttribute('position')?.count ?? 0) ?? [],
    /** How many slices the far seats took (a few seats a slice, about 4 ms each: TrainView.farSeats). */
    farSlices: (): number => pg.train?.farSlices ?? 0,
    model: (): string | null => (pg.train?.group.userData.model as string | undefined) ?? null,
    /** Where car k's model has its cab's back wall, its door's saloon face, along the train (as Journey's keys are), or null. */
    cabDoor: (k: number): number | null => { const c = pg.train?.cars[k], x = c?.group.userData.cabDoor as number | undefined; return c && x !== undefined ? c.mid + x : null; },
    /** The model's near shell painted in each of the colour tokens asked: the share of its vertices that colour by its
     *  proportions (the shading baked in scales it), and the livery the spec gives (the livery check, tools/checks/liveries.mjs). */
    modelPaint: (tokens: string[]) => {
      const t = pg.train, model = t?.group.userData.model as string | undefined; if (!t || !model) return null;
      const norm = (c: THREE.Color): number[] => { const m = Math.max(c.r, c.g, c.b, 1e-4); return [c.r / m, c.g / m, c.b / m]; };
      const want = tokens.map(k => norm(mapColor(k, '#000000'))), hits = tokens.map(() => 0), c = new THREE.Color();
      let n = 0;
      t.group.traverse(o => {
        const col = o.name === 'shell-near' ? (o as THREE.Mesh).geometry.getAttribute('color') : undefined; if (!col) return;
        for (let i = 0; i < col.count; i++) { n++; const v = norm(c.setRGB(col.getX(i), col.getY(i), col.getZ(i))); want.forEach((w, k) => { if (Math.abs(w[0]! - v[0]!) < 0.08 && Math.abs(w[1]! - v[1]!) < 0.08 && Math.abs(w[2]! - v[2]!) < 0.08) hits[k]!++; }); }
      });
      return { model, operator: pg.j.leg.service.operator, livery: { ...t.spec.livery }, vertices: n, share: Object.fromEntries(tokens.map((k, i) => [k, n ? +(hits[i]! / n).toFixed(3) : 0])) };
    },
    /** Streaming (docs/DESIGN.md, Loading): whether the world is behind the train, and the rate it's held from. */
    streaming: () => ({ behind: pg.world?.behind() ?? false, held: pg.heldRate }),
    /** Where the camera is, the way it faces (yaw and pitch in degrees, for the golden views' turned shots) and the ground's height under it (for the checks of the Outside view's clearance). */
    camera: () => ({ x: pg.camera.position.x, y: pg.camera.position.y, z: pg.camera.position.z, ...facing(pg.camera), ...toLatLon(pg.camera.position.x, pg.camera.position.z, pg.route.origin), ground: pg.ground.heightAt(pg.camera.position.x, pg.camera.position.z), rail: pg.ground.railLevel(pg.camera.position.x, pg.camera.position.z) }),
    /** The renderer's live geometries and textures and the last frame's draw calls (the seams check's baseline). */
    memory: () => ({ geometries: pg.renderer.info.memory.geometries, textures: pg.renderer.info.memory.textures, calls: pg.renderer.info.render.calls, programs: pg.renderer.info.programs?.length ?? 0 }),
    /** The world disposed of and made again in the route's frame (the seams check: memory and draw calls back to where they were). */
    remakeWorld: () => pg.remakeWorld(pg.route),
    /** The frame drawn now (with ?frames=1), and whether a seam's world is still loading. */
    /** What the line's built sections drew, and whose each station, landmark and signal is (src/render/line/line.ts). */
    lineInventory: () => pg.lineRoot ? lineInventory(pg.lineRoot) : null,
    lineOwners: (claim = false) => pg.lineRoot ? lineOwners(pg.lineRoot, claim) : null,
    frame: () => ({ id: pg.frameNow, origin: { ...pg.route.origin }, swapping: !!pg.swapping, lineBuilt: !!pg.lineRoot }),
    stats: () => ({ calls: pg.renderer.info.render.calls, triangles: pg.renderer.info.render.triangles, world: pg.world?.stats() ?? null, sky: { glowDue: pg.sky.glowDue }, traffic: { calls: pg.traffic.drawn, triangles: pg.traffic.tris } }),
    /** What the last frame drew, by part of the scene (src/render/perf.ts), with the renderer's own count. */
    /** Each renderer system's budget: ms a frame, and its draw calls and triangles (src/render/system.ts). */
    systems: () => pg.systems.report(perfReport(pg.scene, pg.camera, pg.parts.sun.castShadow ? pg.parts.sun.shadow.camera : null)),
    perf: () => ({ ...perfReport(pg.scene, pg.camera, pg.parts.sun.castShadow ? pg.parts.sun.shadow.camera : null), info: { calls: pg.renderer.info.render.calls, triangles: pg.renderer.info.render.triangles } }),
    /** What each of the scene's groups costs to draw on its own (calls, triangles), for finding what's over the budget. */
    costs: () => {
      const kids = [...pg.scene.children], was = kids.map(k => k.visible), out: Record<string, { calls: number; triangles: number }> = {};
      kids.forEach((k, i) => {
        if (!was[i]) return;
        kids.forEach((o, n) => { o.visible = n === i; });
        pg.renderer.render(pg.scene, pg.camera);
        out[`${i}:${k.name || k.type}`] = { calls: pg.renderer.info.render.calls, triangles: pg.renderer.info.render.triangles };
        // the line by leg and stations
        if (k.name === 'line') { const sub = [...k.children], sw = sub.map(c => c.visible); sub.forEach((c, n) => { sub.forEach((o, m) => { o.visible = m === n; }); pg.renderer.render(pg.scene, pg.camera); out[`${i}.${n}:${c.name}`] = { calls: pg.renderer.info.render.calls, triangles: pg.renderer.info.render.triangles }; }); sub.forEach((c, n) => { c.visible = sw[n]!; }); }
      });
      kids.forEach((k, i) => { k.visible = was[i]!; });
      return out;
    },
    weather: () => ({ ...pg.weather, rain: pg.weatherView.rain, night: pg.weatherView.night, when: pg.prefs.when, surface: SURFACE.snow.value, wetness: SURFACE.wet.value }),
    /** The other trains passing the passenger's, from boarding to arrival: when (journey t), where (s), and which. */
    meetings: () => { const tmp = { s: 0, v: 0, a: 0 }; return meetings(pg.lanes, pg.trains, pg.j.track, c => pg.j.train(c - pg.j.start, tmp), pg.j.start + pg.j.tSeated, pg.j.start + pg.j.tArrived).map(m => ({ t: m.clock - pg.j.start, s: m.s, id: m.id, closing: m.closing })); },
    trains: () => pg.trains.map(t => ({ id: t.id, lane: t.lane, t0: t.t0 - pg.j.start, t1: t.t1 - pg.j.start })),
    heard: () => ({ ...pg.sound.heard }),
    /** The ground and the rail level under the camera (m above the datum), for the checks. */
    ground: () => { const c = pg.camera.position; return { x: c.x, y: c.y, z: c.z, ground: pg.world?.heightAt(c.x, c.z) ?? null, rail: railNear(c.x, c.z) }; },
    /** The trains on the board the passenger didn't choose, and when each is in sight at the platform (journey t, from seen to taken away). */
    others: () => { const stand = planStand(pg.plans); return pg.plans.filter(p => p !== pg.plan && p.journey).map(p => ({ id: p.state.id, from: p.journey!.start + p.journey!.tSeen - pg.j.start, to: p.journey!.start + p.journey!.tArrived + stand(p) - pg.j.start })); },
    crowd: () => ({ visible: pg.j.passengers.at(pg.T).length, aboard: pg.j.passengers.aboardAt(pg.T), drawn: pg.people?.drawn ?? 0 }),
    /** Hold the camera at a point in the route's frame looking at another (lat, lon and height above the rail there), or let it go. */
    pose: (at: [number, number, number] | null, look?: [number, number, number]) => {
      if (!at || !look) { setPose(null); return; }
      const a = toXZ(at[0], at[1], pg.route.origin), b = toXZ(look[0], look[1], pg.route.origin);
      holdPose(level => [a.x, level(a.x, a.z) + at[2], a.z, b.x, level(b.x, b.z) + look[2], b.z]);
    },
    /** Hold the camera where a photographer stood (lat, lon), `up` m over the ground there, facing a compass `bearing`
     *  tilted `pitch` degrees (tools/photocheck.mjs, rephotography). True once the ground there is in (poseKnown says when). */
    poseFrom: (lat: number, lon: number, up: number, bearing: number, pitch = 0): boolean => {
      const a = toXZ(lat, lon, pg.route.origin), r = bearing * DEG, far = 200;
      const bx = a.x + Math.sin(r) * far, bz = a.z - Math.cos(r) * far;
      // (a photographer within a few metres of the rail stood on its platform, its bridge or in a train: at the rail's
      // level and a platform's height over it, not on the ground under a viaduct)
      return holdGround(a.x, a.z, g => { const l = pg.world?.railLevel(a.x, a.z, 8) ?? NaN, y = (Number.isFinite(l) && l > g - 1 ? Math.max(g, l + 0.9) : g) + up; return [a.x, y, a.z, bx, y + Math.tan(pitch * DEG) * far, bz]; });
    },
    /** Hold the camera `height` m over the ground at (lat, lon), looking straight down with north up (tools/photocheck.mjs,
     *  the aerial check); the ground it takes in, half its width and height in metres. */
    poseDown: (lat: number, lon: number, height: number): { halfW: number; halfH: number } => {
      const a = toXZ(lat, lon, pg.route.origin);
      holdGround(a.x, a.z, g => [a.x, g + height, a.z, a.x, g, a.z - 0.5]);
      const cam = pg.camera as THREE.PerspectiveCamera, halfH = height * Math.tan(cam.fov * DEG / 2);
      return { halfW: halfH * cam.aspect, halfH };
    },
    /** The same in the scene's own metres (x, y, z): the shots that frame a mesh found in the scene. */
    poseXYZ: (at: [number, number, number] | null, look?: [number, number, number]) => { setPose(at && look ? [...at, ...look] : null); },
    /** A point in car k of the passenger's train in the scene's metres (u along the car from its middle, y over the
     *  floor of the deck the passenger rides, v across it): for a camera held inside a car the passenger can't walk to (a
     *  double-deck train's bar car). */
    carPoint: (k: number, u: number, y: number, v: number) => { const c = pg.train?.cars[k]; if (!c) return null; c.group.updateMatrixWorld(); return c.group.localToWorld(new THREE.Vector3(u, pg.j.unit.floor + y, v)).toArray(); },
    /** What the resolution governor has left drawn (src/app/governor.ts): the pixels per CSS pixel. */
    governed: () => ({ ratio: pg.parts.renderer.getPixelRatio() }),
    /** Whether the fixed camera's heights are all from the rail's own profile (true with no fixed camera): a tool
     *  waits for it before a shot. */
    poseKnown: () => poseKnown,
    /** Hold the camera by a point on the line (lat, lon): `along` m along the track from it (negative behind), `across`
     *  m to its right, `up` m over the rail, looking at the point `lookUp` m over the rail (the shots of meeting places). */
    /** Hold the camera over the train's own track `ahead` m beyond its front (negative: that far behind its tail, looking
     *  back), `up` m over the rail, looking along the track to `far` m further (the checks: tools/checks/track.mjs). */
    poseAhead: (ahead: number, up: number, far: number) => {
      // (negative: behind the train's tail, looking back along the track it has come by, which is all there; ahead the
      // track held can end a couple of hundred metres on)
      const back = ahead < 0, s0 = back ? Math.max(0, pg.snap.s - pg.j.length / 2 + ahead) : Math.min(pg.j.track.length, pg.snap.s + pg.j.length / 2 + ahead);
      const a = pg.j.track.at(s0), b = pg.j.track.at(back ? Math.max(0, s0 - far) : Math.min(pg.j.track.length, s0 + far));
      // (aimed at the rail's level under the camera, not the far point's: at tier 0 that can be a stand-in level)
      holdPose(level => { const y = level(a.x, a.z); return [a.x, y + up, a.z, b.x, y, b.z]; });
    },
    /** Hold the camera by chainage on the journey's line: at chainage `s`, `across` m to the right of the way of travel
     *  (negative, the left) and `up` m over the rail there, looking at chainage `look`, `lookAcross` m across and
     *  `lookUp` m over the rail there; each height from the rail's own profile at its chainage (the world's rail level
     *  within RAIL_NEAR of the track), never the ground's, so a camera by a tunnel mouth in a deep cutting stands in the
     *  cutting, not on the hill. False, and the camera left as it was, while either profile isn't in yet: wait for the
     *  world round the place and ask again. */
    poseOn: (s: number, across: number, up: number, look: number, lookAcross = 0, lookUp = 0) => {
      const L = pg.j.track.length, a = pg.j.track.at(Math.max(0, Math.min(L, s))), b = pg.j.track.at(Math.max(0, Math.min(L, look)));
      const ya = railNear(a.x, a.z), yb = railNear(b.x, b.z); if (ya === null || yb === null) return false;
      setPose([a.x - a.dz * across, ya + up, a.z + a.dx * across, b.x - b.dz * lookAcross, yb + lookUp, b.z + b.dx * lookAcross]);
      return true;
    },
    /** The ground's height `across` m to the right of chainage `s` (negative, the left) and the rail's level there, or
     *  null for either not in yet: how deep a cutting is (tools/pages/pictures.mjs, a tunnel's mouth). */
    groundAt: (s: number, across: number) => {
      const p = pg.j.track.at(Math.max(0, Math.min(pg.j.track.length, s))), x = p.x - p.dz * across, z = p.z + p.dx * across;
      const g = pg.world?.heightAt(x, z) ?? NaN;
      return { ground: Number.isFinite(g) ? g : null, rail: railNear(p.x, p.z) };
    },
    /** The rail's level at chainage `s` on the journey's line, from its profile; null while that stretch isn't in. */
    railAt: (s: number) => { const p = pg.j.track.at(Math.max(0, Math.min(pg.j.track.length, s))); return railNear(p.x, p.z); },
    poseAt: (lat: number, lon: number, along: number, across: number, up: number, lookUp = 2, lookAcross = 0) => {
      // (NaN for lat: where the train is now)
      const q = Number.isFinite(lat) ? toXZ(lat, lon, pg.route.origin) : { x: pg.trainAt.x, z: pg.trainAt.z }, s = pg.j.track.nearest(q.x, q.z).s, p = pg.j.track.at(s);
      const ex = p.x + p.dx * along - p.dz * across, ez = p.z + p.dz * along + p.dx * across;
      const lx = p.x - p.dz * lookAcross, lz = p.z + p.dx * lookAcross;
      holdPose(level => [ex, level(ex, ez) + up, ez, lx, level(p.x, p.z) + lookUp, lz]);
    },
    /** For tools/linestrip.mjs, the whole line read in one go: the rail leg's chainages from the first call to the last,
     *  its stations and named features by chainage, the time the train's middle reaches a chainage, and a fixed camera
     *  beside the track at a chainage, `across` m to one side ('left' or 'right' of the way of travel), `up` m over the
     *  rail, looking square out from the line. */
    strip: {
      // from the timeline (where the train's middle is at each stop's time, the last a second before it arrives, when the
      // train is still on the line), which holds on every tier
      range: () => { const first = pg.j.stops[0], last = pg.j.stops[pg.j.stops.length - 1], sAt = (t: number) => pg.j.at(t).s; return first && last ? [sAt(Number.isFinite(first.dep) ? first.dep : first.arr), sAt(last.arr - 1)] : [0, pg.j.track.length]; },
      marks: () => [...pg.j.stops.map((st, i) => ({ s: pg.j.at((Number.isFinite(st.arr) ? st.arr : st.dep) - (i === pg.j.stops.length - 1 ? 1 : 0)).s, name: st.name, kind: 'station' })), ...(pg.j.leg.features ?? []).filter(f => f.name).map(f => ({ s: (f.from + f.to) / 2, name: f.name!, kind: f.kind, from: f.from, to: f.to }))].sort((a, b) => a.s - b.s),
      // the time the train's middle reaches s, by halving between the first departure and the last arrival on the
      // timeline itself (Journey.timeAt reads a table a skeleton line's condensed run doesn't fill)
      timeAt: (s: number) => {
        const first = pg.j.stops[0], last = pg.j.stops[pg.j.stops.length - 1]; if (!first || !last) return pg.j.timeAt(s);
        let lo = Number.isFinite(first.dep) ? first.dep : first.arr, hi = last.arr - 1;
        for (let k = 0; k < 40 && hi - lo > 0.2; k++) { const mid = (lo + hi) / 2; if (pg.j.at(mid).s < s) lo = mid; else hi = mid; }
        return hi;
      },
      pose: (s: number, side: 'left' | 'right', across = 4, up = 2.6, out = 60) => {
        const p = pg.j.track.at(Math.max(0, Math.min(pg.j.track.length, s))), k = side === 'right' ? 1 : -1;
        const ex = p.x - p.dz * across * k, ez = p.z + p.dx * across * k, lx = p.x - p.dz * out * k, lz = p.z + p.dx * out * k;
        holdPose(level => { const ry = level(p.x, p.z); return [ex, ry + up, ez, lx, ry + up - 3, lz]; });
      },
    },
    /** The level crossings in the scene (src/render/line/junctions.ts), nearest the train first, in lat/lon. */
    /** The scene, for the checks that look at what's drawn (read only). */
    scene: () => pg.scene,
    /** Points on the line's track (the train's own, clear of the train) at about each distance from the camera, on
     *  screen, in CSS pixels (for the checks: the track's colour near and far, tools/checks/track.mjs). */
    trackOnScreen: (dists: number[]) => {
      // every point of the train's own track (clear of the train) within 15% of each distance, on screen; the check
      // keeps those that read near grey and takes their median, so a bridge over the line or a crest in the way doesn't
      // decide it
      const v = new THREE.Vector3(), w = new THREE.Vector3(), half = pg.j.length / 2 + 10, L = pg.j.track.length;
      return dists.map(want => {
        const pts: { d: number; x: number; y: number; r: number }[] = [];
        for (let s = 0; s <= L; s += 3) {
          if (Math.abs(s - pg.snap.s) < half) continue;
          const p = pg.j.track.at(s); v.set(p.x, pg.ground.railLevel(p.x, p.z) - 0.2, p.z);
          const d = v.distanceTo(pg.camera.position); if (Math.abs(d - want) > want * 0.15) continue;
          w.copy(v).project(pg.camera); if (w.z > 1 || Math.abs(w.x) > 0.97 || Math.abs(w.y) > 0.97) continue;
          // (and how many pixels 1.2 m of track covers there, so each sample spans a sleeper and the ballast between)
          pts.push({ d, x: (w.x + 1) / 2 * innerWidth, y: (1 - w.y) / 2 * innerHeight, r: Math.max(1, Math.round(1.2 * innerHeight / (2 * Math.tan(pg.camera.fov * Math.PI / 360)) / d / 2)) });
        }
        return pts;
      });
    },
    /** Inside a station's subway (src/render/line/underpass.ts): whether the camera is, and the shells drawn. */
    subway: () => ({ inside: insideUnderpass(pg.camera.position.x, pg.camera.position.y, pg.camera.position.z), clear: underpassClearance(pg.camera.position.x, pg.camera.position.y, pg.camera.position.z), world: pg.world?.group.visible ?? null, over: pg.overShown, shells: underpassShells() }),
    /** The named landmarks drawn on the journey's legs (src/render/line/landmarks.ts), by feature id. */
    landmarks: () => { const out: string[] = []; pg.scene.traverse(o => { if (o.name === 'landmarks' && Array.isArray(o.userData.drawn)) out.push(...(o.userData.drawn as string[])); }); return [...new Set(out)]; },
    crossings: () => crossingsInScene().map(c => ({ ...toLatLon(c.x, c.z, pg.route.origin), down: c.down, barrier: c.barrier, d: Math.hypot(c.x - pg.trainAt.x, c.z - pg.trainAt.z) })).sort((a, b) => a.d - b.d),
    /** Stand the camera a few metres in front of the nearest platform departure board, looking at it (for the shots). */
    boardPose: (dist = 4.5) => {
      let best: number[] | null = null, bd = Infinity;
      pg.scene.traverse(o => {
        const m = o as THREE.Mesh; if (o.name !== 'departure-board' || !m.geometry) return;
        const P = m.geometry.getAttribute('position'), N = m.geometry.getAttribute('normal');
        for (let k = 0; k + 3 < P.count; k += 4) {
          const x = (P.getX(k) + P.getX(k + 2)) / 2, y = (P.getY(k) + P.getY(k + 2)) / 2, z = (P.getZ(k) + P.getZ(k + 2)) / 2, d = Math.hypot(x - pg.camera.position.x, z - pg.camera.position.z);
          if (d < bd) { bd = d; best = [x, y, z, N.getX(k), N.getZ(k)]; }
        }
      });
      if (!best) return false;
      const [x, y, z, nx, nz] = best as [number, number, number, number, number];
      setPose([x + nx * dist, y - 0.5, z + nz * dist, x, y, z]);
      return true;
    },
    where: () => { const c = pg.train!.cars[pg.j.carAt(pg.T)]!; return { cam: pg.camera.position.toArray(), car: c.group.position.toArray(), rot: c.group.rotation.toArray(), inside: c.inside[0]!.visible, visible: pg.train!.group.visible, pax: { ...pg.snap.pax }, fov: pg.camera.fov }; },
  };
}
