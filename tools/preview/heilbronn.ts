// A dev-only page for comparing a region abroad with Stockport through the same pipeline (tools/preview/heilbronn-shots.mjs
// drives it): the page's own scene, sky, world layers and line (src/render/), fed a region's route and tiles through
// tools/preview/region-world.ts, seen from a window seat. Query: ?region=heilbronn|stockport &s=<chainage along the
// rail leg> &side=left|right|ahead &q=high|low &fov= &down=<m the gaze drops over 100 m> &at=HH:MM. Sets
// window.__settled once the tiles stop arriving.
import * as THREE from 'three';
import '../../src/ui/styles/tokens.css';
import stockportRoute from '../../src/data/routes/stockport-piccadilly.json';
import heilbronnRoute0 from '../../src/data/routes/heilbronn-approach.json';
import heilbronnTracks from '../../src/data/routes/heilbronn-approach.tracks.json';
import { withTracks } from '../../src/sim/tracks.ts';
const heilbronnRoute = withTracks(heilbronnRoute0 as unknown as RouteDef, heilbronnTracks as never);
import stockportBase from '../../src/data/terrain/base.json';
import { createScene } from '../../src/render/scene.ts';
import { Sky } from '../../src/render/sky.ts';
import { buildLine } from '../../src/render/line.ts';
import { Track } from '../../src/sim/route.ts';
import { secs } from '../../src/sim/journey.ts';
import type { RouteDef, RailLegDef } from '../../src/sim/types.ts';
import type { TerrainData } from '../../src/render/terrain.ts';
import { createRegionWorld, type RegionTiles } from './region-world.ts';

const keyOf = (path: string) => path.slice(path.lastIndexOf('/') + 1, -4);
const urls = (g: Record<string, string>) => new Map(Object.entries(g).map(([p, u]) => [keyOf(p), u]));
const REGIONS: Record<string, { route: RouteDef; credit: string; tiles: () => Promise<RegionTiles> }> = {
  stockport: {
    route: stockportRoute as unknown as RouteDef, credit: '© OpenStreetMap contributors · Contains Environment Agency information © Environment Agency',
    tiles: async () => ({ base: stockportBase as unknown as TerrainData,
      fine: urls(import.meta.glob<string>('../../src/data/terrain/fine/*.txt', { query: '?url', import: 'default', eager: true })),
      world: urls(import.meta.glob<string>('../../src/data/world/*.txt', { query: '?url', import: 'default', eager: true })) }),
  },
  heilbronn: {
    route: heilbronnRoute as unknown as RouteDef, credit: '© OpenStreetMap contributors · Datenquelle: LGL, www.lgl-bw.de, dl-de/by-2-0 (geändert)',
    tiles: async () => {
      const bases = import.meta.glob<TerrainData>('../../src/data/regions/heilbronn/terrain/base.json', { import: 'default' });
      const load = Object.values(bases)[0]; if (!load) throw new Error('no terrain for heilbronn: run node tools/de-bw-terrain.mjs');
      return { base: await load(),
        fine: urls(import.meta.glob<string>('../../src/data/regions/heilbronn/terrain/fine/*.txt', { query: '?url', import: 'default', eager: true })),
        world: urls(import.meta.glob<string>('../../src/data/regions/heilbronn/world/*.txt', { query: '?url', import: 'default', eager: true })) };
    },
  },
};

const q = new URLSearchParams(location.search), region = REGIONS[q.get('region') ?? 'heilbronn'] ?? REGIONS.heilbronn!;
const route = region.route, leg = route.legs.find(l => l.kind === 'rail') as RailLegDef, track = new Track(leg.track, route.origin);
const quality = (q.get('q') as 'high' | 'low') ?? 'high';
const canvas = document.getElementById('gl') as HTMLCanvasElement;
const parts = createScene(canvas, { quality, shadows: quality === 'high', pixelCap: 1 });
const { renderer, scene, camera } = parts;
camera.fov = +(q.get('fov') ?? 60); camera.updateProjectionMatrix();
const sky = new Sky(scene, route.date, route.origin.lat, route.origin.lon);
sky.setClock(q.has('at') ? secs(q.get('at')!) : secs(route.start) + 600);
scene.fog!.color.copy(sky.horizon); (scene.background as THREE.Color).copy(sky.horizon);

// the window seat: 1.4 m from the track's middle towards the side looked out of, the eye 2.5 m over the rail
const p = track.at(+(q.get('s') ?? 0)), side = q.get('side') ?? 'ahead';
let [dx, dz] = side === 'right' ? [-p.dz, p.dx] : side === 'left' ? [p.dz, -p.dx] : [p.dx, p.dz];
if (q.has('yaw')) { const a = +q.get('yaw')! * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); [dx, dz] = [dx * c - dz * s, dx * s + dz * c]; }
const x = p.x + (side === 'ahead' ? 0 : dx * 1.4), z = p.z + (side === 'ahead' ? 0 : dz * 1.4);

const status = document.getElementById('s')!;
if (q.has('clean')) document.body.classList.add('clean');
document.getElementById('c')!.textContent = region.credit;
const set = (k: string, v: unknown) => { (window as unknown as Record<string, unknown>)[k] = v; };
void region.tiles().then(tiles => {
  const world = createRegionWorld(route, { quality }, tiles);
  scene.add(world.group);
  const ground = { heightAt: (a: number, b: number) => world.heightAt(a, b), railLevel: (a: number, b: number) => world.railLevel(a, b) };
  void world.ready.then(() => { scene.add(buildLine(route, ground)); set('__ready', true); });
  const eye = new THREE.Vector3();
  let lastChange = performance.now(), lastStats = '', still = 0;
  const frame = () => {
    parts.resize();
    const y = world.railLevel(x, z) + +(q.get('up') ?? 2.5);
    camera.position.set(x, y, z);
    camera.lookAt(x + dx * 100, y - +(q.get('down') ?? 1), z + dz * 100);
    world.update(x, z, p.dx, p.dz);
    sky.update(camera, 0);
    parts.setSun(sky.dir, eye.set(x, y, z), sky.daylight);
    renderer.render(scene, camera);
    const st = world.stats(), str = JSON.stringify(st);
    if (str !== lastStats) { lastStats = str; lastChange = performance.now(); still = 0; } else still++;
    status.textContent = `${route.id} s=${q.get('s') ?? 0} calls ${renderer.info.render.calls} tris ${renderer.info.render.triangles} rail ${world.railLevel(x, z).toFixed(1)} ground ${world.heightAt(x, z).toFixed(1)}`;
    set('__stats', { ...st, calls: renderer.info.render.calls, tris: renderer.info.render.triangles });
    // once the tiles stop arriving (8 s and 20 frames with nothing new), stop drawing (a software renderer in the shots can't keep up with a loop)
    if (performance.now() - lastChange > 8000 && still > 20 && st.tiles > 0 && (window as unknown as Record<string, unknown>).__ready) { set('__settled', true); return; }
    requestAnimationFrame(frame);
  };
  frame();
}).catch(e => { status.textContent = String(e); console.error(e); });
