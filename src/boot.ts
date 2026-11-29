// The page's entry: picks the journey (from and to: the address, the last chosen, or Stockport to Manchester
// Piccadilly; src/app/network.ts), loads the network's files and the region's terrain for it, then starts the page itself (src/main.ts), so
// no journey's data is in the first script.
import { NET, choice, pickChoice, prepare } from './app/network.ts';
import { loadPrefs } from './app/prefs.ts';

const p = loadPrefs();
// the region's terrain bases (its own and its other tile sets', src/render/world.ts) are their own chunks, loaded here too
const terrain = async () => {
  const r = NET.regions[NET.places[choice().from]?.region ?? ''];
  if (r?.tiles || r?.more?.length) await (await import('./render/world.ts')).loadTerrain({ ...(r.tiles ? { region: r.tiles } : {}), ...(r.more ? { tileSets: r.more } : {}) });
};
prepare(pickChoice({ from: p.from, to: p.to })).then(terrain).then(() => import('./main.ts')).catch(e => { console.error('the journey could not be loaded', e); });
