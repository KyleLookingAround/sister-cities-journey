// The pure hash the world's dressing and the cover's painting share (src/render/world/dress.ts, src/render/world/cover-paint.ts).
/** A number in [0, 1) from two, the same everywhere. */
export const hash = (a: number, b: number): number => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
