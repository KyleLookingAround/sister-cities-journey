// The page: joins the sim, the world and the panels. It draws the morning's departures from the seed (src/sim/day.ts),
// builds the scene, the world (src/render/world.ts) and the line (src/render/line/line.ts), puts the chosen train on its
// track, and runs the loop: the clock moves the journey on, the train and the passenger's eyes follow it, the sound
// and the HUD are told. The start screen sits over the live platform until Start. A reload carries on where it was
// (twin-towns-save-v1). For the checks and shots: window.__seed seeds it, window.__alter (or ?alter=1) forces the
// platform alteration, and window.__journey moves it about; data-sim="ready" goes on once the first frame is drawn.
import './ui/styles/tokens.css';
import './ui/styles/ride.css';
import type { FrameDef, RouteDef } from './sim/types.ts';
import { blankSnapshot, hhmm, secs, SAVE_VERSION, type JourneySave, type Snapshot } from './sim/journey.ts';
import { planDay } from './sim/day.ts';
import { freshSeed } from './sim/random.ts';
import { Clock } from './app/clock.ts';
import { loadPrefs, wantsShadows, pixelCap, type Prefs } from './app/prefs.ts';
import { load, save, drop, SAVE_KEY } from './app/storage.ts';
import { createScene } from './render/scene.ts';
import { Sky } from './render/sky.ts';
import { skyOf } from './page/sky.ts';
import { dressingOf } from './page/dressing.ts';
import { tripOf } from './page/trip.ts';
import { Avatar } from './render/people/avatar.ts';
import { packAvatar } from './sim/avatar.ts';
import { EyeRig } from './render/view/camera.ts';
import { OutsideRig, type Preset } from './render/view/outside.ts';
import { Sound } from './render/sound/sound.ts';
import { createWorld } from './render/world.ts';
import { h } from './ui/dom.ts';
import { loading } from './ui/loading.ts';
import { whatsNewDue } from './app/whatsnew.ts';
import { buildHud, type HudInfo } from './ui/hud.ts';
import { buildBoard } from './ui/board.ts';
import { CREDITS, creditsSheet } from './ui/sheets.ts';
import { buildAboard } from './ui/aboard.ts';
import { waysOf } from './sim/connections.ts';
import { NET, choice, choice as chosenJourney, routeAt as plannedAt, framesWanted, tier0Forced, tier0Region, tier0Wanted, dailyJourney, skeletonComplete, loadSkeleton, prepare, prepareAll, preparedAt, streamTracks, onTracks, nightTrain, askedAt } from './app/network.ts';
import { notice } from './ui/notice.ts';
import { dayOf } from './sim/daily.ts';
import { DAILY_EVERY } from './sim/shared.ts';
import { fareFor } from './sim/network.ts';
import { framesOf } from './sim/legs.ts';
import { LegsView } from './render/traffic/legs.ts';
import { buildWays, connectionBoard } from './ui/legs.ts';
import { cultureLines } from './app/facts.ts';
import { shareUrl, seedAsked } from './app/share.ts';
import { WHENS, type When } from './sim/timeofday.ts';
import { SEASON_CHOICES } from './sim/season.ts';
import { dateFor } from './app/season.ts';
import { drawWeather, weatherWords, type WeatherChoice } from './sim/weather.ts';
import { buildLanes, boardOthers } from './sim/traffic.ts';
import { TrafficView } from './render/traffic/traffic.ts';
import { toLatLon } from './sim/geo.ts';
import { shiftTo, shiftHm, utcOffset, clockKey } from './sim/zones.ts';
import { countryOfLang, drivesLeft } from './sim/borders.ts';
import { WeatherView } from './render/weather.ts';
import { Together, buildTogetherUi } from './together.ts';
import { Culler } from './render/view/cull.ts';
import { PACKS, contextFor, withMatch } from './app/packs.ts';
import { buildStyleAt, gradeAt, metroStyleAt } from './sim/packs.ts';
import { asSkeleton, dressStations } from './sim/tier0.ts';
import { dressHalls, dressStops } from './sim/stops.ts';
import { demLoaded, TERRAIN_CREDIT } from './render/tier0/dem.ts';
import { OSM_CREDIT } from './render/tier0/osm.ts';
import { OVERTURE_CREDIT } from './render/device/overture.ts';
import { shelterAdverts } from './render/art/decals.ts';
import { loadFonts } from './render/art/fonts.ts';
import { RegionLook } from './render/regionlook.ts';
import { landLookup } from './render/land.ts';
import { buildOverheard } from './ui/overheard.ts';
import type { Sheet } from './ui/sheet.ts';
import { watchErrors } from './app/vitals.ts';
import type { Page } from './page/page.ts';
import { installHooks } from './page/hooks.ts';
import { standOrSit, walkToCar, walkToEnd, walkTrain } from './page/walk-train.ts';
import { seamsOf } from './page/seams.ts';
import { openReport as openReportOf } from './page/report.ts';
import { walkInFloor } from './page/walk-in.ts';
import { carriageThings } from './page/carriage.ts';
import { onwardOf } from './page/onward.ts';
import { rideLoop } from './page/loop.ts';
import { SystemClock } from './render/system.ts';
import { hudWords } from './page/hud-words.ts';
import { moversOf } from './page/movers.ts';
import { startScreen } from './page/start-screen.ts';
import { settingsOf } from './page/settings.ts';
import { lineOf } from './page/line.ts';
import { visit } from './page/visit.ts';
import { afterFrames, compiled, prefetchOthers, startMarks } from './page/startup.ts';

declare global {
  interface Window { __seed?: number; __alter?: boolean; __journey?: unknown; __view?: unknown; __frameT?: number; __when?: When; __weather?: WeatherChoice; __blocked?: boolean; __miss?: boolean; __way?: string; __walkIn?: boolean }
}

watchErrors();
// each renderer system's part of the frame, timed (src/render/system.ts)
const systems = new SystemClock();
let nightOff = false;
/** The page's live parts, for the modules moved out of this file (src/page/page.ts). */
const page: Page = {
  get started() { return started; }, get T() { return T; }, set T(v) { T = v; }, get snap() { return snap; }, get seed() { return seed; }, get plan() { return trips.plan; }, get plans() { return trips.plans; },
  get j() { return trips.j; }, get trip() { return trips.trip; }, get stepI() { return trips.stepI; },
  get wayId() { return wayId; }, set wayId(v) { wayId = v; },
  get route() { return route; }, get prefs() { return prefs; }, get weather() { return weather; }, get lanes() { return lanes; }, get trains() { return trips.trains; }, get clock() { return clock; },
  get parts() { return parts; }, get scene() { return scene; }, get camera() { return camera; }, get renderer() { return renderer; }, get ground() { return ground; }, get world() { return seams.world; }, get train() { return trips.train; }, get people() { return trips.people; }, get avatar() { return avatar; },
  get tunnels() { return loop.tunnels; }, get legs() { return legs; }, get roads() { return roads; }, get tramHold() { return movers.tramHold; }, get traffic() { return traffic; }, get weatherView() { return weatherView; }, get sound() { return sound; }, get rig() { return rig; }, get outside() { return outside; }, get info() { return info; }, get aboard() { return aboard; }, walkSaid: null, followPapers: (T: number) => followPapers(T),
  get lineReady() { return lineReady; }, get lineRoot() { return line.root; }, get frameNow() { return frameNow; }, get swapping() { return seams.swapping; }, get heldRate() { return loop.heldRate; }, systems, get nightOff() { return nightOff; }, set nightOff(v) { nightOff = v; },
  get overShown() { return loop.overShown; }, get trainAt() { return trainAt; },
  get pose() { return loop.pose; }, set pose(v) { loop.pose = v; },
  get journey() { return journey; }, get walkIn() { return walkIn; }, set walkIn(v) { walkIn = v; }, get together() { return together; }, get tier0() { return tier0; }, get canvas() { return canvas; }, get ui() { return ui; },
  get hud() { return hud; }, get clearance() { return clearance; }, get onDaily() { return onDaily; },
  get dailyNoted() { return dailyNoted; }, set dailyNoted(v) { dailyNoted = v; }, set weather(v) { weather = v; },
  get overheard() { return overheard; }, get sky() { return sky; }, get regionLook() { return regionLook; }, get worldDecals() { return worldDecals; }, get culler() { return culler; },
  get showWhatsNew() { return showWhatsNew; }, get news() { return news; }, get nextSay() { return nextSay; }, set nextSay(v) { nextSay = v; },
  get sayDay() { return trips.sayDay; }, get nextDay() { return nextDay; }, set nextDay(v) { nextDay = v; }, get origin() { return origin; },
  advance: t => trips.advance(t), skipSays, lastStep: () => trips.lastStep(), keepPrefs: () => keepPrefs(), lineTick, draw, mark: k => mark(k), firstFrame: () => firstFrame(), weatherAt: (c, at) => weatherAt(c, at), cloudOf: () => cloudOf(),
  persist, localDay: () => localDay(), walkDeckFor: jj => walkDeckFor(jj), walkInGround: jj => walkInGround(jj),
  begin, choose: (id, p) => trips.choose(id, p), refreshStart, skip, jumpTo, onRail: () => trips.onRail(), tick: () => tick(), setOutside: on => setOutside(on), makeTrip: () => trips.makeTrip(), enterStep: i => trips.enterStep(i), remakeWorld: r => seams.remake(r),
};
const { walkInGround, walkDeckFor } = walkInFloor(page);
const { placePapers, followPapers, heardOn } = carriageThings(page);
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
// the sky's choices and its reflection on the glass and the paint (src/page/sky.ts)
const skies = skyOf(page, {
  origin, baseOf, prepared: h => preparedAt(h), prepare: h => prepare(chosenJourney(), [h]),
  redate: h => {
    ({ route, kit } = withMatch(routeAt(h), chosenJourney().to)); replan();
    // a new date: the sun's day and the clocks' offset on it, and the start screen's date
    sky.setDate(route.date, utcOffset(baseOf(), route.date)); start.setWhen(dateWords());
  },
  skyWords: () => skyWords(), showSky: words => start.setSky(words),
});

// the world, and made again at a frame seam (src/page/seams.ts)
const seams = seamsOf(page, {
  makeWorld: (r, start) => createWorld(r, { ...(start ? { start } : {}), quality: prefs.quality, styleAt: (lat, lon) => buildStyleAt(PACKS, { lat, lon }), osm: osmWanted, tracks: streamTracks }),
  dressers: () => [worldDecals, clearance, roads],
  setFrame: f => { frameNow = f.id; route = inFrame(route, f); },
  line: { drop: () => line.drop(), make: () => makeLine() },
});
seams.first(scene); onTracks(p => seams.world?.addTracks(p));
screen.progress('terrain', 1);
if (seams.world) { const w = seams.world; const poll = setInterval(() => screen.progress('tiles', w.progress()), 120); void w.ready.finally(() => { clearInterval(poll); screen.progress('tiles', 1); }); }
// small static things hidden far off (src/render/view/cull.ts)
const culler = new Culler();
// the ground, and what dresses the world's squares: the walls' decals, the clearance, the road traffic (src/page/dressing.ts)
const { ground, decor, atlas, worldDecals, clearance, roads } = dressingOf(page, drivesLeft(countryOfPlace(journey.from)));
// the line reads the ground once (the viaduct's piers, the bridges' ends), so it waits for the start's tiles (a while at most)
const mark = startMarks();
void seams.world?.ready.then(() => mark('ready'));
// (and for the posters' and graffiti's typefaces, src/render/art/fonts.ts, a few seconds at most)
const lineReady = Promise.all([Promise.race([seams.settled(), new Promise<void>(r => setTimeout(r, 20000))]), loadFonts()])
  // the buildings' and the line's walls' paint is painted ahead first (a share of the atlas the line's own decals can't
  // crowd out; they fall back to what's painted once it's full), then the line
  .then(() => { worldDecals.prepaint(); makeLine(); mark('line'); atlas.seal(); legs.buildConcourse(); culler.scan(legs.group); screen.progress('line', 1); });
// the line (src/page/line.ts)
const line = lineOf(page, { decor, atlas, lineRoute });
function makeLine(): void { line.make(); }
function lineTick(x: number, z: number, dt: number): void { line.tick(x, z, dt); }
const trainAt = { x: 0, z: 0, dx: 0, dz: 0 };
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
const legs = new LegsView(scene, route, skies.env, wantsShadows(prefs), ground);
// adshel posters on the bus legs' shelters (src/render/art/decals.ts), in the decals' atlas
legs.dressStops = stops => { try { shelterAdverts(stops, decor, atlas, route.origin); } catch (e) { console.warn('the shelters could not be dressed', e); } };
/** Once the start screen is up (docs/DESIGN.md, Loading): the rest of the planner (the skeleton's stations and lines,
 *  for the picker and the Daily journey), then the files for the other times of day, in the background. */
function afterStart(): void {
  // (the picker and the Daily card made again once, when the skeleton and the transit runs are all in, the sheet left
  // where it was; then the page says so, html[data-network="in"], for the checks)
  const more = skeletonComplete() ? Promise.resolve() : loadSkeleton().then(() => {
    start.setTrip(tripData);
  });
  void more.finally(() => { document.documentElement.dataset.network = 'in'; });
  void more.then(() => prepareAll()).then(() => new Promise(r => setTimeout(r, LINGER))).then(() => { if (!started) return prefetchOthers(daily, prefs.recent ?? [], journey); }).catch(e => console.warn('the other times of day could not be loaded', e));
}
/** ms on the start screen before the next journeys' starts are fetched (a player who goes straight on needs none). */
const LINGER = 8000;

// ---- the morning, the journey and the train ----
// the other trains on the line (src/sim/traffic.ts), and the weather and the night (src/render/weather.ts)
const lanes = buildLanes(route);
const traffic = new TrafficView(skies.env); scene.add(traffic.group);
const weatherView = new WeatherView(scene, parts, route, ground, weather, skies.env, prefs.quality);
// colour by region (src/render/regionlook.ts): the façades' doors, shutters and window boxes, and the light's grade
const xzStyle = (x: number, z: number) => { const p = toLatLon(x, z, route.origin); return buildStyleAt(PACKS, p); };
const xzGrade = (x: number, z: number) => gradeAt(PACKS, toLatLon(x, z, route.origin));
const regionLook = new RegionLook(xzStyle, xzGrade, Number(route.date.slice(5, 7)), parts.look, landLookup(route.origin, route.date, xzStyle));
const dayOpts = () => ({ seat: prefs.seat, walkIn, ...(forceAlter !== undefined ? { alter: forceAlter } : {}), ...together?.dayOpts() });
const avatar = new Avatar(); avatar.dress(prefs.avatar);
const snap: Snapshot = blankSnapshot();
let T = 0;

// the day's trains, the train chosen and the trip through its steps (src/page/trip.ts)
const trips = tripOf(page, {
  dayOpts, tripOpts: () => ({ ...(forceBlocked !== undefined ? { blocked: forceBlocked } : {}), miss: forceMiss }),
  env: () => skies.env, kit: () => kit, placePapers: () => placePapers(), setMovers: () => movers.set(),
  chosen: (pick, jj) => { arrivedShown = false; onward.hide(); aboard.journey(jj, pick.state.id, seed); overheard.journey(heardOn(jj), seed, jj.tSeated, jj.tStand); },
  stepFrame: i => { if (framesOn) { const f = seams.frameOfStep(i); if (f && f.frame.id !== frameNow) seams.swap(f.frame, f.at); } },
});
const { choose, makeTrip, enterStep, advance, onRail, lastStep, stepSkip, replan } = trips;
// everything moving but the passenger's own train (src/page/movers.ts)
const movers = moversOf(page);
/** The other trains on the start's board: the next few leaving in the quarter of an hour from the start. */
const others = (n: number) => { const t0 = secs(route.start); return boardOthers(route, trips.trains, railLeg().from).filter(o => o.exp >= t0 && o.dep < t0 + 900).slice(0, n); };
// (on the Night train, its own words for when: src/page/start-screen.ts)
const onNightTrain = (): boolean => !!askedAt() && !!nightTrain(journey.from, journey.to) && route.legs.some(l => l.kind === 'rail' && l.sleeper);
const skyWords = () => `${SEASON_CHOICES.find(x => x[0] === prefs.season)?.[1] ?? ''} · ${onNightTrain() ? 'Night train' : WHENS.find(x => x.id === prefs.when)?.name ?? ''} · ${weatherWords(weather)}`;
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
// a page brought back from the browser's history as it was left (the loading screen up, over the old journey):
// load it afresh, so what's shown is the journey in the address
addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
// the start screen (src/page/start-screen.ts)
const { start, refreshStart: refreshStartScreen, tripData } = startScreen(page, { screen, daily, ways, fromName, credits, replan, restart: () => restart(), openReport: () => openReport(),
  setSky: (w, c, sn) => skies.set(w, c, sn), localAt, skyWords, dateWords, others });
function refreshStart(): void { refreshStartScreen(); }
const connBoard = connectionBoard();
const hud = buildHud({
  // (a rate picked while the night's pace governs ends the pace, eased off, and the rate picked is the one that runs: the
  // player's 1× as before, and now 4× or 16× too; the pace never overrules a choice made during it)
  rate: r => { if (together && !together.canSpeed()) return; const was = clock.rate; clock.rate = r; if (clock.pace && (r === 1 || (r !== was && clock.pacing(T)))) { nightOff = true; clock.dropPace(); } tick(); },
  night: () => { nightOff = true; clock.dropPace(); tick(); },
  skip: () => skip(),
  ticket: () => aboard.openTicket(), settings: () => settings.open(), board: () => { showBoard = !showBoard; tick(); },
  view: () => setOutside(!outside.on), preset: p => { outside.preset(p as Preset); hud.setFree(false); },
  look: k => rig.to(k), free: () => { hud.setFree(outside.toggleFree()); },
  you: () => look.open(),
  stand: () => { standOrSit(page); tick(); }, car: k => { walkToCar(page, k); tick(); }, end: e => { walkToEnd(page, e); tick(); },
});
let mini = buildBoard(trips.plans, null, true, [], fromName);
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
// the settings, Your look, what's new and the full screen and Hide buttons (src/page/settings.ts)
const { settings, look, news, chrome } = settingsOf(page, { credits, replan, restart: () => restart(), openReport: from => openReport(from) });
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
  // their moves in the train (Walk the train), made again where they were
  for (const m of resumable.moves ?? []) trips.j.moveTo(m.t, 'seat' in m ? { car: m.car, seat: m.seat } : { car: m.car, spot: m.spot });
  T = Math.max(0, Math.min(resumable.t, trips.trip.steps[trips.stepI]!.end)); start.setResume(T > 1 || trips.stepI > 0); nextSay = trips.j.announcements.findIndex(a => a.t > T); legs.skipped(T);
} else choose(undefined);
refreshStart();

function begin(withSound: boolean): void {
  if (started) return;
  started = true; start.hide(); hud.show(true); aboard.started(); chrome.began();
  if (withSound && prefs.sound) sound.start();
  mini = buildBoard(trips.plans, null, true, others(2), fromName); hud.mini.replaceChildren(mini.el);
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
function jumpTo(t: number): void { rig.cut(); if (together && !together.canSpeed()) return; T = Math.max(0, advance(t)); sound.stopSpeech(); skipSays(); legs.skipped(T); line.stale(); }
function skip(): void {
  const s = aboard.skipStop(T, stepSkip(T));
  // with others on the public clock, Skip hops to an earlier departure at the matching point (src/together.ts)
  if (s && together && !together.canSpeed()) together.hop(trips.j, T, s.t); else if (s) jumpTo(s.t);
  tick();
}
/** After a jump, nothing that's already been said is said again. */
function skipSays(): void {
  nextSay = trips.j.announcements.findIndex(a => a.t > T); if (nextSay < 0) nextSay = trips.j.announcements.length;
  nextDay = trips.sayDay.findIndex(a => a.clock > trips.j.start + T); if (nextDay < 0 || trips.stepI > 0) nextDay = trips.sayDay.length;
}
function persist(): void { if (started && !together && !moment) save(SAVE_KEY, { v: SAVE_VERSION, route: route.id, run: trips.plan.state.id, seed, seat: prefs.seat, alter: forceAlter ?? null, t: T, way: wayId, step: trips.stepI, walkIn, moves: trips.j?.moved ?? [] } satisfies JourneySave); }

// ---- the HUD's words ----
const info: HudInfo = { snap, line1: '', line2: '', status: null, skip: null, notice: '', toast: '', rate: 1, board: false, boardOpen: false };
const { tick } = hudWords(page, {
  clockOfPlace, shiftAt, localAt, stepSkip, onward, get showBoard() { return showBoard; }, get mini() { return mini; }, connBoard,
  get arrivedShown() { return arrivedShown; }, set arrivedShown(v) { arrivedShown = v; }, fromName, get heldRate() { return loop.heldRate; },
});
const loop = rideLoop(page);
requestAnimationFrame(loop.frame);
addEventListener('pagehide', persist);
// the canvas sized to its box when that changes (not read every frame: a layout read a frame costs a phone)
addEventListener('resize', () => parts.resize());
if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => parts.resize()).observe(canvas);

installHooks(page);
// Walk the train: a tap on a free seat or the aisle of the passenger's car walks them there (src/page/walk-train.ts)
walkTrain(page);

// a moment reopened from a report's link: the same train, step and time, looking the same way, held if it asks
if (moment) {
  const DEG = Math.PI / 180;
  choose(moment.run || undefined); refreshStart(); begin(false);
  if (moment.step) enterStep(moment.step);
  jumpTo(moment.t); if (onRail()) trips.j.at(T, snap);
  if (moment.out) { setOutside(true); outside.rel = moment.out[0] * DEG; outside.pitch = moment.out[1] * DEG; outside.train = moment.out[2]; outside.walk = moment.out[2]; }
  if (moment.yaw !== undefined) rig.setLook(moment.yaw * DEG, (moment.pitch ?? 0) * DEG);
  clock.paused = !!moment.hold; tick();
}
