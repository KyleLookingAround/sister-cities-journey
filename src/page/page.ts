// The page's live parts, as the feature modules in src/page/ read them: one object the start-up file (src/main.ts)
// makes, its getters reading the start-up file's own state, so a module moved out of it reads and sets the same values
// it did there. A part moves into the module that owns it as the start-up file shrinks (docs/decisions/ADR-2026-12-13-architecture.md).
import type { SystemClock } from '../render/system.ts';
import type * as THREE from 'three';
import type { RouteDef } from '../sim/types.ts';
import type { Journey, Snapshot } from '../sim/journey.ts';
import type { Plan } from '../sim/day.ts';
import type { Trip } from '../sim/legs.ts';
import type { Lane, TrafficTrain } from '../sim/traffic.ts';
import type { Weather, WeatherPlace } from '../sim/weather.ts';
import type { Clock, Rate } from '../app/clock.ts';
import type { Prefs } from '../app/prefs.ts';
import type { SceneParts } from '../render/scene.ts';
import type { TrainView, Ground } from '../render/traffic/train.ts';
import type { CrowdView } from '../render/people/crowd.ts';
import type { Avatar } from '../render/people/avatar.ts';
import type { EyeRig } from '../render/view/camera.ts';
import type { OutsideRig } from '../render/view/outside.ts';
import type { Sound } from '../render/sound/sound.ts';
import type { World } from '../render/world.ts';
import type { TunnelDark } from '../render/line/tunnels.ts';
import type { LegsView } from '../render/traffic/legs.ts';
import type { TrafficView } from '../render/traffic/traffic.ts';
import type { TramHold } from '../render/traffic/tram-hold.ts';
import type { RoadTraffic } from '../render/traffic/roads.ts';
import type { WeatherView } from '../render/weather.ts';
import type { HudInfo } from '../ui/hud.ts';
import type { buildAboard } from '../ui/aboard.ts';
import type { buildHud } from '../ui/hud.ts';
import type { buildOverheard } from '../ui/overheard.ts';
import type { Sheet } from '../ui/sheet.ts';
import type { Clearance } from '../render/view/clearance.ts';
import type { Culler } from '../render/view/cull.ts';
import type { WorldDecals } from '../render/art/decals.ts';
import type { RegionLook } from '../render/regionlook.ts';
import type { Sky } from '../render/sky.ts';
import type { Together } from '../together.ts';

/** The page's live parts: the journey and its clock, the scene, the world and the views in it. */
export interface Page {
  // the journey
  readonly started: boolean;
  /** The time in the step now, s from its start. */
  T: number;
  readonly snap: Snapshot;
  readonly seed: number;
  readonly plan: Plan;
  readonly plans: Plan[];
  readonly j: Journey;
  readonly trip: Trip;
  readonly stepI: number;
  wayId: string;
  readonly route: RouteDef;
  /** The journey chosen: from one place to another. */
  readonly journey: { from: string; to: string };
  /** Whether the journey begins with the walk in through the station. */
  walkIn: boolean;
  /** Riding with others (src/together.ts), or null riding alone. */
  readonly together: Together | null;
  /** Whether the line is drawn by rule (tier 0). */
  readonly tier0: boolean;
  readonly prefs: Prefs;
  /** The weather where the passenger is now (drawn again as the train goes). */
  weather: Weather;
  readonly lanes: Map<string, Lane>;
  readonly trains: TrafficTrain[];
  readonly clock: Clock;
  // the scene and what's in it
  readonly parts: SceneParts;
  readonly canvas: HTMLCanvasElement;
  /** The panels' layer over the canvas. */
  readonly ui: HTMLElement;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  readonly ground: Ground;
  readonly world: World | null;
  readonly train: TrainView | null;
  readonly people: CrowdView | null;
  readonly avatar: Avatar;
  readonly tunnels: TunnelDark | null;
  readonly legs: LegsView;
  readonly roads: RoadTraffic;
  readonly tramHold: TramHold | null;
  readonly traffic: TrafficView;
  readonly weatherView: WeatherView;
  readonly sound: Sound;
  readonly rig: EyeRig;
  readonly outside: OutsideRig;
  readonly info: HudInfo;
  /** Walk the train: why a walk asked for can't be made, said on the HUD till `until` (performance.now(), ms). */
  walkSaid: { text: string; until: number } | null;
  readonly aboard: ReturnType<typeof buildAboard>;
  /** The papers on the seats following where the passenger sits (src/page/carriage.ts). */
  followPapers(T: number): void;
  // the line and the frame drawn
  readonly lineReady: Promise<void>;
  readonly lineRoot: THREE.Group | null;
  readonly frameNow: string | null;
  readonly swapping: Promise<void> | null;
  readonly heldRate: Rate | null;
  /** The night's pace let go for this journey (the player's 1× or the night chip): src/page/loop.ts. */
  nightOff: boolean;
  /** Each renderer system's part of the frame, timed (src/render/system.ts). */
  readonly systems: SystemClock;
  readonly overShown: boolean;
  /** Where the passenger's train is (x, z, and its heading), as the loop last placed it. */
  readonly trainAt: { x: number; z: number; dx: number; dz: number };
  // what the loop reads (src/page/loop.ts)
  readonly origin: { lat: number; lon: number };
  readonly hud: ReturnType<typeof buildHud>;
  readonly clearance: Clearance;
  readonly sky: Sky;
  readonly regionLook: RegionLook;
  readonly worldDecals: WorldDecals;
  readonly culler: Culler;
  readonly overheard: ReturnType<typeof buildOverheard>;
  readonly news: Sheet;
  /** Whether the what's new card is due once the first frame is drawn. */
  readonly showWhatsNew: boolean;
  /** Whether this is the Daily journey, and whether today's ride of it has been counted. */
  readonly onDaily: boolean;
  dailyNoted: boolean;
  /** The station's announcements of the day, and the next of them and of the train's to be said. */
  readonly sayDay: { clock: number; lang: string; text: string; id: string }[];
  nextSay: number;
  nextDay: number;
  /** A fixed camera for screenshots: x, y, z, then the point looked at; null in normal play. */
  pose: number[] | null;
  // what the page does
  begin(withSound: boolean): void;
  choose(id: string | undefined, pattern?: string | null): void;
  refreshStart(): void;
  skip(): void;
  jumpTo(t: number): void;
  onRail(): boolean;
  tick(): void;
  setOutside(on: boolean): void;
  makeTrip(): void;
  enterStep(i: number): void;
  remakeWorld(r: RouteDef): Promise<void>;
  advance(t: number): number;
  skipSays(): void;
  lastStep(): boolean;
  keepPrefs(): void;
  lineTick(x: number, z: number, dt: number): void;
  /** Whether to draw this frame (behind the loading screen, only the first and the one asked for). */
  draw(): boolean;
  mark(k: string): void;
  firstFrame(): void;
  weatherAt(clock: number, at?: WeatherPlace): Weather;
  cloudOf(): number;
  persist(): void;
  localDay(): string;
  walkDeckFor(jj: Journey): void;
  walkInGround(jj: Journey): Ground;
}
