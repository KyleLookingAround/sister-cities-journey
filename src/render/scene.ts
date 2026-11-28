// The renderer, the scene, the camera and the lights: ACES tone mapping into sRGB, antialiasing on High, the pixel
// ratio capped (lower on Low, for phones), a hemisphere light from the sky and the ground, the sun where it really is
// for the route's date, time and place (src/render/sky.ts), its shadows only on High and only round the camera, and
// distance fog the colour of the horizon, starting well out, so only the far edge of the world melts into the sky.
import * as THREE from 'three';
import { mapColor } from './palette.ts';

export interface SceneOpts { quality: 'high' | 'low'; shadows: boolean; pixelCap: number }
export interface SceneParts {
  renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera;
  sun: THREE.DirectionalLight; hemi: THREE.HemisphereLight; fog: THREE.Fog;
  /** How dark it is, 0 by day to 1 at night (the same object as the exported NIGHT): anything lit after dark (a
   *  building's windows, lamps, a train's glass) reads it as a shader uniform. src/render/weather.ts sets it. */
  night: { value: number };
  /** Place the sun (unit vector towards it) and its shadow box round a point; daylight 0 to 1 from its height. */
  setSun(dir: THREE.Vector3, at: THREE.Vector3, daylight: number): void;
  resize(): void;
  setQuality(o: SceneOpts): void;
}

/** The fog: clear to FOG_NEAR (past the world's ~2 km streaming reach it starts to soften), the far edge melted by FOG_FAR;
 *  a late-November morning that's clear-ish, so only the far distance has a little aerial perspective. */
const FOG_NEAR = 1500, FOG_FAR = 6800, FOG_FAR_LOW = 5200;
const SHADOW_BOX = 70;     // m each way round the camera that the sun's shadows cover

/** The one night uniform for the whole world: 0 by day, 1 in the dark, easing through dusk. Put it in a material's
 *  uniforms (or read .value) to light windows and lamps after dark; src/render/weather.ts sets it each frame. */
export const NIGHT = { value: 0 };

export function createScene(canvas: HTMLCanvasElement, opts: SceneOpts): SceneParts {
  // antialias can't change after the context is made: High asks for it from the start, Low draws without
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: opts.quality === 'high', powerPreference: 'high-performance', stencil: false });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.18;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  const horizon = mapColor('sky-horizon', '#d9e3ea').clone();
  scene.background = horizon.clone();
  const fog = new THREE.Fog(horizon.clone(), FOG_NEAR, opts.quality === 'high' ? FOG_FAR : FOG_FAR_LOW); scene.fog = fog;
  const camera = new THREE.PerspectiveCamera(60, 1, 0.05, 9000);
  const hemi = new THREE.HemisphereLight(mapColor('hemi-sky', '#bcd2f0'), mapColor('hemi-ground', '#6b6550'), 1.25); scene.add(hemi);
  const sun = new THREE.DirectionalLight(mapColor('sun-light', '#ffe7c4'), 2.6); scene.add(sun, sun.target);
  sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.04;
  Object.assign(sun.shadow.camera, { left: -SHADOW_BOX, right: SHADOW_BOX, top: SHADOW_BOX, bottom: -SHADOW_BOX, near: 1, far: 800 });
  const low = new THREE.Color('#ffb36b'), high = mapColor('sun-light', '#ffe7c4').clone();

  function setQuality(o: SceneOpts): void {
    renderer.setPixelRatio(Math.min(o.pixelCap, window.devicePixelRatio || 1));
    renderer.shadowMap.enabled = o.shadows; sun.castShadow = o.shadows;
    fog.far = o.quality === 'high' ? FOG_FAR : FOG_FAR_LOW;
    resize();
  }

  function setSun(dir: THREE.Vector3, at: THREE.Vector3, daylight: number): void {
    // a low November sun: warm, and weaker the lower it is
    const el = Math.max(0, dir.y);
    sun.intensity = 0.3 + 2.7 * Math.min(1, el * 5) * daylight;
    sun.color.copy(low).lerp(high, Math.min(1, el * 4.5));
    hemi.intensity = 0.55 + 1.0 * daylight;
    // the shadow box follows the camera, in whole texels so its edges don't crawl
    const texel = (2 * SHADOW_BOX) / sun.shadow.mapSize.x;
    const tx = Math.round(at.x / texel) * texel, tz = Math.round(at.z / texel) * texel;
    sun.target.position.set(tx, at.y, tz);
    sun.position.set(tx, at.y, tz).addScaledVector(dir, 400);
  }

  function resize(): void {
    const w = canvas.clientWidth || window.innerWidth, h = canvas.clientHeight || window.innerHeight, pr = renderer.getPixelRatio();
    if (canvas.width !== Math.floor(w * pr) || canvas.height !== Math.floor(h * pr)) { renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
  }
  setQuality(opts);
  return { renderer, scene, camera, sun, hemi, fog, night: NIGHT, setSun, resize, setQuality };
}
