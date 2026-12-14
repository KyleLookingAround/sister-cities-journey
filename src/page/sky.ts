// The sky's choices from the start screen (the time of day, the weather, the season) and the sky's reflection on the
// glass and the paint: the dome drawn once into an environment map, made again when the sky changes. Read from the
// page's live parts.
import * as THREE from 'three';
import { Sky } from '../render/sky.ts';
import { secs } from '../sim/journey.ts';
import { WHENS } from '../sim/timeofday.ts';
import { SEASON_CHOICES } from '../sim/season.ts';
import { WEATHER_CHOICES } from '../sim/weather.ts';
import { utcOffset } from '../sim/zones.ts';
import type { LatLon } from '../sim/types.ts';
import type { Page } from './page.ts';

/** What the sky's choices need from the page besides its live parts. */
export interface SkyDeps {
  /** Where the sky is seen from (the start's frame). */
  origin: LatLon;
  /** The country the route's clocks are set by. */
  baseOf(): string;
  /** Whether a time of day's files are in, and loading them. */
  prepared(hours: number): boolean;
  prepare(hours: number): Promise<unknown>;
  /** Another time of day or season: the route at those hours, the day planned again, the sun's date and the start
   *  screen's. */
  redate(hours: number): void;
  /** The start screen's words for the sky, and putting them there. */
  skyWords(): string;
  showSky(words: string): void;
}

const hoursOf = (w: string) => WHENS.find(x => x.id === w)?.hours ?? 0;

/** The sky's reflection (`env`, null where it couldn't be made) and the start screen's choices (`set`). */
export function skyOf(pg: Page, d: SkyDeps): { readonly env: THREE.Texture | null; set(when: string, choice: string, season?: string): void } {
  /** The sky's reflection, for the glass and the paint: the dome drawn once into an environment map. */
  function makeEnv(): THREE.Texture | null {
    try {
      const r = pg.route, envScene = new THREE.Scene(), envSky = new Sky(envScene, r.date, d.origin.lat, d.origin.lon, utcOffset(d.baseOf(), r.date));
      envSky.setClock(secs(r.start) + 600); envSky.setCloud(pg.cloudOf()); envSky.update(new THREE.PerspectiveCamera(), 0);
      const pm = new THREE.PMREMGenerator(pg.renderer), t = pm.fromScene(envScene, 0.02, 0.1, 6000).texture; pm.dispose(); return t;
    } catch { return null; }
  }
  let env = makeEnv();
  /** A new time of day or weather from the start screen: the route's times, the day, the sky and its reflection. */
  function set(when: string, choice: string, season: string = pg.prefs.season): void {
    const p = pg.prefs;
    const w = WHENS.find(x => x.id === when)?.id ?? p.when, c = WEATHER_CHOICES.find(x => x[0] === choice)?.[0] ?? p.weather;
    const sn = SEASON_CHOICES.find(x => x[0] === season)?.[0] ?? p.season;
    const moved = w !== p.when || sn !== p.season;
    // another time of day whose files aren't in yet (they load after the start screen): those first
    if (moved && !d.prepared(hoursOf(w))) { void d.prepare(hoursOf(w)).then(() => set(w, c, sn)); return; }
    p.when = w; p.weather = c; p.season = sn; pg.keepPrefs();
    if (moved) d.redate(hoursOf(w));
    pg.weather = pg.weatherAt(pg.j.start + pg.T); pg.weatherView.setWeather(pg.weather);
    pg.sky.setCloud(pg.cloudOf()); pg.sky.setClock(pg.j.start + pg.T);
    const old = env; env = makeEnv();
    const train = pg.train;
    if (train) { train.glass.envMap = env; train.glass.needsUpdate = true; for (const m of train.paint) { m.envMap = env; m.needsUpdate = true; } }
    pg.traffic.setEnv(env); pg.weatherView.setEnv(env); old?.dispose();
    d.showSky(d.skyWords()); pg.refreshStart();
  }
  return { get env() { return env; }, set };
}
