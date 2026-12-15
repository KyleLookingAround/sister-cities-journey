// Screenshots of the built page for a human to look at: node tools/shots.mjs [moment ...] [--size name ...]. Builds
// nothing; run npm run build first. Serves dist/ and writes build/shots/<size>-<moment>.png at phone portrait (390x844),
// phone landscape (844x390), 320 px wide (320x640), tablet (820x1180) and desktop (1440x900), seed 1, at moments of the
// journey (window.__journey jumps there and holds the clock, then the shot waits for the world round the camera):
//   start     the start screen over the platform, with the departures
//   platform  on Stockport's platform as the train runs in
//   alter     a platform alteration announced (forced), on the board and the notice
//   viaduct   seated over the Mersey on Stockport Viaduct, looking out and down into the valley
//   heaton    standing at Heaton Chapel, doors open
//   levenshulme  standing at Levenshulme
//   approach  running in to Manchester Piccadilly
//   arrived   the arrival card
//   pendolino, voyager  the Avanti and CrossCountry trains running in (phone and desktop)
//   inside    seated, looking back down the car (phone and desktop)
//   concourse on to Oxford Road: walking Piccadilly's concourse to platforms 13 and 14 (phone and desktop)
//   connection  the connection gone (forced): the boards and the notice, on the concourse (phone and desktop)
//   oxford    running in to Manchester Oxford Road on the connection (phone and desktop)
//   bus       the 192 (parked, by its id): the top deck front seat on the A6 (phone and desktop)
//   coach     the line blocked (forced): waiting at the rail replacement coach stop as it pulls in (phone and desktop)
//   coach-cut the replacement coach fading back in near Piccadilly after its cut (phone and desktop)
// A moment's `init` sets page flags before it loads (window.__from, __to, __way, __blocked, __miss).
//   passing   another train passing the other way, on the viaduct if one does (else the first that passes), seat on the right
//   rain      rain on the window at speed (weather fixed to Rain)
//   dusk      standing at Levenshulme at dusk;  night  running in to Piccadilly at night;  levenshulme-night  at Levenshulme at night;  outside-night  Outside alongside, running in to Levenshulme at night
//   (QUALITY=low draws on Low; each shot's draw calls and triangles are printed after its name, and with SHOTS_LAND=1
//   the ground's colours there, window.__view.land)
//   camera    the viewfinder over the view from Stockport Viaduct (phone and desktop)
//   guard     the guard at the row asking for tickets (phone and desktop)
//   ticket    the ticket offered to them (phone and desktop)
//   checked   the ticket clipped and stamped (phone and desktop)
//   album     photographs from the viaduct as postcards (phone and desktop)
//   outside-viaduct  the Outside view alongside the train on the viaduct;  outside-high  high over the Mersey
//   picc-high, picc-throat, picc-into, picc-along, picc-shed  Outside over, alongside and behind the train into Piccadilly
//   outside-platform  Outside at Stockport platform, behind the passenger (phone and desktop)
//   crowd-*   the other passengers: arrive (Stockport), board (from the seat), heaton (getting off), full (near Piccadilly)
//   outside-xc-approach, outside-xc-throat, outside-xc-arrived  the CrossCountry at midday running in to Piccadilly from
//             alongside, over the throat from high, and its passengers stepping off;  outside-gaps  close alongside at Stockport
//   stk-high, stk-approach, stk-seat4, stk-canopy, stk-subway, stk-p0, stk-p0-sign  Stockport station from above, the
//             stopper running in from the south, from the seat at platform 4, under the west island's canopy, in the
//             subway, along platform 0 and back at its number (fixed cameras through window.__view.pose)
//   interchange-approach, interchange-high, interchange-east  Stockport Interchange (the new bus station, its roof park and the flats) from the line, from high and from the east (phone and desktop)
//   ui-platform, ui-seated, ui-outside, ui-hidden  the HUD's layout (every size, landscape phones especially): on the platform, seated, on the outside camera, and with Hide buttons pressed
//   ui-online-platform, ui-online-seated, ui-online-open  the same with Ride with others on (a made-up rider shown), the chip closed and then open
//   hazel-seat, hazel-outside, hazel-arrive  Stockport to Hazel Grove (a line the route builder built): from the seat
//             before Woodsmoor, Outside alongside there, running in;  agde-seat, agde-outside, agde-high, agde-arrive  the same
//             on Béziers to Agde (tier 1: Copernicus and OSM only), and high over the line near Béziers
//   tier0-hazel-seat, tier0-hazel-outside, tier0-hazel-arrive, tier0-agde-seat, tier0-agde-high  the same moments with the
//             lines drawn by rule as skeleton lines (tier 0, docs/DESIGN.md), to set beside the built ones
//   fuerth-seat, fuerth-outside, fuerth-high, fuerth-hbf, fuerth-arrive, nuernberg-arrive  Cadolzburg to Nuremberg (the Rangaubahn
//             and on through Fürth, tier 3: Bavaria's DGM1 terrain and LoD2 buildings): from the seat before Zirndorf Kneippallee,
//             Outside alongside there, high over the line, in Fürth Hbf, and running into Nuremberg
//   albula-viaduct-seat, albula-viaduct-outside, albula-spirals-high, albula-tunnel, albula-arrive  Thusis to St. Moritz
//             over the Albula line: the Landwasser Viaduct from the seat and alongside, high over the spirals above Bergün,
//             in the Greifenstein tunnel looking ahead, running in
//   upstairs, downstairs, duplex-outside  a double-deck TGV from Agde to Béziers: seated upstairs and downstairs looking
//             out, and Outside alongside it (phone and desktop)
//   culture-* the culture packs' decals (src/render/art/decals.ts), fixed cameras (phone and desktop): cutting (Heaton Chapel
//             cutting's walls beyond the station), bridge (Heaton Moor Road bridge's fascia), hoardings (Stockport's
//             poster boards along a platform), subway (Stockport's subway), paper (a newspaper on the seat
//             opposite), heilbronn and heilbronn-bridge (Heilbronn Hbf's hoardings, the Karl-Wüst-Straße bridge)
//   climate-<region>-<month>[-seat]  each region high over the line (or from the seat) halfway, at two dates, seeded;
//             climate-albula-snow  the Albula in January in the rain (snow up there);  climate-paris-hud  the clock in France
//   culture-cadolzburg, culture-zirndorf, culture-fuerth, culture-nuernberg  the Franconian packs' decals at the route's stations
//   picker-from, picker-search, picker-to, picker-iconic, picker-filter, picker-saved  the journey picker on the start
//             screen: the From sheet, "man" searched, the To sheet, the iconic journeys, Germany's stations, and Saved
//             (the journey saved, and the recent ones)
//   sign-fuerth  Fürth Hbf's platform looking along it at the "Gleis 8" sign and the name board (German stations' DB blue)
//   walls-edale, walls-marsden  Outside high over the dry-stone walls running in to Edale and to Marsden (phone and desktop)
//   terrace-backs  Outside high over the back gardens of the terraces running in to Levenshulme (phone and desktop)
//   crewe-seat, wcml-speed, euston-arrive, lime-street-leave, hope-valley, leeds-arrive  the backbone from Manchester:
//             from the seat near Goostrey, on the West Coast Main Line at speed south of Rugby, running into Euston,
//             leaving Liverpool Lime Street's cutting, past Edale in the Peak District, running into Leeds
//   journal   the journal's page: the strip map, the photographs, the ticket, a secret found (phone and desktop)
//   review-junction-<place>-seat|along|side|high (and -down at a level crossing)  where roads, rails and water meet
//             (docs/DESIGN.md, Where things meet): overbridges, an underbridge, Stockport Viaduct over the streets and the
//             Mersey, Bramhall Lane, level crossings in Germany, Switzerland and on a skeleton line (phone)
// A moment with steps runs them one after another, the world settling between; window.__shot holds their helpers.
// Every moment starts in first person (an earlier moment's Outside view on the same page doesn't carry over).
// Uses CHROMIUM_PATH when set, and SwiftShader for WebGL. SHOTS_DIST serves another build, SHOTS_OUT writes elsewhere.
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), dist = process.env.SHOTS_DIST ?? join(root, 'dist'), out = process.env.SHOTS_OUT ?? join(root, 'build/shots');
mkdirSync(out, { recursive: true });
const argv = process.argv.slice(2), sizesAsked = [];
for (let k = argv.indexOf('--size'); k >= 0; k = argv.indexOf('--size')) { sizesAsked.push(argv[k + 1]); argv.splice(k, 2); }
const SIZES = [['phone', 390, 844, true], ['phone-landscape', 844, 390, true], ['phone-landscape-long', 932, 430, true], ['phone-320', 320, 640, true], ['tablet', 820, 1180, true], ['desktop', 1440, 900, false]]
  .filter(s => !sizesAsked.length || sizesAsked.includes(s[0]));
// each moment: how to get there (in the page), and whether it needs the platform alteration forced
const SHARED = process.env.SHOTS_SHARED === '1';
const MOMENTS = {
  start: { go: 'start' },
  // the journey picker (src/ui/picker.ts): the From sheet, a search in it, and the To sheet
  'picker-from': { go: 'start', ui: () => document.querySelector('.start [data-pick="from"]').click() },
  'picker-search': { go: 'start', ui: () => { document.querySelector('.start [data-pick="from"]').click(); const i = document.querySelector('[data-picker] input'); i.value = 'man'; i.dispatchEvent(new Event('input')); } },
  'picker-to': { go: 'start', ui: () => document.querySelector('.start [data-pick="to"]').click() },
  'picker-iconic': { go: 'start', ui: () => { document.querySelector('.start [data-pick="from"]').click(); document.querySelector('[data-picker] [data-tab="iconic"]').click(); } },
  'picker-filter': { go: 'start', ui: () => { document.querySelector('.start [data-pick="from"]').click(); document.querySelector('[data-picker] [data-tab="stations"]').click(); document.querySelector('[data-picker] .pk-chip[data-country="DE"]').click(); } },
  // last of the picker's: it saves the journey (the trip panel's Save), which the page keeps
  'picker-saved': { go: 'start', ui: () => { const b = document.querySelector('.start .trip .save'); if (b.getAttribute('aria-pressed') !== 'true') b.click(); document.querySelector('.start [data-pick="from"]').click(); document.querySelector('[data-picker] [data-tab="saved"]').click(); } },
  platform: { go: j => j.jumpToEvent('arrive', -16) },
  alter: { alter: true, go: j => { j.jumpTo((j.alteration?.t ?? 10) + 4); } },
  viaduct: { go: j => {
    // over the Mersey, mid-viaduct: turned to the window and looking down past the parapet into the valley
    const e = j.events().find(e => /mersey/i.test(e.name)) ?? j.events().find(e => /viaduct/i.test(e.id) && e.kind === 'feature');
    j.jumpTo(e ? e.t : 200);
    setTimeout(() => { const p = j.snapshot().pax, left = p.v < 0, fwd = Math.abs(p.yaw) < 1.6; j.look((left === fwd ? 1 : -1) * 78, -22); }, 400);
  } },
  heaton: { go: j => j.jumpToEvent('call:heaton-chapel', 8) },
  levenshulme: { go: j => j.jumpToEvent('call:levenshulme', 8) },
  approach: { go: j => j.jumpToEvent('end', -45) },
  arrived: { go: j => j.jumpTo(j.duration + 3), wait: 2500 },
  inside: { only: ['phone', 'desktop'], go: j => { j.jumpToEvent('call:heaton-chapel', -70); setTimeout(() => { const p = j.snapshot().pax, left = p.v < 0, fwd = Math.abs(p.yaw) < 1.6; j.look((left === fwd ? -1 : 1) * 80, -14); }, 400); } },
  pendolino: { only: ['phone', 'desktop'], go: j => { j.choose('avanti-euston'); j.begin(false); j.pause(true); j.jumpToEvent('arrive', -6); } },
  voyager: { only: ['phone', 'desktop'], go: j => { j.choose('crosscountry-bristol'); j.begin(false); j.pause(true); j.jumpToEvent('arrive', -6); } },
  // the walk in through the station at the start (src/sim/walkin.ts): Stockport's subway, Piccadilly's concourse and its
  // boards, Fürth Hbf's platform end, and Neckarsulm's on the way to Heilbronn Hbf (which has no departures yet)
  'walk-in-stockport': { only: ['phone', 'phone-landscape', 'phone-320', 'desktop'], init: { walkIn: true }, go: j => j.jumpTo(j.walkIn().tPlatform * 0.45) },
  'walk-in-piccadilly': { only: ['phone', 'desktop'], init: { walkIn: true, from: 'piccadilly', to: 'oxford-road' }, go: j => j.jumpTo(j.walkIn().tPlatform * 0.15) },
  'walk-in-furth': { only: ['phone', 'desktop'], init: { walkIn: true, from: 'furth-bayern-hauptbahnhof', to: 'cadolzburg' }, go: j => j.jumpTo(0.5) },
  'walk-in-neckarsulm': { only: ['phone', 'desktop'], init: { walkIn: true, from: 'neckarsulm', to: 'heilbronn-hbf' }, go: j => j.jumpTo(3) },
  concourse: { only: ['phone', 'desktop'], init: { to: 'oxford-road' }, go: j => { const i = j.steps().findIndex(s => s.kind === 'walk'); j.jumpToStep(i, j.steps()[i].end * 0.16); } },
  connection: { only: ['phone', 'desktop'], init: { to: 'oxford-road', miss: true }, go: j => { const i = j.steps().findIndex(s => s.kind === 'walk'); j.jumpToStep(i, j.steps()[i].end * 0.2); setTimeout(() => j.look(-25, 10), 300); } },
  oxford: { only: ['phone', 'desktop'], init: { to: 'oxford-road' }, go: j => { const i = j.steps().length - 1; j.jumpToStep(i, 0); j.jumpToEvent('end', -35); } },
  bus: { only: ['phone', 'desktop'], init: { way: 'bus' }, go: j => { const i = j.steps().findIndex(s => s.kind === 'bus'), e = j.steps()[i].events.find(e => e.kind === 'call' && e.t > 900) ?? j.steps()[i].events[3]; j.jumpToStep(i, e.t - 50); } },
  coach: { only: ['phone', 'desktop'], init: { blocked: true }, go: j => { const i = j.steps().findIndex(s => s.kind === 'bus'), e = j.steps()[i].events[0]; j.jumpToStep(i, e.t - 4); setTimeout(() => j.look(-15, -2), 300); } },
  'coach-cut': { only: ['phone', 'desktop'], init: { blocked: true }, go: j => { const i = j.steps().findIndex(s => s.kind === 'bus'), c = j.steps()[i].cut; j.jumpToStep(i, c ? c.to + 1 : 0); } },
  passing: { only: ['phone', 'desktop'], seat: 'right', go: j => {
    const ms = window.__view.meetings(), m = ms.find(m => m.s > 760 && m.s < 1290) ?? ms[0];
    j.jumpTo(m ? m.t - 0.6 : 200);
    setTimeout(() => { const p = j.snapshot().pax, fwd = Math.abs(p.yaw) < 1.6; j.look((fwd ? -1 : 1) * 62, -6); }, 400);
  } },
  rain: { only: ['phone', 'desktop'], weather: 'rain', go: j => { j.jumpToEvent('call:heaton-chapel', -75); setTimeout(() => { const p = j.snapshot().pax, left = p.v < 0, fwd = Math.abs(p.yaw) < 1.6; j.look((left === fwd ? 1 : -1) * 60, -4); }, 400); } },
  dusk: { only: ['phone', 'desktop'], when: 'dusk', go: j => j.jumpToEvent('call:levenshulme', 8) },
  night: { only: ['phone', 'desktop'], when: 'night', go: j => j.jumpToEvent('end', -25) },
  'levenshulme-night': { only: ['phone', 'desktop'], when: 'night', go: j => j.jumpToEvent('call:levenshulme', 8) },
  'outside-night': { only: ['phone', 'desktop'], when: 'night', wait: 3000, go: j => { j.jumpToEvent('call:levenshulme', -30); j.outside(true, 'alongside', 60); } },
};
// things to do from the seat, as steps (each runs in the page; window.__shot's helpers are added at start-up)
const SHOT_HELPERS = () => {
  window.__shot = {
    /** Seated before Heaton Chapel, first person. */
    seated(j) { j.outside(false); j.jumpToEvent('call:heaton-chapel', -70); },
    /** Ride with others on, a made-up rider in the chip. */
    online() { const f = () => { const p = document.querySelector('.others-pill'); if (!p) return; p.classList.remove('solo'); p.querySelector('.pill-words span').textContent = 'No one else yet'; p.querySelector('.pill-toggle span:last-child').textContent = '0'; const w = p.querySelector('.pill-words .muted'); w.hidden = false; w.textContent = 'Travelling with denise'; }; f(); setInterval(f, 100); },
    /** Over the Mersey on the viaduct, turned to the window, looking out a little down. */
    viaduct() {
      window.__journey.aboard.camera(false);
      const j = window.__journey, e = j.events().find(e => /mersey/i.test(e.name)) ?? j.events().find(e => /viaduct/i.test(e.id) && e.kind === 'feature');
      j.jumpTo(e ? e.t : 200);
      setTimeout(() => { const p = j.snapshot().pax, left = p.v < 0, fwd = Math.abs(p.yaw) < 1.6; j.look((left === fwd ? 1 : -1) * 72, -9); }, 400);
    },
    /** On a train the guard comes on (seed 1's first if they do), at their row, looking across the aisle at them. */
    guard(offset) {
      const j = window.__journey;
      j.aboard.camera(false);
      if (!j.aboard.plan) for (const r of j.runs()) { if (r.cancelled) continue; j.choose(r.id); j.begin(false); j.pause(true); if (j.aboard.plan) break; }
      const p = j.aboard.plan; if (!p) return;
      j.jumpTo(p.tReach + offset);
      setTimeout(() => { const s = j.snapshot().pax, back = Math.abs(s.yaw) > 1.6; j.look((s.v < 0 ? -1 : 1) * (back ? -1 : 1) * 40, 9); }, 400);
    },
  };
};
Object.assign(MOMENTS, {
  camera: { only: ['phone', 'desktop'], steps: [() => window.__shot.viaduct(), () => window.__journey.aboard.camera(true)] },
  guard: { only: ['phone', 'desktop'], steps: [() => window.__shot.guard(1.5)] },
  ticket: { only: ['phone', 'desktop'], steps: [() => window.__shot.guard(1.5), () => window.__journey.aboard.ticket()] },
  checked: { only: ['phone', 'desktop'], steps: [() => window.__shot.guard(1.5), () => { window.__journey.aboard.ticket(); window.__journey.aboard.show(); }, () => window.__journey.aboard.ticket()], wait: 300 },
  album: { only: ['phone', 'desktop'], steps: [() => window.__shot.viaduct(), () => window.__journey.aboard.shoot(), () => { const j = window.__journey; j.jumpTo(j.t + 5); j.aboard.shoot(); }, () => window.__journey.aboard.album()] },
  // the other passengers: Stockport's platform as the train comes in, boarding seen from the seat, getting off at
  // Heaton Chapel (looking out at the platform side), and the fuller carriage near Piccadilly (along the aisle)
  'crowd-arrive': { only: ['phone', 'desktop'], go: j => j.jumpToEvent('arrive', 7) },
  'crowd-board': { only: ['phone', 'desktop'], go: j => { j.jumpToEvent('board', 4); setTimeout(() => { const p = j.snapshot().pax, left = p.v < 0, fwd = Math.abs(p.yaw) < 1.6; j.look((left === fwd ? -1 : 1) * 38, -10); }, 400); } },
  'crowd-heaton': { only: ['phone', 'desktop'], go: j => { j.jumpToEvent('call:heaton-chapel', 5.5); setTimeout(() => { const s = j.snapshot(), p = s.pax, fwd = Math.abs(p.yaw) < 1.6, want = (s.doorSide ?? 'left') === 'left'; j.look((want === fwd ? 1 : -1) * 48, -8); }, 400); } },
  'crowd-full': { only: ['phone', 'desktop'], go: j => { j.jumpToEvent('end', -60); setTimeout(() => { const p = j.snapshot().pax, left = p.v < 0, fwd = Math.abs(p.yaw) < 1.6; j.look((left === fwd ? -1 : 1) * 22, -9); }, 400); } },
  journal: { only: ['phone', 'desktop'], steps: [() => window.__shot.viaduct(), () => window.__journey.aboard.shoot(), () => { const j = window.__journey; j.jumpTo(j.t + 20); j.aboard.shoot(); },
    () => window.__shot.guard(1.5), () => window.__journey.aboard.show(), () => window.__journey.jumpToEvent('call:levenshulme', 8), () => window.__journey.aboard.shoot(), () => window.__journey.aboard.journal()] },
});
Object.assign(MOMENTS, {
  'look-window': { only: ['phone', 'phone-320', 'desktop'], wait: 2500, go: j => { j.jumpToEvent('call:heaton-chapel', -70); setTimeout(() => j.eyes.preset('window'), 400); } },
  'look-forward': { only: ['phone', 'phone-320', 'desktop'], wait: 2500, go: j => { j.jumpToEvent('call:heaton-chapel', -70); setTimeout(() => j.eyes.preset('forward'), 400); } },
  'look-free': { only: ['phone', 'phone-320', 'desktop'], wait: 3000, go: j => { j.jumpToEvent('call:heaton-chapel', -70); j.outside(true, 'alongside', 55); } },
});
// lines the route builder built (tools/build-line.mjs): Stockport to Hazel Grove (tier 2: the EA LIDAR) and Béziers
// to Agde (tier 1: Copernicus and OSM only), from the seat and from Outside
Object.assign(MOMENTS, {
  'hazel-seat': { only: ['phone', 'desktop'], init: { from: 'stockport', to: 'hazel-grove' }, go: j => { j.jumpToEvent('call:woodsmoor', -45); setTimeout(() => { const p = j.snapshot().pax, left = p.v < 0, fwd = Math.abs(p.yaw) < 1.6; j.look((left === fwd ? 1 : -1) * 62, -6); }, 400); } },
  'hazel-outside': { only: ['phone', 'desktop'], wait: 3000, init: { from: 'stockport', to: 'hazel-grove' }, go: j => { j.jumpToEvent('call:woodsmoor', -45); j.outside(true, 'alongside', 55); } },
  'hazel-arrive': { only: ['phone', 'desktop'], init: { from: 'stockport', to: 'hazel-grove' }, go: j => j.jumpToEvent('end', -30) },
  // the same lines drawn by rule as skeleton lines (tier 0, with the heights fetched where the network allows), to set beside the built look
  'tier0-hazel-seat': { only: ['phone', 'desktop'], init: { from: 'stockport', to: 'hazel-grove', tier: 0 }, go: j => { j.jumpToEvent('call:woodsmoor', -45); setTimeout(() => { const p = j.snapshot().pax, left = p.v < 0, fwd = Math.abs(p.yaw) < 1.6; j.look((left === fwd ? 1 : -1) * 62, -6); }, 400); } },
  'tier0-hazel-outside': { only: ['phone', 'desktop'], wait: 3000, init: { from: 'stockport', to: 'hazel-grove', tier: 0 }, go: j => { j.jumpToEvent('call:woodsmoor', -45); j.outside(true, 'alongside', 55); } },
  'tier0-hazel-arrive': { only: ['phone', 'desktop'], init: { from: 'stockport', to: 'hazel-grove', tier: 0 }, go: j => j.jumpToEvent('end', -30) },
  'tier0-agde-seat': { only: ['phone', 'desktop'], init: { from: 'beziers', to: 'agde', tier: 0 }, go: j => { j.jumpToEvent('end', -240); setTimeout(() => { const p = j.snapshot().pax, left = p.v < 0, fwd = Math.abs(p.yaw) < 1.6; j.look((left === fwd ? 1 : -1) * 62, -6); }, 400); } },
  'tier0-agde-high': { only: ['phone', 'desktop'], wait: 3000, init: { from: 'beziers', to: 'agde', tier: 0 }, go: j => { j.jumpTo(j.duration * 0.1); j.outside(true, 'high', 170); } },
  'agde-seat': { only: ['phone', 'desktop'], init: { from: 'beziers', to: 'agde' }, go: j => { j.jumpToEvent('end', -240); setTimeout(() => { const p = j.snapshot().pax, left = p.v < 0, fwd = Math.abs(p.yaw) < 1.6; j.look((left === fwd ? 1 : -1) * 62, -6); }, 400); } },
  'agde-outside': { only: ['phone', 'desktop'], wait: 3000, init: { from: 'beziers', to: 'agde' }, go: j => { j.jumpToEvent('end', -240); j.outside(true, 'alongside', 55); } },
  'agde-high': { only: ['phone', 'desktop'], wait: 3000, init: { from: 'beziers', to: 'agde' }, go: j => { j.jumpTo(j.duration * 0.1); j.outside(true, 'high', 170); } },
  'agde-arrive': { only: ['phone', 'desktop'], init: { from: 'beziers', to: 'agde' }, go: j => j.jumpToEvent('end', -30) },
  // the backbone from Manchester (tools/build-lines.mjs, data/batches/backbone.json): from the seat looking out
  'crewe-seat': { only: ['phone', 'desktop'], init: { from: 'stockport', to: 'crewe' }, go: j => { const r = j.steps().findIndex(s => s.kind === 'rail'); j.jumpToStep(r, j.steps()[r].end * 0.6); setTimeout(() => { const p = j.snapshot().pax, left = p.v < 0, fwd = Math.abs(p.yaw) < 1.6; j.look((left === fwd ? 1 : -1) * 62, -6); }, 400); } },
  'wcml-speed': { only: ['phone', 'desktop'], init: { from: 'rugby', to: 'london-euston', way: 'direct' }, go: j => { const r = j.steps().findIndex(s => s.kind === 'rail'); j.jumpToStep(r, j.steps()[r].end * 0.35); setTimeout(() => { const p = j.snapshot().pax, left = p.v < 0, fwd = Math.abs(p.yaw) < 1.6; j.look((left === fwd ? 1 : -1) * 55, -5); }, 400); } },
  'euston-arrive': { only: ['phone', 'desktop'], init: { from: 'watford-junction', to: 'london-euston' }, go: j => j.jumpToEvent('end', -40) },
  'lime-street-leave': { only: ['phone', 'desktop'], init: { from: 'liverpool-lime-street', to: 'oxford-road' }, go: j => { const r = j.steps().findIndex(s => s.kind === 'rail'); j.jumpToStep(r, j.steps()[r].end * 0.12); setTimeout(() => { const p = j.snapshot().pax, left = p.v < 0, fwd = Math.abs(p.yaw) < 1.6; j.look((left === fwd ? 1 : -1) * 40, 4); }, 400); } },
  // the gardens of a terrace backing onto the line: Outside high, running in to Levenshulme
  // the uplands' dry-stone walls from Outside high: running in to Edale (the Peak) and to Marsden (the Pennines)
  'walls-edale': { only: ['phone', 'desktop'], wait: 4000, init: { from: 'hazel-grove', to: 'sheffield' }, go: j => { const e = j.steps().flatMap(s => s.events ?? []).find(e => /edale/i.test(`${e.id} ${e.name ?? ''}`)) ?? j.events().find(e => /edale/i.test(`${e.id} ${e.name ?? ''}`)); j.jumpTo(e ? e.t - 30 : j.duration * 0.55); j.outside(true, 'high', 90); } },
  'walls-marsden': { only: ['phone', 'desktop'], wait: 4000, init: { from: 'piccadilly', to: 'leeds' }, go: j => { const e = j.events().find(e => /marsden/i.test(`${e.id} ${e.name ?? ''}`)); j.jumpTo(e ? e.t - 30 : j.duration * 0.45); j.outside(true, 'high', 90); } },
  'terrace-backs': { only: ['phone', 'desktop'], wait: 3500, go: j => { j.jumpToEvent('call:levenshulme', -35); j.outside(true, 'high', 110); } },
  'hope-valley': { only: ['phone', 'desktop'], init: { from: 'hazel-grove', to: 'sheffield' }, go: j => { const r = j.steps().findIndex(s => s.kind === 'rail'); j.jumpToStep(r, j.steps()[r].end * 0.42); setTimeout(() => { const p = j.snapshot().pax, left = p.v < 0, fwd = Math.abs(p.yaw) < 1.6; j.look((left === fwd ? 1 : -1) * 62, 2); }, 400); } },
  'leeds-arrive': { only: ['phone', 'desktop'], init: { from: 'huddersfield', to: 'leeds' }, go: j => j.jumpToEvent('end', -40) },
  'fuerth-seat': { only: ['phone', 'desktop'], init: { from: 'cadolzburg', to: 'nurnberg-hauptbahnhof' }, go: j => { j.jumpToEvent('call:zirndorf-kneippallee', -45); setTimeout(() => { const p = j.snapshot().pax, left = p.v < 0, fwd = Math.abs(p.yaw) < 1.6; j.look((left === fwd ? 1 : -1) * 62, -6); }, 400); } },
  'fuerth-outside': { only: ['phone', 'desktop'], wait: 3000, init: { from: 'cadolzburg', to: 'nurnberg-hauptbahnhof' }, go: j => { j.jumpToEvent('call:zirndorf-kneippallee', -45); j.outside(true, 'alongside', 55); } },
  'fuerth-high': { only: ['phone', 'desktop'], wait: 3000, init: { from: 'cadolzburg', to: 'nurnberg-hauptbahnhof' }, go: j => { j.jumpToEvent('call:zirndorf', -20); j.outside(true, 'high', 170); } },
  'fuerth-hbf': { only: ['phone', 'desktop'], init: { from: 'cadolzburg', to: 'nurnberg-hauptbahnhof' }, wait: 3000, go: j => j.jumpToEvent('call:furth-bayern-hauptbahnhof', 10) },
  'fuerth-arrive': { only: ['phone', 'desktop'], init: { from: 'nurnberg-hauptbahnhof', to: 'cadolzburg' }, go: j => j.jumpToEvent('end', -30) },
  'nuernberg-arrive': { only: ['phone', 'desktop'], init: { from: 'cadolzburg', to: 'nurnberg-hauptbahnhof' }, wait: 3000, go: j => j.jumpToEvent('end', -30) },
  upstairs: { only: ['phone', 'desktop'], init: { from: 'agde', to: 'beziers' }, go: j => { const r = j.runs().find(x => /sncf|tgv/i.test(x.id)); if (r) j.choose(r.id); j.begin(false); j.pause(true); j.jumpToEvent('end', -240); setTimeout(() => { const p = j.snapshot().pax, left = p.v < 0, fwd = Math.abs(p.yaw) < 1.6; j.look((left === fwd ? 1 : -1) * 62, -10); }, 400); } },
  downstairs: { only: ['phone', 'desktop'], deck: 'lower', init: { from: 'agde', to: 'beziers' }, go: j => { const r = j.runs().find(x => /sncf|tgv/i.test(x.id)); if (r) j.choose(r.id); j.begin(false); j.pause(true); j.jumpToEvent('end', -240); setTimeout(() => { const p = j.snapshot().pax, left = p.v < 0, fwd = Math.abs(p.yaw) < 1.6; j.look((left === fwd ? 1 : -1) * 62, -4); }, 400); } },
  'duplex-outside': { only: ['phone', 'desktop'], wait: 3000, init: { from: 'agde', to: 'beziers' }, go: j => { const r = j.runs().find(x => /sncf|tgv/i.test(x.id)); if (r) j.choose(r.id); j.begin(false); j.pause(true); j.jumpToEvent('end', -240); j.outside(true, 'alongside', 45); } },
});
// the Albula line (tools/build-line.mjs, tier 1 in the Alps): the Landwasser Viaduct from the seat and from Outside,
// the spirals above Bergün from high, and the arrival at St. Moritz
Object.assign(MOMENTS, {
  'albula-viaduct-seat': { only: ['phone', 'desktop'], wait: 3500, init: { from: 'thusis', to: 'st-moritz' }, go: j => { const e = j.events().find(e => e.kind === 'feature' && /landwasserviadukt/i.test(e.name ?? e.id)); j.jumpTo(e ? e.t + 2 : j.duration * 0.35); setTimeout(() => { const p = j.snapshot().pax, left = p.v < 0, fwd = Math.abs(p.yaw) < 1.6; j.look((left === fwd ? 1 : -1) * 70, -14); }, 400); } },
  'albula-viaduct-outside': { only: ['phone', 'desktop'], wait: 4000, init: { from: 'thusis', to: 'st-moritz' }, go: j => { const e = j.events().find(e => e.kind === 'feature' && /landwasserviadukt/i.test(e.name ?? e.id)); j.jumpTo(e ? e.t + 5 : j.duration * 0.35); j.outside(true, 'alongside', 55); } },
  'albula-spirals-high': { only: ['phone', 'desktop'], wait: 4000, init: { from: 'thusis', to: 'st-moritz' }, go: j => { const e = j.events().find(e => e.kind === 'feature' && /rugnux-viadukt/i.test(e.name ?? e.id)); j.jumpTo(e ? e.t : j.duration * 0.6); j.outside(true, 'high', 170); } },
  'albula-tunnel': { only: ['phone', 'desktop'], wait: 3500, init: { from: 'thusis', to: 'st-moritz' }, go: j => { const e = j.events().find(e => e.kind === 'feature' && /greifenstein-tunnel/i.test(e.name ?? e.id)); j.jumpTo(e ? e.t + 4 : j.duration * 0.4); setTimeout(() => j.eyes.preset('forward'), 400); } },
  'albula-arrive': { only: ['phone', 'desktop'], wait: 3000, init: { from: 'thusis', to: 'st-moritz' }, go: j => j.jumpToEvent('end', -30) },
});
// the area review (docs/reviews/areas.md): the same six moments in every region, from its first station to its last:
// review-<region>-platform (on the first platform as the train runs in), -seat (from the seat halfway, looking out),
// -outside (alongside at two thirds), -high (Outside high at a third), -town (running in to the last station), -board (the
// departure board and clock on the first platform), -dusk (the seat halfway at dusk). The bodies are strings because a moment's go is sent to the page as its source.
const REVIEW = { manchester: ['stockport', 'piccadilly'], heilbronn: ['neckarsulm', 'heilbronn-hbf'], beziers: ['beziers', 'agde'],
  channel: ['london-st-pancras-international', 'paris-gare-du-nord'], fuerth: ['cadolzburg', 'nurnberg-hauptbahnhof'], albula: ['thusis', 'st-moritz'],
  // skeleton lines (tier 0, the whole of Great Britain by rule): the West Highland, the Conwy Valley, London's suburbs, the St Ives branch
  'gb-highland': ['fort-william', 'mallaig'], 'gb-wales': ['llandudno', 'blaenau-ffestiniog'], 'gb-london': ['london-waterloo', 'clapham-junction'], 'gb-cornwall': ['st-erth', 'st-ives'],
  // the backbone from Manchester, built in detail: the Hope Valley, the Pennines to Leeds, the West Coast into Euston, Liverpool
  'hope-valley': ['hazel-grove', 'sheffield'], pennines: ['piccadilly', 'leeds'], euston: ['rugby', 'london-euston'], liverpool: ['oxford-road', 'liverpool-lime-street'],
  // trams, metros and the bus: the Blackpool tram, the Paris Métro, the 11 from Waterloo, Sheffield's Supertram
  'blackpool-tram': ['blackpool-north', 'pleasure-beach'], 'paris-metro': ['paris-gare-du-nord', 'chatelet'], 'london-bus': ['london-waterloo', 'westminster-abbey'], 'sheffield-tram': ['sheffield', 'university-of-sheffield'],
  // the newer built lines: Dawlish's sea wall, Settle to Carlisle over Ribblehead
  dawlish: ['exeter-st-davids', 'plymouth'], settle: ['settle', 'carlisle'] };
const lookOut = "setTimeout(() => { const p = j.snapshot().pax, left = p.v < 0, fwd = Math.abs(p.yaw) < 1.6; j.look((left === fwd ? 1 : -1) * 62, -6); }, 400);";
for (const [r, [from, to]] of Object.entries(REVIEW)) {
  const init = { from, to }, only = ['phone'];
  Object.assign(MOMENTS, {
    [`review-${r}-platform`]: { only, init, wait: 3000, go: new Function('j', "j.jumpToEvent('arrive', -16);") },
    [`review-${r}-seat`]: { only, init, wait: 3000, go: new Function('j', `j.jumpTo(j.duration * 0.5); ${lookOut}`) },
    [`review-${r}-outside`]: { only, init, wait: 3500, go: new Function('j', "j.jumpTo(j.duration * 0.66); j.outside(true, 'alongside', 55);") },
    [`review-${r}-high`]: { only, init, wait: 3500, go: new Function('j', "j.jumpTo(j.duration * 0.33); j.outside(true, 'high', 170);") },
    [`review-${r}-town`]: { only, init, wait: 3000, go: new Function('j', "j.jumpToEvent('end', -30);") },
    // the departure board and clock on the first platform (src/render/line/boards.ts), the camera stood in front of the nearest
    [`review-${r}-board`]: { only, init, wait: 4000, go: new Function('j', "j.jumpToEvent('arrive', -40); setTimeout(() => window.__view.boardPose(5.5), 1500);") },
    [`review-${r}-dusk`]: { only, init, when: 'dusk', wait: 3000, go: new Function('j', `j.jumpTo(j.duration * 0.5); ${lookOut}`) },
  });
}
// the Outside views with the train in a tunnel (the Albula line's Runplanas-Tunnel): Alongside and Behind should rise
// clear of the hillside, not sit in its trees
Object.assign(MOMENTS, {
  'review-tunnel-alongside': { only: ['phone'], wait: 4000, init: { from: 'thusis', to: 'st-moritz' }, go: j => { const e = j.events().find(e => e.kind === 'feature' && /runplanas/i.test(e.name ?? e.id)); j.jumpTo(e ? e.t + 8 : j.duration * 0.2); j.outside(true, 'alongside', 55); } },
  // the Outside cameras over steep ground (the coordinator's: 25 s after Rugnux alongside, Behind at 80 per cent)
  'review-albula-rugnux-alongside': { only: ['phone'], wait: 4000, init: { from: 'thusis', to: 'st-moritz' }, go: j => { const e = j.events().find(e => e.kind === 'feature' && /rugnux/i.test(e.name ?? e.id)); j.jumpTo(e ? e.t + 25 : j.duration * 0.6); j.outside(true, 'alongside', 55); } },
  'review-albula-chase-80': { only: ['phone'], wait: 4000, init: { from: 'thusis', to: 'st-moritz' }, go: j => { j.jumpTo(j.duration * 0.8); j.outside(true, 'chase', 45); } },
  // the Dawlish sea wall, a little before Dawlish Water: from the seat looking each way, and from alongside
  'review-dawlish-wall-left': { only: ['phone'], wait: 3500, init: { from: 'exeter-st-davids', to: 'plymouth' }, go: j => { const e = j.events().find(e => e.kind === 'feature' && /dawlish water/i.test(e.name ?? '')); j.jumpTo(e ? e.t - 25 : j.duration * 0.3); setTimeout(() => j.look(-70, -6), 400); } },
  'review-dawlish-wall-right': { only: ['phone'], wait: 3500, init: { from: 'exeter-st-davids', to: 'plymouth' }, go: j => { const e = j.events().find(e => e.kind === 'feature' && /dawlish water/i.test(e.name ?? '')); j.jumpTo(e ? e.t - 25 : j.duration * 0.3); setTimeout(() => j.look(70, -6), 400); } },
  'review-dawlish-wall-outside': { only: ['phone'], wait: 4000, init: { from: 'exeter-st-davids', to: 'plymouth' }, go: j => { const e = j.events().find(e => e.kind === 'feature' && /dawlish water/i.test(e.name ?? '')); j.jumpTo(e ? e.t - 25 : j.duration * 0.3); j.outside(true, 'high', 120); } },
  // Loch Eil on the West Highland (tier 0): the shore from the seat and from high, 12.5 km out of Fort William
  'review-loch-eil-seat': { only: ['phone'], wait: 4000, init: { from: 'fort-william', to: 'mallaig' }, go: j => { j.jumpTo(window.__view.strip.timeAt(window.__view.strip.range()[0] + 12500)); setTimeout(() => j.look(-70, -6), 400); } },
  'review-loch-eil-high': { only: ['phone'], wait: 4000, init: { from: 'fort-william', to: 'mallaig' }, go: j => { j.jumpTo(window.__view.strip.timeAt(window.__view.strip.range()[0] + 12500)); j.outside(true, 'high', 170); } },
  // the sea at Dawlish, where the junctions check finds it (50.5807, -3.4643): from the seat each way, and from high
  'review-dawlish-sea-left': { only: ['phone'], wait: 4000, init: { from: 'exeter-st-davids', to: 'plymouth' }, go: j => { j.jumpTo(j.timeNear(50.580696, -3.464305, -2)); setTimeout(() => j.look(-70, -8), 400); } },
  'review-dawlish-sea-right': { only: ['phone'], wait: 4000, init: { from: 'exeter-st-davids', to: 'plymouth' }, go: j => { j.jumpTo(j.timeNear(50.580696, -3.464305, -2)); setTimeout(() => j.look(70, -8), 400); } },
  'review-dawlish-sea-high': { only: ['phone'], wait: 4500, init: { from: 'exeter-st-davids', to: 'plymouth' }, go: j => { j.jumpTo(j.timeNear(50.580696, -3.464305, -2)); j.outside(true, 'high', 170); } },
  'review-blackpool-seat-high': { only: ['phone'], wait: 4000, init: { from: 'blackpool-north', to: 'pleasure-beach' }, go: j => { j.jumpTo(j.duration * 0.5); j.outside(true, 'high', 90); } },
  'review-blackpool-seat-ahead': { only: ['phone'], wait: 4000, init: { from: 'blackpool-north', to: 'pleasure-beach' }, go: j => { j.jumpTo(j.duration * 0.5); setTimeout(() => j.eyes.preset('forward'), 400); } },
  // the piers by rule from where a passenger sees them: Central Pier from the tram's seat, Brighton Palace Pier from the
  // beach to its west and along the promenade (the squares stream round the camera), and North Pier, where the junctions
  // session saw a slab in the sky
  'review-pier-blackpool-seat': { only: ['phone'], wait: 4000, init: { from: 'north-pier', to: 'pleasure-beach' }, go: j => { j.jumpToEvent('call:central-pier', -8); setTimeout(() => j.look(-80, -4), 400); } },
  'review-pier-north': { only: ['phone'], wait: 4500, init: { from: 'blackpool-north', to: 'pleasure-beach' }, go: j => { j.jumpToEvent('call:north-pier', -20); setTimeout(() => window.__view.pose([53.8180, -3.0567, 10], [53.8190, -3.0577, 8]), 300); } },
  'review-pier-brighton-high': { only: ['phone'], wait: 6000, init: { from: 'brighton', to: 'london-victoria' }, go: j => { j.jumpTo(5); setTimeout(() => window.__view.pose([50.8172, -0.1425, 40], [50.8152, -0.1366, 2]), 300); } },
  'review-pier-brighton-prom': { only: ['phone'], wait: 6000, init: { from: 'brighton', to: 'london-victoria' }, go: j => { j.jumpTo(5); setTimeout(() => window.__view.pose([50.8192, -0.1330, 6], [50.8160, -0.1366, 4]), 300); } },
  // round 12's floaters in Blackpool, near and far (roofs on posts lost their posts at the far detail level): the two
  // Talbot Road canopies (53.8178, -3.0519 and 53.8181, -3.0539), the raised part on North Pier (53.8190, -3.0576) and
  // the house by Bloomfield Road (53.8016, -3.0507)
  ...Object.fromEntries([
    ['talbot-near', [53.8166, -3.0548, 18], [53.8180, -3.0530, 10]], ['talbot-far', [53.8135, -3.0585, 35], [53.8180, -3.0530, 10]],
    ['north-pier-near', [53.8178, -3.0583, 10], [53.8190, -3.0576, 12]], ['north-pier-far', [53.8145, -3.0590, 20], [53.8190, -3.0576, 12]],
    ['bloomfield', [53.8000, -3.0530, 25], [53.8016, -3.0507, 8]],
  ].map(([n, eye, at]) => [`review-float-${n}`, { only: ['phone'], wait: 5000, init: { from: 'north-pier', to: 'pleasure-beach' }, go: new Function('j', `j.jumpToEvent('call:central-pier', -20); setTimeout(() => window.__view.pose(${JSON.stringify(eye)}, ${JSON.stringify(at)}), 300);`) }])),
  // the walk in at the small stations by their mapped ways: from the street, halfway, and onto the platform
  ...Object.fromEntries(['heaton-chapel', 'levenshulme'].flatMap(st => [['street', 0.05], ['half', 0.5], ['platform', 0.95]].map(([n, f]) =>
    [`review-walkin-${st}-${n}`, { only: ['phone'], wait: 3000, init: { from: st, to: 'piccadilly', walkIn: true }, go: new Function('j', `j.jumpTo(Math.max(0.05, j.walkIn().tPlatform * ${f}));`) }]))),
  'review-tunnel-behind': { only: ['phone'], wait: 4000, init: { from: 'thusis', to: 'st-moritz' }, go: j => { const e = j.events().find(e => e.kind === 'feature' && /runplanas/i.test(e.name ?? e.id)); j.jumpTo(e ? e.t + 8 : j.duration * 0.2); j.outside(true, 'chase', 45); } },
});
// the meeting places (docs/DESIGN.md, Where things meet): roads over and under the line, level crossings, rivers and
// roads crossing, roads on the terrain beside the formation, on built lines and skeleton ones, each from the seat
// (looking out a little ahead) and from Outside. review-junction-<place>-<view>: a place is a feature event (by id or a
// name pattern) or a point by the line (lat, lon), dt seconds from the train passing it.
const JUNCTIONS = {
  overbridge: { feat: ['stockport-piccadilly', 'over-2127'] },        // Heaton Road bridge, a beam deck over the cutting
  arch: { feat: ['stockport-piccadilly', 'over-2999'] },              // Heaton Moor Road bridge, brick arches
  underbridge: { feat: ['stockport-piccadilly', 'under-6430'] },      // the A6 under the line at Longsight
  viaduct: { feat: ['stockport-piccadilly', 'm60'], dt: 0 },          // Stockport Viaduct over the M60 and Heaton Lane
  mersey: { feat: ['stockport-piccadilly', 'river-mersey'], dt: 0 },  // and over the Mersey
  bramhall: { init: { from: 'stockport', to: 'hazel-grove' }, feat: ['stockport-hazel-grove', 'over-2617'] },   // Bramhall Lane, a wide skewed deck
  // level crossings: the Rangaubahn's (half barriers, the Andreaskreuz), the Albula's, and on the West Highland, a
  // skeleton line, Banavie's on the map's road (Britain's full barriers)
  'crossing-de': { init: { from: 'cadolzburg', to: 'nurnberg-hauptbahnhof' }, feat: ['cadolzburg-nurnberg-hauptbahnhof', 'crossing-6585'] },
  'crossing-ch': { init: { from: 'thusis', to: 'st-moritz' }, feat: ['thusis-st-moritz', 'crossing-20052'] },   // Badnerstrasse, on the Albula
  // high viaducts: the Landwasser (its gorge carved to its 65 m) and the Rugnux on the Albula
  landwasser: { init: { from: 'thusis', to: 'st-moritz' }, feat: ['thusis-st-moritz', 'landwasserviadukt'] },
  rugnux: { init: { from: 'thusis', to: 'st-moritz' }, feat: ['thusis-st-moritz', 'rugnux-viadukt'] },
  'crossing-tier0': { init: { from: 'fort-william', to: 'mallaig' }, near: 0.06 },
  // the sea closed from the coastline (tools/line/coast.mjs): Dawlish's sea wall, and Blackpool's promenade by tram
  'sea-dawlish': { init: { from: 'exeter-st-davids', to: 'plymouth' }, at: [50.580696, -3.464305], dt: 0 },
  'sea-blackpool': { init: { from: 'north-pier', to: 'pleasure-beach' }, at: [53.814513, -3.055882], dt: 0 },
};
// piers by rule (src/render/world/piers.ts): Blackpool's Central Pier from over the beach to its south-west, and from
// the promenade by the tram
Object.assign(MOMENTS, {
  'review-pier-blackpool-high': { only: ['phone', 'desktop'], wait: 4000, init: { from: 'north-pier', to: 'pleasure-beach' }, go: j => { j.jumpToEvent('call:central-pier', -20); setTimeout(() => window.__view.pose([53.8085, -3.0625, 45], [53.81093, -3.05849, 2]), 300); } },
  'review-pier-blackpool-prom': { only: ['phone', 'desktop'], wait: 4000, init: { from: 'north-pier', to: 'pleasure-beach' }, go: j => { j.jumpToEvent('call:central-pier', -20); setTimeout(() => window.__view.pose([53.8104, -3.0563, 6], [53.81093, -3.05849, 4]), 300); } },
});
// a feature's place: its point, else the middle of its line or outline (the corridor's file, read here)
for (const sp of Object.values(JUNCTIONS)) if (sp.feat) {
  const c = JSON.parse(readFileSync(join(root, 'src/data/network/corridors', sp.feat[0] + '.json'), 'utf8')), f = c.features.find(x => x.id === sp.feat[1]);
  const pts = f?.at ? [[f.at.lat, f.at.lon]] : f?.path ?? f?.outline ?? null;
  if (pts?.length) sp.at = [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length];
  else if (f) {
    // no point or outline: the track at the middle of its stretch
    const tr = c.paths.main.track, mid = (f.from + f.to) / 2, kLat = 111320, kLon = kLat * Math.cos(tr[0][0] * Math.PI / 180); let s = 0;
    for (let i = 1; i < tr.length; i++) { const d = Math.hypot((tr[i][0] - tr[i - 1][0]) * kLat, (tr[i][1] - tr[i - 1][1]) * kLon); if (s + d >= mid) { const t = (mid - s) / d; sp.at = [tr[i - 1][0] + (tr[i][0] - tr[i - 1][0]) * t, tr[i - 1][1] + (tr[i][1] - tr[i - 1][1]) * t]; break; } s += d; }
  }
}
const jxFind = (sp) => sp.near ? `j.jumpTo(j.duration * ${sp.near}); await new Promise(r => setTimeout(r, 6000)); const cx = window.__view.crossings()[0]; const t = j.duration * ${sp.near} + 25; const at = cx ? [cx.lat, cx.lon] : null;`
  : sp.at ? `const t = j.timeNear(${sp.at[0]}, ${sp.at[1]}, ${sp.dt ?? -3});`
  : sp.ev.startsWith('/') ? `const fs = j.events().filter(e => e.kind === 'feature' && ${sp.ev}i.test(e.id + ' ' + (e.name ?? ''))), e = fs[Math.min(fs.length - 1, ${sp.pick ?? 0})]; const t = e ? e.t + ${sp.dt ?? -3} : j.duration * 0.4;`
  : `const e = j.events().find(e => e.id === 'feature:${sp.ev}' || e.id === '${sp.ev}'); const t = e ? e.t + ${sp.dt ?? -3} : j.duration * 0.4;`;
for (const [name, sp] of Object.entries(JUNCTIONS)) {
  const init = sp.init, only = ['phone'], f = jxFind(sp), at = sp.at ? `[${sp.at[0]}, ${sp.at[1]}]` : 'at', extra = sp.near ? 9000 : 0;
  // from the seat looking ahead as the train nears it; and fixed cameras: along the line from 45 m back, from the side
  // (the road's approaches), and from high over it; at a level crossing also with the train 7 s off (the barriers down).
  // A place found on the page (`near`: the crossing nearest the train that far along) is looked for first
  const pose = (along, across, up, look) => `const P = ${at}; if (P) setTimeout(() => window.__view.poseAt(P[0], P[1], ${along}, ${across}, ${up}, ${look}), 300); else j.outside(true, 'high', 90);`;
  const go = body => new Function('j', `(async () => { ${f} ${body} })();`);
  Object.assign(MOMENTS, {
    [`review-junction-${name}-seat`]: { only, init, wait: 3000 + extra, go: go(`j.jumpTo(t - 5); setTimeout(() => j.eyes.preset('forward'), 400);`) },
    [`review-junction-${name}-along`]: { only, init, wait: 3500 + extra, go: go(`j.jumpTo(t - 25); ${pose(-45, 3.5, 5, 3)}`) },
    [`review-junction-${name}-side`]: { only, init, wait: 3500 + extra, go: go(`j.jumpTo(t - 25); ${pose(-12, 38, 9, 1)}`) },
    ...(name.startsWith('crossing') ? { [`review-junction-${name}-down`]: { only, init, wait: 4000 + extra, go: go(`j.jumpTo(t - 7); ${pose(-38, -6, 4, 2)}`) } } : {}),
    ...(name.startsWith('sea') ? { [`review-junction-${name}-left`]: { only, init, wait: 3500 + extra, go: go(`j.jumpTo(t); setTimeout(() => j.look(-70, -6), 400);`) }, [`review-junction-${name}-right`]: { only, init, wait: 3500 + extra, go: go(`j.jumpTo(t); setTimeout(() => j.look(70, -6), 400);`) } } : {}),
    [`review-junction-${name}-high`]: { only, init, wait: 3500 + extra, go: go(`j.jumpTo(t - 25); ${pose(-55, -40, 38, 0)}`) },
  });
}
// the art where it should read (docs/DESIGN.md, Local culture: posters, graffiti, murals, shopfronts), close up: art-cutting-l
// and -r across Heaton Chapel cutting to each wall, art-bridge Heaton Moor Road bridge's face, art-viaduct Stockport
// Viaduct's piers from the Mersey's bank, art-subway-l and -r along Stockport's subway walls, art-platform along
// Stockport's platform to its boards; from beside the train looking across to each side, art-levenshulme-l/-r (the cutting
// and the terrace backs), art-approach-l/-r (running in to Piccadilly), art-blackpool-l/-r (the Promenade from the tram);
// art-metro a Paris Métro hall's wall, art-adshel a bus stop's shelter and its poster from the 192, art-gable the nearest big wall's art 80 to 150 m out, from halfway to the line (phone)
{
  const cut = [53.427288, -2.180469], ar = JUNCTIONS.arch.at, me = JUNCTIONS.mersey.at;
  const posed = (P, along, across, up, lookUp, lookAcross, jump) => new Function('j', `j.outside(false); ${jump}; setTimeout(() => window.__view.poseAt(${P[0]}, ${P[1]}, ${along}, ${across}, ${up}, ${lookUp}, ${lookAcross}), 300);`);
  const fixed = (from, to) => new Function('j', `j.outside(false); j.jumpToEvent('arrive', -60); window.__view.pose([${from}], [${to}]);`);
  const other = "setTimeout(() => { const p = j.snapshot().pax, left = p.v < 0, fwd = Math.abs(p.yaw) < 1.6; j.look((left === fwd ? -1 : 1) * 62, -4); }, 400);";
  Object.assign(MOMENTS, {
    'art-cutting-l': { only: ['phone'], wait: 3500, go: posed(cut, -6, -2.5, 2.2, 1.4, 6, "j.jumpToEvent('call:heaton-chapel', -30)") },
    'art-cutting-r': { only: ['phone'], wait: 3500, go: posed(cut, -6, 2.5, 2.2, 1.4, -6, "j.jumpToEvent('call:heaton-chapel', -30)") },
    ...(ar ? { 'art-bridge': { only: ['phone'], wait: 3500, go: posed(ar, -24, 1.5, 2.4, 3.2, 0, "j.jumpToEvent('call:heaton-chapel', -30)") } } : {}),
    ...(me ? { 'art-viaduct': { only: ['phone'], wait: 4000, go: posed(me, -10, -48, -16, -22, 0, 'j.jumpTo(j.duration * 0.1)') } } : {}),
    'art-subway-l': { only: ['phone'], go: fixed('53.405531, -2.163255, -2.0', '53.4055697, -2.1632173, -2.0') },
    'art-subway-r': { only: ['phone'], go: fixed('53.405531, -2.163255, -2.0', '53.405531, -2.1631796, -2.0') },
    'art-platform': { only: ['phone'], wait: 3000, go: fixed('53.405120, -2.163400, 1.9', '53.4051589, -2.1633623, 1.9') },
    // from beside the train (a camera where the train is, a little off its side, looking across): the line's walls and
    // the buildings by it, either side
    'art-levenshulme-l': { only: ['phone'], wait: 3500, go: posed([NaN, NaN], 0, 4.2, 3.2, 4, 30, "j.jumpToEvent('call:levenshulme', -40)") },
    'art-levenshulme-r': { only: ['phone'], wait: 3500, go: posed([NaN, NaN], 0, -4.2, 3.2, 4, -30, "j.jumpToEvent('call:levenshulme', -40)") },
    'art-approach-l': { only: ['phone'], wait: 3500, go: posed([NaN, NaN], 0, 4.2, 3.2, 3, 30, "j.jumpToEvent('end', -70)") },
    'art-approach-r': { only: ['phone'], wait: 3500, go: posed([NaN, NaN], 0, -4.2, 3.2, 3, -30, "j.jumpToEvent('end', -70)") },
    'art-metro': { only: ['phone'], init: { from: 'paris-gare-du-nord', to: 'chatelet' }, wait: 3500, go: posed([NaN, NaN], 0, -2.5, 2.4, 2.2, 7, "j.jumpToEvent('arrive', -30)") },
    // the 192 stopped at a stop, from Outside alongside: its shelter and the shelter's adshel poster
    'art-adshel': { only: ['phone'], init: { way: 'bus' }, wait: 4500, go: new Function('j', `const i = j.steps().findIndex(s => s.kind === 'bus'), e = j.steps()[i].events.find(e => e.kind === 'call' && e.t > 900) ?? j.steps()[i].events[3]; j.outside(false); j.jumpToStep(i, e.t - 4);
      // then stand 3.4 m in front of the nearest shelter's poster, a little to one side, at eye height, and look at it
      setTimeout(() => { const v = window.__view, c = v.camera(); let best = null;
        v.scene().traverse(o => { if (o.name !== 'adshels' || !o.geometry) return; const p = o.geometry.attributes.position, n = o.geometry.attributes.normal; o.updateWorldMatrix(true, false);
          for (let q = 0; q + 3 < p.count; q += 4) { let x = 0, y = 0, z = 0; for (let k = 0; k < 4; k++) { x += p.getX(q + k) / 4; y += p.getY(q + k) / 4; z += p.getZ(q + k) / 4; }
            const w = { x: x + o.matrixWorld.elements[12], y: y + o.matrixWorld.elements[13], z: z + o.matrixWorld.elements[14] }, d = Math.hypot(w.x - c.x, w.z - c.z);
            if (!best || d < best.d) best = { d, w, nx: n.getX(q), nz: n.getZ(q) }; } });
        if (best) { const { w, nx, nz } = best; v.poseXYZ([w.x + nx * 3.4 - nz * 1.2, w.y + 0.5, w.z + nz * 3.4 + nx * 1.2], [w.x, w.y, w.z]); } }, 1500);`) },
    // a big wall's mural or billboard 80 to 150 m from the line (the 'gable' slot), the nearest one, from halfway between it and the line
    'art-gable': { only: ['phone'], wait: 9000, go: new Function('j', `j.outside(false); j.jumpTo(j.duration * 0.05);
      // (the squares by the train load after the jump: try every half second until one within 300 m is in)
      let tries = 0; const find = () => { const v = window.__view, c = v.camera(); let best = null;
        v.scene().traverse(o => { for (const f of o.userData?.farArt ?? []) { const d = Math.hypot(f[0] - c.x, f[2] - c.z); if (d < 300 && (!best || d < best.d)) best = { d, f }; } });
        if (best) { const [x, y, z, px, pz] = best.f; v.poseXYZ([(x + px) / 2, y + 1.5, (z + pz) / 2], [x, y, z]); } else if (++tries < 16) setTimeout(find, 500); };
      setTimeout(find, 1000);`) },
    'art-blackpool-l': { only: ['phone'], init: { from: 'blackpool-north', to: 'pleasure-beach' }, wait: 3500, go: posed([NaN, NaN], 0, 4.2, 3, 3, 25, 'j.jumpTo(j.duration * 0.5)') },
    'art-blackpool-r': { only: ['phone'], init: { from: 'blackpool-north', to: 'pleasure-beach' }, wait: 3500, go: posed([NaN, NaN], 0, -4.2, 3, 3, -25, 'j.jumpTo(j.duration * 0.5)') },
  });
}
// the weather and the light by place and date (src/sim/climate.ts, src/sim/weather.ts, src/sim/sun.ts): each region on
// the outside camera halfway (climate-<region>-<month>) in its region's November and in another month, seeded (seed 1);
// climate-albula-snow the Albula in January with the weather fixed to Rain (it falls as snow up there); climate-paris-hud
// the HUD's clock in France after the Channel Tunnel, an hour on (phone).
const CLIMATE = { manchester: [['nov', '2026-11-28'], ['jul', '2026-07-15']], beziers: [['nov', '2026-11-28'], ['jul', '2026-07-15']],
  fuerth: [['nov', '2026-11-10'], ['may', '2026-05-12']], albula: [['nov', '2026-11-28'], ['jan', '2027-01-20']], channel: [['nov', '2026-11-28'], ['mar', '2026-03-20']] };
for (const [r, dates] of Object.entries(CLIMATE)) for (const [m, date] of dates) {
  const [from, to] = REVIEW[r];
  MOMENTS[`climate-${r}-${m}`] = { only: ['phone'], init: { from, to, date }, wait: 3500, go: new Function('j', "j.jumpTo(j.duration * 0.5); j.outside(true, 'high', 120);") };
  MOMENTS[`climate-${r}-${m}-seat`] = { only: ['phone'], init: { from, to, date }, wait: 3000, go: new Function('j', `j.jumpTo(j.duration * 0.45); ${lookOut}`) };
}
MOMENTS['climate-albula-snow'] = { only: ['phone', 'desktop'], weather: 'rain', init: { from: 'thusis', to: 'st-moritz', date: '2027-01-20' }, wait: 4000, go: new Function('j', "j.jumpTo(j.duration * 0.8); j.outside(true, 'alongside', 55);") };
MOMENTS['climate-paris-hud'] = { only: ['phone'], init: { from: 'london-st-pancras-international', to: 'paris-gare-du-nord' }, wait: 2500, go: new Function('j', "const a = j.announcements().find(a => /local time/.test(a.text)); j.jumpTo(a ? a.t + 20 : j.duration * 0.8);") };
Object.assign(MOMENTS, {
  'outside-viaduct': { only: ['phone', 'desktop'], wait: 3000, go: j => { const e = j.events().find(e => /mersey/i.test(e.name)) ?? j.events().find(e => /viaduct/i.test(e.id) && e.kind === 'feature'); j.jumpTo(e ? e.t : 200); j.outside(true, 'alongside', 55); } },
  'outside-high': { only: ['phone', 'desktop'], wait: 3000, go: j => { const e = j.events().find(e => /mersey/i.test(e.name)) ?? j.events().find(e => /viaduct/i.test(e.id) && e.kind === 'feature'); j.jumpTo(e ? e.t : 200); j.outside(true, 'high', 170); } },
  'picc-high': { only: ['phone', 'desktop'], wait: 3500, go: j => { j.jumpToEvent('end', -50); j.outside(true, 'high', 170); } },
  'picc-throat': { only: ['phone', 'desktop'], wait: 3500, go: j => { j.jumpToEvent('end', -75); j.outside(true, 'high', 110); } },
  'picc-along': { only: ['phone', 'desktop'], wait: 3500, go: j => { j.jumpToEvent('end', -35); j.outside(true, 'alongside', 45); } },
  'picc-into': { only: ['phone', 'desktop'], wait: 3500, go: j => { j.jumpToEvent('end', -22); j.outside(true, 'high', 150); } },
  'picc-shed': { only: ['phone', 'desktop'], wait: 3500, go: j => { j.jumpToEvent('end', -3); j.outside(true, 'chase', 30); } },
  // the player's own figure (src/render/people/avatar.ts): seated beside the window from outside, waiting on the platform,
  // stepping off at Piccadilly, walking the concourse, and the look picker in the settings
  'avatar-seat': { only: ['phone', 'desktop'], wait: 3000, go: j => { j.jumpToEvent('call:heaton-chapel', -70); j.outside(true, 'alongside', 9); } },
  'avatar-platform': { only: ['phone', 'desktop'], wait: 3000, go: j => { j.jumpToEvent('arrive', -10); j.outside(true, 'chase', 6); } },
  'avatar-alight': { only: ['phone', 'desktop'], wait: 3000, go: j => { j.jumpToEvent('end', 14); j.outside(true, 'chase', 6); } },
  'avatar-concourse': { only: ['phone', 'desktop'], wait: 3000, init: { to: 'oxford-road' }, go: j => { const i = j.steps().findIndex(s => s.kind === 'walk'); j.jumpToStep(i, j.steps()[i].end * 0.16); j.outside(true, 'chase', 3); } },
  'avatar-look': { only: ['phone', 'desktop'], steps: [() => { window.__journey.begin(false); document.querySelector('[aria-label="Settings"]')?.click(); const p = document.querySelector('.sheet:not(.gone) .panel'); p?.querySelector('.look')?.scrollIntoView(); }] },
  'outside-platform': { only: ['phone', 'desktop'], wait: 3000, go: j => { j.jumpToEvent('arrive', -10); j.outside(true, 'chase'); } },
  // the CrossCountry at midday into Piccadilly from outside: running in, over the throat from high, and its passengers
  // stepping off at the platform; and the gaps between cars, close alongside at Stockport
  'outside-xc-approach': { only: ['phone', 'desktop'], when: 'midday', wait: 3000, go: j => { j.choose('crosscountry-bristol'); j.begin(false); j.pause(true); j.jumpToEvent('end', -150); j.outside(true, 'alongside', 60); } },
  'outside-xc-throat': { only: ['phone', 'desktop'], when: 'midday', wait: 3000, go: j => { j.choose('crosscountry-bristol'); j.begin(false); j.pause(true); j.jumpToEvent('end', -28); j.outside(true, 'high', 200); } },
  'outside-xc-arrived': { only: ['phone', 'desktop'], when: 'midday', wait: 3000, go: j => { j.choose('crosscountry-bristol'); j.begin(false); j.pause(true); const s = j.stops(), e = s[s.length - 1]; j.jumpTo(e.arr + 9); j.outside(true, 'high', 40); } },
  'outside-gaps': { only: ['phone', 'desktop'], wait: 3000, go: j => { j.jumpToEvent('arrive', 2); j.outside(true, 'alongside', 18); } },
  // Stockport station: from above (south-east, high), alongside the stopper running in from the south, from the seat at
  // platform 4 looking out, on the west island under its canopy looking north, in the subway, and along platform 0
  // (fixed cameras through window.__view.pose, released after each)
  'culture-cutting': { only: ['phone', 'desktop'], wait: 3000, go: j => { j.outside(false); j.jumpToEvent('call:heaton-chapel', -30); window.__view.pose([53.427288, -2.180469, 2.6], [53.42769, -2.180806, 1.6]); } },
  'culture-bridge': { only: ['phone', 'desktop'], wait: 3000, go: j => { j.outside(false); j.jumpToEvent('call:heaton-chapel', -30); window.__view.pose([53.424794, -2.178393, 2.6], [53.425351, -2.178848, 6.5]); } },
  'culture-hoardings': { only: ['phone', 'desktop'], wait: 3000, go: j => { j.outside(false); j.jumpToEvent('arrive', -60); window.__view.pose([53.405120, -2.163400, 1.9], [53.405460, -2.163300, 1.9]); } },
  'culture-subway': { only: ['phone', 'desktop'], go: j => { j.outside(false); j.jumpToEvent('arrive', -60); window.__view.pose([53.405531, -2.163255, -2.0], [53.405675, -2.162833, -2.1]); } },
  'culture-paper': { only: ['phone', 'desktop'], go: j => { window.__view.pose(null); j.outside(false); j.jumpToEvent('call:heaton-chapel', -70); setTimeout(() => { const p = j.snapshot().pax, fwd = Math.abs(p.yaw) < 1.6; j.look(fwd ? 0 : 180, -38); }, 400); } },
  'culture-heilbronn': { only: ['phone', 'desktop'], init: { from: 'neckarsulm', to: 'heilbronn-hbf' }, wait: 3500, go: j => { j.outside(false); j.jumpToEvent('end', -40); window.__view.pose([49.143369, 9.208657, 2.4], [49.1432, 9.208752, 2.2]); } },
  'culture-heilbronn-bridge': { only: ['phone', 'desktop'], init: { from: 'neckarsulm', to: 'heilbronn-hbf' }, wait: 3500, go: j => { j.outside(false); j.jumpToEvent('end', -200); window.__view.pose([49.168462, 9.224832, 2.6], [49.168059, 9.224865, 6.5]); } },
  'culture-cadolzburg': { only: ['phone', 'desktop'], init: { from: 'nurnberg-hauptbahnhof', to: 'cadolzburg' }, wait: 3500, go: j => { j.outside(false); j.jumpToEvent('end', -40); window.__view.pose([49.460624, 10.863273, 2.4], [49.460900, 10.863500, 2.2]); } },
  'culture-zirndorf': { only: ['phone', 'desktop'], init: { from: 'cadolzburg', to: 'nurnberg-hauptbahnhof' }, wait: 3500, go: j => { j.outside(false); j.jumpToEvent('call:zirndorf', 5); window.__view.pose([49.443838, 10.95866, 2.4], [49.443700, 10.958900, 2.2]); } },
  'culture-fuerth': { only: ['phone', 'desktop'], init: { from: 'cadolzburg', to: 'nurnberg-hauptbahnhof' }, wait: 3500, go: j => { j.outside(false); j.jumpToEvent('call:furth-bayern-hauptbahnhof', 5); window.__view.pose([49.4697, 10.9899, 2.4], [49.4699, 10.9903, 2.2]); } },
  'culture-nuernberg': { only: ['phone', 'desktop'], init: { from: 'cadolzburg', to: 'nurnberg-hauptbahnhof' }, wait: 3500, go: j => { j.outside(false); j.jumpToEvent('end', -40); window.__view.pose([49.4448, 11.0827, 2.4], [49.4452, 11.0830, 2.2]); } },
  'sign-fuerth': { only: ['phone', 'desktop'], init: { from: 'cadolzburg', to: 'nurnberg-hauptbahnhof' }, wait: 3500, go: j => { j.outside(false); j.jumpToEvent('call:furth-bayern-hauptbahnhof', 10); window.__view.pose([49.469842, 10.988566, 2.2], [49.469929, 10.988322, 3.0]); } },
  'stk-high': { only: ['phone', 'desktop'], wait: 3500, go: j => { j.jumpToEvent('arrive', -40); window.__view.pose([53.404462, -2.165606, 85], [53.405719, -2.162893, 0]); } },
  'stk-approach': { only: ['phone', 'desktop'], wait: 3500, go: j => { j.outside(false); j.jumpToEvent('arrive', -38); window.__view.pose([53.404103, -2.162411, 7], [53.403204, -2.162923, 1.5]); } },
  'stk-seat4': { only: ['phone', 'desktop'], go: j => { window.__view.pose(null); j.outside(false); j.jumpToEvent('board', 30); setTimeout(() => { const s = j.snapshot(), p = s.pax, fwd = Math.abs(p.yaw) < 1.6, want = (s.doorSide ?? 'left') === 'left'; j.look((want === fwd ? 1 : -1) * 72, -4); }, 400); } },
  'stk-canopy': { only: ['phone', 'desktop'], go: j => { j.outside(false); j.jumpToEvent('arrive', -60); window.__view.pose([53.404956, -2.163353, 2.5], [53.405719, -2.163496, 3.0]); } },
  'stk-subway': { only: ['phone', 'desktop'], go: j => { j.outside(false); j.jumpToEvent('arrive', -60); window.__view.pose([53.405531, -2.163255, -2.0], [53.405675, -2.162833, -2.1]); } },
  'stk-p0': { only: ['phone', 'desktop'], go: j => { j.outside(false); j.jumpToEvent('arrive', -60); window.__view.pose([53.40527, -2.162441, 2.5], [53.406124, -2.162667, 2.8]); } },
  // Stockport Interchange (the new bus station, its roof park and The Interchange flats), fixed cameras: from the line's approach, from the south-west high, from the east road
  'interchange-approach': { only: ['phone', 'desktop'], wait: 3500, go: j => { j.outside(false); j.jumpToEvent('arrive', -60); window.__view.pose([53.40655, -2.16495, 14], [53.40835, -2.16345, 14]); } },
  'interchange-high': { only: ['phone', 'desktop'], wait: 3500, go: j => { j.outside(false); j.jumpToEvent('arrive', -60); window.__view.pose([53.40745, -2.16725, 95], [53.40855, -2.16355, 6]); } },
  'interchange-east': { only: ['phone', 'desktop'], wait: 3500, go: j => { j.outside(false); j.jumpToEvent('arrive', -60); window.__view.pose([53.40905, -2.16, 28], [53.40835, -2.1637, 12]); } },
  'stk-top': { only: ['desktop'], go: j => { j.outside(false); j.jumpToEvent('arrive', -60); window.__view.pose([53.40554, -2.163044, 170], [53.405539, -2.163044, 0]); } },
  'stk-top0': { only: ['desktop'], go: j => { j.outside(false); j.jumpToEvent('arrive', -60); window.__view.pose([53.40545, -2.1625015, 18], [53.4054491, -2.1625008, 0]); } },
  'stk-p0-sign': { only: ['phone', 'desktop'], go: j => { j.outside(false); j.jumpToEvent('arrive', -60); window.__view.pose([53.405495, -2.162622, 2.5], [53.405091, -2.162441, 2.6]); } },
});

// the first slice in every light, weather and season, both ways (docs/reviews/slice-2026-11-30.md):
// slice-<way>-<when>-<place>-<view>. A way is fwd (Stockport to Piccadilly) or rev (back); a `when` is a date, a time of day
// and a weather; a place is a point by the line (the train's time nearest it); a view is seat (looking out of the window),
// ahead (looking forward), along (Outside alongside) or high (Outside high). Phone only, bar the few listed at every size.
const SLICE_WAYS = { fwd: { from: 'stockport', to: 'piccadilly' }, rev: { from: 'piccadilly', to: 'stockport' } };
const SLICE_WHENS = {
  jul: { date: '2026-07-15', when: 'midday', weather: 'clear' },
  dusk: { date: '2026-11-28', when: 'dusk', weather: 'rain' },
  night: { date: '2027-01-20', when: 'night', weather: 'clear' },
  fog: { date: '2026-10-20', when: 'morning', weather: 'fog' },
  spring: { date: '2026-04-20', when: 'morning', weather: 'seeded' },
};
const SLICE_PLACES = {
  stockport: [53.40505, -2.16313], viaduct: [53.409374, -2.165779], pyramid: [53.410662, -2.166847], norris: [53.4142, -2.1698],
  chapel: [53.42575, -2.17907], cutting: [53.427127, -2.180335], levenshulme: [53.44425, -2.19286], longsight: [53.462334, -2.202182],
  ardwick: [53.468209, -2.209079], mayfield: [53.475168, -2.222807], approach: [53.476825, -2.228093],
};
const SLICE_VIEWS = {
  seat: `j.jumpTo(t); ${lookOut}`,
  ahead: "j.jumpTo(t); setTimeout(() => j.eyes.preset('forward'), 400);",
  along: "j.jumpTo(t); j.outside(true, 'alongside', 55);",
  high: "j.jumpTo(t); j.outside(true, 'high', 150);",
};
// which places each `when` covers with which views (every place in July from the seat; the rest where it shows most)
const ALL = Object.keys(SLICE_PLACES);
const SLICE_MATRIX = {
  jul: { seat: ALL, along: ['viaduct', 'levenshulme', 'approach'] },
  dusk: { seat: ['stockport', 'viaduct', 'chapel', 'levenshulme', 'approach'] },
  night: { seat: ['viaduct', 'pyramid', 'levenshulme', 'longsight', 'approach'], high: ['viaduct', 'approach'] },
  fog: { seat: ['viaduct', 'cutting', 'ardwick'] },
  spring: { ahead: ['norris', 'cutting', 'mayfield'] },
};
for (const [way, wi] of Object.entries(SLICE_WAYS)) for (const [wn, wv] of Object.entries(SLICE_WHENS)) for (const [v, places] of Object.entries(SLICE_MATRIX[wn])) for (const pl of places) {
  const [lat, lon] = SLICE_PLACES[pl];
  MOMENTS[`slice-${way}-${wn}-${pl}-${v}`] = { only: ['phone'], init: { ...wi, date: wv.date }, when: wv.when, weather: wv.weather, wait: v === 'seat' || v === 'ahead' ? 2500 : 3500,
    go: new Function('j', `const t = Math.min(j.duration - 30, Math.max(5, j.timeNear(${lat}, ${lon}, 0))); ${SLICE_VIEWS[v]}`) };
}
// the ends, both ways, at every size: the walk in (Stockport's subway, Piccadilly's concourse), the wait on the platform, boarding,
// running in, stepping off and the walk out, the arrival card, the journal; and the seats: aisle, backing, the other side
for (const [way, wi] of Object.entries(SLICE_WAYS)) {
  const init = { ...wi, date: '2026-07-15' };
  Object.assign(MOMENTS, {
    [`slice-${way}-walkin`]: { init: { ...init, walkIn: true }, wait: 2500, go: j => j.jumpTo(j.walkIn().tPlatform * 0.4) },
    [`slice-${way}-walkin-end`]: { only: ['phone'], init: { ...init, walkIn: true }, wait: 2500, go: j => j.jumpTo(j.walkIn().tPlatform * 0.85) },
    [`slice-${way}-wait`]: { only: ['phone', 'desktop'], init, wait: 2500, go: j => { j.jumpToEvent('arrive', -20); setTimeout(() => j.eyes.preset('forward'), 300); } },
    [`slice-${way}-board`]: { only: ['phone', 'desktop'], init, wait: 2500, go: j => j.jumpToEvent('board', 2) },
    [`slice-${way}-runin`]: { only: ['phone', 'desktop'], init, wait: 2500, go: j => { j.jumpToEvent('end', -30); setTimeout(() => j.eyes.preset('forward'), 300); } },
    [`slice-${way}-alight`]: { only: ['phone', 'desktop'], init, wait: 3000, go: j => j.jumpTo(j.duration - 4) },
    [`slice-${way}-alight-out`]: { only: ['phone'], init, wait: 3000, go: j => { j.jumpTo(j.duration - 4); j.outside(true, 'chase', 6); } },
    [`slice-${way}-arrived`]: { init, wait: 2500, go: j => j.jumpTo(j.duration + 3) },
    [`slice-${way}-journal`]: { only: ['phone', 'desktop'], init, steps: [() => window.__shot.viaduct(), () => window.__journey.aboard.shoot(), () => window.__shot.guard(1.5), () => window.__journey.aboard.show(), () => window.__journey.aboard.journal()] },
    [`slice-${way}-aisle`]: { only: ['phone'], init: { ...init, seatPref: { side: 'auto', aisle: true, facing: 'forward', table: true, deck: 'upper' } }, wait: 2500, go: new Function('j', `const t = j.timeNear(53.409374, -2.165779, 0); j.jumpTo(t); ${lookOut}`) },
    [`slice-${way}-backing`]: { only: ['phone'], init: { ...init, seatPref: { side: 'auto', aisle: false, facing: 'backward', table: true, deck: 'upper' } }, wait: 2500, go: new Function('j', `const t = j.timeNear(53.409374, -2.165779, 0); j.jumpTo(t); ${lookOut}`) },
    [`slice-${way}-otherside`]: { only: ['phone'], init: { ...init, seatPref: { side: way === 'fwd' ? 'right' : 'left', aisle: false, facing: 'forward', table: true, deck: 'upper' } }, wait: 2500, go: new Function('j', `const t = j.timeNear(53.409374, -2.165779, 0); j.jumpTo(t); ${lookOut}`) },
    [`slice-${way}-behind`]: { only: ['phone'], init, wait: 3500, go: new Function('j', "j.jumpTo(j.timeNear(53.409374, -2.165779, 0)); j.outside(true, 'chase', 45);") },
    [`slice-${way}-fast`]: { only: ['phone', 'desktop'], init, wait: 2500, go: new Function('j', `const r = j.runs().find(x => /avanti|crosscountry|express|transpennine/i.test(x.id) && !x.cancelled); if (r) { j.choose(r.id); j.begin(false); j.pause(true); } j.jumpTo(j.timeNear(53.409374, -2.165779, 0)); ${lookOut}`) },
  });
}
// Stockport's subway (src/render/line/underpass.ts), the walk's first frame inside it, along it, each opening (the stairs off
// it) and up the flight to the platform; and the viaduct from high over the M60 (one arch over its lanes)
Object.assign(MOMENTS, {
  ...Object.fromEntries([['first', 0], ['along', 0.15], ['opening', 0.6], ['stairs', 0.7], ['top', 0.78]].map(([n, f]) =>
    [`slice-subway-${n}`, { only: ['phone', 'desktop'], init: { from: 'stockport', to: 'piccadilly', date: '2026-07-15', walkIn: true }, wait: 2500, go: new Function('j', `j.jumpTo(Math.max(0.05, j.walkIn().tPlatform * ${f}));`) }])),
  'slice-viaduct-high': { only: ['phone', 'desktop'], init: { from: 'stockport', to: 'piccadilly', date: '2026-07-15' }, wait: 3500, go: j => { j.jumpTo(j.timeNear(53.410662, -2.166847, 0)); j.outside(true, 'high', 170); } },
});
// the named landmarks close to (fixed cameras: lat, lon and height of the eye, then of what it looks at)
const SLICE_LANDMARKS = {
  'viaduct-side': [[53.40885, -2.1688, 12], [53.4098, -2.1654, 18]], 'viaduct-under': [[53.40965, -2.16455, 2], [53.40935, -2.16585, 20]],
  'viaduct-night': [[53.40885, -2.1688, 12], [53.4098, -2.1654, 18], { date: '2027-01-20', when: 'night', weather: 'clear' }],
  pyramid: [[53.4095, -2.1735, 25], [53.40795, -2.17552, 15]], 'stk-station': [[53.40395, -2.1612, 22], [53.4056, -2.1633, 3]],
  'st-marys': [[53.4103, -2.1605, 40], [53.41125, -2.15528, 15]], 'hat-works': [[53.4090, -2.1640, 22], [53.40845, -2.16227, 12]],
  // (the small stations from over their line, south of them: beside it are their buildings and the houses round)
  'heaton-chapel': [[53.425519, -2.178989, 9], [53.426484, -2.179797, 2]], levenshulme: [[53.444214, -2.192791, 10], [53.445087, -2.193144, 2]],
  longsight: [[53.4598, -2.1965, 40], [53.4615, -2.2005, 2]], ardwick: [[53.4695, -2.2052, 35], [53.47194, -2.20823, 5]],
  mayfield: [[53.4737, -2.2263, 30], [53.4762, -2.2295, 10]], 'picc-shed': [[53.4762, -2.2275, 30], [53.4774, -2.2315, 12]],
  skyline: [[53.4690, -2.2120, 30], [53.4754, -2.2505, 120]], 'town-hall': [[53.40545, -2.15655, 14], [53.40597, -2.15852, 18]],
  'town-hall-night': [[53.40545, -2.15655, 14], [53.40597, -2.15852, 18], { date: '2027-01-20', when: 'night', weather: 'clear' }],
  beetham: [[53.4722, -2.2440, 60], [53.4754, -2.2505, 100]], 'weir-mill': [[53.4085, -2.1640, 14], [53.40985, -2.16205, 10]],
};
for (const [n, [eye, at, w]] of Object.entries(SLICE_LANDMARKS)) {
  MOMENTS[`slice-lm-${n}`] = { only: ['phone', 'desktop'], init: { date: (w ?? {}).date ?? '2026-07-15' }, when: (w ?? {}).when ?? 'midday', weather: (w ?? {}).weather ?? 'clear', wait: 3500,
    go: new Function('j', `j.outside(false); j.jumpToEvent('arrive', -60); window.__view.pose(${JSON.stringify(eye)}, ${JSON.stringify(at)});`) };
}

// the layout of the buttons and panels at every size, with Ride with others off and on (a made-up rider is put in the chip)
Object.assign(MOMENTS, {
  'ui-platform': { go: j => { j.outside(false); j.jumpToEvent('arrive', -16); } },
  'ui-seated': { go: j => window.__shot.seated(j) },
  'ui-outside': { wait: 3000, go: j => { j.jumpToEvent('call:heaton-chapel', -70); j.outside(true, 'alongside', 55); } },
  'ui-hidden': { go: j => { window.__shot.seated(j); document.querySelector('[data-chrome="hide"]').click(); } },
  'ui-online-platform': { shared: true, go: j => { j.outside(false); j.jumpToEvent('arrive', -16); window.__shot.online(); } },
  'ui-online-seated': { shared: true, go: j => { window.__shot.seated(j); window.__shot.online(); } },
  'ui-online-open': { shared: true, go: j => { window.__shot.seated(j); window.__shot.online(); document.querySelector('.pill-toggle').click(); } },
});
// the loading screen held part-way, over a page that has loaded (last, so nothing after it sits under it)
Object.assign(MOMENTS, {
  'loading-files': { go: () => window.__loading.hold('files', 0.5) },
  'loading-tiles': { go: () => window.__loading.hold('tiles', 0.6) },
  // the journey's own facts while it loads (src/sim/facts.ts): three journeys, phone
  'loading-facts-stockport': { only: ['phone'], go: () => window.__loading.hold('tiles', 0.6) },
  'loading-facts-mallaig': { only: ['phone'], init: { from: 'fort-william', to: 'mallaig' }, go: () => window.__loading.hold('tiles', 0.6) },
  'loading-facts-nurnberg': { only: ['phone'], init: { from: 'cadolzburg', to: 'nurnberg-hauptbahnhof' }, go: () => window.__loading.hold('tiles', 0.6) },
});
// a moment by name, or /a pattern/ for every moment it matches (node tools/shots.mjs '/^slice-rev-/')
const moments = argv.length ? [...new Set(argv.flatMap(m => m.startsWith('/') ? Object.keys(MOMENTS).filter(k => new RegExp(m.slice(1, -1)).test(k)) : MOMENTS[m] ? [m] : []))] : Object.keys(MOMENTS);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.txt': 'text/plain', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
const base = (readFileSync(join(dist, 'index.html'), 'utf8').match(/src="(\/[^"]*?\/)assets\//) || [, '/'])[1];
const server = createServer((req, res) => {
  try {
    const path = decodeURIComponent(req.url.split('?')[0]);
    if (!path.startsWith(base)) { res.writeHead(404); res.end(); return; }
    const p = join(dist, normalize(path.slice(base.length).replace(/^\/+/, '') || 'index.html'));
    if (!p.startsWith(dist) || !existsSync(p) || !statSync(p).isFile()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream' }); res.end(readFileSync(p));
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}${base}`;
const exe = process.env.CHROMIUM_PATH;
const browser = await chromium.launch({ ...(exe ? { executablePath: exe } : {}), args: ['--use-gl=swiftshader', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });

/** Wait till the world round the camera has stopped loading (its tile count steady), at most `max` ms. */
async function settle(page, max = 20000) {
  const t0 = Date.now(); let last = -1, steady = 0;
  while (Date.now() - t0 < max) {
    const n = await page.evaluate(() => window.__view?.stats()?.world?.tiles ?? 0).catch(() => 0);
    steady = n === last ? steady + 1 : 0; last = n;
    if (steady >= 3) break;
    await page.waitForTimeout(700);
  }
}

for (const [name, w, h, touch] of SIZES) {
  // each set of moments that needs the same start (a forced alteration, a time of day, a weather, a seat, page flags) shares a page
  const setup = m => JSON.stringify({ alter: !!MOMENTS[m].alter, when: MOMENTS[m].when ?? null, weather: MOMENTS[m].weather ?? null, seat: MOMENTS[m].seat ?? null, deck: MOMENTS[m].deck ?? null, shared: !!MOMENTS[m].shared, ...(MOMENTS[m].init ?? {}) });
  for (const key of [...new Set(moments.map(setup))]) {
    const cfg = JSON.parse(key);
    const list = moments.filter(m => setup(m) === key && (!MOMENTS[m].only || MOMENTS[m].only.includes(name)));
    if (!list.length) continue;
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: touch ? 2 : 1, hasTouch: touch, isMobile: touch });
    // SHOTS_SHARED=1: the page in With others mode, signed out (it makes no request then), shots named shared-*
    await ctx.addInitScript(a => {
      window.__seed = 1; window.__walkIn = !!a.walkIn; if (a.alter) window.__alter = true; if (a.when) window.__when = a.when; if (a.weather) window.__weather = a.weather;
      if (a.way) window.__way = a.way; if (a.to) window.__to = a.to; if (a.from) window.__from = a.from; if (a.blocked) window.__blocked = true; if (a.miss) window.__miss = true;
      window.__seed = 1; if (a.alter) window.__alter = true; if (a.when) window.__when = a.when; if (a.weather) window.__weather = a.weather;
      if (a.way) window.__way = a.way; if (a.to) window.__to = a.to; if (a.from) window.__from = a.from; if (a.tier !== undefined) window.__tier = a.tier; if (a.blocked) window.__blocked = true; if (a.miss) window.__miss = true;
      window.__date = a.date ?? '2026-11-28';
      try { localStorage.clear(); const pr = {}; if (a.seat || a.deck) pr.seat = { side: a.seat ?? 'auto', aisle: false, facing: 'forward', table: true, deck: a.deck ?? 'upper' }; if (a.seatPref) pr.seat = a.seatPref; if (a.quality) pr.quality = a.quality;
        if (Object.keys(pr).length) localStorage.setItem('twin-towns-prefs-v1', JSON.stringify(pr));
        if (a.shared) localStorage.setItem('twin-towns-ride-v1', JSON.stringify({ token: 'a'.repeat(24), dep: 1, mine: true })); } catch {}
      if (a.shared) window.__others = true;
    }, { ...cfg, quality: process.env.QUALITY ?? null, shared: SHARED || cfg.shared });
    const page = await ctx.newPage();
    page.on('pageerror', e => console.log(`  page error (${name}): ${e.message}`));
    await page.goto(url);
    await page.waitForSelector('html[data-sim="ready"]', { timeout: 30000 }).catch(() => console.log('  not ready in 30 s'));
    await page.evaluate(() => window.__view?.ready).catch(() => {});
    for (const m of list) {
      const mo = MOMENTS[m];
      // moments share a page: put back what the last one left open or fixed (journal, album, viewfinder, ticket, sheets, a fixed camera)
      await page.evaluate(() => {
        const j = window.__journey; j?.aboard?.closeAll?.(); window.__view?.pose?.(null); j?.outside?.(false);
        dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        for (const b of document.querySelectorAll('.sheet:not(.gone) .close, .sheet:not(.gone) [aria-label="Close"]')) b.click();
      }).catch(() => {});
      if (mo.go === 'start') { await settle(page); await page.waitForTimeout(1200); if (mo.ui) { await page.evaluate(mo.ui); await page.waitForTimeout(500); } }
      else if (mo.steps) {
        await page.evaluate(SHOT_HELPERS);
        await page.evaluate(() => { const j = window.__journey; window.__view?.pose?.(null); j.outside?.(false); j.begin(false); j.pause(true); });
        for (const step of mo.steps) { await page.evaluate(step); await page.waitForTimeout(600); await settle(page, 8000); await page.waitForTimeout(900); }
        await page.waitForTimeout(mo.wait ?? 600);
      }
      else {
        await page.evaluate(SHOT_HELPERS);
        await page.evaluate(go => { const j = window.__journey; window.__view?.pose?.(null); j.outside?.(false); j.begin(false); j.pause(true); (0, eval)(`(${go})`)(j); }, mo.go.toString());
        await page.waitForTimeout(600); await settle(page); await page.waitForTimeout(mo.wait ?? 1500);
      }
      const file = `${SHARED ? 'shared-' : ''}${name}-${m}.png`;
      await page.screenshot({ path: join(out, file), timeout: 180000 });
      if (process.env.AVATAR_DEBUG) console.log(JSON.stringify(await page.evaluate(() => window.__view.avatar())));
      const st = await page.evaluate(() => window.__view?.stats?.()).catch(() => null);
      const land = process.env.SHOTS_LAND ? await page.evaluate(() => window.__view?.land?.()).catch(() => null) : null;
      console.log(file, st ? `calls ${st.calls} triangles ${st.triangles}` : '', land ? JSON.stringify(land) : '');
    }
    await ctx.close();
  }
}
await browser.close(); server.close();
