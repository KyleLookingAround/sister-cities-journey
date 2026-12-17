// The player's settings: sound on or off, its volume and detail, the drawing quality, the seat they ask for, and the journey
// last chosen (from and to, place ids in the network; made good against it by src/app/network.ts). Kept on
// the device (localStorage 'twin-towns-prefs-v1'). Quality starts Low on a phone-sized or touch-only screen and High
// otherwise. The checks set `shadows` and `sharp` off to draw the cheap way (tools/check.mjs); a player never sees those.
import { load, save } from './storage.ts';
import { DEFAULT_SEAT, type SeatPref } from '../sim/units.ts';
import { WHENS, type When } from '../sim/timeofday.ts';
import { avatarOf, DEFAULT_AVATAR, type AvatarLook } from '../sim/avatar.ts';
import { WEATHER_CHOICES, type WeatherChoice } from '../sim/weather.ts';
import { SEASON_CHOICES, type SeasonChoice } from '../sim/season.ts';

export const PREFS_KEY = 'twin-towns-prefs-v1';

export interface Prefs {
  sound: boolean;
  volume: number;            // 0 to 1
  /** Sound detail: Full, or Light for low-end phones (fewer layers, no echoes). */
  soundDetail: 'full' | 'light';
  /** The sound's mix: Calm (the default: soft and sparse) or Full (every layer). */
  soundMix: 'calm' | 'full';
  /** What the sound plays through: a phone's Speaker (the lows turned down and cut) or Headphones (the whole mix). */
  soundOut: 'speaker' | 'headphones';
  /** Recorded beds under the synthesis (on by default: the owner heard them, 12 December). */
  soundBeds: boolean;
  /** Whether the player set Recorded sound themselves (a saved off from before it was on by default isn't theirs). */
  bedsChosen?: boolean;
  quality: 'high' | 'low';
  seat: SeatPref;
  /** When to travel, and the weather: seeded, or fixed (the start screen). */
  when: When; weather: WeatherChoice;
  /** The season: the best time to visit the destination (the default), or spring, summer, autumn or winter. */
  season: SeasonChoice;
  /** Looking round: how far a swipe turns (0.4 to 2.5, 1 the usual), drag up to look up, and the phone's tilt (off). */
  lookSens: number; lookInvert: boolean; gyro: boolean;
  /** The journey last chosen on the start screen: where from and to (place ids). */
  from?: string; to?: string;
  /** The journeys chosen lately, the latest first (the picker's recent journeys and stations). */
  recent?: { from: string; to: string }[];
  /** The journeys saved on the start screen, each with the name it was given (the picker's Saved). */
  saved?: { from: string; to: string; name: string }[];
  /** The picker's filters: the countries shown (none: every country), and built in detail or outline only. */
  pickCountries?: string[]; pickTier?: 'all' | 'detail' | 'outline';
  /** The start screen's board shows the station's other trains too (All departures; off by default). */
  allDeps?: boolean;
  /** The local dates (YYYY-MM-DD) the Daily journey was ridden, for its streak (src/sim/daily.ts). */
  dailyDays?: string[];
  /** Full screen (asked for again at each Start, since a page can only go full screen when tapped), hiding the buttons after a few idle seconds, and the add-to-home-screen hint seen. */
  fullscreen: boolean; autoHide: boolean; hintSeen: boolean;
  /** The player's own look in the outside view and to other players (coat, hat, scarf, glasses, bag). */
  avatar: AvatarLook;
  /** Start at the station's entrance and walk in to the platform (on), or start on the platform. */
  walkIn: boolean;
  /** On a sleeper, the dark hours between the stops run faster (the night's pace, src/sim/pace.ts). */
  nightPace: boolean;
  /** Overrides for the checks: no shadows, one pixel per CSS pixel. */
  shadows?: boolean;
  sharp?: boolean;
}

function defaults(): Prefs {
  const small = typeof window !== 'undefined' && (Math.min(window.innerWidth, window.innerHeight) < 600 || window.matchMedia?.('(pointer: coarse)').matches);
  return { sound: true, volume: 0.5, soundDetail: small ? 'light' : 'full', soundMix: 'calm', soundOut: small ? 'speaker' : 'headphones', soundBeds: true, quality: small ? 'low' : 'high', seat: { ...DEFAULT_SEAT }, when: 'morning', weather: 'seeded', season: 'best', lookSens: 1, lookInvert: false, gyro: false, walkIn: true, nightPace: true, fullscreen: false, autoHide: false, hintSeen: false, avatar: { ...DEFAULT_AVATAR } };
}

export function loadPrefs(): Prefs {
  const d = defaults(), p = load<Partial<Prefs>>(PREFS_KEY) ?? {};
  return {
    sound: typeof p.sound === 'boolean' ? p.sound : d.sound,
    volume: typeof p.volume === 'number' ? Math.max(0, Math.min(1, p.volume)) : d.volume,
    soundDetail: p.soundDetail === 'full' || p.soundDetail === 'light' ? p.soundDetail : d.soundDetail,
    soundMix: p.soundMix === 'calm' || p.soundMix === 'full' ? p.soundMix : d.soundMix,
    soundOut: p.soundOut === 'speaker' || p.soundOut === 'headphones' ? p.soundOut : d.soundOut,
    soundBeds: p.bedsChosen && typeof p.soundBeds === 'boolean' ? p.soundBeds : d.soundBeds, bedsChosen: p.bedsChosen === true,
    quality: p.quality === 'high' || p.quality === 'low' ? p.quality : d.quality,
    seat: seatOf(p.seat),
    when: WHENS.some(w => w.id === p.when) ? p.when! : d.when,
    weather: WEATHER_CHOICES.some(([w]) => w === p.weather) ? p.weather! : d.weather,
    season: SEASON_CHOICES.some(([s]) => s === p.season) ? p.season! : d.season,
    lookSens: typeof p.lookSens === 'number' && isFinite(p.lookSens) ? Math.max(0.4, Math.min(2.5, p.lookSens)) : d.lookSens,
    lookInvert: typeof p.lookInvert === 'boolean' ? p.lookInvert : d.lookInvert,
    gyro: typeof p.gyro === 'boolean' ? p.gyro : d.gyro,
    ...(typeof p.from === 'string' ? { from: p.from } : {}),
    ...(typeof p.to === 'string' ? { to: p.to } : {}),
    ...(Array.isArray(p.saved) ? { saved: p.saved.filter(r => r && typeof r.from === 'string' && typeof r.to === 'string' && typeof r.name === 'string').slice(0, 50).map(r => ({ from: r.from, to: r.to, name: r.name.slice(0, 60) })) } : {}),
    ...(Array.isArray(p.pickCountries) ? { pickCountries: p.pickCountries.filter(c => typeof c === 'string' && /^[A-Z]{2}$/.test(c)) } : {}),
    ...(typeof p.allDeps === 'boolean' ? { allDeps: p.allDeps } : {}),
    ...(Array.isArray(p.dailyDays) ? { dailyDays: [...new Set(p.dailyDays.filter(d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)))].sort().slice(-800) } : {}),
    ...(p.pickTier === 'detail' || p.pickTier === 'outline' ? { pickTier: p.pickTier } : {}),
    ...(Array.isArray(p.recent) ? { recent: p.recent.filter(r => r && typeof r.from === 'string' && typeof r.to === 'string').slice(0, 8).map(r => ({ from: r.from, to: r.to })) } : {}),
    fullscreen: typeof p.fullscreen === 'boolean' ? p.fullscreen : d.fullscreen,
    autoHide: typeof p.autoHide === 'boolean' ? p.autoHide : d.autoHide,
    hintSeen: typeof p.hintSeen === 'boolean' ? p.hintSeen : d.hintSeen,
    avatar: avatarOf(p.avatar),
    walkIn: typeof p.walkIn === 'boolean' ? p.walkIn : d.walkIn,
    nightPace: typeof p.nightPace === 'boolean' ? p.nightPace : d.nightPace,
    ...(typeof p.shadows === 'boolean' ? { shadows: p.shadows } : {}),
    ...(typeof p.sharp === 'boolean' ? { sharp: p.sharp } : {}),
  };
}

/** A saved seat choice, each part checked, the default's where it's missing or wrong. */
function seatOf(x: unknown): SeatPref {
  const o = (x && typeof x === 'object' ? x : {}) as Partial<SeatPref>, d = DEFAULT_SEAT;
  return { side: o.side === 'left' || o.side === 'right' || o.side === 'auto' ? o.side : d.side, aisle: typeof o.aisle === 'boolean' ? o.aisle : d.aisle,
    facing: o.facing === 'backward' || o.facing === 'forward' ? o.facing : d.facing, table: typeof o.table === 'boolean' ? o.table : d.table,
    deck: o.deck === 'upper' || o.deck === 'lower' ? o.deck : d.deck };
}

export function savePrefs(p: Prefs): void { save(PREFS_KEY, p); }

/** Whether shadows are drawn, and the most pixels per CSS pixel, from the settings. */
export const wantsShadows = (p: Prefs): boolean => p.shadows ?? p.quality === 'high';
export const pixelCap = (p: Prefs): number => (p.sharp === false ? 1 : p.quality === 'high' ? 2 : 1.5);
