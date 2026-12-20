// The renderer, the scene, the camera and the lights: neutral tone mapping into sRGB, antialiasing, the pixel
// ratio capped (lower on Low, for phones), a hemisphere light from the sky and the ground, the sun where it really is
// for the route's date, time and place (src/render/sky.ts), its shadows only on High and only round the camera, and
// distance fog the colour of the horizon, starting well out, so only the far edge of the world melts into the sky.
// The grade, one rule for every place and hour (docs/reviews/look-2026-11-29.md): a warm low sun as the key and the
// sky's cool fill, the fill greyer and stronger under cloud; shadows that keep some of the sun's light (the bounce off
// everything round them), never black; after dark a faint moon and a blue sky-glow, so the ground still reads; and an
// exposure that opens up under cloud and at night, as an eye or a phone's camera does.
import * as THREE from 'three';
import { mapColor } from './palette.ts';

export interface SceneOpts { quality: 'high' | 'low'; shadows: boolean; pixelCap: number }
export interface SceneParts {
  renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera;
  sun: THREE.DirectionalLight; hemi: THREE.HemisphereLight; fog: THREE.Fog;
  /** How dark it is, 0 by day to 1 at night (the same object as the exported NIGHT): anything lit after dark (a
   *  building's windows, lamps, a train's glass) reads it as a shader uniform. src/render/weather.ts sets it. */
  night: { value: number };
  /** The weather's cloud cover, 0 to 1, which the grade reads (src/render/weather.ts sets it); the region's warmth and
   *  haze (src/render/regionlook.ts: haze 1 as a British day, under 1 the Alps' clear air, over 1 a southern summer's,
   *  which brings the fog in, src/render/weather.ts), its sun's strength and its shadows' depth (1 each a British day). */
  look: { cloud: number; warmth: number; haze: number; sun: number; shadow: number };
  /** Place the sun (unit vector towards it) and its shadow box round a point; daylight 0 to 1 from its height. */
  setSun(dir: THREE.Vector3, at: THREE.Vector3, daylight: number): void;
  resize(): void;
  setQuality(o: SceneOpts): void;
}

/** The fog: clear to FOG_NEAR, then a slow aerial perspective that sets the distance back (a kilometre off is a little
 *  hazed towards the sky), the far edge of the ~2 km world melted by FOG_FAR;
 *  a late-November morning that's clear-ish, so only the far distance has a little aerial perspective. */
const FOG_NEAR = 700, FOG_FAR = 6800, FOG_FAR_LOW = 5200;
const SHADOW_BOX = 70;     // m each way round the camera that the sun's shadows cover

/** The one night uniform for the whole world: 0 by day, 1 in the dark, easing through dusk. Put it in a material's
 *  uniforms (or read .value) to light windows and lamps after dark; src/render/weather.ts sets it each frame. */
export const NIGHT = { value: 0 };
/** How late in the night it is by the clock, 0 by the evening to 1 in the small hours (set by src/render/weather.ts):
 *  fewer windows lit as people go to bed, and back as they wake (src/render/world/facade.ts). */
export const LATE = { value: 0 };
/** The air between a light and the eye (src/render/weather.ts sets them each frame): the fog's near and far (x, y), and
 *  how thick the air is with fog or rain (z, 0 to 1), for the lights drawn without the scene's fog (halos, lamp pools). */
export const AIR = { value: new THREE.Vector3(0, 1e9, 0) };
/** The weather on the world's surfaces (src/render/materials.ts weathered), and the height moorland starts at where the
 *  camera is (src/render/terrain.ts, the style packs' `moor`, set by src/main.ts): snow lying on what faces the sky (0 to 1),
 *  the ground's wetness (0 to 1, darkening it) and the morning's frost (0 to 1); src/render/weather.ts sets them. And how
 *  blue the far hills' haze is (0 under cloud and at night, about 1 on a clear day: src/render/terrain.ts skyShade). */
export const SURFACE = { snow: { value: 0 }, wet: { value: 0 }, frost: { value: 0 }, moor: { value: 1e5 }, haze: { value: 0 }, cloudShade: { value: 0 }, cloudCover: { value: 0 }, cloudOff: { value: new THREE.Vector2() },
  /** The sun's direction and the sky's glow round it (src/render/sky.ts sets them), for the haze's glow towards the sun. */
  sunDir: { value: new THREE.Vector3(0, 1, 0) }, skyGlow: { value: new THREE.Color(0, 0, 0) },
  /** Sunbeams: how strong (0 to 1, a low sun under broken cloud) and their slow drift (src/render/sky.ts sets both). */
  rays: { value: 0 }, rayOff: { value: 0 } };
/** The sky's fill as a colour (the hemisphere light's sky colour times its intensity), for the shared materials'
 *  rims and wraps (src/render/materials.ts); set with the light each frame. */
export const FILL = { value: new THREE.Color(1, 1, 1) };
/** What a self-lit interior (a carriage, a bus, the concourse: unlit materials, src/render/materials.ts selfLit)
 *  is scaled by so the exposure opening up under cloud and at night doesn't blow it out: it keeps its own light. */
export const SELF_LIT = { value: 1 };
/** One over the exposure: the sky's colour as the background shows it (the background isn't exposed), for what reflects
 *  the sky (water, src/render/materials.ts waterSurface and the cover's water) so a reflection is never brighter than the
 *  sky it mirrors when the exposure opens up at dusk. */
export const UNEXPOSE = { value: 1 / 1.45 };
/** The colour of the light inside a self-lit interior: some of the sky's daylight through the windows by day, the warm
 *  lamps after dark (setSun). */
export const SELF_TINT = { value: new THREE.Color(1, 1, 1) };
/** How bright a self-lit interior is drawn against the view, as the exposure it gets (docs/ART.md, Light): by day a
 *  little under the outside's (the eye exposes for the bright view, so the carriage sits darker than the fields and
 *  its cream walls and ceiling don't blow out), more under cloud (the view darker, the lamps telling), and at night a
 *  little over (the eye adapted to the lit carriage, the dark outside). */
const INSIDE_DAY = 1.1, INSIDE_CLOUD = 0.22, INSIDE_NIGHT = 1.4;
/** The exposure in clear daylight; it opens up under cloud and after dark (setSun). */
const EXPOSURE = 1.45;
/** How much of the sun a shadow keeps: the light bounced in from round it. */
const SHADOW_KEEP = 0.3;

export function createScene(canvas: HTMLCanvasElement, opts: SceneOpts): SceneParts {
  // antialias (MSAA) on both: a phone's tiled GPU resolves it on the chip for little cost, far less than the extra
  // pixels a sharper ratio would need, and without it every wire, fence and roof edge crawls as the train moves
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', stencil: false });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  // the Khronos neutral tone map: keeps the paint's own hue and saturation (ACES greyed and darkened every colour,
  // the reason the days read blue-grey), rolling off only the highlights
  renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = EXPOSURE;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  const horizon = mapColor('sky-horizon', '#d9e3ea').clone();
  scene.background = horizon.clone();
  const fog = new THREE.Fog(horizon.clone(), FOG_NEAR, opts.quality === 'high' ? FOG_FAR : FOG_FAR_LOW); scene.fog = fog;
  const camera = new THREE.PerspectiveCamera(60, 1, 0.05, 9000);
  const hemi = new THREE.HemisphereLight(mapColor('hemi-sky', '#bcd2f0'), mapColor('hemi-ground', '#6b6550'), 1.25); scene.add(hemi);
  const sun = new THREE.DirectionalLight(mapColor('sun-light', '#ffe7c4'), 2.6); scene.add(sun, sun.target);
  sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.04; sun.shadow.intensity = 1 - SHADOW_KEEP;
  Object.assign(sun.shadow.camera, { left: -SHADOW_BOX, right: SHADOW_BOX, top: SHADOW_BOX, bottom: -SHADOW_BOX, near: 1, far: 800 });
  const low = mapColor('sun-light-low', '#ffb36b').clone(), high = mapColor('sun-light', '#ffe7c4').clone(), moon = mapColor('moon', '#b9c8e6').clone();
  const skyDay = mapColor('hemi-sky', '#cad8ec').clone(), groundDay = mapColor('hemi-ground', '#7a6f58').clone(), skyCloud = mapColor('hemi-cloud', '#c4cad1');
  const skyNight = mapColor('hemi-night-sky', '#5d6884'), groundNight = mapColor('hemi-night-ground', '#2c2e3a');
  const look = { cloud: 0, warmth: 0, haze: 1, sun: 1, shadow: 1 }, key = new THREE.Vector3();
  const warmTint = mapColor('grade-warm', '#ffcf9a').clone(), coolTint = mapColor('grade-cool', '#dfe9f7').clone();
  const dayTint = mapColor('cabin-day', '#ffffff').clone(), nightTint = mapColor('cabin-night', '#fff0dc').clone(), skyIn = new THREE.Color();

  function setQuality(o: SceneOpts): void {
    renderer.setPixelRatio(Math.min(o.pixelCap, window.devicePixelRatio || 1));
    renderer.shadowMap.enabled = o.shadows; sun.castShadow = o.shadows;
    fog.far = o.quality === 'high' ? FOG_FAR : FOG_FAR_LOW;
    resize();
  }

  function setSun(dir: THREE.Vector3, at: THREE.Vector3, daylight: number): void {
    const el = Math.max(0, dir.y), cloud = look.cloud, night = Math.max(0, Math.min(1, 1 - daylight * 1.35));
    // the key: the sun, warm and weaker the lower it is, mostly lost under cloud; once it's down, a faint cool moon
    // from high in the opposite sky (so nothing is lit from under the ground)
    // (the region's sun: harder in the south, softer in the north; src/render/regionlook.ts, the packs' grade.sun)
    // (each fades to nothing at the hand-over, the sun just over the horizon, so the key never steps in strength or way)
    const sunI = 2.8 * look.sun * Math.min(1, Math.max(0, el - 0.01) * 5.3) * daylight * (1 - 0.85 * cloud);
    const moonI = 0.36 * night * (1 - 0.6 * cloud) * Math.min(1, Math.max(0, (0.01 - dir.y) / 0.06));
    if (dir.y > 0.01) { key.copy(dir); sun.color.copy(low).lerp(high, Math.min(1, el * 4.5)); sun.intensity = sunI; }
    else { key.set(-dir.x, 0.75, -dir.z).normalize(); sun.color.copy(moon); sun.intensity = moonI; }
    // the fill: the sky's light, greyer and a touch stronger under cloud, blue and dim (but there) after dark
    hemi.intensity = (0.3 + 1.3 * Math.pow(daylight, 0.9)) * (1 + 0.25 * cloud) * (1 - night) + 0.36 * night;
    hemi.color.copy(skyDay).lerp(skyCloud, cloud * 0.6).lerp(skyNight, night);
    hemi.groundColor.copy(groundDay).lerp(groundNight, night);
    // the region's grade (src/render/regionlook.ts): a gentle nudge warmer or cooler, by day only
    if (look.warmth) { const t = Math.min(1, Math.abs(look.warmth)) * (1 - night), tint = look.warmth > 0 ? warmTint : coolTint; sun.color.lerp(tint, 0.28 * t); hemi.color.lerp(tint, 0.12 * t); }
    FILL.value.copy(hemi.color).multiplyScalar(hemi.intensity);
    // shadows keep more of the light under a hazy sky, where they're soft anyway
    // (and the region's shadows: deeper in the Alps' clear air, more open in the hazy south and the damp north)
    sun.shadow.intensity = Math.min(0.85, (1 - SHADOW_KEEP) * look.shadow) * (1 - 0.5 * cloud);
    // the exposure: open up under cloud and after dark, as the eye does; and in the twilight, as the light on the scene
    // (the sky's fill and what's left of the sun) falls towards night's, open up with it, so dusk still reads from
    // high over a valley, easing back to night's own exposure once it's fully dark (the lamps then carry the scene)
    const light = hemi.intensity + 0.35 * sun.intensity, adapt = Math.min(1.7, Math.max(1, Math.pow(1.1 / Math.max(0.05, light), 0.4)));
    const deep = Math.max(0, (night - 0.9) / 0.1);
    const open = (1 + 0.22 * cloud) * Math.max(1 + 0.15 * night, adapt * (1 - 0.45 * deep));
    renderer.toneMappingExposure = EXPOSURE * open;
    UNEXPOSE.value = 1 / renderer.toneMappingExposure;
    const inside = (INSIDE_DAY + INSIDE_CLOUD * cloud) * (1 - night) + INSIDE_NIGHT * night;
    SELF_LIT.value = inside / renderer.toneMappingExposure;
    skyIn.copy(FILL.value).multiplyScalar(1 / Math.max(1e-3, FILL.value.r, FILL.value.g, FILL.value.b));
    SELF_TINT.value.copy(dayTint).lerp(skyIn, 0.16 * (1 - night)).lerp(nightTint, night);
    // the shadow box follows the camera, in whole texels so its edges don't crawl
    const texel = (2 * SHADOW_BOX) / sun.shadow.mapSize.x;
    const tx = Math.round(at.x / texel) * texel, tz = Math.round(at.z / texel) * texel;
    sun.target.position.set(tx, at.y, tz);
    sun.position.set(tx, at.y, tz).addScaledVector(key, 400);
  }

  function resize(): void {
    const w = canvas.clientWidth || window.innerWidth, h = canvas.clientHeight || window.innerHeight, pr = renderer.getPixelRatio();
    if (canvas.width !== Math.floor(w * pr) || canvas.height !== Math.floor(h * pr)) { renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
  }
  setQuality(opts);
  return { renderer, scene, camera, sun, hemi, fog, night: NIGHT, look, setSun, resize, setQuality };
}
