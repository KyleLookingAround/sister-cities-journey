// The player's settings: sound on or off and its volume, the drawing quality, and which side's window seat. Kept on
// the device (localStorage 'twin-towns-prefs-v1'). Quality starts Low on a phone-sized or touch-only screen and High
// otherwise. The checks set `shadows` and `sharp` off to draw the cheap way (tools/check.mjs); a player never sees those.
import { load, save } from './storage.ts';

export const PREFS_KEY = 'twin-towns-prefs-v1';

export interface Prefs {
  sound: boolean;
  volume: number;            // 0 to 1
  quality: 'high' | 'low';
  seat: 'auto' | 'left' | 'right';
  /** Overrides for the checks: no shadows, one pixel per CSS pixel. */
  shadows?: boolean;
  sharp?: boolean;
}

function defaults(): Prefs {
  const small = typeof window !== 'undefined' && (Math.min(window.innerWidth, window.innerHeight) < 600 || window.matchMedia?.('(pointer: coarse)').matches);
  return { sound: true, volume: 0.7, quality: small ? 'low' : 'high', seat: 'auto' };
}

export function loadPrefs(): Prefs {
  const d = defaults(), p = load<Partial<Prefs>>(PREFS_KEY) ?? {};
  return {
    sound: typeof p.sound === 'boolean' ? p.sound : d.sound,
    volume: typeof p.volume === 'number' ? Math.max(0, Math.min(1, p.volume)) : d.volume,
    quality: p.quality === 'high' || p.quality === 'low' ? p.quality : d.quality,
    seat: p.seat === 'left' || p.seat === 'right' || p.seat === 'auto' ? p.seat : d.seat,
    ...(typeof p.shadows === 'boolean' ? { shadows: p.shadows } : {}),
    ...(typeof p.sharp === 'boolean' ? { sharp: p.sharp } : {}),
  };
}

export function savePrefs(p: Prefs): void { save(PREFS_KEY, p); }

/** Whether shadows are drawn, and the most pixels per CSS pixel, from the settings. */
export const wantsShadows = (p: Prefs): boolean => p.shadows ?? p.quality === 'high';
export const pixelCap = (p: Prefs): number => (p.sharp === false ? 1 : p.quality === 'high' ? 2 : 1.5);
