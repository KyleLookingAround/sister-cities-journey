// The frame: lat/lon to game metres and back. x east, z south of the route's origin, y up (Three.js's axes), on a flat
// equirectangular projection about the origin, the same as The Commute's, so its tiles of buildings and terrain line
// up. Good to a few metres within ~50 km of the origin; longer routes are cut into regions (docs/DESIGN.md, The frame).
import type { LatLon } from './types.ts';

const M_PER_DEG = 111320;

export interface XZ { x: number; z: number }

export function toXZ(lat: number, lon: number, origin: LatLon): XZ {
  const kLon = M_PER_DEG * Math.cos(origin.lat * Math.PI / 180);
  return { x: (lon - origin.lon) * kLon, z: -(lat - origin.lat) * M_PER_DEG };
}

export function toLatLon(x: number, z: number, origin: LatLon): LatLon {
  const kLon = M_PER_DEG * Math.cos(origin.lat * Math.PI / 180);
  return { lat: origin.lat - z / M_PER_DEG, lon: origin.lon + x / kLon };
}
