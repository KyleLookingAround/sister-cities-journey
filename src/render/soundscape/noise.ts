// The raw material of the soundscape, as plain arrays (no Web Audio here, so the tests can measure them): pink and
// brown noise that loop without a click, of lengths that differ per layer so no two layers repeat together, and slow
// random control curves (smooth wanderings from 0 to 1) that drive swells, gusts and murmurs without the regular beat an
// oscillator would give. Randomness is cosmetic: it only shapes sound, never the journey.

export type Rand = () => number;
/** A sample array on its own (not shared) memory, as Web Audio takes. */
export type Samples = Float32Array<ArrayBuffer>;
const R: Rand = () => Math.random(); // cosmetic

/** Pink noise (equal energy per octave, softer than white: Paul Kellet's filter), peak about ±1, looping cleanly. */
export function pink(n: number, rand: Rand = R): Samples {
  const d = new Float32Array(n);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < n; i++) {
    const w = rand() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
    d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926;
  }
  return joinEnds(normalise(d, 0.9));
}

/** Brown noise (falling 6 dB an octave: a rumble), leaky so it doesn't wander off, looping cleanly. */
export function brown(n: number, rand: Rand = R): Samples {
  const d = new Float32Array(n);
  let last = 0;
  for (let i = 0; i < n; i++) { last = (last + 0.02 * (rand() * 2 - 1)) / 1.02; d[i] = last; }
  return joinEnds(normalise(removeDrift(d), 0.9));
}

/** A slow random curve from 0 to 1: random levels at random times (from half to one and a half times `every` samples
 *  apart, so the turns never fall into a grid and beat), joined with cosine easing, and back to its start at the end so
 *  it loops. Played as a control signal (into a gain's AudioParam), it wanders without a beat. */
export function wander(n: number, every: number, rand: Rand = R): Samples {
  const d = new Float32Array(n), first = rand();
  let i0 = 0, v0 = first;
  while (i0 < n) {
    let i1 = i0 + Math.max(2, Math.round(every * (0.5 + rand())));
    let v1 = rand();
    if (i1 >= n - every * 0.5) { i1 = n; v1 = first; }
    for (let i = i0; i < i1 && i < n; i++) { const e = (1 - Math.cos((Math.PI * (i - i0)) / (i1 - i0))) / 2; d[i] = v0 * (1 - e) + v1 * e; }
    i0 = i1; v0 = v1;
  }
  return d;
}

/** Take out a straight-line drift so the ends meet. */
function removeDrift(d: Samples): Samples {
  const n = d.length; if (n < 2) return d;
  const drift = d[n - 1]! - d[0]!;
  for (let i = 0; i < n; i++) d[i] = d[i]! - (drift * i) / (n - 1);
  return d;
}
/** Cross-fade the tail into the start and drop the tail, so the loop runs on from its last sample into its first
 *  as if it had never been cut: the result is `fade` samples shorter. */
export function joinEnds(d: Samples, fade = 512): Samples {
  const n = d.length, m = Math.min(fade, n >> 2);
  for (let i = 0; i < m; i++) { const a = i / m; d[i] = d[i]! * a + d[n - m + i]! * (1 - a); }
  return d.slice(0, n - m);
}
function normalise(d: Samples, to: number): Samples {
  let pk = 0; for (let i = 0; i < d.length; i++) pk = Math.max(pk, Math.abs(d[i]!));
  if (pk > 0) for (let i = 0; i < d.length; i++) d[i] = (d[i]! / pk) * to;
  return d;
}
