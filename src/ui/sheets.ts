// The sheets over the journey: the settings and the credits (the arrival is the card in the board's corner,
// src/ui/onward.ts). All are the one sheet (src/ui/sheet.ts) with the one set of rows (src/ui/rows.ts).
//
// The settings, in short labelled sections, the most used first: at the top Your look (its own sheet), riding solo or
// with others, and Start again; then Sound (sound, volume, detail, the voice); View and controls (how fast dragging
// turns, inverting it, looking by moving the phone); Display (quality, full screen, hiding the buttons); About (what's
// new, how much is built, the credits, each behind a row). Your look, What's new and the credits open over the
// settings, and Back returns to them.
import { h } from './dom.ts';
import type { Prefs } from '../app/prefs.ts';
import { figureSvg } from './look.ts';
import { sheet, type Sheet } from './sheet.ts';
import { section, row, toggle, slider, seg, link } from './rows.ts';
import site from '../data/site.json';

/** "Support the game": the owner's supporter link (src/data/site.json `support`), in a new tab; null, and nothing shown,
 *  while it's empty. Never during the ride: only in the settings and the credits. */
function supportRow(): HTMLElement | null {
  if (!site.support) return null;
  const a = link('Support the game', site.support, { row: 'support' }); a.setAttribute('target', '_blank'); a.setAttribute('rel', 'noopener'); return a;
}

export type { Sheet } from './sheet.ts';

export const CREDITS = [
  'Map data © OpenStreetMap contributors, available under the Open Database Licence (ODbL).',
  'Contains Environment Agency information © Environment Agency and/or database right (Open Government Licence).',
  'Bus stops from NaPTAN, Department for Transport (Open Government Licence).',
  'Tree canopy heights: Meta and World Resources Institute (WRI), High Resolution Canopy Height Maps (2024), source imagery © 2016 Maxar, CC BY 4.0 (accessed 30 November 2026).',
  'Tree species mixes: Great Britain from the National Forest Inventory, Forestry Statistics 2025, Forest Research (Open Government Licence v3.0); Germany from the Bundeswaldinventur 2022, Thünen-Institut (CC BY 4.0).',
  'The trains are stand-in models, and the timetable is made up.',
  'The Coverage page: country and region outlines from Natural Earth (public domain).',
  'Weather by place from ERA5 through Open-Meteo.com (CC BY 4.0); contains modified Copernicus Climate Change Service information.',
  'The towns\' glow at night from NASA Black Marble (VIIRS, 2016), through NASA GIBS.',
  'Ground cover where the map is silent from CORINE Land Cover 2018: © European Union, Copernicus Land Monitoring Service, European Environment Agency (EEA).',
  'Stars from the Yale Bright Star Catalogue, 5th revised edition (Hoffleit and Warren), Harvard-Smithsonian Center for Astrophysics.',
  'Recorded sound from Freesound (CC0): train interior ambience 1a by Yoyodaman234, Hard Rain on Car Roof by eRobb4, Train Station ambience by eaglechopper.',
  'Poster and sign lettering in Bebas Neue, Archivo Black, Abril Fatface, Pacifico and Sedgwick Ave Display (SIL Open Font Licence 1.1). Every poster, band, crew and advert is made up; murals and graffiti are drawn for the game.',
];

/** The Coverage page (coverage.html, its own page: how much is built). */
const COVERAGE = './coverage.html';

export interface SettingsOn {
  sound(v: boolean): void; volume(v: number): void; detail?(d: 'full' | 'light'): void; mix?(m: 'calm' | 'full'): void; output?(o: 'speaker' | 'headphones'): void; beds?(v: boolean): void; quality(q: 'high' | 'low'): void; restart(): void;
  voice?(): string | null; sens?(v: number): void; invert?(v: boolean): void; gyro?(v: boolean): Promise<boolean> | boolean;
  fullscreen?(v: boolean): void; autoHide?(v: boolean): void;
  /** Start a journey with the walk in through the station (absent when riding with others, who start on the platform). */
  walkIn?(v: boolean): void;
  nightPace?(v: boolean): void;
  /** The sheets opened from the settings (Back returns to them). */
  look?: Sheet; whatsNew?: Sheet; credits?: Sheet;
  /** Report a problem (src/ui/report.ts), opened over the settings. */
  report?(from: Sheet): void;
}

export function settingsSheet(p: Prefs, on: SettingsOn): Sheet & { sync(p: Prefs): void; slot: HTMLElement } {
  let s!: Sheet;
  // the top: your look, riding (the account's rows go in the slot), start again
  const figure = h('span', { class: 'row-figure', 'aria-hidden': 'true' });
  const lookRow = link('Your look', () => on.look?.open(s), { row: 'look', value: figure });
  lookRow.hidden = !on.look;
  const slot = h('div', { class: 'set-slot' });
  const again = link('Start again', () => { s.close(); on.restart(); }, { row: 'restart', note: 'Choose another train' });
  const report = link('Report a problem', () => on.report?.(s), { row: 'report', note: 'Tell us what looks or sounds wrong' });
  report.hidden = !on.report;
  // sound
  const sound = toggle('Sound', v => { on.sound(v); dim(v); });
  const vol = slider('Volume', { min: 0, max: 1, step: 0.05 }, v => on.volume(v));
  const det = seg('Sound detail', [['full', 'Full'], ['light', 'Light']] as const, p.soundDetail, v => on.detail?.(v), 'd');
  const detRow = row('Detail', det.el, { row: 'sound-detail', note: 'Light for older phones' });
  const mix = seg('Sound mix', [['calm', 'Calm'], ['full', 'Full']] as const, p.soundMix, v => on.mix?.(v), 'm');
  const mixRow = row('Mix', mix.el, { row: 'sound-mix', note: 'Calm: soft and sparse' });
  const out = seg('Sound output', [['speaker', 'Speaker'], ['headphones', 'Headphones']] as const, p.soundOut, v => on.output?.(v), 'o');
  const beds = toggle('Recorded sound', v => on.beds?.(v), { row: 'sound-beds', note: 'Being tried: real recordings under the rest' });
  const outRow = row('Playing through', out.el, { row: 'sound-out', note: 'Speaker: a phone\'s own, without the lows it can\'t play' });
  const voiceNote = h('span', {});
  const voiceRow = row('Voice', null, { row: 'voice', note: voiceNote });
  // with the sound off, its volume and detail are dimmed (still there to set for when it's on)
  const dim = (v: boolean) => { vol.el.classList.toggle('off', !v); detRow.classList.toggle('off', !v); mixRow.classList.toggle('off', !v); outRow.classList.toggle('off', !v); beds.el.classList.toggle('off', !v); };
  // view and controls
  const sens = slider('Look sensitivity', { min: 0.4, max: 2.5, step: 0.1 }, v => on.sens?.(v), { row: 'sens' });
  const invert = toggle('Invert vertical look', v => on.invert?.(v), { row: 'invert' });
  const gyroNote = h('span', {}, '');
  const gyro = toggle('Look by moving the phone', async (v, box) => {
    gyroNote.textContent = '';
    const got = await on.gyro?.(v); if (v && !got) { box.checked = false; gyroNote.textContent = 'Not available on this device'; }
  }, { row: 'gyro', note: gyroNote });
  gyro.el.hidden = typeof DeviceOrientationEvent === 'undefined' || !on.gyro;
  const walk = toggle('Walk in through the station', v => on.walkIn?.(v), { row: 'walk-in', note: 'Off: start on the platform' });
  walk.el.hidden = !on.walkIn;
  const night = toggle('Pass the night quickly', v => on.nightPace?.(v), { row: 'night-pace', note: 'On sleepers: the dark between the stops runs faster' });
  night.el.hidden = !on.nightPace;
  // display
  const qual = seg('Quality', [['high', 'High'], ['low', 'Low']] as const, p.quality, v => on.quality(v), 'q');
  const full = toggle('Full screen', v => on.fullscreen?.(v), { row: 'fullscreen' });
  full.el.hidden = !on.fullscreen;
  const auto = toggle('Hide buttons when idle', v => on.autoHide?.(v), { row: 'autohide', note: 'Tap the view to bring them back' });
  // about
  const news = link("What's new", () => on.whatsNew?.open(s), { row: 'whatsnew' });
  news.hidden = !on.whatsNew;
  const credits = link('Credits', () => on.credits?.open(s), { row: 'credits', note: 'Map data and licences' });
  credits.hidden = !on.credits;
  s = sheet({ label: 'Settings', cls: 'for-settings', panel: 'settings' },
    section(null, lookRow, slot, again, report),
    section('Sound', sound.el, vol.el, mixRow, outRow, beds.el, detRow, voiceRow),
    section('View and controls', sens.el, invert.el, gyro.el, walk.el, night.el),
    section('Display', row('Quality', qual.el, { row: 'quality', note: 'Changing it reloads the page' }), full.el, auto.el),
    section('About', news, link('How much is built', COVERAGE, { row: 'coverage' }), credits, supportRow()));
  const sync = (pp: Prefs) => {
    figure.innerHTML = figureSvg(pp.avatar);
    const v = on.voice?.(); voiceNote.textContent = v ?? 'No British voice on this device: add one in its speech settings';
    sound.input.checked = pp.sound; dim(pp.sound); vol.input.value = String(pp.volume); det.set(pp.soundDetail); mix.set(pp.soundMix); out.set(pp.soundOut); beds.input.checked = pp.soundBeds;
    sens.input.value = String(pp.lookSens); invert.input.checked = pp.lookInvert; gyro.input.checked = pp.gyro; walk.input.checked = pp.walkIn; night.input.checked = pp.nightPace;
    qual.set(pp.quality); full.input.checked = pp.fullscreen; auto.input.checked = pp.autoHide;
  };
  sync(p);
  s.onEnter = () => sync(p);
  return Object.assign(s, { sync, slot });
}

/** The credits: the map data's licences, and how much is built. From the start screen, and from the settings. */
export function creditsSheet(): Sheet {
  return sheet({ label: 'Credits', cls: 'for-credits', panel: 'credits' },
    h('div', { class: 'credits-text' }, ...CREDITS.map(c => h('p', {}, c))),
    section(null, link('How much is built', COVERAGE, { row: 'coverage' }), supportRow()));
}

