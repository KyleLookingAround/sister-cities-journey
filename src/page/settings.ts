// The settings and the sheets opened from them: Your look, what's new, and the full screen and Hide buttons on the
// HUD's rail (src/ui/sheets.ts, src/ui/look.ts, src/ui/whatsnew.ts, src/ui/chrome.ts), each choice kept for next time
// and passed to what it changes. Read from the page's live parts.
import { packAvatar } from '../sim/avatar.ts';
import { buildWhatsNew } from '../ui/whatsnew.ts';
import { buildChrome } from '../ui/chrome.ts';
import { settingsSheet } from '../ui/sheets.ts';
import { lookSheet } from '../ui/look.ts';
import type { Sheet } from '../ui/sheet.ts';
import type { Page } from './page.ts';

/** What the settings need from the page besides its live parts. */
export interface SettingsDeps {
  credits: Sheet;
  replan(): void;
  restart(): void;
  openReport(from?: Sheet): void;
}

/** The settings sheet, Your look, what's new and the HUD's full screen and Hide buttons. */
export function settingsOf(pg: Page, d: SettingsDeps) {
  // full screen and Hide buttons: two more buttons on the HUD's rail
  // Your look, a sheet of its own (from the settings, and from the outside view); what's new (from the settings too)
  const look = lookSheet({ ...pg.prefs.avatar }, a => { pg.prefs.avatar = { ...a }; pg.keepPrefs(); pg.avatar.dress(pg.prefs.avatar); if (pg.together) pg.together.look = packAvatar(pg.prefs.avatar); });
  const news = buildWhatsNew();
  const chrome = buildChrome({ ui: pg.ui, canvas: pg.canvas, tools: pg.hud.el.querySelector('.tools') as HTMLElement, prefs: pg.prefs, keep: pg.keepPrefs, synced: () => settings.sync(pg.prefs) });
  const settings = settingsSheet(pg.prefs, {
    fullscreen: chrome.canFullscreen ? v => chrome.setFullscreen(v) : undefined,
    autoHide: v => chrome.setAutoHide(v),
    sound: v => { pg.prefs.sound = v; pg.keepPrefs(); pg.sound.setOn(v); },
    volume: v => { pg.prefs.volume = v; pg.keepPrefs(); pg.sound.setVolume(v); },
    detail: d => { pg.prefs.soundDetail = d; pg.keepPrefs(); pg.sound.setDetail(d); },
    mix: m => { pg.prefs.soundMix = m; pg.keepPrefs(); pg.sound.setMode(m); },
    output: o => { pg.prefs.soundOut = o; pg.keepPrefs(); pg.sound.setOutput(o); },
    beds: v => { pg.prefs.soundBeds = v; pg.prefs.bedsChosen = true; pg.keepPrefs(); pg.sound.setBeds(v); },
    quality: q => { if (q === pg.prefs.quality) return; pg.prefs.quality = q; pg.keepPrefs(); pg.persist(); location.reload(); },
    sens: v => { pg.prefs.lookSens = v; pg.rig.prefs.sens = v; pg.keepPrefs(); },
    invert: v => { pg.prefs.lookInvert = v; pg.rig.prefs.invert = v; pg.keepPrefs(); },
    gyro: async v => { const on = await pg.rig.setGyro(v); pg.prefs.gyro = on; pg.keepPrefs(); return on; },
    // the walk in: kept for next time, and the journey on the start screen planned again with it
    nightPace: (v: boolean) => { pg.prefs.nightPace = v; pg.keepPrefs(); if (v) pg.nightOff = false; },
    ...(pg.together ? {} : { walkIn: (v: boolean) => { pg.prefs.walkIn = v; pg.keepPrefs(); if (!pg.started && window.__walkIn === undefined) { pg.walkIn = v; d.replan(); pg.refreshStart(); } } }),
    restart: () => d.restart(),
    report: from => d.openReport(from),
    voice: () => pg.sound.voiceFor('en-GB')?.name ?? null,
    look, whatsNew: news, credits: d.credits,
  });
  return { settings, look, news, chrome };
}
