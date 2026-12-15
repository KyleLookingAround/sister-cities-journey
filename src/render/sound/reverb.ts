// The spaces' echoes, made rather than recorded: a stereo impulse response for each kind of place (the carriage, an
// open platform, under a canopy, a train shed, a concourse, a cutting, out over a viaduct, a tunnel), built from a few
// early reflections at the distances of its walls and a tail of decaying noise that loses its treble faster than its
// bass, as real rooms do. Plain arrays here; the engine loads them into ConvolverNodes and cross-fades between them.

import type { Rand, Samples } from './noise.ts';

export type Space = 'carriage' | 'vestibule' | 'platform' | 'canopy' | 'shed' | 'concourse' | 'cutting' | 'viaduct' | 'tunnel' | 'open';

export interface SpaceShape {
  /** Seconds for the tail to fall 60 dB; seconds before it starts; the wet level sent there (0 to 1). */
  decay: number; pre: number; wet: number;
  /** Early reflections: delay (s) and level, alternately left and right. */
  early: [number, number][];
  /** How much faster the treble dies than the bass (1 the same; 3 dark); the tail's density (0 sparse to 1 smooth). */
  damp: number; density: number;
}

/** Each space, from rough sizes: a carriage 2.7 m wide with a low ceiling; a canopy a 4 m roof over the platform; a
 *  train shed a 20 m vault; a concourse a big hard hall; a cutting two near walls; a viaduct nothing near but the
 *  ground far below. */
export const SPACES: Record<Space, SpaceShape> = {
  carriage: { decay: 0.28, pre: 0.002, wet: 0.16, early: [[0.004, 0.5], [0.007, 0.4], [0.011, 0.25]], damp: 3.2, density: 1 },
  vestibule: { decay: 0.35, pre: 0.002, wet: 0.2, early: [[0.003, 0.55], [0.005, 0.45], [0.009, 0.3]], damp: 2.6, density: 1 },
  platform: { decay: 0.7, pre: 0.012, wet: 0.12, early: [[0.018, 0.3], [0.045, 0.18]], damp: 2.2, density: 0.5 },
  canopy: { decay: 1.0, pre: 0.008, wet: 0.2, early: [[0.012, 0.42], [0.024, 0.3], [0.05, 0.16]], damp: 2.0, density: 0.75 },
  shed: { decay: 2.6, pre: 0.03, wet: 0.32, early: [[0.035, 0.35], [0.06, 0.28], [0.11, 0.2]], damp: 1.6, density: 0.9 },
  concourse: { decay: 1.9, pre: 0.02, wet: 0.28, early: [[0.022, 0.38], [0.041, 0.3], [0.08, 0.2]], damp: 1.8, density: 0.95 },
  cutting: { decay: 0.6, pre: 0.006, wet: 0.2, early: [[0.011, 0.5], [0.013, 0.48], [0.03, 0.2]], damp: 2.0, density: 0.6 },
  viaduct: { decay: 1.3, pre: 0.09, wet: 0.1, early: [[0.11, 0.22], [0.2, 0.1]], damp: 2.4, density: 0.25 },
  tunnel: { decay: 1.6, pre: 0.004, wet: 0.35, early: [[0.006, 0.6], [0.009, 0.55], [0.018, 0.4]], damp: 1.4, density: 1 },
  open: { decay: 0.45, pre: 0.02, wet: 0.05, early: [[0.03, 0.12]], damp: 2.6, density: 0.3 },
};

const R: Rand = () => Math.random(); // cosmetic

/** A space's impulse response, left and right, at the sample rate; `scale` shortens the tail (Light detail). Its
 *  energy is normalised so every space sends about the same level and the wet amount alone sets how roomy it sounds. */
export function impulse(space: Space, sr: number, scale = 1, rand: Rand = R): [Samples, Samples] {
  const s = SPACES[space], len = Math.max(64, Math.round(sr * (s.pre + s.decay * scale))), out: [Samples, Samples] = [new Float32Array(len), new Float32Array(len)];
  const pre = Math.round(sr * s.pre), tail = len - pre;
  for (let c = 0; c < 2; c++) {
    const d = out[c]!;
    // the tail: noise with a falling envelope, low-passed harder as it goes (a one-pole filter whose cutoff falls)
    let lp = 0;
    for (let i = 0; i < tail; i++) {
      const t = i / sr, env = Math.pow(10, (-3 * t) / (s.decay * scale));
      const sparse = s.density >= 1 || rand() < 0.02 + s.density ** 2;
      const w = sparse ? rand() * 2 - 1 : 0;
      const k = Math.min(0.95, 0.9 * Math.pow(10, (-3 * t * (s.damp - 1)) / (s.decay * scale)) + 0.05);
      lp += k * (w - lp);
      d[pre + i] = lp * env;
    }
    // the early reflections, alternating sides
    s.early.forEach(([dt, g], k) => { const i = Math.round(sr * dt); if (i < len && (k % 2 === c || s.early.length === 1)) d[i] = d[i]! + g; });
  }
  // the same energy for every space
  let e = 0; for (const d of out) for (let i = 0; i < len; i++) e += d[i]! * d[i]!;
  const k = 1 / Math.sqrt(e / 2 || 1);
  for (const d of out) for (let i = 0; i < len; i++) d[i] = d[i]! * k;
  return out;
}
