// The source of the heights round skeleton lines, as data (src/data/terrain/heights.json): which tiles, how a pixel
// holds a height, which zooms and whose credit. The ground's reader (src/render/tier0/dem.ts) takes everything about
// the source from here, so choosing another one is a change to the data alone (docs/decisions/
// ADR-2026-12-06-world-on-device.md, stage B). Pure: nothing here fetches.
import data from '../../data/terrain/heights.json';

export type HeightEncoding = 'terrarium' | 'mapbox';
export interface HeightSource {
  name: string;
  /** The tile URL, with {z}, {x} and {y}. */
  url: string;
  encoding: HeightEncoding;
  /** px on a side. */
  tile: number;
  /** The zoom read near the line, and the one beyond it. */
  near: number; far: number;
  /** Shown with the page's credits wherever the heights are used. */
  credit: string;
  licence: string;
  datum?: string;
  zooms?: string;
}
interface HeightsData { use: string; fallback?: string; sources: Record<string, HeightSource> }

/** The source in use (`use`), or the fallback (`fallback`, null where there's none), checked: an unknown name,
 *  encoding or tile size throws (the tests run it). */
export function heightSource(d: HeightsData = data as HeightsData, which: 'use' | 'fallback' = 'use'): HeightSource {
  const name = which === 'use' ? d.use : d.fallback ?? '', s = d.sources[name];
  if (!s) throw new Error(`heights: no source named ${name}`);
  if (s.encoding !== 'terrarium' && s.encoding !== 'mapbox') throw new Error(`heights: ${name}'s encoding ${String(s.encoding)} isn't read`);
  if (![256, 512].includes(s.tile)) throw new Error(`heights: ${name}'s tiles are ${s.tile} px (256 or 512 are read)`);
  if (!/\{z\}/.test(s.url) || !/\{x\}/.test(s.url) || !/\{y\}/.test(s.url)) throw new Error(`heights: ${name}'s url needs {z}, {x} and {y}`);
  return s;
}
/** The fallback source, or null. */
export const fallbackSource = (d: HeightsData = data as HeightsData): HeightSource | null => (d.fallback ? heightSource(d, 'fallback') : null);
/** A tile's URL. */
export const tileUrl = (s: HeightSource, z: number, x: number, y: number): string => s.url.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));
/** A pixel's height, m above the source's datum. */
export const decodeHeight = (enc: HeightEncoding, r: number, g: number, b: number): number =>
  enc === 'terrarium' ? r * 256 + g + b / 256 - 32768 : (r * 65536 + g * 256 + b) / 10 - 10000;
