// The HUD's layout with the phone upright (390x844 and 320x640), Ride with others off and on: nothing overlaps, all inside
// the screen. Split from the layout group (which has the phone sideways) so each fits a CI shard.
// Covers: @page src/ui/hud.ts src/ui/chrome.ts src/ui/account.ts src/ui/sheets.ts src/ui/sheet.ts src/app/screen.ts src/app/prefs.ts src/ui/styles/** public/** tools/checks/layout.mjs
import { run } from './layout.mjs';

export default async function (h) { await run(h, 'upright'); }
