// The terrain tiles' text encoding, both ways, for the tools that change a base after it's made (the sea on it,
// tools/line/junctions.mjs): heights in decimetres, each sample's difference from its neighbours' prediction in one
// character (decodeGrid in src/render/terrain.ts, encodeGrid in tools/line/terrain.mjs).
const ALPHA = []; for (let k = 35; k <= 125; k++) if (k !== 92) ALPHA.push(String.fromCharCode(k));
const INDEX = new Int16Array(128).fill(-1); ALPHA.forEach((c, i) => { INDEX[c.charCodeAt(0)] = i; });
const ESC = ALPHA[89], NONE = '!';

/** w × h decimetre values (null where none) as text. */
export function encodeGrid(v, w, h) {
  let out = '';
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = v[j * w + i];
    if (x === null) { let k = 1; while (k < 90 && i + k < w && v[j * w + i + k] === null) k++; out += NONE + ALPHA[k - 1]; i += k - 1; continue; }
    const L = i > 0 ? v[j * w + i - 1] : null, U = j > 0 ? v[(j - 1) * w + i] : null, UL = i > 0 && j > 0 ? v[(j - 1) * w + i - 1] : null;
    const pred = L !== null && U !== null && UL !== null ? L + U - UL : L !== null ? L : U !== null ? U : 0, r = x - pred;
    if (r >= -44 && r <= 44) out += ALPHA[r + 44]; else { const q = r + 131072; out += ESC + ALPHA[(q >> 12) & 63] + ALPHA[(q >> 6) & 63] + ALPHA[q & 63]; }
  }
  return out;
}
/** Text back to w × h decimetre values (null where none). */
export function decodeGrid(text, w, h) {
  const v = new Array(w * h).fill(null); let p = 0;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const ch = text.charCodeAt(p++);
    if (ch === 33) { const k = INDEX[text.charCodeAt(p++)] + 1; i += k - 1; continue; }
    const at = j * w + i, L = i > 0 ? v[at - 1] : null, U = j > 0 ? v[at - w] : null, UL = i > 0 && j > 0 ? v[at - w - 1] : null;
    const pred = L !== null && U !== null && UL !== null ? L + U - UL : L !== null ? L : U !== null ? U : 0;
    let r;
    if (INDEX[ch] === 89) { r = ((INDEX[text.charCodeAt(p)] << 12) | (INDEX[text.charCodeAt(p + 1)] << 6) | INDEX[text.charCodeAt(p + 2)]) - 131072; p += 3; }
    else r = INDEX[ch] - 44;
    v[at] = pred + r;
  }
  return v;
}
