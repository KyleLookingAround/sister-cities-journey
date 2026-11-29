// The page's entry: picks the journey (from and to: the address, the last chosen, or Stockport to Manchester
// Piccadilly; src/app/network.ts), loads the network's files for it, then starts the page itself (src/main.ts), so
// no journey's data is in the first script.
import { NET, lore, pickChoice, prepare } from './app/network.ts';
import { loading } from './ui/loading.ts';
import { loadPrefs } from './app/prefs.ts';

const p = loadPrefs(), c = pickChoice({ from: p.from, to: p.to }), screen = loading();
// the loading screen is up from the first frame (index.html) until the start screen is ready (src/main.ts hides it)
screen.show(`${NET.places[c.from]?.name ?? c.from} → ${NET.places[c.to]?.name ?? c.to}`, NET.regions[NET.places[c.from]?.region ?? '']?.name);
screen.progress('files', 0);
prepare(c, (done, total) => screen.progress('files', done / total))
  .then(() => { screen.lore(lore()); screen.progress('code', 0); return import('./main.ts'); })
  .catch(e => { console.error('the journey could not be loaded', e); });
