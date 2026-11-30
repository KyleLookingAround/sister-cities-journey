// The shapes of src/data/coverage.json (written by tools/coverage.mjs), of a country's stations and lines
// (src/data/coverage/<ISO>.json) and of its map units (src/data/coverage-map/<ISO>.json, tools/natural-earth.mjs).
export interface Part { id: string; score: number; detail: string }
export interface Cat { id: string; score: number; parts: Part[] }
/** [id, name, kind, 1 if there's a line to ride, else 0] */
export type Icon = [string, string, string, number];
export interface Area {
  id: string; name: string; country: string; built: boolean;
  stations: number; builtStations: number; tramStops: number;
  lines: number; km: number; builtLines: number; builtKm: number; tramLines: number; tramKm: number; patterns: number;
  lat: number; lon: number; packs: string[]; icons: Icon[];
}
export interface Region { id: string; name: string; country: string; lang: string; status: string; overall: number; categories: Cat[]; lines: { id: string; name: string; km: number; mode: string; score: number }[]; facts: { stations: number; stops: number; corridors: number; km: number; terrainTiles: number; worldSquares: number; switches: number } }
export interface Planned { id: string; name: string; country: string; status: string; why: string; points: [number, number][] }
export interface Country {
  id: string; name: string; status: string; regions: string[]; planned: string[]; overall?: number; categories?: Cat[];
  areas: number; builtAreas: number; stations: number; builtStations: number; tramStops: number; lines: number; builtLines: number; tramLines: number;
  units: string[]; icons: Icon[]; bbox: [number, number, number, number] | null; shapes: boolean;
}
export interface Info { id: string; label: string; weight: number; parts: { id: string; label: string; weight: number; how: string }[] }
export interface Storage { plan: number; bytes: number; gzip: number; lines: { id: string; bytes: number; gzip: number }[]; next: { name: string; mb: number }[]; nextMb: number }
export interface Coverage {
  categories: Info[]; regions: Region[]; planned: Planned[]; countries: Country[]; areas: Area[];
  /** by country, each map unit's region (an index into areas, or -1 for none) */
  cells: Record<string, number[]>; storage: Storage; sources: string[];
}
/** A country's stations ([lat, lon, kind, area] four a station; kind 0 skeleton rail, 1 built, 2 tram or metro stop) and
 *  its lines (t: b built, T built tram or metro, s skeleton, t skeleton tram or metro; r the area; p lat, lon pairs). */
export interface Layer { stations: number[]; lines: { t: 'b' | 'T' | 's' | 't'; r: number; p: number[] }[] }
export interface Topo { iso: string; unit: number; units: [string, string, number[][]][]; arcs: number[][]; sides: number[][] }
