// The morning and the passenger's trip: the day's trains planned from the seed (src/sim/day.ts) and the other trains on
// the line (src/sim/traffic.ts), the train chosen and its view, and the trip through its steps (src/sim/legs.ts): a
// train, a walk or a coach, each step's clock from 0, going on through the steps the clock passes. Read from the
// page's live parts; the state it keeps (the plans, the train, the trip and its step) the page reads back from it.
import * as THREE from 'three';
import { planDay, dayAnnouncements, type Plan } from '../sim/day.ts';
import { secs, type Journey } from '../sim/journey.ts';
import { Trip } from '../sim/legs.ts';
import { drawTraffic, planObstacles, type TrafficTrain } from '../sim/traffic.ts';
import { gradeAt } from '../sim/packs.ts';
import { toLatLon } from '../sim/geo.ts';
import { PACKS } from '../app/packs.ts';
import { wantsShadows } from '../app/prefs.ts';
import { TrainView } from '../render/traffic/train.ts';
import { afterFrames } from './startup.ts';
import { applyModel, loadModel, wantsModel, type ModelParts } from '../render/traffic/unit-model.ts';
import { CrowdView } from '../render/people/crowd.ts';
import { crowdBright } from '../render/regionlook.ts';
import type { Page } from './page.ts';

/** m beyond which a car of the passenger's train is too far off for its swap to the model to be seen. */
const SWAP_FAR = 350;
/** ms the world must have had nothing pending before the passenger's train's model is fetched. */
const CALM = 2000;

type DayOpts = Parameters<typeof planDay>[2];
type Day = ReturnType<typeof planDay>;

/** What the trip needs from the page besides its live parts. */
export interface TripDeps {
  /** The day's options: the seat, the walk in, a forced alteration, a shared journey's. */
  dayOpts(): DayOpts;
  /** A trip's options: a forced blocked line or missed connection. */
  tripOpts(): { blocked?: boolean; miss: boolean };
  /** The sky's reflection for a new train's glass and paint. */
  env(): THREE.Texture | null;
  /** The crowd's kit for the route (a match day's), if any. */
  kit(): string[] | null;
  /** The newspapers placed in a new train. */
  placePapers(): void;
  /** Everything moving but the passenger's own train, set again for the train chosen. */
  setMovers(): void;
  /** A train chosen (its plan): the panels told, the arrival card hidden. */
  chosen(pick: Plan, j: Journey): void;
  /** Into step i: the frame it's drawn in (a frame seam). */
  stepFrame(i: number): void;
}

/** The trip: its state (read back by the page) and what changes it. */
export function tripOf(pg: Page, d: TripDeps): {
  readonly plans: Plan[]; readonly plan: Plan; readonly j: Journey; readonly train: TrainView | null; readonly people: CrowdView | null;
  readonly trip: Trip; readonly stepI: number; readonly trains: TrafficTrain[]; readonly day: Day; readonly sayDay: ReturnType<typeof dayAnnouncements>;
  choose(id: string | undefined, pattern?: string | null): void; makeTrip(): void; enterStep(i: number): void; advance(t: number): number;
  onRail(): boolean; lastStep(): boolean; stepSkip(t: number): { t: number; name: string } | null; replan(keepRun?: boolean): void;
} {
  let plans: Plan[] = [], plan!: Plan, j!: Journey, train: TrainView | null = null, people: CrowdView | null = null;
  let shown = false; addEventListener('window-seat-started', () => { shown = true; }, { once: true });
  let trip!: Trip, stepI = 0, trains: TrafficTrain[] = [];
  let swap: { t: TrainView; parts: ModelParts } | null = null;
  const frustum = new THREE.Frustum(), viewProj = new THREE.Matrix4(), at = new THREE.Vector3(), sphere = new THREE.Sphere();
  /** Whether a car of the train is in the camera's view and near enough to be told apart (within SWAP_FAR m). */
  function inView(t: TrainView): boolean {
    const cam = pg.camera; cam.updateMatrixWorld(); viewProj.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); frustum.setFromProjectionMatrix(viewProj);
    const r = t.spec.car / 2 + 3;
    for (const car of t.cars) { car.group.getWorldPosition(at); if (at.distanceTo(cam.position) > SWAP_FAR) continue; sphere.set(at, r); if (frustum.intersectsSphere(sphere)) return true; }
    return false;
  }
  /** The loaded model into the passenger's train where the swap can't be seen: before the start (the loading screen over
   *  everything), else the first frame no car of it is in view or near. */
  /** The train whose model is still to be fetched, and since when the world has had nothing pending (ms, -1 not yet). */
  let toLoad: TrainView | null = null, calmSince = -1, calmAsked = 0;
  /** The model's files fetched once the world has had nothing to fetch or build for CALM ms (checked every half second):
   *  a phone's start and the world's settling never wait on them. */
  function loadWhenCalm(): void {
    const now = performance.now(); if (now - calmAsked < 500) return; calmAsked = now;
    const busy = (pg.world?.stats().pending ?? 0) > 0;
    if (busy) { calmSince = -1; return; }
    if (calmSince < 0) { calmSince = now; return; }
    if (now - calmSince < CALM) return;
    const t = toLoad!; toLoad = null;
    void loadModel(t.spec).then(parts => { if (parts && train === t) { swap = { t, parts }; swapModel(); } });
  }
  function swapModel(): void {
    if (!swap) return;
    if (swap.t !== train) { swap = null; return; }
    if (shown && inView(swap.t)) return;
    applyModel(swap.t, swap.parts); swap = null;
  }
  let day = planDay(pg.route, pg.seed, d.dayOpts());
  let sayDay = dayAnnouncements(pg.route, day.day);

  /** A new view of the passenger's own train, for j: the weather's glass and paint hooked to it. */
  function useTrain(): void {
    train?.dispose(); train = new TrainView(j.unit, d.env(), wantsShadows(pg.prefs)); pg.scene.add(train.group);
    pg.weatherView.hookTrain(train.glass, train.paint);
    // a sleeper's rooms with two aboard, by rule from the seed (src/render/traffic/train.ts)
    train.twoInRooms(pg.seed, j.car, j.seat);
    d.placePapers();
    // the unit built in Blender (src/render/traffic/unit-model.ts): the procedural train stands in till its files are
    // loaded, nothing waiting for them; then it's swapped in where the swap can't be seen (swapModel): behind the loading
    // screen, else once no car of it is in view or the nearest is far off
    // (fetched and parsed only once the world round the train has settled, never on its settle's path: loadWhenCalm)
    swap = null; toLoad = wantsModel(j.unit) ? train : null; calmSince = -1;
    // the far seats once the journey's first frame is up and the start screen gone (or a moment after, for a later
    // train), a few seats at a time
    const t = train, step = (): void => {
      // about 4 ms at a time: in the browser's idle moments where it has them, else at the start of a frame
      const ric = (globalThis as { requestIdleCallback?: (f: (d: { timeRemaining(): number; didTimeout: boolean }) => void, o?: { timeout: number }) => void }).requestIdleCallback;
      if (ric) ric(d => { if (t.farSeats(performance.now() + (d.didTimeout ? 4 : Math.min(4, Math.max(1, d.timeRemaining()))))) step(); }, { timeout: 250 });
      else requestAnimationFrame(() => { if (t.farSeats(performance.now() + 4)) step(); });
    }, far = () => afterFrames(step, 1);
    if (shown) far(); else addEventListener('window-seat-started', far, { once: true });
  }
  /** Take a train: by its id, else by its service pattern's (the first of it: a time of day moves the ids). */
  function choose(id: string | undefined, pattern?: string | null): void {
    if (pg.together) id = pg.together.pick(plans, id);
    const pick = plans.find(p => p.state.id === id && p.journey) ?? plans.find(p => p.journey && p.journey.run.pattern === (pattern ?? id)) ?? plans.filter(p => p.journey).sort((a, b) => a.journey!.start - b.journey!.start)[0]!;
    plan = pick; j = pick.journey!;
    useTrain();
    people?.dispose();
    const route = pg.route, weather = pg.weather, kit = d.kit();
    people = new CrowdView(pg.scene, j.passengers, j.unit, pg.ground, { quality: pg.prefs.quality, pointAt: j.events.find(e => e.id === 'feature:stockport-viaduct')?.t, ...(kit ? { kit } : {}), bright: crowdBright(Number(route.date.slice(5, 7)), weather.kind === 'rain' || weather.kind === 'drizzle', gradeAt(PACKS, toLatLon(0, 0, route.origin)).colour) });
    d.setMovers();
    pg.T = 0; pg.nextSay = 0; pg.nextDay = 0;
    makeTrip();
    j.at(pg.T, pg.snap);
    d.chosen(pick, j);
  }
  /** The trip for the way chosen, from the train chosen: its legs, and the view's buses and streets. */
  function makeTrip(): void {
    const first = plan.journey!;
    trip = new Trip(pg.route, pg.wayId, pg.seed, first, { seat: pg.prefs.seat, ...d.tripOpts() });
    pg.legs.setTrip(trip); stepI = 0; pg.legs.enter(0); pg.T = 0;
    const s0 = trip.steps[0]!, want = s0.kind === 'rail' ? s0.journey : first;
    if (want !== j) { j = want; useTrain(); }
  }
  /** On to step i of the trip, t from 0: a train gets its own view; a walk or a bus is the legs view's. */
  function enterStep(i: number): void {
    stepI = Math.max(0, Math.min(i, trip.steps.length - 1)); const st = trip.steps[stepI]!;
    if (st.kind === 'rail' && st.journey !== j) { j = st.journey; useTrain(); }
    d.stepFrame(stepI);
    pg.T = 0; pg.nextSay = 0; pg.nextDay = Infinity; pg.legs.enter(stepI);
    if (st.kind === 'rail') j.at(0, pg.snap);
  }
  /** Move the trip's clock to t in the current step, going on through the steps it passes; held a while at the end. */
  function advance(t: number): number {
    if (toLoad) loadWhenCalm();
    if (swap) swapModel();
    let st = trip.steps[stepI]!;
    while (t >= st.end && stepI < trip.steps.length - 1) { const over = t - st.end; enterStep(stepI + 1); t = over; st = trip.steps[stepI]!; }
    // a transfer coach: past its first half minute the clock moves on to it coming in (the legs view fades across)
    if (st.kind === 'bus' && st.ride.cut && t > st.ride.cut.from && t < st.ride.cut.to) t = st.ride.cut.to;
    // (on the last step the clock runs on past the arrival: the passenger stays on the platform, the station goes on)
    return stepI === trip.steps.length - 1 ? t : Math.min(t, st.end);
  }
  const onRail = (): boolean => trip.steps[stepI]?.kind === 'rail';
  const lastStep = (): boolean => stepI === trip.steps.length - 1;
  /** Where Skip lands from t: the step's own next thing, else the next step's start. */
  function stepSkip(t: number): { t: number; name: string } | null {
    const st = trip.steps[stepI]!, s = st.kind === 'rail' ? j.skip(t) : pg.legs.skip(stepI, t);
    if (s && !(st.kind === 'rail' && s.name === 'Arrived' && !lastStep())) return s;
    if (!lastStep()) { const nx = trip.steps[stepI + 1]!; return { t: st.end, name: nx.kind === 'walk' ? nx.walk.target || 'Walk' : nx.kind === 'bus' ? 'The stop' : 'Your train' }; }
    return s;
  }
  /** The day's other trains, kept clear of the trains the passenger can choose. */
  function drawTrains(): void { const t0 = secs(pg.route.start); trains = drawTraffic(pg.route, pg.seed, t0, t0 + 2400, pg.lanes, planObstacles(plans)); }
  /** The day planned again (another time of day, a new seed for a shared journey): the same train kept if it runs. */
  function replan(keepRun = true): void {
    const was = keepRun && plan ? plan.state.id : undefined, wasPattern = keepRun && plan ? plan.journey?.run.pattern : undefined;
    day = planDay(pg.route, pg.seed, d.dayOpts());
    sayDay = dayAnnouncements(pg.route, day.day);
    plans = day.plans;
    drawTrains();
    choose(was, wasPattern);
  }
  plans = day.plans;
  drawTrains();
  return {
    get plans() { return plans; }, get plan() { return plan; }, get j() { return j; }, get train() { return train; }, get people() { return people; },
    get trip() { return trip; }, get stepI() { return stepI; }, get trains() { return trains; }, get day() { return day; }, get sayDay() { return sayDay; },
    choose, makeTrip, enterStep, advance, onRail, lastStep, stepSkip, replan,
  };
}
