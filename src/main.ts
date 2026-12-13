// The page: joins the sim, the world and the panels. It draws the morning's departures from the seed (src/sim/day.ts),
// builds the scene, the world (src/render/world.ts) and the line (src/render/line.ts), puts the chosen train on its
// track, and runs the loop: the clock moves the journey on, the train and the passenger's eyes follow it, the sound
// and the HUD are told. The start screen sits over the live platform until Start. A reload carries on where it was
// (twin-towns-save-v1). For the checks and shots: window.__seed seeds it, window.__alter (or ?alter=1) forces the
// platform alteration, and window.__journey moves it about; data-sim="ready" goes on once the first frame is drawn.
import { Clearance } from './render/clearance.ts';
import './ui/styles/tokens.css';
import './ui/styles/ride.css';
import * as THREE from 'three';
import type { FrameDef, RouteDef } from './sim/types.ts';
import { blankSnapshot, hhmm, secs, SAVE_VERSION, type Journey, type JourneySave, type Snapshot } from './sim/journey.ts';
import { planDay, boardStatus, dayAnnouncements, type Plan } from './sim/day.ts';
import { freshSeed } from './sim/random.ts';
import type { SeatPref } from './sim/units.ts';
import { Clock } from './app/clock.ts';
import { loadPrefs, wantsShadows, pixelCap, type Prefs } from './app/prefs.ts';
import { load, save, drop, SAVE_KEY } from './app/storage.ts';
import { TRAVELLER_KEY } from './app/traveller.ts';
import { createScene } from './render/scene.ts';
import { Sky } from './render/sky.ts';
import { TrainView, type Ground } from './render/train.ts';
import { CrowdView } from './render/crowd.ts';
import { Avatar } from './render/avatar.ts';
import { packAvatar } from './sim/avatar.ts';
import { EyeRig } from './render/camera.ts';
import { OutsideRig, type Preset } from './render/outside.ts';
import { Sound } from './render/sound.ts';
import { createWorld, loadTerrain, type World } from './render/world.ts';
import { buildLine, updateLine, FIRST_REACH } from './render/line.ts';
import { SHELL_LAYER } from './render/underpass.ts';
import { h } from './ui/dom.ts';
import { loading } from './ui/loading.ts';
import { buildStart } from './ui/start.ts';
import type { PickerData } from './ui/picker.ts';
import { buildWhatsNew } from './ui/whatsnew.ts';
import { whatsNewDue } from './app/whatsnew.ts';
import { buildHud, type HudInfo } from './ui/hud.ts';
import { buildChrome } from './ui/chrome.ts';
import { buildBoard, calling } from './ui/board.ts';
import { CREDITS, creditsSheet, settingsSheet } from './ui/sheets.ts';
import { lookSheet } from './ui/look.ts';
import { buildAboard } from './ui/aboard.ts';
import { waysOf } from './sim/connections.ts';
import { NET, choice, choice as chosenJourney, routeAt as plannedAt, framesWanted, tier0Forced, tier0Region, tier0Wanted, journeyLine, stations, iconic, startPlaces, destinationsFrom, dailyJourney, today, rideable, hasSkeleton, loadSkeleton, prepare, prepareAll, preparedAt, streamTracks, onTracks } from './app/network.ts';
import { notice } from './ui/notice.ts';
import { dayOf, streakOf } from './sim/daily.ts';
import { DAILY_EVERY, dailyChannel } from './sim/shared.ts';
import { fareFor } from './sim/network.ts';
import { Trip, framesOf } from './sim/legs.ts';
import { LegsView } from './render/legs.ts';
import { buildWays, wayInfo, walkWords, busWords, connectionWords, connectionBoard } from './ui/legs.ts';
import { cultureLines } from './app/facts.ts';
import { shareUrl, seedAsked } from './app/share.ts';
import { WHENS, type When } from './sim/timeofday.ts';
import { SEASON_CHOICES } from './sim/season.ts';
import { dateFor } from './app/season.ts';
import { drawWeather, weatherWords, WEATHER_CHOICES, type WeatherChoice } from './sim/weather.ts';
import { buildLanes, drawTraffic, planObstacles, planStand, trafficAt, boardOthers, type TrafficTrain } from './sim/traffic.ts';
import { TrafficView, modelKey, ruleKey, type Mover } from './render/traffic.ts';
import { TramHold } from './render/tram-hold.ts';
import { Track } from './sim/route.ts';
import { toXZ, toLatLon } from './sim/geo.ts';
import { shiftTo, shiftHm, utcOffset, clockKey } from './sim/zones.ts';
import { countryOfLang } from './sim/borders.ts';
import { WeatherView } from './render/weather.ts';
import { Together, buildTogetherUi } from './together.ts';
import { Culler } from './render/cull.ts';
import { PACKS, contextFor, spotsFor, withMatch } from './app/packs.ts';
import { buildStyleAt, gradeAt, metroStyleAt } from './sim/packs.ts';
import { asSkeleton, dressStations } from './sim/tier0.ts';
import { dressHalls, dressStops } from './sim/stops.ts';
import { bestWords } from './sim/units.ts';
import { demLoaded, TERRAIN_CREDIT } from './render/tier0/dem.ts';
import { OSM_CREDIT } from './render/tier0/osm.ts';
import { RoadTraffic } from './render/roads.ts';
import { DecalAtlas, WorldDecals, shelterAdverts, type Decor } from './render/decals.ts';
import { loadFonts } from './render/art/fonts.ts';
import { RegionLook, crowdBright } from './render/regionlook.ts';
import { landLookup } from './render/land.ts';
import { buildOverheard } from './ui/overheard.ts';
import type { Sheet } from './ui/sheet.ts';
import { watchErrors } from './app/vitals.ts';
import type { Page } from './page/page.ts';
import { installHooks } from './page/hooks.ts';
import { openReport as openReportOf } from './page/report.ts';
import { walkInFloor } from './page/walk-in.ts';
import { carriageThings } from './page/carriage.ts';
import { onwardOf } from './page/onward.ts';
import { rideLoop } from './page/loop.ts';
import { visit } from './page/visit.ts';
import { afterFrames, compiled, oneSetOfStations, prefetchOthers, startMarks } from './page/startup.ts';

declare global {
  interface Window { __seed?: number; __alter?: boolean; __journey?: unknown; __view?: unknown; __frameT?: number; __when?: When; __weather?: WeatherChoice; __blocked?: boolean; __miss?: boolean; __way?: string; __walkIn?: boolean }
}

watchErrors();
/** The page's live parts, for the modules moved out of this file (src/page/page.ts). */
const page: Page = {
  get started() { return started; }, get T() { return T; }, set T(v) { T = v; }, get snap() { return snap; }, get seed() { return seed; }, get plan() { return plan; }, get plans() { return plans; },
  get j() { return j; }, get trip() { return trip; }, get stepI() { return stepI; },
  get wayId() { return wayId; }, set wayId(v) { wayId = v; },
  get route() { return route; }, get prefs() { return prefs; }, get weather() { return weather; }, get lanes() { return lanes; }, get trains() { return trains; }, get clock() { return clock; },
  get parts() { return parts; }, get scene() { return scene; }, get camera() { return camera; }, get renderer() { return renderer; }, get ground() { return ground; }, get world() { return world; }, get train() { return train; }, get people() { return people; }, get avatar() { return avatar; },
  get tunnels() { return loop.tunnels; }, get legs() { return legs; }, get roads() { return roads; }, get tramHold() { return tramHold; }, get traffic() { return traffic; }, get weatherView() { return weatherView; }, get sound() { return sound; }, get rig() { return rig; }, get outside() { return outside; }, get info() { return info; }, get aboard() { return aboard; },
  get lineReady() { return lineReady; }, get lineRoot() { return lineRoot; }, get frameNow() { return frameNow; }, get swapping() { return swapping; }, get heldRate() { return loop.heldRate; },
  get overShown() { return overShown; }, get trainAt() { return trainAt; },
  get pose() { return loop.pose; }, set pose(v) { loop.pose = v; },
  get journey() { return journey; }, get walkIn() { return walkIn; }, get together() { return together; }, get tier0() { return tier0; }, get canvas() { return canvas; }, get ui() { return ui; },
  get hud() { return hud; }, get clearance() { return clearance; }, get onDaily() { return onDaily; },
  get dailyNoted() { return dailyNoted; }, set dailyNoted(v) { dailyNoted = v; }, set weather(v) { weather = v; },
  get overheard() { return overheard; }, get sky() { return sky; }, get regionLook() { return regionLook; }, get worldDecals() { return worldDecals; }, get culler() { return culler; },
  get showWhatsNew() { return showWhatsNew; }, get news() { return news; }, get nextSay() { return nextSay; }, set nextSay(v) { nextSay = v; },
  get sayDay() { return sayDay; }, get nextDay() { return nextDay; }, set nextDay(v) { nextDay = v; }, get origin() { return origin; },
  advance, skipSays, lastStep, keepPrefs: () => keepPrefs(), lineTick, draw, mark: k => mark(k), firstFrame: () => firstFrame(), weatherAt: (c, at) => weatherAt(c, at), cloudOf: () => cloudOf(),
  persist, localDay: () => localDay(), walkDeckFor: jj => walkDeckFor(jj), walkInGround: jj => walkInGround(jj), showOverShell,
  begin, choose, refreshStart, skip, jumpTo, onRail, tick, setOutside: on => setOutside(on), makeTrip, enterStep, remakeWorld,
};
const { walkInGround, walkDeckFor } = walkInFloor(page);
const { placePapers, heardOn } = carriageThings(page);
const screen = loading();
screen.progress('code', 1);
const showWhatsNew = whatsNewDue();   // before anything saves the prefs: a first visit has none yet
const prefs: Prefs = loadPrefs();
// the journey chosen (src/boot.ts, src/app/network.ts): from one place to another through the network, its route
// planned at the time of day chosen (src/sim/network.ts) with its connections (the walk across Piccadilly, the train
// on to Oxford Road, the coach, the parked 192); a region abroad has its own tiles, fetched only then, and credits
const journey = choice(), region = NET.regions[NET.places[journey.from]!.region]!;
// a skeleton line (tier 0, docs/DESIGN.md): drawn by rule, its stations' missing parts made by rule (src/sim/tier0.ts);
// ?tier=0 draws a built line so too, as the skeleton import would give it, to compare the look
// a journey from tiled lines onto skeleton ones has its skeleton legs so, the rest from their tiles
const tier0 = tier0Wanted(), forced = tier0Forced(), osmWanted = new URLSearchParams(location.search).get('osm') !== '0' && (window as { __osm?: number }).__osm !== 0;
const routeAt = (hours: number) => { const r = plannedAt(hours, dateFor(choice(), prefs.season).date); return dressHalls(dressStops(forced ? dressStations(asSkeleton(r)) : tier0 ? dressStations(r) : r), (lat, lon) => metroStyleAt(PACKS, { lat, lon })); };
const ruleCredits = tier0 ? [...(demLoaded() ? [TERRAIN_CREDIT] : []), ...(osmWanted ? [OSM_CREDIT] : [])] : [];
CREDITS.splice(1, 3, ...(forced || tier0Region() ? [] : region.credits ?? CREDITS.slice(1, 4)), ...ruleCredits);
const hoursOf = (w: When) => WHENS.find(x => x.id === w)?.hours ?? 0;
// this visit's sky: a shared link's, the checks', riding with others', a reopened moment's (src/page/visit.ts)
const { sharedMode, moment, keepPrefs } = visit(prefs);
const SHARED_WAY = 'shared-train';
let route = routeAt(hoursOf(prefs.when));
if (sharedMode) { const rail = route.legs.find(l => l.kind === 'rail'); if (rail) route = { ...route, ways: [{ id: SHARED_WAY, name: 'Train', legs: [rail.id] }] }; }
// the day's football from the culture packs round the journey's end: fans in their club's colours (src/app/packs.ts)
let kit: string[] | null = null;
({ route, kit } = withMatch(route, choice().to));
// with frames (docs/decisions/ADR-2026-12-06-frame-seams.md): the page draws one frame at a time, the first ridden's
// first; `route` is in the frame drawn now (its origin, region and tile sets), swapped at the trip's seams
const framesOn = framesWanted();
/** The route as drawn in frame f: its origin, region and tile sets. */
const inFrame = (r: RouteDef, f: FrameDef): RouteDef => { const { region: _r, tileSets: _t, ...rest } = r; return { ...rest, origin: f.origin, ...(f.region ? { region: f.region } : {}), ...(f.tileSets ? { tileSets: f.tileSets } : {}) }; };
let frameNow: string | null = null;
if (framesOn) { const f0 = framesOf(route)[0]; if (f0) { route = inFrame(route, f0); frameNow = f0.id; } }
/** The route's line as drawn now: with frames, only the rail legs measured in the frame drawn. */
const lineRoute = (r: RouteDef): RouteDef => (frameNow === null ? r : { ...r, legs: r.legs.filter(l => l.kind !== 'rail' || !l.frame || l.frame.id === frameNow) });
const saved = load<JourneySave>(SAVE_KEY);
// the Daily journey (src/sim/daily.ts): one for everyone today; on it, With others gathers on its departures every ten
// minutes, and riding it far enough keeps the streak (by local date, on the device)
// (from the iconic journeys the built network can plan, src/app/network.ts: known at once, its streak from prefs, and
// the same once the skeleton is in)
let daily = dailyJourney(), onDaily = !!daily && daily.from === journey.from && daily.to === journey.to;
const localDay = () => dayOf(Date.now(), new Date().getTimezoneOffset());
let dailyNoted = false;
const together = sharedMode ? new Together(route, s => planDay(route, s, { seat: prefs.seat }).plans, Date.now(), { every: onDaily ? DAILY_EVERY : 1 }) : null;
if (together) together.look = packAvatar(prefs.avatar);
const resumable = !together && !moment && saved && saved.v === SAVE_VERSION && saved.route === route.id ? saved : null;
const params = new URLSearchParams(location.search);
const forceAlter = window.__alter ?? (params.has('alter') ? params.get('alter') !== '0' : undefined);
// the walk in through the station (src/sim/walkin.ts): as set, as a resumed journey had it, never riding with others
let walkIn = !together && (window.__walkIn ?? moment?.walk ?? resumable?.walkIn ?? prefs.walkIn);
let seed = together ? together.slot.seed : moment ? moment.seed : typeof window.__seed === 'number' ? window.__seed >>> 0 : seedAsked(location.search) ?? resumable?.seed ?? freshSeed();
// the culture packs' facts on the loading screen now they're loaded (src/app/facts.ts): the day's match, a line overheard
screen.more(cultureLines(route, PACKS, id => { const p = NET.places[id]; return p ? contextFor(route, { lat: p.lat, lon: p.lon }, { place: id }) : null; }, seed));
// the way (by train, or the 192) and the trip's legs (src/sim/legs.ts); ?blocked=1 forces the replacement coach, ?miss=1 the missed connection
const forceBlocked = window.__blocked ?? (params.has('blocked') ? params.get('blocked') !== '0' : undefined);
const forceMiss = window.__miss ?? params.has('miss');
let wayId = together ? SHARED_WAY : window.__way ?? params.get('way') ?? resumable?.way ?? waysOf(route)[0]?.id ?? 'train';
let trip!: Trip, stepI = 0;

// ---- the scene ----
const canvas = document.getElementById('gl') as HTMLCanvasElement;
const parts = createScene(canvas, { quality: prefs.quality, shadows: wantsShadows(prefs), pixelCap: pixelCap(prefs) });
const { renderer, scene, camera } = parts;
const origin = route.origin;
// the clocks (src/sim/zones.ts): every time is in the base, the start's country; shown local where the passenger is
const baseOf = () => route.base ?? 'GB';
const countryOfPlace = (id: string) => countryOfLang(route.places[id]?.lang ?? 'en-GB');
const shiftAt = (country: string) => shiftTo(baseOf(), country, route.date);
/** A place's clock: its region's zone in a country on several (src/sim/zones.ts). */
const clockOfPlace = (id: string) => clockKey(countryOfPlace(id), route.places[id]?.region);
const localAt = (clock: number, place: string) => shiftHm(hhmm(clock), shiftAt(clockOfPlace(place)));
const sky = new Sky(scene, route.date, origin.lat, origin.lon, utcOffset(baseOf(), route.date));
// the weather (src/sim/weather.ts), from the seed and the climate where the passenger is, or as chosen; drawn again
// as the train goes (the loop), so it changes along a long journey
const startPlace = () => { const id = route.legs[0]?.from ?? ''; const p = route.places[id]; return p ? { lat: p.lat, lon: p.lon } : route.origin; };
const weatherAt = (clock: number, at: { lat: number; lon: number; height?: number } = startPlace()) => drawWeather(seed, route.date, clock, prefs.weather, at, baseOf());
let weather = weatherAt(secs(route.start));
const cloudOf = () => (weather.kind === 'fog' ? 1 : weather.cloud);
sky.setCloud(cloudOf()); sky.setClock(secs(route.start));
// the sky's reflection, for the glass and the paint: the dome drawn once into an environment map
function makeEnv(): THREE.Texture | null {
  try {
    const envScene = new THREE.Scene(), envSky = new Sky(envScene, route.date, origin.lat, origin.lon, utcOffset(baseOf(), route.date));
    envSky.setClock(secs(route.start) + 600); envSky.setCloud(cloudOf()); envSky.update(new THREE.PerspectiveCamera(), 0);
    const pm = new THREE.PMREMGenerator(renderer), t = pm.fromScene(envScene, 0.02, 0.1, 6000).texture; pm.dispose(); return t;
  } catch { return null; }
}
let env: THREE.Texture | null = makeEnv();

let world: World | null = null;
const makeWorld = (r: RouteDef, start?: string): World => createWorld(r, { ...(start ? { start } : {}), quality: prefs.quality, styleAt: (lat, lon) => buildStyleAt(PACKS, { lat, lon }), osm: osmWanted, tracks: streamTracks });
try { world = makeWorld(route); onTracks(p => world?.addTracks(p)); scene.add(world.group); } catch (e) {
  // (never silent: the error the checks count, and the loading screen's way out, src/boot.ts; a world that failed to build
  // once rode unseen, a long route's ground cover more than the GPU held)
  console.error('the world could not be built', e); globalThis.reportError?.(e);
}
screen.progress('terrain', 1);
if (world) { const w = world; const poll = setInterval(() => screen.progress('tiles', w.progress()), 120); void w.ready.finally(() => { clearInterval(poll); screen.progress('tiles', 1); }); }
const flat = 40;
// small static things hidden far off (src/render/cull.ts)
const culler = new Culler();
const ground: Ground & { railIn(x0: number, z0: number, x1: number, z1: number): boolean; bare(x: number, z: number): boolean } = {
  heightAt: (x, z) => (world ? world.heightAt(x, z) : flat),
  railLevel: (x, z) => { const y = world ? world.railLevel(x, z) : flat; return Number.isFinite(y) ? y : flat; },
  railIn: (x0, z0, x1, z1) => world?.railIn(x0, z0, x1, z1) ?? true,
  bare: (x, z) => world?.bareAt(x, z) ?? false,
};
// local culture on the walls (src/render/decals.ts): the packs' posters, graffiti and murals along the line and on the
// buildings by it, each from its place's context (its packs, the map round it, the date and the day's weather)
const decor: Decor = { packs: PACKS, quality: prefs.quality, at: (p, o) => contextFor(route, p, { ...o, weather }), spots: spotsFor(route) };
const atlas = new DecalAtlas(prefs.quality);
const worldDecals = new WorldDecals(route, decor, atlas, ground);
scene.add(worldDecals.group); world?.dress(worldDecals);
// the crowns and roofs the Outside camera keeps clear of (src/render/clearance.ts), from the same squares
const clearance = new Clearance(); world?.dress(clearance);
// the road traffic on the streets round the line (src/render/roads.ts), on the side of the road the country drives on
const roads = new RoadTraffic(ground, { left: ['gb', 'ie'].includes(countryOfPlace(journey.from)), low: prefs.quality === 'low',
  // (the tracks the parked cars keep clear of: each rail leg's, its services' and the running lines beside it)
  rails: route.legs.flatMap(l => l.kind === 'rail' ? [l.track, ...(l.services ?? []).map(sv => sv.track).filter((t): t is [number, number][] => !!t), ...(l.lines ?? []).map(n => n.points)] : []).map(t => (t as [number, number][]).map(p => toXZ(p[0], p[1], route.origin))),
  // (and a tram line's: the junctions it runs through have lights)
  trams: route.legs.flatMap(l => l.kind === 'rail' && l.mode === 'tram' ? [l.track.map(p => toXZ(p[0], p[1], route.origin))] : []),
  // (and the street's lights its trams wait at, where its legs carry them: the road's lights put there, so they agree)
  tramLights: route.legs.flatMap(l => { if (l.kind !== 'rail' || l.mode !== 'tram' || !l.streetSignals?.length) return []; const tr = new Track(l.track, route.origin), p = { x: 0, z: 0, dx: 0, dz: 0 }; return l.streetSignals.map(s => { tr.at(s, p); return { x: p.x, z: p.z }; }); }) });
scene.add(roads.group); world?.dress(roads);
/** The world made again for a route (another region's frame at a seam, docs/decisions/ADR-2026-12-06-frame-seams.md):
 *  the old one's squares dropped from the dressers and everything it made freed, the dressers given the new one. */
async function remakeWorld(r: RouteDef, at?: { x: number; z: number; leg: string }): Promise<void> {
  world?.dispose(); world = null;
  // (another region's terrain base, and its chunks round where the journey goes on, first: as at the start)
  if (at) await loadTerrain(r, at).catch(e => console.warn('the terrain could not be loaded', e));
  try { world = makeWorld(r, at?.leg); scene.add(world.group); for (const d of [worldDecals, clearance, roads]) world.dress(d); } catch (e) { console.error('the world could not be built', e); globalThis.reportError?.(e); }
  // (and, at a seam, the tracks round there streamed in: the line's sections are cut from them)
  const w = world; await w?.ready;
  for (let k = 0; at && w && w === world && w.behind() && k < 100; k++) await new Promise(r => setTimeout(r, 100));   // cosmetic: how often to look
}
/** Once the world being made now is ready (a world swapped at a seam meanwhile, the new one's). */
async function worldSettled(): Promise<void> { let w: World | null; do { w = world; await w?.ready; } while (w !== world); }
/** While a seam's new world loads, the trip's clock waits (the walk or coach there is held, as at the start). */
let swapping: Promise<void> | null = null;
/** The frame a step is drawn in, a rail step's own, a walk's or coach's the next rail step's (else the last one's); and
 *  where in it that train starts, at its first call. */
function frameOfStep(i: number): { frame: FrameDef; at: { x: number; z: number; leg: string } } | undefined {
  const of = (s: (typeof trip.steps)[number]) => { if (s.kind !== 'rail' || !s.leg.frame) return undefined; const p = s.journey.track.at(s.journey.stops[0]?.at ?? 0); return { frame: s.leg.frame, at: { x: p.x, z: p.z, leg: s.leg.id } }; };
  for (let k = i; k < trip.steps.length; k++) { const s = trip.steps[k]!; if (s.kind === 'rail') return of(s); }
  for (let k = i - 1; k >= 0; k--) { const s = trip.steps[k]!; if (s.kind === 'rail') return of(s); }
  return undefined;
}
/** Into frame f at a seam (docs/decisions/ADR-2026-12-06-frame-seams.md): the world and the line made again in it, the
 *  old ones freed; the clock held until the new world is ready (at most 20 s). */
function swapFrame(f: FrameDef, at: { x: number; z: number; leg: string }): void {
  frameNow = f.id; route = inFrame(route, f);
  const old = lineRoot; lineRoot = null;
  if (old) { culler.forget(old); old.removeFromParent(); old.traverse(o => { (o as THREE.Mesh).geometry?.dispose(); }); }
  const ready = remakeWorld(route, at), built = !!old;
  const done: Promise<void> = Promise.race([ready, new Promise<void>(r => setTimeout(r, 20000))]).then(() => { if (swapping === done) { if (built) makeLine(); swapping = null; } });
  swapping = done;
}
/** Inside a subway's shell the camera draws only what's in it (src/render/underpass.ts SHELL_LAYER): the subway and its
 *  stairs, the people, their posters and the lights. Nothing outside can show through or poke in (the track's bed over
 *  the ceiling, the station building's walls down to the street), whatever the distance culler shows or hides. */
let overShown = true;
function showOverShell(on: boolean): void {
  if (on === overShown) return;
  if (!on) scene.traverse(o => {
    // (marked afresh each time in: a long line's sections and the crowd's meshes come and go)
    if ((o as THREE.Light).isLight || o.name === 'crowd' || o.name === 'underpass' || o.name === 'decals') o.traverse(c => c.layers.enable(SHELL_LAYER));
  });
  camera.layers.set(on ? 0 : SHELL_LAYER); overShown = on;
}
// the line reads the ground once (the viaduct's piers, the bridges' ends), so it waits for the start's tiles (a while at most)
const mark = startMarks();
void world?.ready.then(() => mark('ready'));
// (and for the posters' and graffiti's typefaces, src/render/art/fonts.ts, a few seconds at most)
const lineReady = Promise.all([Promise.race([worldSettled(), new Promise<void>(r => setTimeout(r, 20000))]), loadFonts()])
  // the buildings' and the line's walls' paint is painted ahead first (a share of the atlas the line's own decals can't
  // crowd out; they fall back to what's painted once it's full), then the line
  .then(() => { worldDecals.prepaint(); makeLine(); mark('line'); atlas.seal(); legs.buildConcourse(); culler.scan(legs.group); screen.progress('line', 1); });
/** The line for the route as drawn now (src/render/line.ts), its first sections round the camera built at once. */
function makeLine(): void {
  try { const line = oneSetOfStations(buildLine(lineRoute(route), ground, { decor, atlas })); scene.add(line); dressShelters(line); culler.scan(line); lineRoot = line; lineTick(camera.position.x, camera.position.z, 1, true, FIRST_REACH); } catch (e) { console.warn('the line could not be built', e); }
}
/** The stations' glass shelters' adshel posters (src/render/stations.ts records each shelter's frame on its station group's
 *  userData.stops), once a group, as the line's sections are built. */
function dressShelters(g: THREE.Object3D): void {
  g.traverse(o => { if (o.userData.stops?.length && !o.userData.dressed && o.name.startsWith('station:')) { o.userData.dressed = true; try { shelterAdverts(o as THREE.Group, decor, atlas, route.origin); } catch (e) { console.warn('the shelters could not be dressed', e); } } });
}
/** A long leg's sections built round the camera and dropped far off (src/render/line.ts, updateLine), a few times a
 *  second; the sections left to build are the world's pending too (window.__lineWaiting, for the checks). */
let lineRoot: THREE.Group | null = null, lineAcc = 1;
const trainAt = { x: 0, z: 0, dx: 0, dz: 0 };
function lineTick(x: number, z: number, dt: number, all = false, reach?: number): void {
  lineAcc += dt; if (!lineRoot || (lineAcc < 0.2 && !all)) return; lineAcc = 0;
  const w = window as unknown as { __lineWaiting?: number; __lineBuilt?: number };
  w.__lineWaiting = updateLine(lineRoot, x, z, g => { dressShelters(g); culler.scan(g); }, g => culler.forget(g), all, reach);
  // (the most built of any one leg: the ways overlap, a joined leg over its parts' track, each track drawn once)
  const per = new Map<unknown, number>(); for (const s of (lineRoot.userData.sections ?? []) as { group: unknown; parent: unknown }[]) if (s.group) per.set(s.parent, (per.get(s.parent) ?? 0) + 1);
  w.__lineBuilt = Math.max(0, ...per.values());
}
// the loading screen goes once the line is built and the first frame is drawn: the start screen is then over the live view
let firstFrame!: () => void;
const framed = new Promise<void>(r => { firstFrame = r; });
// behind the loading screen nothing is drawn after the first frame (each costs the building of the start its time on
// a slow phone); once the line is in, its materials compiled and one frame more, then the start screen
let covered = true, wantFrame: (() => void) | null = null;
/** Whether to draw this frame: always once the loading screen has gone; behind it, the first frame and the one asked for. */
function draw(): boolean {
  if (!covered || !loop.drawn) return true;
  if (wantFrame) { const w = wantFrame; wantFrame = null; queueMicrotask(w); return true; }
  return false;
}
// (the materials compiled first, in the background where the browser can, so that frame doesn't stall on them)
void Promise.all([lineReady, framed]).then(() => compiled(renderer, scene, camera)).then(() => new Promise<void>(r => { wantFrame = r; })).then(() => { covered = false; mark('start'); screen.progress('frame', 1); screen.hide(); dispatchEvent(new Event('window-seat-started')); afterFrames(afterStart); });
const legs = new LegsView(scene, route, env, wantsShadows(prefs), ground);
// adshel posters on the bus legs' shelters (src/render/decals.ts), in the decals' atlas
legs.dressStops = stops => { try { shelterAdverts(stops, decor, atlas, route.origin); } catch (e) { console.warn('the shelters could not be dressed', e); } };
/** Once the start screen is up (docs/DESIGN.md, Loading): the rest of the planner (the skeleton's stations and lines,
 *  for the picker and the Daily journey), then the files for the other times of day, in the background. */
function afterStart(): void {
  // (the picker and the Daily card made again once, when the skeleton and the transit runs are all in, the sheet left
  // where it was; then the page says so, html[data-network="in"], for the checks)
  const more = hasSkeleton() ? Promise.resolve() : loadSkeleton().then(() => {
    start.setTrip(tripData);
  });
  void more.finally(() => { document.documentElement.dataset.network = 'in'; });
  void more.then(() => prepareAll()).then(() => new Promise(r => setTimeout(r, LINGER))).then(() => { if (!started) return prefetchOthers(daily, prefs.recent ?? [], journey); }).catch(e => console.warn('the other times of day could not be loaded', e));
}
/** ms on the start screen before the next journeys' starts are fetched (a player who goes straight on needs none). */
const LINGER = 8000;

// ---- the morning, the journey and the train ----
let plans: Plan[] = [], plan!: Plan, j!: Journey, train: TrainView | null = null;
// the other trains on the line (src/sim/traffic.ts), and the weather and the night (src/render/weather.ts)
const lanes = buildLanes(route);
const traffic = new TrafficView(env); scene.add(traffic.group);
const weatherView = new WeatherView(scene, parts, route, ground, weather, env, prefs.quality);
// colour by region (src/render/regionlook.ts): the façades' doors, shutters and window boxes, and the light's grade
const xzStyle = (x: number, z: number) => { const p = toLatLon(x, z, route.origin); return buildStyleAt(PACKS, p); };
const xzGrade = (x: number, z: number) => gradeAt(PACKS, toLatLon(x, z, route.origin));
const regionLook = new RegionLook(xzStyle, xzGrade, Number(route.date.slice(5, 7)), parts.look, landLookup(route.origin, route.date, xzStyle));
let trains: TrafficTrain[] = [];
const dayOpts = () => ({ seat: prefs.seat, walkIn, ...(forceAlter !== undefined ? { alter: forceAlter } : {}), ...together?.dayOpts() });
let day = planDay(route, seed, dayOpts());
let sayDay = dayAnnouncements(route, day.day);
let people: CrowdView | null = null;
const avatar = new Avatar(); avatar.dress(prefs.avatar);
const snap: Snapshot = blankSnapshot();
let T = 0;

/** Take a train: by its id, else by its service pattern's (the first of it: a time of day moves the ids). */
function choose(id: string | undefined, pattern?: string | null): void {
  if (together) id = together.pick(plans, id);
  const pick = plans.find(p => p.state.id === id && p.journey) ?? plans.find(p => p.journey && p.journey.run.pattern === (pattern ?? id)) ?? plans.filter(p => p.journey).sort((a, b) => a.journey!.start - b.journey!.start)[0]!;
  plan = pick; j = pick.journey!;
  train?.dispose();
  train = new TrainView(j.unit, env, wantsShadows(prefs)); scene.add(train.group);
  weatherView.hookTrain(train.glass, train.paint);
  placePapers();
  people?.dispose();
  people = new CrowdView(scene, j.passengers, j.unit, ground, { quality: prefs.quality, pointAt: j.events.find(e => e.id === 'feature:stockport-viaduct')?.t, ...(kit ? { kit } : {}), bright: crowdBright(Number(route.date.slice(5, 7)), weather.kind === 'rain' || weather.kind === 'drizzle', gradeAt(PACKS, toLatLon(0, 0, route.origin)).colour) });
  setMovers();
  T = 0; nextSay = 0; nextDay = 0; arrivedShown = false;
  onward.hide();
  makeTrip();
  j.at(T, snap);
  aboard.journey(j, pick.state.id, seed);
  overheard.journey(heardOn(j), seed, j.tSeated, j.tStand);
}
/** The trip for the way chosen, from the train chosen: its legs, and the view's buses and streets. */
function makeTrip(): void {
  const first = plan.journey!;
  trip = new Trip(route, wayId, seed, first, { seat: prefs.seat, ...(forceBlocked !== undefined ? { blocked: forceBlocked } : {}), miss: forceMiss });
  legs.setTrip(trip); stepI = 0; legs.enter(0); T = 0;
  const s0 = trip.steps[0]!, want = s0.kind === 'rail' ? s0.journey : first;
  if (want !== j) { j = want; useTrain(); }
}
/** A new view of the passenger's own train, for j: the weather's glass and paint hooked to it. */
function useTrain(): void {
  train?.dispose(); train = new TrainView(j.unit, env, wantsShadows(prefs)); scene.add(train.group);
  weatherView.hookTrain(train.glass, train.paint);
  placePapers();
}
/** On to step i of the trip, t from 0: a train gets its own view; a walk or a bus is the legs view's. */
function enterStep(i: number): void {
  stepI = Math.max(0, Math.min(i, trip.steps.length - 1)); const st = trip.steps[stepI]!;
  if (st.kind === 'rail' && st.journey !== j) { j = st.journey; useTrain(); }
  if (framesOn) { const f = frameOfStep(stepI); if (f && f.frame.id !== frameNow) swapFrame(f.frame, f.at); }
  T = 0; nextSay = 0; nextDay = Infinity; legs.enter(stepI);
  if (st.kind === 'rail') j.at(0, snap);
}
/** Move the trip's clock to t in the current step, going on through the steps it passes; held a while at the end. */
function advance(t: number): number {
  let st = trip.steps[stepI]!;
  while (t >= st.end && stepI < trip.steps.length - 1) { const over = t - st.end; enterStep(stepI + 1); t = over; st = trip.steps[stepI]!; }
  // a transfer coach: past its first half minute the clock moves on to it coming in (the legs view fades across)
  if (st.kind === 'bus' && st.ride.cut && t > st.ride.cut.from && t < st.ride.cut.to) t = st.ride.cut.to;
  // (on the last step the clock runs on past the arrival: the passenger stays on the platform, the station goes on)
  return stepI === trip.steps.length - 1 ? t : Math.min(t, st.end);
}
function onRail(): boolean { return trip.steps[stepI]?.kind === 'rail'; }
function lastStep(): boolean { return stepI === trip.steps.length - 1; }
/** Where Skip lands from t: the step's own next thing, else the next step's start. */
function stepSkip(t: number): { t: number; name: string } | null {
  const st = trip.steps[stepI]!, s = st.kind === 'rail' ? j.skip(t) : legs.skip(stepI, t);
  if (s && !(st.kind === 'rail' && s.name === 'Arrived' && !lastStep())) return s;
  if (!lastStep()) { const nx = trip.steps[stepI + 1]!; return { t: st.end, name: nx.kind === 'walk' ? nx.walk.target || 'Walk' : nx.kind === 'bus' ? 'The stop' : 'Your train' }; }
  return s;
}
function replan(keepRun = true): void {
  const was = keepRun && plan ? plan.state.id : undefined, wasPattern = keepRun && plan ? plan.journey?.run.pattern : undefined;
  day = planDay(route, seed, dayOpts());
  sayDay = dayAnnouncements(route, day.day);
  plans = day.plans;
  drawTrains();
  choose(was, wasPattern);
}
plans = day.plans;
/** The day's other trains, kept clear of the trains the passenger can choose. */
function drawTrains(): void { const t0 = secs(route.start); trains = drawTraffic(route, seed, t0, t0 + 2400, lanes, planObstacles(plans)); }
drawTrains();
/** The other trams of a tram line held at the lights and behind each other (null on any other line). */
let tramHold: TramHold | null = null;
/** Everything to draw but the passenger's own train: the traffic on its lanes, and the trains not chosen on their runs. */
function setMovers(): void {
  const ms: Mover[] = trains.map(tr => ({ id: tr.id, model: modelKey(tr.unit, tr.livery), cars: tr.cars, path: lanes.get(tr.lane)!, dir: tr.dir, at: (c: number, o: { s: number; v: number; on: boolean }) => { trafficAt(tr, c, o); } }));
  const stand = planStand(plans);
  // a tram line's other trams also stop at the street's lights and keep behind the tram ahead (src/render/tram-hold.ts)
  const tmp0 = { s: 0, v: 0, a: 0 }, trams = j.leg.mode === 'tram' ? new TramHold(plans.flatMap(p => {
    const pj = p.journey; if (!pj) return []; const st = stand(p);
    return [{ id: 'plan:' + p.state.id, track: pj.track, length: pj.length, dep: pj.start + pj.stops[0]!.dep, own: p === plan,
      s: (c: number) => pj.train(c - pj.start, tmp0).s, on: (c: number) => { const t = c - pj.start; return t >= pj.tSeen && t <= pj.tArrived + st; } }];
  // (where the leg carries the street's lights the trams' journeys wait at them already: only keeping behind is drawn)
  }), track => (j.leg.streetSignals?.length ? { version: 0, lights: [] } : roads.lightsAlong(track))) : null;
  tramHold = trams;
  // and the road's lights at the street's lights the passenger's tram waits at: its stage red for as long
  roads.setTramWaits(j.leg.mode === 'tram' ? j.track : null, j.signalWaits.map(w => ({ s: w.s, from: j.start + w.from, to: j.start + w.to })));
  for (const p of plans) {
    const pj = p.journey; if (!pj || p === plan) continue;
    const tmp = { s: 0, v: 0, a: 0 }, st = stand(p), id = 'plan:' + p.state.id;
    ms.push({ id, model: ruleKey(pj.leg.service), cars: pj.unit.cars, path: { track: pj.track, chain: (s: number) => s }, dir: 1,
      at: (c, o) => {
        const t = c - pj.start; o.on = t >= pj.tSeen && t <= pj.tArrived + st; pj.train(t, tmp); o.s = tmp.s; o.v = tmp.v;
        const h = trams?.at(id, c); if (h != null && h !== tmp.s) { o.v = h < tmp.s ? 0 : tmp.v; o.s = h; }
      } });
  }
  traffic.setMovers(ms);
}
/** A new time of day or weather from the start screen: the route's times, the day, the sky and its reflection. */
function setSky(when: string, choice: string, season: string = prefs.season): void {
  const w = WHENS.find(x => x.id === when)?.id ?? prefs.when, c = WEATHER_CHOICES.find(x => x[0] === choice)?.[0] ?? prefs.weather;
  const sn = SEASON_CHOICES.find(x => x[0] === season)?.[0] ?? prefs.season;
  const moved = w !== prefs.when || sn !== prefs.season;
  // another time of day whose files aren't in yet (they load after the start screen): those first
  if (moved && !preparedAt(hoursOf(w))) { void prepare(chosenJourney(), [hoursOf(w)]).then(() => setSky(w, c, sn)); return; }
  prefs.when = w; prefs.weather = c; prefs.season = sn; keepPrefs();
  if (moved) {
    ({ route, kit } = withMatch(routeAt(hoursOf(w)), chosenJourney().to)); replan();
    // a new date: the sun's day and the clocks' offset on it, and the start screen's date
    sky.setDate(route.date, utcOffset(baseOf(), route.date)); start.setWhen(dateWords());
  }
  weather = weatherAt(j.start + T); weatherView.setWeather(weather);
  sky.setCloud(cloudOf()); sky.setClock(j.start + T);
  const old = env; env = makeEnv();
  if (train) { train.glass.envMap = env; train.glass.needsUpdate = true; for (const m of train.paint) { m.envMap = env; m.needsUpdate = true; } }
  traffic.setEnv(env); weatherView.setEnv(env); old?.dispose();
  start.setSky(skyWords()); refreshStart();
}
/** The other trains on the start's board: the next few leaving in the quarter of an hour from the start. */
const others = (n: number) => { const t0 = secs(route.start); return boardOthers(route, trains, railLeg().from).filter(o => o.exp >= t0 && o.dep < t0 + 900).slice(0, n); };
const skyWords = () => `${SEASON_CHOICES.find(x => x[0] === prefs.season)?.[1] ?? ''} · ${WHENS.find(x => x.id === prefs.when)?.name ?? ''} · ${weatherWords(weather)}`;
/** The start screen's line: the day and the station. */
const dateWords = () => new Date(route.date + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }) + ` · ${fromName} station`;

// ---- the panels ----
const ui = h('div', { class: 'ui' });
document.body.append(h('div', { class: 'vignette' }), ui);
const clock = new Clock();
const sound = new Sound(prefs.sound, prefs.volume, prefs.soundDetail, prefs.soundMix, prefs.soundOut);
// (the recorded beds: fetched once the sound starts, never before)
sound.setBeds(prefs.soundBeds);
sound.setWorld(Object.values(route.places), route.origin, route.places[route.legs[0]?.from ?? '']?.lang ?? 'en-GB');
const rig = new EyeRig(camera, canvas);
const outside = new OutsideRig(); rig.outside = outside;
rig.prefs.sens = prefs.lookSens; rig.prefs.invert = prefs.lookInvert; rig.gyro = prefs.gyro;
const setOutside = (on: boolean) => { outside.set(on); hud.setView(on); hud.setFree(outside.free); };
rig.onView = () => setOutside(!outside.on);
rig.onPreset = k => { hud.setLook(k); hud.setFree(outside.free); };
let started = false, showBoard = innerWidth >= 700, arrivedShown = false, nextSay = 0, nextDay = 0;

const credits = creditsSheet();
const ways = buildWays(waysOf(route), wayId, id => { if (id === wayId) return; wayId = id; makeTrip(); refreshStart(); });
const fromName = NET.places[journey.from]!.name, toName = NET.places[journey.to]!.name;
/** Another journey from the start screen: kept for next time, and the page loads it (its files, its region). */
// a page brought back from the browser's history as it was left (the loading screen up, over the old journey):
// load it afresh, so what's shown is the journey in the address
addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
function goTo(from: string, to: string): void {
  if (from === journey.from && to === journey.to) return;
  // a journey with no train within a day at any time offered: say so and stay, rather than load nothing to ride
  if (!rideable(from, to)) { notice(`No trains from ${NET.places[from]?.name ?? from} to ${NET.places[to]?.name ?? to} in a day yet. Try a stop on the way.`, 6000); return; }
  // the journeys chosen lately, for the picker: the one chosen, and the one left
  const recent = [{ from, to }, { from: journey.from, to: journey.to }, ...(prefs.recent ?? [])];
  prefs.recent = recent.filter((r, i) => recent.findIndex(x => x.from === r.from && x.to === r.to) === i).slice(0, 8);
  prefs.from = from; prefs.to = to; keepPrefs(); drop(SAVE_KEY); drop(TRAVELLER_KEY);   // (another journey picked: not carried on from the last)
  const q = new URLSearchParams(location.search); q.delete('route'); q.set('from', from); q.set('to', to);
  // the same loading screen while the page loads the other journey (its files, its region)
  screen.show(`${NET.places[from]?.name ?? from} → ${NET.places[to]?.name ?? to}`, NET.regions[NET.places[from]?.region ?? '']?.name); screen.progress('files', 0);
  setTimeout(() => { location.search = q.toString(); }, 350);   // cosmetic: lets it fade in first
}
/** The journey's picker's data, from the network as loaded (all of it once the skeleton is in). */
function tripData(): PickerData {
  return { from: journey.from, to: journey.to, stations: stations(), starts: startPlaces(), destinations: destinationsFrom, line: journeyLine,
    iconic: iconic(NET.places[journey.from]!.region), saved: prefs.saved ?? [], recent: prefs.recent ?? [],
    countries: prefs.pickCountries ?? [], tier: prefs.pickTier ?? 'all', change: goTo,
    daily: daily ? { ...daily, streak: streakOf(prefs.dailyDays ?? [], localDay()) } : null,
    keep: saved => { prefs.saved = saved.map(x => ({ ...x })); keepPrefs(); },
    filter: (countries, tier) => { prefs.pickCountries = countries; prefs.pickTier = tier; keepPrefs(); } };
}
const start = buildStart({ ...(together ? {} : { ways }),
  title: 'Window Seat', route: route.name,
  when: dateWords(),
  place: fromName, trip: tripData(),
  plans, seat: prefs.seat,
  pick: id => { choose(id); refreshStart(); },
  seatChange: (s: SeatPref) => { prefs.seat = s; keepPrefs(); replan(); refreshStart(); },
  start: () => begin(true), fresh: () => restart(), credits: () => credits.open(), report: () => openReport(),
  ...(together ? {} : { sky: { whens: WHENS.map(w => [w.id, w.name] as [string, string]), when: prefs.when, weathers: WEATHER_CHOICES, weather: prefs.weather, seasons: SEASON_CHOICES, season: prefs.season, words: skyWords(), change: (w: string, c: string, sn: string) => setSky(w, c, sn) } }),
  extra: h('div', { class: 'together-slot' }),
});
// With others, signed in: how many others are on today's journey (its lobby), on the Daily card
if (together && daily && !together.token) together.watchDaily(dailyChannel(today()), onDaily, n => start.setDailyCount(n));
const START_ROWS = 3;   // trains on the start screen's board before More
function refreshStart(): void {
  start.setDecks(j.unit.decks === 2);
  start.setBest(j.unit.best ? bestWords(j.unit) : null);
  // the board's rows belong to the plans they were built from: rebuild it when the plans change
  // only the trains for this journey; the station's other traffic behind All departures (off unless chosen)
  const fresh = buildBoard(plans, id => { choose(id); refreshStart(); }, false, prefs.allDeps ? others(3) : [], fromName,
    { cap: START_ROWS, all: !!prefs.allDeps, setAll: on => { prefs.allDeps = on; keepPrefs(); refreshStart(); }, local: localAt });
  start.board.el.replaceWith(fresh.el); Object.assign(start.board, fresh);
  // the start screen's board shows the platform as the passenger finds it, whichever train is picked: the earliest
  // moment any of the day's journeys begins, so picking a later train never hides the earlier ones
  const firstSeen = Math.min(...plans.flatMap(p => p.journey ? [p.journey.start] : []), secs(route.start));
  start.board.update(started ? j.start + T : firstSeen, plan.state.id);
  // the way: a bus way shows its word in place of the trains; a blocked line says so
  const word = wayInfo(trip), coach = trip.steps.find(x => x.kind === 'bus');
  ways.info(word); start.board.el.hidden = !!word; ways.set(wayId);
  const cut = route.legs.find(l => l.id === trip.way.replace?.legs[0]), cutWords = cut ? `${route.places[cut.from]?.name ?? cut.from} and ${route.places[cut.to]?.name ?? cut.to}` : '';
  const out = trip.way.replace ? route.legs.find(l => l.id === trip.way.replace!.with[0]) : undefined, from = out?.kind === 'walk' && out.target ? ` from ${out.target.replace(/^Rail replacement coaches, /, '')}` : '';
  ways.blocked(trip.blocked.blocked && trip.way.replace ? `<b>No trains between ${cutWords}</b> · due to ${trip.blocked.cause}. Rail replacement coaches run${from} every ${coach?.kind === 'bus' ? coach.leg.timetable.every : 10} minutes.` : null);
}
const connBoard = connectionBoard();
const hud = buildHud({
  rate: r => { if (together && !together.canSpeed()) return; clock.rate = r; tick(); },
  skip: () => skip(),
  ticket: () => aboard.openTicket(), settings: () => settings.open(), board: () => { showBoard = !showBoard; tick(); },
  view: () => setOutside(!outside.on), preset: p => { outside.preset(p as Preset); hud.setFree(false); },
  look: k => rig.to(k), free: () => { hud.setFree(outside.toggleFree()); },
  you: () => look.open(),
});
let mini = buildBoard(plans, null, true, [], fromName);
// things to do from the seat: the camera, the album, the ticket and the guard, the secrets and the journal
const aboard = buildAboard({
  route, ui, tools: hud.el.querySelector('.tools') as HTMLElement, camera, canvas,
  heightAt: (x, z) => ground.heightAt(x, z), sound: () => prefs.sound, volume: () => prefs.volume,
  rate: () => clock.rate, setRate: r => { if (together && !together.canSpeed()) return; clock.rate = r; tick(); },
  weather: () => (sky.daylight < 0.2 ? 'After dark' : Math.asin(Math.max(-1, Math.min(1, sky.dir.y))) < 0.3 ? 'Sunny spells, a low winter sun' : 'Sunny spells'),
  // the fare is the illustrative single for the way (src/sim/network.ts), printed as texture as on a real ticket
  // "Share this journey" on the ticket: this ride's address (src/app/share.ts), the same seed and time of day
  share: () => shareUrl(location.origin + location.pathname, { from: journey.from, to: journey.to, when: prefs.when, seed, ...(params.get('date') ? { date: params.get('date')! } : {}) }),
  ticket: { from: NET.places[journey.from]!.ticket ?? fromName, to: NET.places[journey.to]!.ticket ?? toName, date: route.date, number: `${10000 + seed % 90000} ${String(seed % 1000000).padStart(6, '0')}`, price: fareFor(NET, route, wayId) },
});
// overheard in the carriage: a quiet line now and then, in the local phrasing (src/ui/overheard.ts)
const overheard = buildOverheard(ui);
// full screen and Hide buttons: two more buttons on the HUD's rail
// Your look, a sheet of its own (from the settings, and from the outside view); what's new (from the settings too)
const look = lookSheet({ ...prefs.avatar }, a => { prefs.avatar = { ...a }; keepPrefs(); avatar.dress(prefs.avatar); if (together) together.look = packAvatar(prefs.avatar); });
const news = buildWhatsNew();
const chrome = buildChrome({ ui, canvas, tools: hud.el.querySelector('.tools') as HTMLElement, prefs, keep: keepPrefs, synced: () => settings.sync(prefs) });
const settings = settingsSheet(prefs, {
  fullscreen: chrome.canFullscreen ? v => chrome.setFullscreen(v) : undefined,
  autoHide: v => chrome.setAutoHide(v),
  sound: v => { prefs.sound = v; keepPrefs(); sound.setOn(v); },
  volume: v => { prefs.volume = v; keepPrefs(); sound.setVolume(v); },
  detail: d => { prefs.soundDetail = d; keepPrefs(); sound.setDetail(d); },
  mix: m => { prefs.soundMix = m; keepPrefs(); sound.setMode(m); },
  output: o => { prefs.soundOut = o; keepPrefs(); sound.setOutput(o); },
  beds: v => { prefs.soundBeds = v; prefs.bedsChosen = true; keepPrefs(); sound.setBeds(v); },
  quality: q => { if (q === prefs.quality) return; prefs.quality = q; keepPrefs(); persist(); location.reload(); },
  sens: v => { prefs.lookSens = v; rig.prefs.sens = v; keepPrefs(); },
  invert: v => { prefs.lookInvert = v; rig.prefs.invert = v; keepPrefs(); },
  gyro: async v => { const on = await rig.setGyro(v); prefs.gyro = on; keepPrefs(); return on; },
  // the walk in: kept for next time, and the journey on the start screen planned again with it
  ...(together ? {} : { walkIn: (v: boolean) => { prefs.walkIn = v; keepPrefs(); if (!started && window.__walkIn === undefined) { walkIn = v; replan(); refreshStart(); } } }),
  restart: () => restart(),
  report: from => openReport(from),
  voice: () => sound.voiceFor('en-GB')?.name ?? null,
  look, whatsNew: news, credits,
});
// arrived: the card in the board's corner offers the trains on from here (src/page/onward.ts)
const onward = onwardOf(page, { hud, screen, keepPrefs, localAt, restart: () => restart() });
ui.append(start.el, hud.el, settings.el, look.el, credits.el, news.el);
ui.append(...ui.querySelectorAll('.chrome-show, .chrome-hint'));   // after the HUD, so each comes over it
const account = buildTogetherUi(together, ui, { route: route.id, from: journey.from, to: journey.to });
start.el.querySelector('.together-slot')?.replaceWith(account.start);
settings.slot.append(account.settings);
if (together) { together.onReplan = () => { replan(); refreshStart(); }; }
function railLeg() { return route.legs.find(l => l.kind === 'rail')!; }

// ---- Report a problem (src/page/report.ts) ----
const openReport = (from?: Sheet): void => openReportOf(page, from);

// ---- resuming, starting, skipping ----
if (resumable) {
  choose(resumable.run); if (resumable.step) enterStep(resumable.step);
  T = Math.max(0, Math.min(resumable.t, trip.steps[stepI]!.end)); start.setResume(T > 1 || stepI > 0); nextSay = j.announcements.findIndex(a => a.t > T); legs.skipped(T);
} else choose(undefined);
refreshStart();

function begin(withSound: boolean): void {
  if (started) return;
  started = true; start.hide(); hud.show(true); aboard.started(); chrome.began();
  if (withSound && prefs.sound) sound.start();
  mini = buildBoard(plans, null, true, others(2), fromName); hud.mini.replaceChildren(mini.el);
  skipSays(); tick();
}
function restart(): void {
  if (together) { location.reload(); return; }   // with others: the next shared departure
  seed = freshSeed(); drop(SAVE_KEY); if (window.__walkIn === undefined) walkIn = !together && prefs.walkIn;
  onward.hide(); sound.stopSpeech(); aboard.stopped(); aboard.closeAll(); overheard.stop();
  started = false; replan(false); weather = weatherAt(secs(route.start)); weatherView.setWeather(weather); sky.setCloud(cloudOf()); start.setSky(skyWords());
  start.setResume(false); refreshStart();
  hud.show(false); start.show(); chrome.reset();
}
function jumpTo(t: number): void { rig.cut(); if (together && !together.canSpeed()) return; T = Math.max(0, advance(t)); sound.stopSpeech(); skipSays(); legs.skipped(T); }
function skip(): void {
  const s = aboard.skipStop(T, stepSkip(T));
  // with others on the public clock, Skip hops to an earlier departure at the matching point (src/together.ts)
  if (s && together && !together.canSpeed()) together.hop(j, T, s.t); else if (s) jumpTo(s.t);
  tick();
}
/** After a jump, nothing that's already been said is said again. */
function skipSays(): void {
  nextSay = j.announcements.findIndex(a => a.t > T); if (nextSay < 0) nextSay = j.announcements.length;
  nextDay = sayDay.findIndex(a => a.clock > j.start + T); if (nextDay < 0 || stepI > 0) nextDay = sayDay.length;
}
function persist(): void { if (started && !together && !moment) save(SAVE_KEY, { v: SAVE_VERSION, route: route.id, run: plan.state.id, seed, seat: prefs.seat, alter: forceAlter ?? null, t: T, way: wayId, step: stepI, walkIn } satisfies JourneySave); }

// ---- the HUD's words ----
const info: HudInfo = { snap, line1: '', line2: '', status: null, skip: null, notice: '', toast: '', rate: 1, board: false, boardOpen: false };
function tick(): void {
  if (!onRail()) { tickLegs(); return; }
  const st = plan.state, clockNow = j.start + T, first = j.stops[0]!, svc = j.leg.service;
  const onPlatform = snap.phase === 'waiting' || snap.phase === 'arriving' || snap.phase === 'boarding';
  const here = onPlatform ? clockOfPlace(first.id) : snap.phase === 'seated' ? j.clockAt(snap.s) : clockOfPlace(j.stops[j.stops.length - 1]!.id);
  info.shift = shiftAt(here);
  // a tram's or metro's words (cars, not coaches), and where the passenger's stop isn't the end of the line, theirs
  const vehicle = j.leg.mode === 'tram' ? 'tram' : 'train', cars = j.leg.mode ? 'cars' : 'coaches';
  const ends = j.stops[j.stops.length - 1]!.name === svc.headsign, endWords = ends ? `This ${vehicle} terminates here` : 'Your stop';
  if (onPlatform) {
    info.line1 = `${shiftHm(st.dep, info.shift)} ${svc.headsign}`;
    info.line2 = `${j.leg.mode ? '' : `Plat ${first.platform ?? '–'} · `}${j.unit.cars} ${cars} · ${calling(plan)}`;
    info.status = boardStatus(st, clockNow);
  } else if (snap.phase === 'seated') {
    const nx = j.stops[snap.next] ?? j.stops[j.stops.length - 1]!, rest = j.stops.slice(snap.next + 1).map(s => s.name);
    info.line1 = snap.at >= 0 ? nx.name : `Next: ${nx.name}`;
    info.line2 = rest.length ? `Then ${rest.length > 1 ? rest.slice(0, -1).join(', ') + ' and ' + rest[rest.length - 1] : rest[0]}` : endWords;
    const exp = j.start + nx.arr;
    info.status = snap.delay >= 60 ? { text: `Exp ${localAt(exp, nx.id)}`, late: true } : { text: 'On time', late: false };
  } else {
    const end = j.stops[j.stops.length - 1]!;
    info.line1 = end.name; info.line2 = snap.phase === 'arrived' ? endWords : 'Please take all your belongings'; info.status = null;
  }
  const alt = j.alteration;
  info.notice = alt && T >= alt.t && T < first.arr ? `<b>Platform alteration</b> · now platform ${alt.to}` : j.hold && T >= j.hold.from && T < j.hold.to + 5 ? `Held at a red signal outside ${j.stops[j.stops.length - 1]!.name}` : '';
  if (stepI === 0 && j.walkIn && T < j.tReady && !info.notice) info.notice = `${j.walkTarget} · ${Math.max(1, Math.ceil((j.tReady - T) / 60))} min walk`;
  if (stepI > 0) { const w = connectionWords(trip, snap, onPlatform); if (w.line1) { info.line1 = w.line1; info.line2 = w.line2 ?? ''; info.status = w.status ?? null; } if (w.notice) info.notice = w.notice; }
  info.skip = aboard.skipStop(T, stepSkip(T))?.name ?? null;
  info.toast = started && rig.moves === 0 && T < 25 && !snap.caption ? 'Drag to look round' : '';
  if (loop.heldRate && !info.notice) info.notice = 'Loading the scenery ahead · back to ' + loop.heldRate + '× soon';
  info.rate = clock.rate; info.board = onPlatform || !!onward.at; info.boardOpen = showBoard || !!onward.at;
  if (onward.at) onward.refresh(clockNow);
  hud.update(info);
  if (onPlatform && stepI === 0) mini.update(clockNow, plan.state.id);
  if (onPlatform && stepI > 0) { if (hud.mini.firstChild !== connBoard.el) hud.mini.replaceChildren(connBoard.el); connBoard.update(trip, clockNow); }
  if (snap.phase === 'arrived' && !arrivedShown && T > j.tArrived + 1.5 && lastStep()) {
    arrivedShown = true;
    const end = j.stops[j.stops.length - 1]!, mins = Math.round((j.start + end.arr - trip.startClock) / 60), late = Math.round((end.arr - end.ttArr) / 60);
    const from = fromName;
    onward.show(end.id, end.name, localAt(j.start + end.arr, end.id), `${mins} minutes from ${from}${trip.connection?.missed ? ' · a connection missed' : ''} · ${late >= 1 ? `${late} min late` : 'on time'}`, j.start + T);
  }
}
function tickLegs(): void {
  const st = trip.steps[stepI]!, clockNow = st.start + T;
  const w = st.kind === 'walk' ? walkWords(trip, stepI, T) : busWords(trip, stepI, legs.bus);
  snap.clock = clockNow;
  info.shift = shiftAt(clockOfPlace(st.leg.from));
  info.line1 = w.line1; info.line2 = w.line2; info.status = w.status; info.notice = w.notice;
  info.skip = stepSkip(T)?.name ?? null;
  info.toast = started && rig.moves === 0 && stepI === 0 && T < 25 && !legs.caption ? 'Drag to look round' : '';
  if (loop.heldRate && !info.notice) info.notice = 'Loading the scenery ahead · back to ' + loop.heldRate + '× soon';
  info.rate = clock.rate; info.board = w.board || !!onward.at; info.boardOpen = showBoard || !!onward.at;
  if (onward.at) onward.refresh(clockNow);
  hud.update(info);
  if (w.board && !onward.at) { if (hud.mini.firstChild !== connBoard.el) hud.mini.replaceChildren(connBoard.el); connBoard.update(trip, clockNow); }
  if (st.kind === 'bus' && lastStep() && legs.bus.phase === 'arrived' && !arrivedShown && T > st.end + 1.5) {
    arrivedShown = true;
    const mins = Math.round((st.start + st.end - trip.startClock) / 60), r = st.ride;
    onward.show(st.leg.to, r.stops[r.to]!.name, shiftHm(hhmm(st.start + r.stops[r.to]!.arr), info.shift ?? 0), `${mins} minutes from ${fromName} · ${st.leg.replacement ? 'by the rail replacement coach' : `by the ${st.leg.service.route}`}`, clockNow);
  }
}

// ---- the loop ----
const loop = rideLoop(page);
requestAnimationFrame(loop.frame);
addEventListener('pagehide', persist);
addEventListener('resize', () => parts.resize());

installHooks(page);

// a moment reopened from a report's link: the same train, step and time, looking the same way, held if it asks
if (moment) {
  const DEG = Math.PI / 180;
  choose(moment.run || undefined); refreshStart(); begin(false);
  if (moment.step) enterStep(moment.step);
  jumpTo(moment.t); if (onRail()) j.at(T, snap);
  if (moment.out) { setOutside(true); outside.rel = moment.out[0] * DEG; outside.pitch = moment.out[1] * DEG; outside.train = moment.out[2]; outside.walk = moment.out[2]; }
  if (moment.yaw !== undefined) rig.setLook(moment.yaw * DEG, (moment.pitch ?? 0) * DEG);
  clock.paused = !!moment.hold; tick();
}
