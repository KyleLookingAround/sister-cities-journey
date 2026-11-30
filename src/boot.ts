// The page's entry: picks the journey (from and to: the address, the last chosen, or Stockport to Manchester
// Piccadilly; src/app/network.ts), loads the network's files and the region's terrain for it (or, for a skeleton line,
// the coarse heights round it: src/render/tier0/dem.ts), then starts the page itself (src/main.ts), so
// no journey's data is in the first script.
import { NET, choice, loadLinesFor, loadSkeleton, loadedTracks, lore, pickChoice, prepare, tier0Forced, tier0Region, tier0Wanted, wantedChoice } from './app/network.ts';
import { loading } from './ui/loading.ts';
import { loadPrefs } from './app/prefs.ts';

const p = loadPrefs(), screen = loading();
// the loading screen is up from the first frame (index.html) until the start screen is ready (src/main.ts hides it)
screen.progress('files', 0);
// the region's terrain bases (its own and its other tile sets', src/render/world.ts) are their own chunks, loaded here too
const terrain = async () => {
  // a skeleton line (tier 0): the coarse heights round its tracks, fetched once (?dem=0 leaves it flat by rule)
  if (tier0Wanted() && new URLSearchParams(location.search).get('dem') !== '0' && (window as { __dem?: number }).__dem !== 0) await (await import('./render/tier0/dem.ts')).loadDem(loadedTracks()).catch(() => null);
  // the tiles, unless the whole journey is drawn by rule (a journey onto skeleton lines keeps them for its built legs)
  if (tier0Forced() || tier0Region()) return;
  const r = NET.regions[NET.places[choice().from]?.region ?? ''];
  if (r?.tiles || r?.more?.length) await (await import('./render/world.ts')).loadTerrain({ ...(r.tiles ? { region: r.tiles } : {}), ...(r.more ? { tileSets: r.more } : {}) });
};
// the skeleton's stations first (src/sim/skeleton.ts), then the lines of the countries the journey asked for goes
// through, so a journey on them can be picked (and the default's, should it fall back)
loadSkeleton()
  .then(async () => {
    const w = wantedChoice({ from: p.from, to: p.to });
    if (w.from) await loadLinesFor(w.from, w.to ?? w.from);
    let c = pickChoice({ from: p.from, to: p.to });
    if (c.from !== w.from || c.to !== w.to) { await loadLinesFor(c.from, c.to); c = pickChoice({ from: p.from, to: p.to }); }
    screen.show(`${NET.places[c.from]?.name ?? c.from} → ${NET.places[c.to]?.name ?? c.to}`, NET.regions[NET.places[c.from]?.region ?? '']?.name);
    return prepare(c, (done, total) => screen.progress('files', done / total));
  })
  .then(terrain)
  .then(() => { screen.lore(lore()); screen.progress('code', 0); return import('./main.ts'); })
  .catch(e => { console.error('the journey could not be loaded', e); });
