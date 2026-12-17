// The page's entry: picks the journey (from and to: the address, the last chosen, or Stockport to Manchester
// Piccadilly; src/app/network.ts), loads the network's files at the time of day chosen and the region's terrain for it (or, for a skeleton line,
// the coarse heights round it: src/render/tier0/dem.ts), then starts the page itself (src/main.ts), so
// no journey's data is in the first script.
import { toXZ } from './sim/geo.ts';
import { NET, choice, routeAt, hasSkeleton, loadLinesFor, loadSkeleton, loadedTracks, lore, needsSkeleton, pickChoice, prepare, tier0Forced, tier0Region, tier0Wanted, wantedChoice } from './app/network.ts';
import { journeyLines } from './app/facts.ts';
import { seedAsked } from './app/share.ts';
import { WHENS } from './sim/timeofday.ts';
import { loadMode } from './app/online.ts';
import { loading } from './ui/loading.ts';
import { loadPrefs, savePrefs } from './app/prefs.ts';
import { givenUp } from './app/retry.ts';

const p = loadPrefs(), screen = loading();
// the loading screen is up from the first frame (index.html) until the start screen is ready (src/main.ts hides it)
screen.progress('files', 0);
// the renderer and the world's code fetched and parsed while the journey's files come in (main.ts needs them, and
// can't itself run before the journey's chosen and loaded)
void import('./render/world.ts').catch(() => null);
// a way out if the journey is slow or fails to load: forget the last chosen journey (and any in the address) and load
// the usual one, so a journey that won't load never locks the player out of the start screen
const back = (): void => {
  const q = loadPrefs(); delete q.from; delete q.to; savePrefs(q);
  const u = new URL(location.href); u.searchParams.delete('from'); u.searchParams.delete('to');
  location.replace(u.toString());
};
const usual = (): boolean => !p.from && !p.to && !new URLSearchParams(location.search).has('from');
const offerOut = (failed: boolean): void => {
  if (!window.__loading?.shown) return;
  if (usual()) screen.offerOut(failed ? 'Something went wrong loading the journey.' : 'Still loading: a slow connection?', 'Try again', () => location.reload());
  else screen.offerOut(failed ? 'This journey couldn\'t be loaded.' : 'This journey is taking a while to load.', 'Pick another journey', back);
};
const SLOW = 12000;   // ms before the way out is offered
// the files given up after their tries (src/app/retry.ts), for the checks
(window as { __gaveUp?: typeof givenUp }).__gaveUp = givenUp;
setTimeout(() => offerOut(false), (window as { __slowLoad?: number }).__slowLoad ?? SLOW);
addEventListener('unhandledrejection', () => offerOut(true));
addEventListener('error', () => offerOut(true));
// the region's terrain bases (its own and its other tile sets', src/render/world.ts) are their own chunks, loaded here too
/** Where the journey starts (lat, lon). */
const start = (): [number, number] | undefined => { const q = NET.places[choice().from]; return q ? [q.lat, q.lon] : undefined; };
/** The ride's length along its rail legs, m (the water tier 0 follows out past its band is capped by it, src/render/tier0/dem.ts). */
const rideM = (): number => routeAt(hours).legs.reduce((m, l) => l.kind !== 'rail' ? m : m + l.track.reduce((s, p, k, t) => k ? s + Math.hypot((p[0] - t[k - 1]![0]) * 111320, (p[1] - t[k - 1]![1]) * 111320 * Math.cos(p[0] * Math.PI / 180)) : s, 0), 0);
const terrain = async () => {
  // a skeleton line (tier 0): the coarse heights round its start (?dem=0 leaves it flat by rule); the rest stream in
  if (tier0Wanted() && new URLSearchParams(location.search).get('dem') !== '0' && (window as { __dem?: number }).__dem !== 0) await (await import('./render/tier0/dem.ts')).loadDem(loadedTracks(), start(), undefined, rideM()).catch(() => null);
  // the tiles, unless the whole journey is drawn by rule (a journey onto skeleton lines keeps them for its built legs)
  if (tier0Forced() || tier0Region()) return;
  // the route's own sets (not every set its region has), and of their bases only the chunks round the start: the rest
  // stream in as the train goes (src/render/world.ts)
  const route = routeAt(hours), rail = route.legs.find(l => l.kind === 'rail'), p0 = rail?.kind === 'rail' ? rail.track[0] : undefined;
  await (await import('./render/world.ts')).loadTerrain(route, p0 ? toXZ(p0[0], p0[1], route.origin) : undefined);
};
// the skeleton's stations and lines (src/sim/skeleton.ts) first only when the journey asked for needs them; a journey
// on the built lines plans the same without (built wins), and the page loads the skeleton after the start screen is up.
// With the skeleton, the lines of the countries the journey goes through (lines/<country>.json), so it can be picked
// (and the usual journey's, should it fall back); of the transit runs, only its countries' (the rest after the start)
const last = { ...(p.from ? { from: p.from } : {}), ...(p.to ? { to: p.to } : {}) };
// (riding with others is always the morning's)
const hours = loadMode() === 'shared' ? 0 : WHENS.find(w => w.id === ((window as { __when?: string }).__when ?? p.when))?.hours ?? 0;
// (riding with others, the Daily journey's lobby needs the whole list of journeys)
(loadMode() === 'shared' ? loadSkeleton() : needsSkeleton(last) ? loadSkeleton(last) : Promise.resolve())
  .then(async () => {
    const w = wantedChoice(last);
    if (hasSkeleton()) await loadLinesFor(w.from, w.to ?? w.from);
    let c = pickChoice(last);
    if (hasSkeleton() && (c.from !== w.from || c.to !== w.to)) { await loadLinesFor(c.from, c.to); c = pickChoice(last); }
    screen.show(`${NET.places[c.from]?.name ?? c.from} → ${NET.places[c.to]?.name ?? c.to}`, NET.regions[NET.places[c.from]?.region ?? '']?.name);
    // only the time of day chosen: the others load after the start screen (src/main.ts)
    return prepare(c, [hours], (done, total) => screen.progress('files', done / total));
  })
  // with the terrain, the culture packs the journey meets and its region's map spots (src/app/packs.ts): data, not code
  .then(() => Promise.all([terrain(), import('./app/packs.ts').then(m => m.loadPacksFor(routeAt(hours)))]))
  // the journey's own facts while the game loads (src/sim/facts.ts), in the seed's order (a shared link's, the checks', else the first)
  .then(() => { const lines = journeyLines(routeAt(hours), (window as { __seed?: number }).__seed ?? seedAsked(location.search) ?? 1); screen.lore(lines.length ? lines : lore()); screen.progress('code', 0); return import('./main.ts'); })
  .catch(e => { console.error('the journey could not be loaded', e); offerOut(true); });

// the cache on the device (public/sw.js): the build's files and the tiles fetched, so a journey ridden before starts at
// once and works offline where it can; not in development, nor for the checks (?sw=0, or window.__sw = 0)
const env = (import.meta as unknown as { env: { PROD: boolean; BASE_URL: string } }).env;
// ?sw=0 also takes away one kept from before, so a bad cache can always be cleared from the address
if ('serviceWorker' in navigator && new URLSearchParams(location.search).get('sw') === '0') void navigator.serviceWorker.getRegistrations().then(rs => rs.forEach(r => void r.unregister())).catch(() => null);
if ('serviceWorker' in navigator && env.PROD && new URLSearchParams(location.search).get('sw') !== '0' && (window as { __sw?: number }).__sw !== 0)
  addEventListener('load', () => {
    void navigator.serviceWorker.register(`${env.BASE_URL}sw.js`).catch(() => null);
    // what this first visit fetched before the cache was there (the start's files): handed to it to keep, once the
    // start screen is up, so the next visit has them all from the device
    const hand = () => void navigator.serviceWorker.ready.then(r => r.active?.postMessage({ keep: performance.getEntriesByType('resource').map(e => e.name) })).catch(() => null);
    addEventListener('window-seat-started', hand, { once: true });
    addEventListener('window-seat-prefetched', hand);
  });
