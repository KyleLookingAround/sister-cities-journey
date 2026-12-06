// Getting the chrome out of the way: Hide buttons, Show, tapping the view, hiding when idle, full screen, and where the
// browser has no Fullscreen API the Add to Home Screen hint and the web app manifest. Split from the layout group so
// each fits a CI shard.
// Covers: @page src/ui/hud.ts src/ui/chrome.ts src/ui/account.ts src/ui/sheets.ts src/ui/sheet.ts src/app/screen.ts src/app/prefs.ts src/ui/styles/** public/** tools/checks/layout.mjs
import { run } from './layout.mjs';

export default async function (h) { await run(h, 'chrome'); }
