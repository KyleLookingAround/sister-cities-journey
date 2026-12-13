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
import { Clock, type Rate } from './app/clock.ts';
import { loadPrefs, savePrefs, wantsShadows, pixelCap, type Prefs } from './app/prefs.ts';
import { load, save, drop, SAVE_KEY } from './app/storage.ts';
import { TRAVELLER_KEY, arrivedAt } from './app/traveller.ts';
import { createScene, SURFACE } from './render/scene.ts';
import { Sky } from './render/sky.ts';
import { TrainView, type Ground } from './render/train.ts';
import { platformGround } from './render/walk.ts';
import { CrowdView } from './render/crowd.ts';
import { Avatar } from './render/avatar.ts';
import { packAvatar } from './sim/avatar.ts';
import { EyeRig } from './render/camera.ts';
import { OutsideRig, type Preset } from './render/outside.ts';
import { Sound } from './render/sound.ts';
import { createWorld, loadTerrain, prefetchTerrain, type World } from './render/world.ts';
import { TunnelDark, hallsOf } from './render/tunnels.ts';
import { mapColor } from './render/palette.ts';
import { buildLine, updateLine, FIRST_REACH } from './render/line.ts';
import { SHELL_LAYER, insideUnderpass, underpassClearance, underpassShells, walkDeck } from './render/underpass.ts';
import { PLATFORM } from './sim/units.ts';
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
import { onwardCard } from './ui/onward.ts';
import { lookSheet } from './ui/look.ts';
import { buildAboard } from './ui/aboard.ts';
import { waysOf } from './sim/connections.ts';
import { NET, choice, choice as chosenJourney, routeAt as plannedAt, framesWanted, tier0Forced, tier0Region, tier0Wanted, journeyLine, stations, iconic, startPlaces, destinationsFrom, nextTrainsOut, dailyJourney, today, rideable, skeletonComplete, loadSkeleton, prepare, prepareAll, preparedAt, streamTracks, onTracks, prefetchStart } from './app/network.ts';
import { notice } from './ui/notice.ts';
import { dayOf, riddenEnough, streakOf } from './sim/daily.ts';
import { DAILY_EVERY, dailyChannel } from './sim/shared.ts';
import { fareFor } from './sim/network.ts';
import { Trip, framesOf } from './sim/legs.ts';
import { LegsView } from './render/legs.ts';
import { buildWays, wayInfo, walkWords, busWords, connectionWords, connectionBoard } from './ui/legs.ts';
import { cultureLines } from './app/facts.ts';
import { shareUrl, whenAsked, seedAsked } from './app/share.ts';
import { WHENS, type When } from './sim/timeofday.ts';
import { SEASON_CHOICES } from './sim/season.ts';
import { dateFor } from './app/season.ts';
import { drawWeather, weatherWords, WEATHER_CHOICES, type WeatherChoice } from './sim/weather.ts';
import { buildLanes, drawTraffic, planObstacles, planStand, trafficAt, meetings, boardOthers, type TrafficTrain } from './sim/traffic.ts';
import { TrafficView, modelKey, ruleKey, type Mover } from './render/traffic.ts';
import { TramHold } from './render/tram-hold.ts';
import { Track } from './sim/route.ts';
import { tickBoards } from './render/boards.ts';
import { toXZ, toLatLon } from './sim/geo.ts';
import { shiftTo, shiftHm, utcOffset, clockKey } from './sim/zones.ts';
import { countryOfLang } from './sim/borders.ts';
import { WeatherView } from './render/weather.ts';
import { Together, buildTogetherUi, loadMode } from './together.ts';
import { perfReport } from './render/perf.ts';
import { Culler } from './render/cull.ts';
import { PACKS, contextFor, spotsFor, withMatch } from './app/packs.ts';
import { buildStyleAt, gradeAt, metroStyleAt } from './sim/packs.ts';
import { updateCrossings, crossingsInScene } from './render/junctions.ts';
import { asSkeleton, dressStations } from './sim/tier0.ts';
import { dressHalls, dressStops } from './sim/stops.ts';
import { bestWords } from './sim/units.ts';
import { demLoaded, TERRAIN_CREDIT } from './render/tier0/dem.ts';
import { OSM_CREDIT } from './render/tier0/osm.ts';
import { OVERTURE_CREDIT } from './render/device/overture.ts';
import { RoadTraffic } from './render/roads.ts';
import { DecalAtlas, WorldDecals, paperSheet, shelterAdverts, type Decor } from './render/decals.ts';
import { loadFonts } from './render/art/fonts.ts';
import { RegionLook, crowdBright } from './render/regionlook.ts';
import { GROUND, landLookup } from './render/land.ts';
import { newspaperFor, snippetsFor, unit } from './sim/packs.ts';
import type { CrowdEntry } from './sim/crowd.ts';
import { buildOverheard } from './ui/overheard.ts';
import type { Sheet } from './ui/sheet.ts';
import { beat, watchErrors } from './app/vitals.ts';
import { momentLink, readMoment, type Moment } from './app/moment.ts';

declare global {
  interface Window { __seed?: number; __alter?: boolean; __journey?: unknown; __view?: unknown; __frameT?: number; __when?: When; __weather?: WeatherChoice; __blocked?: boolean; __miss?: boolean; __way?: string; __walkIn?: boolean }
}

watchErrors();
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
const ruleCredits = tier0 ? [...(demLoaded() ? [TERRAIN_CREDIT] : []), ...(osmWanted ? [OSM_CREDIT, OVERTURE_CREDIT] : [])] : [];
CREDITS.splice(1, 3, ...(forced || tier0Region() ? [] : region.credits ?? CREDITS.slice(1, 4)), ...ruleCredits);
const hoursOf = (w: When) => WHENS.find(x => x.id === w)?.hours ?? 0;
// a shared journey's time of day (?when=, src/app/share.ts), then the checks'
const whenLink = whenAsked(location.search); if (whenLink) prefs.when = whenLink;
if (window.__when) prefs.when = window.__when;
if (window.__weather) prefs.weather = window.__weather;
// riding with others (src/together.ts): only when the player chose it; solo makes none and runs as it always has.
// With others everyone shares one morning (the route's own time, the seeded weather; the solo choices stay saved)
// and rides the first train alone (SHARED_WAY): the walks and onward legs are solo only for now.
const soloSky = { when: prefs.when, weather: prefs.weather, season: prefs.season }, sharedMode = loadMode() === 'shared';
if (sharedMode) { prefs.when = 'morning'; prefs.weather = 'seeded'; prefs.season = 'best'; }
// a moment reopened from a report's link (src/app/moment.ts): its sky and quality for this visit only, and neither the
// settings nor the journey saved on the device are touched (never riding with others: the shared clock is its own)
const moment = sharedMode ? null : readMoment(new URLSearchParams(location.search)), ownQuality = prefs.quality;
if (moment) {
  const w = WHENS.find(x => x.id === moment.when)?.id, c = WEATHER_CHOICES.find(x => x[0] === moment.weather)?.[0], sn = SEASON_CHOICES.find(x => x[0] === moment.season)?.[0];
  if (w) prefs.when = w;
  if (c) prefs.weather = c;
  if (sn) prefs.season = sn;
  if (moment.quality) prefs.quality = moment.quality;
}
const keepPrefs = () => savePrefs(sharedMode || moment ? { ...prefs, ...soloSky, ...(moment?.quality ? { quality: ownQuality } : {}) } : prefs);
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
/** When each step of the start came (ms since the page began), for the checks and tools/loadtime.mjs. */
const marks: Record<string, number> = ((window as unknown as { __marks?: Record<string, number> }).__marks = { world: Math.round(performance.now()) });
const mark = (k: string) => {
  if (marks[k] !== undefined) return; marks[k] = Math.round(performance.now());
  // (tools/loadtime.mjs: a request marking the moment, so what was asked for before it can be counted exactly)
  if ((window as { __markRequests?: boolean }).__markRequests) void fetch(`mark-${k}`).catch(() => null);
};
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
  if (!covered || !drawn) return true;
  if (wantFrame) { const w = wantFrame; wantFrame = null; queueMicrotask(w); return true; }
  return false;
}
// (the materials compiled first, in the background where the browser can, so that frame doesn't stall on them)
/** The scene's shaders compiled, waiting for each to be ready (three's compileAsync, but a material disposed while it
 *  waits, as the world streams on a long journey, is let go rather than read: three's own throws in its timer). */
const compiled = (): Promise<void> => new Promise<void>(done => {
  let left: Set<THREE.Material>;
  try { left = renderer.compile(scene, camera) as unknown as Set<THREE.Material>; } catch { done(); return; }
  const check = (): void => {
    for (const m of left) { const p = (renderer.properties.get(m) as { currentProgram?: { isReady(): boolean } }).currentProgram; if (!p || p.isReady()) left.delete(m); }
    if (!left.size) done(); else setTimeout(check, 10);   // cosmetic: how often to look
  };
  check();
});
void Promise.all([lineReady, framed]).then(() => compiled()).then(() => new Promise<void>(r => { wantFrame = r; })).then(() => { covered = false; mark('start'); screen.progress('frame', 1); screen.hide(); dispatchEvent(new Event('window-seat-started')); afterFrames(afterStart); });
/** Each station is drawn once a route, by the first rail leg whose tracks reach it (src/render/stations.ts,
 *  stationsDrawn), so every leg's set is its own stations: an empty set is all that goes (keeping only the first leg's
 *  set lost the journey's own stations whenever another line's leg came first: Piccadilly to Stockport had none). */
function oneSetOfStations(line: THREE.Group): THREE.Group {
  const sets = line.children.flatMap(leg => leg.children.filter(c => c.name === 'stations'));
  for (const s of sets) if (!s.children.length) s.removeFromParent();
  return line;
}
const legs = new LegsView(scene, route, env, wantsShadows(prefs), ground);
// adshel posters on the bus legs' shelters (src/render/decals.ts), in the decals' atlas
legs.dressStops = stops => { try { shelterAdverts(stops, decor, atlas, route.origin); } catch (e) { console.warn('the shelters could not be dressed', e); } };
/** After the start screen has drawn a few frames and a moment more (the background's parsing would hold up its first). */
function afterFrames(f: () => void, n = 3): void { if (n > 0) requestAnimationFrame(() => afterFrames(f, n - 1)); else setTimeout(f, 1000); }   // cosmetic: when, not what
/** Once the start screen is up (docs/DESIGN.md, Loading): the rest of the planner (the skeleton's stations and lines,
 *  for the picker and the Daily journey), then the files for the other times of day, in the background. */
function afterStart(): void {
  // (the picker and the Daily card made again once, when the skeleton and the transit runs are all in, the sheet left
  // where it was; then the page says so, html[data-network="in"], for the checks)
  const more = skeletonComplete() ? Promise.resolve() : loadSkeleton().then(() => {
    start.setTrip(tripData);
  });
  void more.finally(() => { document.documentElement.dataset.network = 'in'; });
  void more.then(() => prepareAll()).then(() => new Promise(r => setTimeout(r, LINGER))).then(() => { if (!started) return prefetchOthers(); }).catch(e => console.warn('the other times of day could not be loaded', e));
}
/** ms on the start screen before the next journeys' starts are fetched (a player who goes straight on needs none). */
const LINGER = 8000;
/** Then, while the player chooses, the starts of the journeys they're likeliest to pick next (the Daily journey, the one
 *  ridden before this), fetched an idle moment at a time into the device's cache (docs/DESIGN.md, Loading); not when
 *  the browser asks to save data. */
async function prefetchOthers(): Promise<void> {
  if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
  const next = [...(daily ? [daily] : []), ...(prefs.recent ?? [])].filter((c, i, all) => !(c.from === journey.from && c.to === journey.to) && all.findIndex(x => x.from === c.from && x.to === c.to) === i).slice(0, 2);
  for (const c of next) {
    const got = await prefetchStart({ from: c.from, to: c.to }); if (!got) continue;
    const r = NET.regions[NET.places[c.from]?.region ?? '']; if (!r || r.tier === 0 || r.bare) continue;
    const sets = [...new Set([...(r.tiles ? [r.tiles] : []), ...got.corridors.map(id => NET.corridors[id]?.tiles).filter((x): x is string => !!x && !!r.more?.includes(x))])];
    const idle = () => Promise.resolve();
    await prefetchTerrain(sets, toXZ(got.at[0], got.at[1], r.origin), idle);
  }
  Object.assign(window, { __prefetched: next.map(c => `${c.from}>${c.to}`) }); dispatchEvent(new Event('window-seat-prefetched'));
}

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
  hideOnward();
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
/** The context of where a journey starts, from the packs (for what's left on its seats and said in its carriage). */
const startCtx = (jj: Journey) => { const id = jj.leg.from, p = route.places[id]; return contextFor(route, p ? { lat: p.lat, lon: p.lon } : route.origin, { place: id, weather }); };
/** Newspapers left in the passenger's car: on the table at their seat if it has one, and on the free seats nearest
 *  theirs that nobody takes on the whole run; from the packs where the train starts, by the seed; one sheet, one draw. */
function placePapers(): void {
  if (!train) return;
  const used = new Set<string>([`${j.car}:${j.seat}`]), list: CrowdEntry[] = [];
  for (let t = 0; t <= j.tArrived; t += 15) for (const e of j.passengers.at(t, list)) if (e.seat >= 0 && e.car === j.car) used.add(`${e.car}:${e.seat}`);
  const ctx = startCtx(j), out: { seat: number; yaw: number; table?: boolean }[] = [], pages: { masthead: string; headline: string; palette: string[] }[] = [];
  const mine = newspaperFor(PACKS, ctx, `paper:${seed}:table`);
  if (j.seats[j.seat]?.table && mine) { out.push({ seat: j.seat, yaw: 0.25 + (unit(`paper-yaw:${seed}`) - 0.5) * 0.6, table: true }); pages.push(mine); }
  const seats = j.seats, me = seats[j.seat]!, far = (i: number) => Math.hypot(seats[i]!.u - me.u, seats[i]!.v - me.v) + unit(`paper:${seed}:${j.car}:${i}`) * 4;
  const free = seats.map((_, i) => i).filter(i => !used.has(`${j.car}:${i}`)).sort((x, y) => far(x) - far(y));
  for (const i of free.slice(0, 2)) {
    const paper = newspaperFor(PACKS, ctx, `paper:${seed}:${j.car}:${i}`); if (!paper) continue;
    out.push({ seat: i, yaw: (unit(`paper-yaw:${seed}:${i}`) - 0.5) * 1.2 }); pages.push(paper);
  }
  if (out.length) train.addPapers(j.car, paperSheet(pages), out);
}
/** What's overheard in the carriage on a journey: a few lines in the local phrasing, by the seed. */
const heardOn = (jj: Journey) => snippetsFor(PACKS, startCtx(jj), `heard:${seed}:${jj.run.pattern}`, 6);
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
// arrived: the passenger stays on the platform and the card in the board's corner offers the trains on from here
// (src/ui/onward.ts; a journey that goes on, docs/DESIGN.md)
const onward = onwardCard({ go: run => goOnward(run), elsewhere: () => goElsewhere(), again: () => restart() });
let onwardAt: { place: string; clock: number } | null = null, onwardRows: ReturnType<typeof nextTrainsOut> = [], onwardNext = 0;
function showOnward(place: string, name: string, time: string, line: string, clock: number): void {
  arrivedShown = true; onward.set(name, time, line); hud.mini.replaceChildren(onward.el); hud.el.classList.add('arrived');
  onwardAt = { place, clock }; onwardNext = 0; refreshOnward(clock);
  // (where the traveller is now, for the next journey; the journey's own save is done with)
  arrivedAt(place, clock, route.date, NET.places[place]?.region ?? ''); drop(SAVE_KEY);
}
function hideOnward(): void { onwardAt = null; onwardRows = []; hud.el.classList.remove('arrived'); if (hud.mini.firstChild === onward.el) hud.mini.replaceChildren(); }
/** The next trains out, again every 15 s as the clock moves on (not every frame). */
function refreshOnward(clock: number): void {
  if (!onwardAt) return; const now = performance.now(); if (now < onwardNext) return; onwardNext = now + 15000;   // cosmetic: when to look again
  const at = onwardAt.place; onwardRows = NET.places[at] ? nextTrainsOut(at, clock, 6, route.date) : [];
  onward.rows(onwardRows.map(r => ({ key: r.run, dep: localAt(r.dep, at), headsign: r.headsign, platform: r.platform })));
}
/** On from here: the traveller kept where they are, and the page loads the journey asked for behind the loading screen. */
function leaveFor(to: string, search: string): void {
  if (!onwardAt) return; arrivedAt(onwardAt.place, snap.clock, route.date, NET.places[onwardAt.place]?.region ?? '');
  prefs.from = onwardAt.place; prefs.to = to; keepPrefs();
  screen.show(`${NET.places[onwardAt.place]?.name ?? onwardAt.place} → ${NET.places[to]?.name ?? to}`, NET.regions[NET.places[onwardAt.place]?.region ?? '']?.name); screen.progress('files', 0);
  setTimeout(() => { location.search = search; }, 350);   // cosmetic: lets it fade in first
}
/** That very train, leaving at its own time. */
function goOnward(run: string): void { const r = onwardRows.find(x => x.run === run); if (r) leaveFor(r.to, r.search); }
/** The picker from here: the start screen with this station as From. */
function goElsewhere(): void {
  if (!onwardAt) return; const at = onwardAt.place, to = onwardRows[0]?.to ?? destinationsFrom(at)[0];
  if (!to) { notice('No trains on from here in the network yet.', 5000); return; }
  leaveFor(to, new URLSearchParams({ from: at, to }).toString());
}
ui.append(start.el, hud.el, settings.el, look.el, credits.el, news.el);
ui.append(...ui.querySelectorAll('.chrome-show, .chrome-hint'));   // after the HUD, so each comes over it
const account = buildTogetherUi(together, ui, { route: route.id, from: journey.from, to: journey.to });
start.el.querySelector('.together-slot')?.replaceWith(account.start);
settings.slot.append(account.settings);
if (together) { together.onReplan = () => { replan(); refreshStart(); }; }
function railLeg() { return route.legs.find(l => l.kind === 'rail')!; }

// ---- Report a problem (src/ui/report.ts, loaded when first opened) ----
/** The moment now, as a report carries it: the journey, where on the line, the camera, and the link that reopens it. */
function reportMoment(): Record<string, unknown> {
  const r1 = (n: number, k = 10) => Math.round(n * k) / k;
  const st = trip.steps[stepI]!, rail = st.kind === 'rail', p = rail ? snap.pax : legs.pax;
  const cam = camera.position, f = rig.forward, at = toLatLon(cam.x, cam.z, route.origin), to = toLatLon(cam.x + f.x * 50, cam.z + f.z * 50, route.origin);
  const heading = (Math.atan2((to.lon - at.lon) * Math.cos(at.lat * DEG), to.lat - at.lat) / DEG + 360) % 360;
  const near = rail ? j.stops.reduce((a, b) => (Math.abs((Number.isFinite(b.arr) ? b.arr : b.dep) - T) < Math.abs((Number.isFinite(a.arr) ? a.arr : a.dep) - T) ? b : a)) : null;
  const m: Moment = { seed, run: plan.state.id, step: stepI, t: T, when: prefs.when, weather: prefs.weather, season: prefs.season, quality: prefs.quality, walk: walkIn,
    yaw: rig.look.yaw / DEG, pitch: rig.look.pitch / DEG, ...(outside.on ? { out: [outside.rel / DEG, outside.pitch / DEG, outside.dist] as [number, number, number] } : {}), hold: true };
  return {
    started,
    journey: { from: journey.from, to: journey.to, way: wayId, route: route.id, date: route.date, service: plan.state.id, pattern: j.run.pattern, unit: j.unit.name, seed,
      when: prefs.when, weather: prefs.weather, sky: weather.kind, season: prefs.season, mode: together ? 'shared' : 'solo', walkIn, tier: tier0 ? 0 : 1 },
    where: { step: stepI, kind: st.kind, leg: st.leg.id, corridor: rail ? j.leg.corridor ?? j.leg.id : null, s: rail ? r1(snap.s) : null, t: r1(T), clock: hhmm(j.start + T),
      phase: rail ? snap.phase : st.kind, station: near ? { id: near.id, name: near.name, platform: near.platform ?? null } : null, pax: { where: p.where, u: r1(p.u), v: r1(p.v) } },
    camera: { x: r1(cam.x), y: r1(cam.y), z: r1(cam.z), lat: r1(at.lat, 1e5), lon: r1(at.lon, 1e5), heading: r1(heading), yaw: r1(rig.look.yaw / DEG), pitch: r1(rig.look.pitch / DEG), outside: outside.on, ...(m.out ? { out: m.out.map(x => r1(x)) } : {}) },
    quality: prefs.quality,
    link: momentLink(location.href, { from: journey.from, to: journey.to, way: wayId, date: route.date }, m),
  };
}
function openReport(from?: Sheet): void {
  const canHold = started && !(together && !together.canSpeed());
  void import('./ui/report.ts').then(m => m.openReport({ ui, moment: reportMoment,
    view: () => { try { renderer.render(scene, camera); return canvas; } catch { return null; } },
    ...(canHold ? { hold: (v: boolean) => { clock.paused = v; } } : {}) }, from)).catch(() => null);
}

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
  hideOnward(); sound.stopSpeech(); aboard.stopped(); aboard.closeAll(); overheard.stop();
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
  if (heldRate && !info.notice) info.notice = 'Loading the scenery ahead · back to ' + heldRate + '× soon';
  info.rate = clock.rate; info.board = onPlatform || !!onwardAt; info.boardOpen = showBoard || !!onwardAt;
  if (onwardAt) refreshOnward(clockNow);
  hud.update(info);
  if (onPlatform && stepI === 0) mini.update(clockNow, plan.state.id);
  if (onPlatform && stepI > 0) { if (hud.mini.firstChild !== connBoard.el) hud.mini.replaceChildren(connBoard.el); connBoard.update(trip, clockNow); }
  if (snap.phase === 'arrived' && !arrivedShown && T > j.tArrived + 1.5 && lastStep()) {
    arrivedShown = true;
    const end = j.stops[j.stops.length - 1]!, mins = Math.round((j.start + end.arr - trip.startClock) / 60), late = Math.round((end.arr - end.ttArr) / 60);
    const from = fromName;
    showOnward(end.id, end.name, localAt(j.start + end.arr, end.id), `${mins} minutes from ${from}${trip.connection?.missed ? ' · a connection missed' : ''} · ${late >= 1 ? `${late} min late` : 'on time'}`, j.start + T);
  }
}
/** The walk in through a station stands on the level of the platform it ends on (src/render/walk.ts platformGround). */
const walkInGrounds = new WeakMap<Journey, Ground>();
function walkInGround(jj: Journey): Ground {
  const end = jj.walkIn?.walk?.points.at(-1); if (!end) return ground;
  let g = walkInGrounds.get(jj); if (!g) { g = platformGround(end, ground); walkInGrounds.set(jj, g); } return g;
}
/** The floor under the walk in where it crosses ground no mapped area of its station covers (src/render/underpass.ts
 *  walkDeck), made again when the platform's level comes in or moves. */
let deckOf: Journey | null = null, deckBase = NaN, deck: THREE.Mesh | null = null;
function walkDeckFor(jj: Journey): void {
  const w = jj.walkIn?.walk, pl = route.places[jj.stops[0]?.id ?? '']; if (!w || !pl) return;
  const base = walkInGround(jj).railLevel(0, 0) + PLATFORM; if (deckOf === jj && Math.abs(base - deckBase) < 0.05) return;
  if (deck) { deck.removeFromParent(); deck.geometry.dispose(); deck = null; }
  deckOf = jj; deckBase = base;
  const o = route.origin, xz = (ll: [number, number]) => toXZ(ll[0], ll[1], o), polys = [
    ...(pl.walkable?.areas ?? []).map(a => a.outline.map(xz)),
    ...(pl.platforms ?? []).filter(q => (q.outline?.length ?? 0) > 2).map(q => q.outline!.map(xz)),
    ...(pl.concourse?.outline ? [pl.concourse.outline.map(xz)] : []),
  ];
  const inPoly = (x: number, z: number, P: { x: number; z: number }[]) => { let c = false; for (let i = 0, k = P.length - 1; i < P.length; k = i++) { const a = P[i]!, b = P[k]!; if ((a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) c = !c; } return c; };
  // (and none where the walk is on the ground anyway: a small station's street)
  deck = walkDeck(w.points, (x, z, y) => y - ground.heightAt(x, z) < 0.5 || polys.some(P => inPoly(x, z, P)), dy => base + dy);
  if (deck) scene.add(deck);
}
/** The HUD on a walk or a bus (src/ui/legs.ts). */
function tickLegs(): void {
  const st = trip.steps[stepI]!, clockNow = st.start + T;
  const w = st.kind === 'walk' ? walkWords(trip, stepI, T) : busWords(trip, stepI, legs.bus);
  snap.clock = clockNow;
  info.shift = shiftAt(clockOfPlace(st.leg.from));
  info.line1 = w.line1; info.line2 = w.line2; info.status = w.status; info.notice = w.notice;
  info.skip = stepSkip(T)?.name ?? null;
  info.toast = started && rig.moves === 0 && stepI === 0 && T < 25 && !legs.caption ? 'Drag to look round' : '';
  if (heldRate && !info.notice) info.notice = 'Loading the scenery ahead · back to ' + heldRate + '× soon';
  info.rate = clock.rate; info.board = w.board || !!onwardAt; info.boardOpen = showBoard || !!onwardAt;
  if (onwardAt) refreshOnward(clockNow);
  hud.update(info);
  if (w.board && !onwardAt) { if (hud.mini.firstChild !== connBoard.el) hud.mini.replaceChildren(connBoard.el); connBoard.update(trip, clockNow); }
  if (st.kind === 'bus' && lastStep() && legs.bus.phase === 'arrived' && !arrivedShown && T > st.end + 1.5) {
    arrivedShown = true;
    const mins = Math.round((st.start + st.end - trip.startClock) / 60), r = st.ride;
    showOnward(st.leg.to, r.stops[r.to]!.name, shiftHm(hhmm(st.start + r.stops[r.to]!.arr), info.shift ?? 0), `${mins} minutes from ${fromName} · ${st.leg.replacement ? 'by the rail replacement coach' : `by the ${st.leg.service.route}`}`, clockNow);
  }
}

// ---- the loop ----
/** How dark the tunnels along the passenger's train's track are, made again for each train (src/render/tunnels.ts;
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
let moorKey = '';
/** Now and then: the sun and the weather for where the passenger is and the clock (src/sim/sun.ts, src/sim/weather.ts). */
function follow(clock: number): void {
  const at = toLatLon(camera.position.x, camera.position.z, origin);
  sky.setPlace(at.lat, at.lon); sky.setClock(clock);
  weather = weatherAt(clock, { lat: at.lat, lon: at.lon, height: camera.position.y }); weatherView.setWeather(weather); sky.setCloud(cloudOf());
  // the moorland's height where the camera is (the style packs' `moor`), by 5 km square
  const mk = `${Math.round(at.lat * 20)}_${Math.round(at.lon * 20)}`;
  if (mk !== moorKey) { moorKey = mk; SURFACE.moor.value = buildStyleAt(PACKS, at).moor?.above ?? 1e5; }
}
const outsideAt = new THREE.Vector3(), tmpV = new THREE.Vector3(), camDir = new THREE.Vector3(), carHalf = new THREE.Vector3(), DEG = Math.PI / 180;
/** A fixed camera for screenshots (window.__view.pose): x, y, z, then the point looked at; null in normal play. */
let pose: number[] | null = null;
let lastDoors = 0, lastBeep = false, braked = false, hudAcc = 0, saveAcc = 0, skyAcc = 1, drawn = false, idle = 0;

/** Streaming ahead of the train (docs/DESIGN.md, Loading): the world fetches what lies a minute and a half ahead at
 *  the current speed and rate; when the train outruns it (what the ground round the camera needs isn't in yet) the
 *  fast-forward drops to real time, with a word on the HUD, until it is, and goes back to the rate chosen. Never a
 *  loading screen once the journey has started. */
let heldRate: Rate | null = null, holdAcc = 0;
function holdForWorld(): void {
  if (!world || ++holdAcc % 15) return;   // a few times a second is enough
  world.setAhead(Math.max(4000, (snap.v || 30) * clock.rate * 90));
  const behind = started && world.behind();
  if (behind && clock.rate > 1 && !heldRate) { heldRate = clock.rate; clock.rate = 1; tick(); }
  else if (!behind && heldRate) { if (clock.rate === 1) clock.rate = heldRate; heldRate = null; tick(); }
}
function frame(now: number): void {
  requestAnimationFrame(frame);
  beat(now);
  const real = clock.real(window.__frameT ?? now);
  const dt = started && !swapping ? clock.sim(real) : 0;
  if (together && !together.canSpeed() && clock.rate !== 1) clock.rate = 1;   // the public world runs at true pace
  holdForWorld();
  T = together ? together.t(j, advance(T + dt)) : advance(T + dt);
  if (together?.takeJump()) { sound.stopSpeech(); skipSays(); }
  if (!onRail()) { roads.setTrain(null); roads.update(camera.position.x, camera.position.z, snap.clock); legsFrame(real, dt); return; }
  // (a walk's or a coach's fade and its card, cleared once the train's step begins: the hidden walk to a platform hands
  // over faded out, and nothing else would lift it)
  if (legs.fade || legs.caption) { legs.fade = 0; legs.caption = ''; hud.fade(0, ''); }
  j.at(T, snap);
  const tv = train!;
  // the train, its doors and who's aboard
  tv.group.visible = snap.visible;
  tv.place(j.track, snap.s, ground, camera.position);
  // the road traffic, after the train is placed: it waits behind it where they share a street
  roads.setTrain(j.track, snap.s, j.length); roads.update(camera.position.x, camera.position.z, snap.clock);
  tv.setDoors(snap.doors, snap.doorSide);
  // how dark it is where the passenger's car is, in a tunnel (src/render/tunnels.ts): where the camera is, so the outside
  // views keep the daylight and the hillside the train has gone into
  const tn = tunnelsFor(j);
  // (on a platform underground, a metro's station hall: its own light, and the world above hidden)
  const sHere = snap.pax.where === 'train' ? snap.s + (tv.cars[j.car]?.mid ?? 0) : j.frames[snap.pax.frame]?.at ?? snap.s, inHall = tn.inHall(sHere);
  const dark = snap.pax.where === 'world' && !inHall ? 0 : tn.dark(sHere) * (1 - outside.blend);
  // the eyes: a natural look for each place, kept where the player leaves it
  const p = snap.pax, seat = j.seats[j.seat]!;
  const placeName = p.where === 'world' || (stepI === 0 && T < j.tReady - 0.8) || snap.phase === 'boarding' || snap.phase === 'alighting' ? 'walk' : snap.phase === 'seated' ? 'seated' : snap.phase === 'arrived' ? 'arrived' : 'platform';
  const side = j.frames[p.frame]?.side === 'right' ? 1 : -1;
  const seated = placeName === 'seated', wSign = -Math.sign(seat.v || 1) * seat.facing;
  // (in the best seat, the front row of the leading car, UnitSpec.best: straight ahead, through the windscreen)
  let frontU = -Infinity; if (j.frontKept >= 0) for (const q of j.seats) frontU = Math.max(frontU, q.u);
  const best = seated && j.frontKept === j.car && seat.facing > 0 && seat.u > frontU - 0.5;
  const restYaw = placeName === 'platform' ? side * 70 * DEG : best ? 0 : seated ? wSign * (seat.byWindow ? 30 : 50) * DEG : 0;
  const restPitch = placeName === 'platform' ? -2 * DEG : best ? -3 * DEG : seated ? -6 * DEG : -4 * DEG;
  // window and ahead, for double-tap and the HUD: the window is the track from the platform, the glass when seated
  rig.context(placeName, restYaw, restPitch, seated ? wSign * 78 * DEG : side * 70 * DEG, seated ? -3 * DEG : -2 * DEG, seated ? wSign : side, seat.byWindow);
  if (!started) { idle += real; if (rig.moves === 0) rig.setLook(restYaw + Math.sin(idle * 0.12) * 0.12, restPitch); }
  const car = tv.cars[j.car]!;
  if (p.where === 'world') walkDeckFor(j);
  rig.update(p, j.frames, car.group, car.mid, j.unit.floor, p.where === 'world' ? walkInGround(j) : ground, snap.v, real);
  // the player's own figure, where the eyes are, for the outside view (never in first person)
  const showMe = outside.on || outside.active;
  if (showMe) {
    if (p.where === 'train') avatar.onTrain(j, snap, real);
    else avatar.onFoot(camera.position.x, camera.position.y - p.h, camera.position.z, rig.bodyYaw + Math.PI / 2, p.walking);
  } else avatar.hide();
  if (people) people.me = showMe ? avatar.entry : null;
  // the outside view: round the train (or the passenger) instead of the eyes
  const heading0 = j.track.at(Math.max(0, Math.min(j.track.length, snap.s)));
  if (outside.on || outside.active) {
    if (p.where === 'train') { outsideAt.copy(car.group.position); outside.apply(camera, outsideAt, heading0.dx, heading0.dz, true, ground, real, clearance); }
    else { outsideAt.copy(camera.position); outsideAt.y -= 0.5; outside.apply(camera, outsideAt, rig.forward.x, rig.forward.z, false, ground, real, clearance); }
  }
  if (pose) { camera.position.set(pose[0]!, pose[1]!, pose[2]!); camera.lookAt(pose[3]!, pose[4]!, pose[5]!); }
  aboard.frame(T, snap, real, car.group);
  // the Daily journey ridden far enough (on its last train, three quarters of the way, src/sim/daily.ts): a day of the streak
  if (onDaily && started && !dailyNoted && lastStep() && riddenEnough(T, j.tSeated, j.tArrived)) {
    dailyNoted = true;
    const day = localDay(); prefs.dailyDays = [...new Set([...(prefs.dailyDays ?? []), day])].sort().slice(-800); keepPrefs();
    aboard.daily(streakOf(prefs.dailyDays, day).current);
  }
  overheard.frame(T, started && p.where === 'train' && snap.phase === 'seated', clock.rate);
  // the sky, the sun, the fog, the world round the camera
  skyAcc += real; if (skyAcc > 1 || dt > 2) { skyAcc = 0; follow(snap.clock); }
  tickBoards(snap.clock);
  sky.update(camera, real);
  regionLook.update(camera.position.x, camera.position.z, performance.now(), real, ground.heightAt(camera.position.x, camera.position.z));   // cosmetic: when to look
  parts.setSun(sky.dir, camera.position, sky.daylight * (1 - dark));
  parts.fog.color.copy(sky.horizon).lerp(TUNNEL_DARK, dark); (scene.background as THREE.Color).copy(parts.fog.color);
  // the weather and the night over that, and the other trains
  const heading = j.track.at(Math.max(0, Math.min(j.track.length, snap.s)));
  carHalf.set(j.unit.car / 2, j.unit.floor + j.unit.ceiling + 0.75, j.unit.halfW + 0.06);
  weatherView.update({ clock: snap.clock, t: T, sky, cam: camera.position, speed: snap.v, dirX: heading.dx, dirZ: heading.dz, inside: p.where === 'train' && outside.blend < 0.5, onPlatform: p.where === 'platform', car: car.group, carHalf, real, dark });
  traffic.setNight(weatherView.night, 0.15 + 0.85 * Math.min(1, sky.daylight * 1.3));
  if (people) people.group.visible = true;
  people?.update({ t: T, real, cam: camera.position, frames: j.frames, cars: tv.cars, train: tv.group, rain: weatherView.rain });
  traffic.update(snap.clock, camera.position, ground, real);
  // (and not inside a station's subway, src/render/underpass.ts: nor the station buildings over it, whose walls come
  // down to the street the subway runs under)
  const inShell = outside.blend < 0.5 && insideUnderpass(camera.position.x, camera.position.y, camera.position.z);
  if (world) world.group.visible = dark < 0.98 && !(inHall && outside.blend < 0.5) && !inShell;
  // (the sky too, deep in a tunnel and inside the subway: its background shows through the windows and the ends)
  sky.shown = dark < 0.98 && !inShell;
  showOverShell(!inShell); if (inShell) (scene.background as THREE.Color).copy(SHELL_BG);
  worldDecals.update(camera.position);
  if (world) {
    const d = j.track.at(Math.max(0, Math.min(j.track.length, snap.s)));
    const along = p.where === 'train' || (p.where === 'platform' && (snap.phase === 'waiting' || snap.phase === 'arriving'));
    if (outside.active) world.update(outside.focus.x, outside.focus.z, along ? d.dx : rig.forward.x, along ? d.dz : rig.forward.z);
    else world.update(camera.position.x, camera.position.z, along ? d.dx : rig.forward.x, along ? d.dz : rig.forward.z);
  }
  // the level crossings' barriers and lamps, by where the passenger's train is
  j.track.at(Math.max(0, Math.min(j.track.length, snap.s)), trainAt); updateCrossings(trainAt.x, trainAt.z, real, now / 1000);
  // the subway: dark while out of sight
  hud.fade(p.fade, snap.caption);
  parts.resize();
  lineTick(camera.position.x, camera.position.z, real);
  culler.update(camera.position, real);
  together?.frame({ j, run: plan.state.id, snap, train: tv, ground, people, camera, forward: rig.forward, ui, real, rate: started && !clock.paused ? clock.rate : 0 });
  if (draw()) renderer.render(scene, camera);
  aboard.afterRender();
  if (!drawn) { drawn = true; mark('frame'); document.documentElement.dataset.sim = 'ready'; firstFrame(); if (showWhatsNew) setTimeout(() => { if (!started) news.open(); }, 700); }
  if (!started) return;

  // what's heard
  const inside = p.where === 'train' && outside.blend < 0.5;
  tmpV.copy(car.group.position);
  const f = snap.feature >= 0 ? j.leg.features[snap.feature] : null;
  camera.getWorldDirection(camDir);
  const pl = inside ? (snap.phase === 'seated' && p.seated ? 'carriage' : 'vestibule') : p.where === 'platform' ? 'platform' : p.where === 'train' ? 'outside' : legs.hasConcourse && T < j.tPlatform ? 'concourse' : 'street';
  sound.update({ speed: snap.v, accel: snap.a, inside, viaduct: f?.kind === 'viaduct', dist: inside ? 0 : tmpV.distanceTo(camera.position), station: snap.phase !== 'seated' || snap.doors > 0, rate: clock.rate,
    place: outside.blend >= 0.5 ? 'outside' : pl, x: camera.position.x, z: camera.position.z, fx: camDir.x, fz: camDir.z, unit: j.unit.id,
    track: j.track, net: j.leg.network, s: snap.s, hx: heading.dx, hz: heading.dz, feature: f?.kind ?? null, doors: snap.doors, night: weatherView.night, wind: weather.wind, rain: weatherView.rain }, real);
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
  if (stepI === 0 && p.where === 'world') { boardAcc += real; if (boardAcc > 2) { boardAcc = 0; walkInBoards(); } }
}
/** The concourse's boards on the walk in: the morning's trains from here, as the board on the HUD has them. */
let boardAcc = 99;
function walkInBoards(): void {
  if (!legs.hasConcourse) return;
  const clockNow = j.start + T;
  legs.departures(plans.filter(pl => secs(pl.state.dep) + boardStatus(pl.state, clockNow).delay > clockNow - 30).sort((a, b) => secs(a.state.dep) - secs(b.state.dep)).slice(0, 8)
    .map(pl => { const s = boardStatus(pl.state, clockNow); return { time: hhmm(secs(pl.state.dep)), dest: pl.state.headsign, plat: pl.journey?.frames[pl.journey.alteration && clockNow < pl.journey.start + pl.journey.alteration.t ? pl.journey.frames.length - 1 : 0]?.platform ?? '', exp: s.text, late: s.late }; }));
}
/** A frame of a walk or a bus step: the legs view places the eyes and the bus; the sky, the world and the HUD as for a train. */
function legsFrame(real: number, dt: number): void {
  if (train) train.group.visible = false;
  if (people) people.group.visible = false;
  const clockNow = legs.frame(T, real, rig, camera, started ? sound : null, clock.rate, started);
  // a walk can be seen from outside too: the player's figure alone, on the street or the concourse
  const showMe = legs.walking && (outside.on || outside.active);
  if (showMe && people) {
    const p = legs.pax;
    avatar.onFoot(camera.position.x, camera.position.y - p.h, camera.position.z, rig.bodyYaw + Math.PI / 2, p.walking);
    outsideAt.copy(camera.position); outsideAt.y -= 0.5;
    outside.apply(camera, outsideAt, rig.forward.x, rig.forward.z, false, legs.ground_, real);
    people.me = avatar.entry; people.live.length = 0; people.group.visible = true;
    people.update({ t: T, real, cam: camera.position, frames: [], cars: [], train: people.group, rain: weatherView.rain, solo: true });
  } else { avatar.hide(); if (people) people.me = null; }
  // (a fixed camera for screenshots holds on a bus, a walk or a ferry too)
  if (pose) { camera.position.set(pose[0]!, pose[1]!, pose[2]!); camera.lookAt(pose[3]!, pose[4]!, pose[5]!); }
  if (!started) { idle += real; if (rig.moves === 0) rig.setLook(Math.sin(idle * 0.12) * 0.12, -4 * DEG); }
  skyAcc += real; if (skyAcc > 1 || dt > 2) { skyAcc = 0; follow(clockNow); }
  tickBoards(clockNow);
  sky.update(camera, real); sky.shown = true;
  parts.setSun(sky.dir, camera.position, sky.daylight);
  parts.fog.color.copy(sky.horizon); (scene.background as THREE.Color).copy(sky.horizon);
  if (world) { const inShell = outside.blend < 0.5 && insideUnderpass(camera.position.x, camera.position.y, camera.position.z); world.group.visible = !inShell; showOverShell(!inShell); if (inShell) (scene.background as THREE.Color).copy(SHELL_BG); const a = legs.ahead(rig); world.update(camera.position.x, camera.position.z, a.x, a.z); }
  hud.fade(legs.fade, legs.caption);
  parts.resize();
  lineTick(camera.position.x, camera.position.z, real);
  culler.update(camera.position, real);
  if (draw()) renderer.render(scene, camera);
  if (!drawn) { drawn = true; mark('frame'); document.documentElement.dataset.sim = 'ready'; firstFrame(); if (showWhatsNew) setTimeout(() => { if (!started) news.open(); }, 700); }
  if (!started) return;
  hudAcc += real; if (hudAcc > 0.25) { hudAcc = 0; tick(); }
  saveAcc += real; if (saveAcc > 3) { saveAcc = 0; persist(); }
}
requestAnimationFrame(frame);
addEventListener('pagehide', persist);
addEventListener('resize', () => parts.resize());

// ---- for the checks and shots ----
window.__journey = {
  get started() { return started; },
  get t() { return T; }, get phase() { return snap.phase; }, get seed() { return seed; }, get run() { return plan.state.id; }, get rate() { return clock.rate; },
  get duration() { return j.tArrived; }, get alteration() { return j.alteration; }, get unit() { return j.unit.name; },
  /** The walk in through the station (src/sim/walkin.ts): where from and how, when it reaches the platform and when they stand there. */
  walkIn: () => (j.walkIn ? { from: j.walkIn.from, by: j.walkIn.by, kinds: j.walkIn.kinds, length: j.walkIn.walk?.length ?? 0, tPlatform: j.tPlatform, tReady: j.tReady, platform: j.walkTarget } : null),
  snapshot: () => ({ ...snap, pax: { ...snap.pax } }),
  events: () => j.events.map(e => ({ ...e })),
  runs: () => plans.map(p => ({ id: p.state.id, dep: p.state.dep, status: boardStatus(p.state, j.start).text, arrives: p.arrives ? hhmm(p.arrives) : null, cancelled: !p.journey })),
  stops: () => j.stops.map(s => ({ id: s.id, name: s.name, arr: s.arr, dep: s.dep, platform: s.platform })),
  begin: (withSound = false) => begin(withSound),
  choose: (id: string) => { choose(id); refreshStart(); },
  skip, jumpTo: (t: number) => { jumpTo(t); if (onRail()) j.at(T, snap); tick(); },
  /** Jump to a few seconds before an event (by id or name), or `offset` seconds from it. */
  jumpToEvent: (key: string, offset?: number) => { const e = j.events.find(e => e.id === key || e.name === key); if (e) jumpTo(offset === undefined ? e.land : e.t + offset); return !!e; },
  /** The journey's time when the train is nearest a point (lat, lon), plus `offset` seconds (the shots of a place by the line). */
  timeNear: (lat: number, lon: number, offset = 0) => { const p = toXZ(lat, lon, route.origin); return j.timeAt(j.track.nearest(p.x, p.z).s) + offset; },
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
  /** The train's shorter journey (src/sim/condense.ts): its seams, and how much it hurries at a chainage. */
  condensed: () => (j.condensed ? { seams: j.condensed.seams.map(m => ({ ...m })), hurry: (s: number) => j.condensed!.hurry(s) } : null),
  announcements: () => j.announcements.map(a => ({ t: a.t, lang: a.lang, text: a.text, where: a.where })),
  aboard: aboard.debug,
  // the trip's legs (src/sim/legs.ts)
  get way() { return wayId; }, get step() { return stepI; },
  steps: () => trip.steps.map(s => ({ kind: s.kind, leg: s.leg.id, start: s.start, end: s.end, ...(s.kind === 'bus' ? { events: s.ride.events.map(e => ({ ...e })), cut: s.ride.cut } : {}) })),
  connection: () => (trip.connection ? { ...trip.connection, departures: undefined } : null),
  blocked: () => ({ ...trip.blocked }),
  chooseWay: (id: string) => { wayId = id; makeTrip(); refreshStart(); },
  /** Jump to step i at t (from its start; a negative t counts back from its end). */
  jumpToStep: (i: number, t = 0) => { enterStep(i); jumpTo(t < 0 ? trip.steps[stepI]!.end + t : t); if (onRail()) j.at(T, snap); tick(); },
  legs: () => ({ bus: { ...legs.bus, pax: { ...legs.bus.pax } }, pax: { ...legs.pax }, fade: legs.fade, caption: legs.caption }),
};
window.__view = {
  // (the road traffic drawn now: src/render/roads.ts)
  roads: () => roads.drawn,
  /** (how many of them stand where the passenger's train is: none, they wait behind it) */
  roadClash: () => roads.clashes(),
  /** (the level crossings down near the camera, each with the vehicles queued on either side of the line) */
  roadQueues: () => roads.queues().map(q => ({ ...q, ...toLatLon(q.x, q.z, route.origin) })),
  /** (the parked cars drawn now: in the car parks and at the kerbs) */
  parked: () => roads.parkedDrawn,
  /** (the parked cars in car parks and at kerbs, and any on a track: none) */
  parkedStats: () => roads.parkedStats(),
  oneWay: () => roads.oneWay(),
  roadJunctions: () => roads.junctions(),
  streetsNear: (lat: number, lon: number, r?: number) => { const p = toXZ(lat, lon, route.origin); return roads.streetsNear(p.x, p.z, r); },
  tramLights: () => ({ ...roads.tramHeld(), waits: j.signalWaits.length, first: j.signalWaits[0] ? { from: j.signalWaits[0].from, to: j.signalWaits[0].to } : null }),
  tramHold: () => tramHold ? { ...tramHold.last, lights: roads.lightsAlong(j.track).lights.length } : null,
  ready: lineReady,
  /** The ground's colours where the camera is (src/render/land.ts GROUND, for the shots and checks). */
  land: () => ({ grass: '#' + GROUND.uGrass.value.getHexString(), plot: '#' + GROUND.uPlot.value.getHexString(), arable: +GROUND.uArable.value.toFixed(2), vines: +GROUND.uVines.value.toFixed(2), y: Math.round(ground.heightAt(camera.position.x, camera.position.z)) }),
  /** The player's own figure and whether it was drawn (for the checks). */
  avatar: () => ({ drawn: !!people?.me && people.group.visible, where: avatar.entry.where, u: avatar.entry.u, v: avatar.entry.v, y: avatar.entry.y ?? null, sit: avatar.entry.sit, seat: avatar.entry.seat, cam: camera.position.toArray(), h: onRail() ? snap.pax.h : legs.pax.h, count: people?.drawn ?? 0 }),
  /** The tunnel round the train (src/render/tunnels.ts): drawn or not, how dark it is, and whether the world is hidden. */
  tunnel: () => ({ drawn: !!tunnels && onRail() && tunnels.inside(snap.s) && scene.getObjectByName('tunnel') !== undefined, dark: tunnels && onRail() ? tunnels.dark(snap.s + (train?.cars[j.car]?.mid ?? 0)) * (1 - outside.blend) : 0, world: world?.group.visible ?? null }),
  /** Streaming (docs/DESIGN.md, Loading): whether the world is behind the train, and the rate it's held from. */
  streaming: () => ({ behind: world?.behind() ?? false, held: heldRate }),
  /** Where the camera is and the ground's height under it (for the checks of the Outside view's clearance). */
  camera: () => ({ x: camera.position.x, y: camera.position.y, z: camera.position.z, ground: ground.heightAt(camera.position.x, camera.position.z), rail: ground.railLevel(camera.position.x, camera.position.z) }),
  /** The renderer's live geometries and textures and the last frame's draw calls (the seams check's baseline). */
  memory: () => ({ geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures, calls: renderer.info.render.calls, programs: renderer.info.programs?.length ?? 0 }),
  /** The world disposed of and made again in the route's frame (the seams check: memory and draw calls back to where they were). */
  remakeWorld: () => remakeWorld(route),
  /** The frame drawn now (with ?frames=1), and whether a seam's world is still loading. */
  frame: () => ({ id: frameNow, origin: { ...route.origin }, swapping: !!swapping, lineBuilt: !!lineRoot }),
  stats: () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, world: world?.stats() ?? null, traffic: { calls: traffic.drawn, triangles: traffic.tris } }),
  /** What the last frame drew, by part of the scene (src/render/perf.ts), with the renderer's own count. */
  perf: () => ({ ...perfReport(scene, camera, parts.sun.castShadow ? parts.sun.shadow.camera : null), info: { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles } }),
  /** What each of the scene's groups costs to draw on its own (calls, triangles), for finding what's over the budget. */
  costs: () => {
    const kids = [...scene.children], was = kids.map(k => k.visible), out: Record<string, { calls: number; triangles: number }> = {};
    kids.forEach((k, i) => {
      if (!was[i]) return;
      kids.forEach((o, n) => { o.visible = n === i; });
      renderer.render(scene, camera);
      out[`${i}:${k.name || k.type}`] = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
      // the line by leg and stations
      if (k.name === 'line') { const sub = [...k.children], sw = sub.map(c => c.visible); sub.forEach((c, n) => { sub.forEach((o, m) => { o.visible = m === n; }); renderer.render(scene, camera); out[`${i}.${n}:${c.name}`] = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles }; }); sub.forEach((c, n) => { c.visible = sw[n]!; }); }
    });
    kids.forEach((k, i) => { k.visible = was[i]!; });
    return out;
  },
  weather: () => ({ ...weather, rain: weatherView.rain, night: weatherView.night, when: prefs.when, surface: SURFACE.snow.value, wetness: SURFACE.wet.value }),
  /** The other trains passing the passenger's, from boarding to arrival: when (journey t), where (s), and which. */
  meetings: () => { const tmp = { s: 0, v: 0, a: 0 }; return meetings(lanes, trains, j.track, c => j.train(c - j.start, tmp), j.start + j.tSeated, j.start + j.tArrived).map(m => ({ t: m.clock - j.start, s: m.s, id: m.id, closing: m.closing })); },
  trains: () => trains.map(t => ({ id: t.id, lane: t.lane, t0: t.t0 - j.start, t1: t.t1 - j.start })),
  heard: () => ({ ...sound.heard }),
  /** The ground and the rail level under the camera (m above the datum), for the checks. */
  ground: () => { const c = camera.position; return { x: c.x, y: c.y, z: c.z, ground: world?.heightAt(c.x, c.z) ?? null, rail: world?.railLevel(c.x, c.z) ?? null }; },
  /** The trains on the board the passenger didn't choose, and when each is in sight at the platform (journey t, from seen to taken away). */
  others: () => { const stand = planStand(plans); return plans.filter(p => p !== plan && p.journey).map(p => ({ id: p.state.id, from: p.journey!.start + p.journey!.tSeen - j.start, to: p.journey!.start + p.journey!.tArrived + stand(p) - j.start })); },
  crowd: () => ({ visible: j.passengers.at(T).length, aboard: j.passengers.aboardAt(T), drawn: people?.drawn ?? 0 }),
  /** Hold the camera at a point in the route's frame looking at another (lat, lon and height above the rail there), or let it go. */
  pose: (at: [number, number, number] | null, look?: [number, number, number]) => {
    if (!at || !look) { pose = null; return; }
    const a = toXZ(at[0], at[1], route.origin), b = toXZ(look[0], look[1], route.origin);
    pose = [a.x, ground.railLevel(a.x, a.z) + at[2], a.z, b.x, ground.railLevel(b.x, b.z) + look[2], b.z];
  },
  /** The same in the scene's own metres (x, y, z): the shots that frame a mesh found in the scene. */
  poseXYZ: (at: [number, number, number] | null, look?: [number, number, number]) => { pose = at && look ? [...at, ...look] : null; },
  /** Hold the camera by a point on the line (lat, lon): `along` m along the track from it (negative behind), `across`
   *  m to its right, `up` m over the rail, looking at the point `lookUp` m over the rail (the shots of meeting places). */
  /** Hold the camera over the train's own track `ahead` m beyond its front (negative: that far behind its tail, looking
   *  back), `up` m over the rail, looking along the track to `far` m further (the checks: tools/checks/track.mjs). */
  poseAhead: (ahead: number, up: number, far: number) => {
    // (negative: behind the train's tail, looking back along the track it has come by, which is all there; ahead the
    // track held can end a couple of hundred metres on)
    const back = ahead < 0, s0 = back ? Math.max(0, snap.s - j.length / 2 + ahead) : Math.min(j.track.length, snap.s + j.length / 2 + ahead);
    const a = j.track.at(s0), b = j.track.at(back ? Math.max(0, s0 - far) : Math.min(j.track.length, s0 + far));
    // (aimed at the rail's level under the camera, not the far point's: at tier 0 that can be a stand-in level)
    const y = ground.railLevel(a.x, a.z); pose = [a.x, y + up, a.z, b.x, y, b.z];
  },
  poseAt: (lat: number, lon: number, along: number, across: number, up: number, lookUp = 2, lookAcross = 0) => {
    // (NaN for lat: where the train is now)
    const q = Number.isFinite(lat) ? toXZ(lat, lon, route.origin) : { x: trainAt.x, z: trainAt.z }, s = j.track.nearest(q.x, q.z).s, p = j.track.at(s);
    const ex = p.x + p.dx * along - p.dz * across, ez = p.z + p.dz * along + p.dx * across;
    const lx = p.x - p.dz * lookAcross, lz = p.z + p.dx * lookAcross;
    pose = [ex, ground.railLevel(ex, ez) + up, ez, lx, ground.railLevel(p.x, p.z) + lookUp, lz];
  },
  /** For tools/linestrip.mjs, the whole line read in one go: the rail leg's chainages from the first call to the last,
   *  its stations and named features by chainage, the time the train's middle reaches a chainage, and a fixed camera
   *  beside the track at a chainage, `across` m to one side ('left' or 'right' of the way of travel), `up` m over the
   *  rail, looking square out from the line. */
  strip: {
    // from the timeline (where the train's middle is at each stop's time, the last a second before it arrives, when the
    // train is still on the line), which holds on every tier
    range: () => { const first = j.stops[0], last = j.stops[j.stops.length - 1], sAt = (t: number) => j.at(t).s; return first && last ? [sAt(Number.isFinite(first.dep) ? first.dep : first.arr), sAt(last.arr - 1)] : [0, j.track.length]; },
    marks: () => [...j.stops.map((st, i) => ({ s: j.at((Number.isFinite(st.arr) ? st.arr : st.dep) - (i === j.stops.length - 1 ? 1 : 0)).s, name: st.name, kind: 'station' })), ...(j.leg.features ?? []).filter(f => f.name).map(f => ({ s: (f.from + f.to) / 2, name: f.name!, kind: f.kind, from: f.from, to: f.to }))].sort((a, b) => a.s - b.s),
    // the time the train's middle reaches s, by halving between the first departure and the last arrival on the
    // timeline itself (Journey.timeAt reads a table a skeleton line's condensed run doesn't fill)
    timeAt: (s: number) => {
      const first = j.stops[0], last = j.stops[j.stops.length - 1]; if (!first || !last) return j.timeAt(s);
      let lo = Number.isFinite(first.dep) ? first.dep : first.arr, hi = last.arr - 1;
      for (let k = 0; k < 40 && hi - lo > 0.2; k++) { const mid = (lo + hi) / 2; if (j.at(mid).s < s) lo = mid; else hi = mid; }
      return hi;
    },
    pose: (s: number, side: 'left' | 'right', across = 4, up = 2.6, out = 60) => {
      const p = j.track.at(Math.max(0, Math.min(j.track.length, s))), k = side === 'right' ? 1 : -1;
      const ex = p.x - p.dz * across * k, ez = p.z + p.dx * across * k, lx = p.x - p.dz * out * k, lz = p.z + p.dx * out * k;
      const ry = ground.railLevel(p.x, p.z);
      pose = [ex, ry + up, ez, lx, ry + up - 3, lz];
    },
  },
  /** The level crossings in the scene (src/render/junctions.ts), nearest the train first, in lat/lon. */
  /** The scene, for the checks that look at what's drawn (read only). */
  scene: () => scene,
  /** Points on the line's track (the train's own, clear of the train) at about each distance from the camera, on
   *  screen, in CSS pixels (for the checks: the track's colour near and far, tools/checks/track.mjs). */
  trackOnScreen: (dists: number[]) => {
    // every point of the train's own track (clear of the train) within 15% of each distance, on screen; the check
    // keeps those that read near grey and takes their median, so a bridge over the line or a crest in the way doesn't
    // decide it
    const v = new THREE.Vector3(), w = new THREE.Vector3(), half = j.length / 2 + 10, L = j.track.length;
    return dists.map(want => {
      const pts: { d: number; x: number; y: number; r: number }[] = [];
      for (let s = 0; s <= L; s += 3) {
        if (Math.abs(s - snap.s) < half) continue;
        const p = j.track.at(s); v.set(p.x, ground.railLevel(p.x, p.z) - 0.2, p.z);
        const d = v.distanceTo(camera.position); if (Math.abs(d - want) > want * 0.15) continue;
        w.copy(v).project(camera); if (w.z > 1 || Math.abs(w.x) > 0.97 || Math.abs(w.y) > 0.97) continue;
        // (and how many pixels 1.2 m of track covers there, so each sample spans a sleeper and the ballast between)
        pts.push({ d, x: (w.x + 1) / 2 * innerWidth, y: (1 - w.y) / 2 * innerHeight, r: Math.max(1, Math.round(1.2 * innerHeight / (2 * Math.tan(camera.fov * Math.PI / 360)) / d / 2)) });
      }
      return pts;
    });
  },
  /** Inside a station's subway (src/render/underpass.ts): whether the camera is, and the shells drawn. */
  subway: () => ({ inside: insideUnderpass(camera.position.x, camera.position.y, camera.position.z), clear: underpassClearance(camera.position.x, camera.position.y, camera.position.z), world: world?.group.visible ?? null, over: overShown, shells: underpassShells() }),
  /** The named landmarks drawn on the journey's legs (src/render/landmarks.ts), by feature id. */
  landmarks: () => { const out: string[] = []; scene.traverse(o => { if (o.name === 'landmarks' && Array.isArray(o.userData.drawn)) out.push(...(o.userData.drawn as string[])); }); return [...new Set(out)]; },
  crossings: () => crossingsInScene().map(c => ({ ...toLatLon(c.x, c.z, route.origin), down: c.down, barrier: c.barrier, d: Math.hypot(c.x - trainAt.x, c.z - trainAt.z) })).sort((a, b) => a.d - b.d),
  /** Stand the camera a few metres in front of the nearest platform departure board, looking at it (for the shots). */
  boardPose: (dist = 4.5) => {
    let best: number[] | null = null, bd = Infinity;
    scene.traverse(o => {
      const m = o as THREE.Mesh; if (o.name !== 'departure-board' || !m.geometry) return;
      const P = m.geometry.getAttribute('position'), N = m.geometry.getAttribute('normal');
      for (let k = 0; k + 3 < P.count; k += 4) {
        const x = (P.getX(k) + P.getX(k + 2)) / 2, y = (P.getY(k) + P.getY(k + 2)) / 2, z = (P.getZ(k) + P.getZ(k + 2)) / 2, d = Math.hypot(x - camera.position.x, z - camera.position.z);
        if (d < bd) { bd = d; best = [x, y, z, N.getX(k), N.getZ(k)]; }
      }
    });
    if (!best) return false;
    const [x, y, z, nx, nz] = best as [number, number, number, number, number];
    pose = [x + nx * dist, y - 0.5, z + nz * dist, x, y, z];
    return true;
  },
  where: () => { const c = train!.cars[j.car]!; return { cam: camera.position.toArray(), car: c.group.position.toArray(), rot: c.group.rotation.toArray(), inside: c.inside[0]!.visible, visible: train!.group.visible, pax: { ...snap.pax }, fov: camera.fov }; },
};

// a moment reopened from a report's link: the same train, step and time, looking the same way, held if it asks
if (moment) {
  choose(moment.run || undefined); refreshStart(); begin(false);
  if (moment.step) enterStep(moment.step);
  jumpTo(moment.t); if (onRail()) j.at(T, snap);
  if (moment.out) { setOutside(true); outside.rel = moment.out[0] * DEG; outside.pitch = moment.out[1] * DEG; outside.train = moment.out[2]; outside.walk = moment.out[2]; }
  if (moment.yaw !== undefined) rig.setLook(moment.yaw * DEG, (moment.pitch ?? 0) * DEG);
  clock.paused = !!moment.hold; tick();
}
