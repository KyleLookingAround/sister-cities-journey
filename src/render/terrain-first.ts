// The first slice's terrain base (src/data/terrain/base.json, Stockport to Manchester Piccadilly's LIDAR): its own
// module, so the page fetches it only for a journey that needs it (src/render/world.ts loadTerrain: a route with no
// region of its own that isn't drawn wholly by rule), not in every journey's first load. The tests and tools import it.
import baseJson from '../data/terrain/base.json';
import type { TerrainData } from './terrain.ts';

export const BASE = baseJson as TerrainData;
