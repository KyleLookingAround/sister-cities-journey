// The page's entry: picks the journey (from and to: the address, the last chosen, or Stockport to Manchester
// Piccadilly; src/app/network.ts), loads the network's files for it, then starts the page itself (src/main.ts), so
// no journey's data is in the first script.
import { pickChoice, prepare } from './app/network.ts';
import { loadPrefs } from './app/prefs.ts';

const p = loadPrefs();
prepare(pickChoice({ from: p.from, to: p.to })).then(() => import('./main.ts')).catch(e => { console.error('the journey could not be loaded', e); });
