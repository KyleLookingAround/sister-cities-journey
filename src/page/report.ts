// Report a problem: the moment a report carries (the journey, where on the line, the camera, and the link that reopens
// it, src/app/moment.ts), and the report's sheet opened over the page (src/ui/report.ts, loaded when first opened).
import { hhmm } from '../sim/journey.ts';
import { toLatLon } from '../sim/geo.ts';
import { momentLink, type Moment } from '../app/moment.ts';
import type { Sheet } from '../ui/sheet.ts';
import type { Page } from './page.ts';

const DEG = Math.PI / 180;

/** The moment now, as a report carries it: the journey, where on the line, the camera, and the link that reopens it. */
export function reportMoment(pg: Page): Record<string, unknown> {
  const r1 = (n: number, k = 10) => Math.round(n * k) / k;
  const st = pg.trip.steps[pg.stepI]!, rail = st.kind === 'rail', p = rail ? pg.snap.pax : pg.legs.pax;
  const cam = pg.camera.position, f = pg.rig.forward, at = toLatLon(cam.x, cam.z, pg.route.origin), to = toLatLon(cam.x + f.x * 50, cam.z + f.z * 50, pg.route.origin);
  const heading = (Math.atan2((to.lon - at.lon) * Math.cos(at.lat * DEG), to.lat - at.lat) / DEG + 360) % 360;
  const near = rail ? pg.j.stops.reduce((a, b) => (Math.abs((Number.isFinite(b.arr) ? b.arr : b.dep) - pg.T) < Math.abs((Number.isFinite(a.arr) ? a.arr : a.dep) - pg.T) ? b : a)) : null;
  const m: Moment = { seed: pg.seed, run: pg.plan.state.id, step: pg.stepI, t: pg.T, when: pg.prefs.when, weather: pg.prefs.weather, season: pg.prefs.season, quality: pg.prefs.quality, walk: pg.walkIn,
    yaw: pg.rig.look.yaw / DEG, pitch: pg.rig.look.pitch / DEG, ...(pg.outside.on ? { out: [pg.outside.rel / DEG, pg.outside.pitch / DEG, pg.outside.dist] as [number, number, number] } : {}), hold: true };
  return {
    started: pg.started,
    journey: { from: pg.journey.from, to: pg.journey.to, way: pg.wayId, route: pg.route.id, date: pg.route.date, service: pg.plan.state.id, pattern: pg.j.run.pattern, unit: pg.j.unit.name, seed: pg.seed,
      when: pg.prefs.when, weather: pg.prefs.weather, sky: pg.weather.kind, season: pg.prefs.season, mode: pg.together ? 'shared' : 'solo', walkIn: pg.walkIn, tier: pg.tier0 ? 0 : 1 },
    where: { step: pg.stepI, kind: st.kind, leg: st.leg.id, corridor: rail ? pg.j.leg.corridor ?? pg.j.leg.id : null, s: rail ? r1(pg.snap.s) : null, t: r1(pg.T), clock: hhmm(pg.j.start + pg.T),
      phase: rail ? pg.snap.phase : st.kind, station: near ? { id: near.id, name: near.name, platform: near.platform ?? null } : null, pax: { where: p.where, u: r1(p.u), v: r1(p.v) } },
    camera: { x: r1(cam.x), y: r1(cam.y), z: r1(cam.z), lat: r1(at.lat, 1e5), lon: r1(at.lon, 1e5), heading: r1(heading), yaw: r1(pg.rig.look.yaw / DEG), pitch: r1(pg.rig.look.pitch / DEG), outside: pg.outside.on, ...(m.out ? { out: m.out.map(x => r1(x)) } : {}) },
    quality: pg.prefs.quality,
    link: momentLink(location.href, { from: pg.journey.from, to: pg.journey.to, way: pg.wayId, date: pg.route.date }, m),
  };
}
/** The report's sheet, from the start screen, the settings or a sheet `from`. */
export function openReport(pg: Page, from?: Sheet): void {
  const canHold = pg.started && !(pg.together && !pg.together.canSpeed());
  void import('../ui/report.ts').then(m => m.openReport({ ui: pg.ui, moment: () => reportMoment(pg),
    view: () => { try { pg.renderer.render(pg.scene, pg.camera); return pg.canvas; } catch { return null; } },
    ...(canHold ? { hold: (v: boolean) => { pg.clock.paused = v; } } : {}) }, from)).catch(() => null);
}
