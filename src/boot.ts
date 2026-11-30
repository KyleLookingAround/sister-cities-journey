// The page's entry: picks the journey (from and to: the address, the last chosen, or Stockport to Manchester
// Piccadilly; src/app/network.ts), loads the network's files and the region's terrain for it (or, for a skeleton line,
// the coarse heights round it: src/render/tier0/dem.ts), then starts the page itself (src/main.ts), so
// no journey's data is in the first script.
import { NET, choice, loadSkeleton, loadedTracks, lore, pickChoice, prepare, tier0Forced, tier0Region, tier0Wanted } from './app/network.ts';
import { loading } from './ui/loading.ts';
import { loadPrefs, savePrefs } from './app/prefs.ts';

const p = loadPrefs(), screen = loading();
// the loading screen is up from the first frame (index.html) until the start screen is ready (src/main.ts hides it)
screen.progress('files', 0);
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
setTimeout(() => offerOut(false), (window as { __slowLoad?: number }).__slowLoad ?? SLOW);
addEventListener('unhandledrejection', () => offerOut(true));
addEventListener('error', () => offerOut(true));
// the region's terrain bases (its own and its other tile sets', src/render/world.ts) are their own chunks, loaded here too
const terrain = async () => {
  // a skeleton line (tier 0): the coarse heights round its tracks, fetched once (?dem=0 leaves it flat by rule)
  if (tier0Wanted() && new URLSearchParams(location.search).get('dem') !== '0' && (window as { __dem?: number }).__dem !== 0) await (await import('./render/tier0/dem.ts')).loadDem(loadedTracks()).catch(() => null);
  // the tiles, unless the whole journey is drawn by rule (a journey onto skeleton lines keeps them for its built legs)
  if (tier0Forced() || tier0Region()) return;
  const r = NET.regions[NET.places[choice().from]?.region ?? ''];
  if (r?.tiles || r?.more?.length) await (await import('./render/world.ts')).loadTerrain({ ...(r.tiles ? { region: r.tiles } : {}), ...(r.more ? { tileSets: r.more } : {}) });
};
// the skeleton's stations and lines first (src/sim/skeleton.ts), so a journey on them can be picked
loadSkeleton()
  .then(() => {
    const c = pickChoice({ from: p.from, to: p.to });
    screen.show(`${NET.places[c.from]?.name ?? c.from} → ${NET.places[c.to]?.name ?? c.to}`, NET.regions[NET.places[c.from]?.region ?? '']?.name);
    return prepare(c, (done, total) => screen.progress('files', done / total));
  })
  .then(terrain)
  .then(() => { screen.lore(lore()); screen.progress('code', 0); return import('./main.ts'); })
  .catch(e => { console.error('the journey could not be loaded', e); offerOut(true); });
