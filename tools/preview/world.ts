// A dev-only page for looking at the world on its own (tools/preview/world-shots.mjs drives it): the world from a window
// seat's height at a point, looking one way. Query: ?lat=&lon=&look=<degrees from north, clockwise>&q=high|low&fov=
// (or ?s=<chainage along the first rail leg>&side=left|right|ahead). Sets window.__settled once the tiles stop arriving.
import * as THREE from 'three';
import route from '../../src/data/routes/stockport-piccadilly.json';
import { createWorld } from '../../src/render/world.ts';
import { toXZ } from '../../src/sim/geo.ts';
import { Track } from '../../src/sim/route.ts';
import type { RouteDef, RailLegDef } from '../../src/sim/types.ts';

const q = new URLSearchParams(location.search), def = route as unknown as RouteDef;
const leg = def.legs.find(l => l.kind === 'rail') as RailLegDef, track = new Track(leg.track, def.origin);
let x: number, z: number, dx: number, dz: number;
if (q.has('s')) {
  const p = track.at(+q.get('s')!); x = p.x; z = p.z;
  const side = q.get('side') ?? 'ahead';
  // right of travel, with x east and z south: (-dz, dx)
  [dx, dz] = side === 'right' ? [-p.dz, p.dx] : side === 'left' ? [p.dz, -p.dx] : [p.dx, p.dz];
  // a window seat: 1.4 m across from the track's middle towards the side looked out of
  if (side !== 'ahead') { x += dx * 1.4; z += dz * 1.4; }
} else {
  ({ x, z } = toXZ(+q.get('lat')!, +q.get('lon')!, def.origin));
  const a = (+(q.get('look') ?? 0)) * Math.PI / 180; dx = Math.sin(a); dz = -Math.cos(a);
}
const world = createWorld(def, { quality: (q.get('q') as 'high' | 'low') ?? 'high' });
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(1); renderer.setSize(innerWidth, innerHeight);
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene(), sky = new THREE.Color('#a9c8e4');
scene.background = sky; scene.fog = new THREE.Fog(sky, 600, 9000);
scene.add(new THREE.HemisphereLight(0xdfeeff, 0x6b6250, 1.6));
const sun = new THREE.DirectionalLight(0xfff2dd, 2.2); sun.position.set(-0.5, 0.8, 0.4); scene.add(sun);
scene.add(world.group);
const camera = new THREE.PerspectiveCamera(+(q.get('fov') ?? 60), innerWidth / innerHeight, 0.5, 12000);
const eye = () => world.railLevel(x, z) + +(q.get('up') ?? 3.2);
const status = document.getElementById('s')!;
let lastChange = performance.now(), lastStats = '';
function frame() {
  camera.position.set(x, eye(), z);
  camera.lookAt(x + dx * 100, eye() - +(q.get('down') ?? 2), z + dz * 100);
  world.update(x, z, dx, dz);
  renderer.render(scene, camera);
  const s = world.stats(), str = JSON.stringify(s);
  if (str !== lastStats) { lastStats = str; lastChange = performance.now(); }
  status.textContent = `${str} calls ${renderer.info.render.calls} tris ${renderer.info.render.triangles} rail ${world.railLevel(x, z).toFixed(1)} ground ${world.heightAt(x, z).toFixed(1)}`;
  (window as unknown as Record<string, unknown>).__stats = { ...s, calls: renderer.info.render.calls, tris: renderer.info.render.triangles };
  if (performance.now() - lastChange > 2500) (window as unknown as Record<string, unknown>).__settled = true;
  requestAnimationFrame(frame);
}
void world.ready.then(() => { (window as unknown as Record<string, unknown>).__ready = true; });
frame();
