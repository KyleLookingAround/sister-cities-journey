// The weather and the light you can see (src/sim/weather.ts's day, src/render/sky.ts's sun): an overcast sky and
// flatter light under cloud; fog drawing the view in; rain falling round the camera as streaks, slanting with the
// train's speed (one draw call, moved in its shader, kept out of the carriage); rain on the passenger's windows, beads
// landing and drops running back along the glass at speed and down it when the train stands (a cheap shader added to
// the glass); wet platforms, darker, with puddles that hold the sky's reflection; frost on a clear cold morning. And
// the night: the scene's NIGHT uniform (src/render/scene.ts) eased from the sun's height, the lamps and the platforms
// they light glowing, a light in the carriage (and over the platform) for the people near you, the windows turning
// to mirrors of the lit carriage, the other trains' windows lit (src/render/traffic.ts). Snow: the same draw of
// streaks falls slowly as flakes where what falls is snow, and the world's surfaces (src/render/materials.ts
// weathered) take the snow lying, the wet and the frost from the weather where the train is. Drawn: changes nothing.
import * as THREE from 'three';
import { mapColor } from './palette.ts';
import { AIR, LATE, NIGHT, SURFACE, type SceneParts } from './scene.ts';
import type { Sky } from './sky.ts';
import { litMeshes } from './lit.ts';
import type { Ground } from './traffic/train.ts';
import { rainAt, type Weather } from '../sim/weather.ts';
import { toXZ } from '../sim/geo.ts';
import { PLATFORM } from '../sim/units.ts';
import type { RouteDef } from '../sim/types.ts';

/** Snowfall against rain: how much brighter each flake is, and the share of the rain's count drawn as flakes. */
const SNOW_ALPHA = 1.5, SNOW_SHARE = 0.45;
/** How fast the clouds' shadows cross the land on a still day (m/s); the wind adds to it. */
const CLOUD_DRIFT = 7;
/** How late it is by the clock (seconds after midnight, past a day too), 0 until 22:00, all of it from 01:00 to 04:30,
 *  gone again by 06:30: the night's windows going dark as people go to bed, and lit again as they get up. */
export function lateness(clock: number): number {
  const h = ((clock / 3600) % 24 + 24) % 24;
  // (the evening's ramp counted on past midnight, the morning's after it)
  return h >= 12 ? smooth(22, 25, h) : Math.min(smooth(22, 25, h + 24), 1 - smooth(4.5, 6.5, h));
}
const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

const BOX = 34;                        // m: the box of rain round the camera
const hash = (a: number, b: number) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };

/** The rain on the glass: beads landing and fading, drops running along lanes leaving a wet trail; p in metres on
 *  the glass (x along the car, front +, y up). */
const GLASS_RAIN = /* glsl */ `
uniform float uRain; uniform float uRainT; uniform float uRainV; uniform float uNight;
varying vec2 vRainP;
float rH(vec2 p){ p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
float rainBeads(vec2 p, float t, float sp){
  vec2 q = p * 30.0; vec2 id = floor(q); vec2 f = fract(q) - 0.5;
  float r = rH(id);
  if (r > uRain * 0.8 * (1.0 - 0.75 * sp)) return 0.0;
  vec2 c = vec2(rH(id + 7.1), rH(id + 3.7)) - 0.5;
  float life = fract(t * (0.04 + 0.08 * rH(id + 1.3)) + r * 9.0);
  float size = (0.1 + 0.17 * rH(id + 5.9)) * smoothstep(0.0, 0.06, life) * smoothstep(1.0, 0.8, life);
  return smoothstep(size, size * 0.5, length(f - c * 0.55));
}
float rainRuns(vec2 p, float t, float sp){
  vec2 dir = normalize(vec2(-sp * 2.6, -1.0 + 0.8 * sp));
  vec2 side = vec2(-dir.y, dir.x);
  float u = dot(p, side) * 55.0, lane = floor(u), fu = fract(u) - 0.5;
  if (rH(vec2(lane, 3.3)) > uRain * 0.5) return 0.0;
  float along = dot(p, dir);
  float speed = 0.05 + 0.08 * rH(vec2(lane, 8.1)) + sp * (0.5 + 0.9 * rH(vec2(lane, 1.7)));
  float period = 0.9 + 0.8 * rH(vec2(lane, 2.2));
  float b = (1.0 - fract((along - t * speed) / period + rH(vec2(lane, 5.5)))) * period;
  float wob = sin(along * 31.0 + lane * 1.7) * 0.14 * (1.0 - sp);
  float x = abs(fu + wob);
  float head = smoothstep(0.022, 0.006, b) * smoothstep(0.36, 0.18, x);
  float trail = smoothstep(0.28, 0.0, b) * smoothstep(0.16, 0.04, x) * 0.45;
  return max(head, trail);
}`;

export class WeatherView {
  /** How hard it's raining now (0 to 1), for the sound. */
  rain = 0;
  /** The scene's night (0 to 1), as set this frame. */
  night = 0;
  private w: Weather;
  private rainLines: THREE.LineSegments; private rainMat: THREE.ShaderMaterial; private nRain: number;
  private puddles: THREE.InstancedMesh; private puddleMat: THREE.MeshStandardMaterial;
  private lamp: THREE.PointLight;
  private glassU = { uRain: { value: 0 }, uRainT: { value: 0 }, uRainV: { value: 0 }, uNight: { value: 0 } };
  private glass: { mat: THREE.MeshStandardMaterial; color: THREE.Color; opacity: number; env: number } | null = null;
  private paint: { mat: THREE.MeshStandardMaterial; env: number }[] = [];
  private lit = new Map<string, { mat: THREE.MeshLambertMaterial; color: THREE.Color; emissive: number; kind: string }>();
  private taken = 0; private applied = { night: -1, wet: -1, frost: false };
  private carInv = new THREE.Matrix4(); private tmpV = new THREE.Vector3();
  private fogNear: number; private fogFar: number;

  constructor(private scene: THREE.Scene, private parts: SceneParts, route: RouteDef, ground: Ground, weather: Weather, env: THREE.Texture | null, quality: 'high' | 'low') {
    this.w = weather;
    this.fogNear = parts.fog.near; this.fogFar = parts.fog.far;
    // the rain: segments wrapped round the camera in the shader, each a streak along the fall seen from the train
    this.nRain = quality === 'high' ? 3200 : 1600;
    const pos = new Float32Array(this.nRain * 6), seed = new Float32Array(this.nRain * 6), end = new Float32Array(this.nRain * 2);
    for (let i = 0; i < this.nRain; i++) {
      const a = hash(i, 1), b = hash(i, 2), c = hash(i, 3);
      for (let k = 0; k < 2; k++) { seed.set([a, b, c], (i * 2 + k) * 3); end[i * 2 + k] = k; }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3)); g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
    this.rainMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: false,
      uniforms: { uCam: { value: new THREE.Vector3() }, uTime: { value: 0 }, uFall: { value: new THREE.Vector3(0, -7.5, 0) }, uTrain: { value: new THREE.Vector3() },
        uCarInv: { value: new THREE.Matrix4() }, uCarHalf: { value: new THREE.Vector3(0, 0, 0) }, uColor: { value: mapColor('rain', '#c9d3dc').clone() }, uAlpha: { value: 0.3 } },
      vertexShader: /* glsl */ `
        attribute vec3 aSeed; attribute float aEnd;
        uniform vec3 uCam; uniform float uTime; uniform vec3 uFall; uniform vec3 uTrain; uniform mat4 uCarInv; uniform vec3 uCarHalf;
        varying float vA;
        void main(){
          vec3 p = aSeed * ${BOX.toFixed(1)} + uFall * uTime * (0.8 + 0.4 * aSeed.y);
          p = mod(p - uCam + ${(BOX / 2).toFixed(1)}, ${BOX.toFixed(1)}) - ${(BOX / 2).toFixed(1)} + uCam;
          // inside the carriage, none
          vec3 l = (uCarInv * vec4(p, 1.0)).xyz;
          if (abs(l.x) < uCarHalf.x && abs(l.z) < uCarHalf.z && l.y < uCarHalf.y) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vA = 0.0; return; }
          p -= (uFall - uTrain) * 0.045 * aEnd;
          vA = 1.0 - 0.6 * aEnd;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `uniform vec3 uColor; uniform float uAlpha; varying float vA; void main(){ gl_FragColor = vec4(uColor, uAlpha * vA); }`,
    });
    this.rainLines = new THREE.LineSegments(g, this.rainMat); this.rainLines.frustumCulled = false; this.rainLines.renderOrder = 3; this.rainLines.visible = false;
    scene.add(this.rainLines);
    // the puddles: flat pools on the platforms that aren't under a roof, holding the sky
    this.puddleMat = new THREE.MeshStandardMaterial({ color: mapColor('puddle', '#55606b'), metalness: 0.9, roughness: 0.06, envMap: env, envMapIntensity: 1.2, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    const spots: THREE.Matrix4[] = [], m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    let n = 0;
    for (const [pid, pl] of Object.entries(route.places)) for (const pf of pl.platforms ?? []) {
      if (!pf.outline || pf.outline.length < 3 || pf.covered || pf.abandoned) continue;
      const poly = pf.outline.map(([la, lo]) => toXZ(la, lo, route.origin));
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const p of poly) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
      const inside = (x: number, z: number) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i]!, b = poly[j]!; if ((a.z > z) !== (b.z > z) && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) c = !c; } return c; };
      const want = Math.min(26, Math.round(Math.hypot(x1 - x0, z1 - z0) / 9));
      for (let k = 0, tries = 0; k < want && tries < want * 8; tries++) {
        const x = x0 + (x1 - x0) * hash(n + tries, pid.length + 4), z = z0 + (z1 - z0) * hash(n + tries, pid.length + 9);
        if (!inside(x, z)) continue;
        const y = ground.railLevel(x, z) + PLATFORM + 0.03, s = 0.5 + hash(n, tries) * 1.3;
        q.setFromAxisAngle(up, hash(tries, n) * 6.28);
        spots.push(m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(s, 1, s * (0.45 + hash(n, 3) * 0.5))).clone()); k++; n++;
      }
    }
    const disc = new THREE.CircleGeometry(1, 18); disc.rotateX(-Math.PI / 2);
    this.puddles = new THREE.InstancedMesh(disc, this.puddleMat, Math.max(1, spots.length));
    spots.forEach((s, i) => this.puddles.setMatrixAt(i, s)); this.puddles.count = spots.length; this.puddles.visible = false; this.puddles.renderOrder = 1;
    scene.add(this.puddles);
    // the light in the carriage after dark (or over the platform), so the people near you aren't silhouettes
    this.lamp = new THREE.PointLight(mapColor('cabin-light', '#fff3d9'), 0, 14, 2);
    scene.add(this.lamp);
    this.setWeather(weather);
  }

  setWeather(w: Weather): void { this.w = w; this.applied.wet = -1; }
  setEnv(env: THREE.Texture | null): void { this.puddleMat.envMap = env; this.puddleMat.needsUpdate = true; }

  /** The passenger's train's glass and paint: the rain runs on the one, and both stop shining with the day's sky at night. */
  hookTrain(glass: THREE.MeshStandardMaterial, paint: THREE.MeshStandardMaterial[]): void {
    this.glass = { mat: glass, color: glass.color.clone(), opacity: glass.opacity, env: glass.envMapIntensity };
    this.paint = paint.map(m => ({ mat: m, env: m.envMapIntensity }));
    const prev = glass.onBeforeCompile.bind(glass), prevKey = glass.customProgramCacheKey.bind(glass);
    glass.onBeforeCompile = (sh, r) => {
      prev(sh, r);
      Object.assign(sh.uniforms, this.glassU);
      sh.vertexShader = 'varying vec2 vRainP;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvRainP = position.xy;');
      sh.fragmentShader = GLASS_RAIN + '\n' + sh.fragmentShader.replace('#include <opaque_fragment>', `#include <opaque_fragment>
        {
          float sp = clamp(uRainV / 22.0, 0.0, 1.0);
          float m = gl_FrontFacing ? max(rainBeads(vRainP, uRainT, sp), rainRuns(vRainP, uRainT, sp)) : 0.0;
          vec3 drop = mix(vec3(0.82, 0.88, 0.95), vec3(1.0, 0.85, 0.62), uNight);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, drop * (0.55 + 0.25 * (1.0 - uNight)), m * 0.4);
          gl_FragColor.a = max(gl_FragColor.a, m * 0.42);
        }`);
    };
    glass.customProgramCacheKey = () => prevKey() + '|glass-rain';
    glass.needsUpdate = true;
  }

  /** Every frame: the light, the fog, the rain, the wet and the night. t is sim seconds (the drops' clock), speed the
   *  passenger's train (m/s), dir its heading, car its carriage (rain stays out), real the frame's real seconds. */
  update(o: { clock: number; t: number; sky: Sky; cam: THREE.Vector3; speed: number; dirX: number; dirZ: number; inside: boolean; onPlatform: boolean; car: THREE.Object3D | null; carHalf: THREE.Vector3; real: number; dark?: number }): void {
    const w = this.w, p = this.parts, dl = o.sky.daylight;
    // the night: eased from the sun's height, all of it once the sun's well down; and in a tunnel, as dark as night
    const night = Math.max(o.dark ?? 0, Math.min(1, Math.max(0, 1 - dl * 1.35))); this.night = night; NIGHT.value = night;
    LATE.value = lateness(o.clock);
    const cloud = w.kind === 'fog' ? 1 : w.cloud;
    // the light: the grade (src/render/scene.ts) dims the sun, greys the fill and opens the exposure by the cloud
    p.look.cloud = cloud;
    // the fog: as far as you can see today
    const vis = w.fog;
    // (the region's air: clearer in the Alps, hazier in a southern summer, src/render/regionlook.ts)
    const hz = Math.max(0.5, Math.min(2, p.look.haze));
    // (real fog takes light away with distance fast at first, which a straight ramp to the visibility undersells: a
    // block at 150 m in 380 m fog kept nearly all its lit windows, area review, 20 December; so the thicker the fog the
    // nearer the ramp's end, from 1.1 of the visibility in rain to half of it in thick fog (where a straight ramp to that matches real fog at 150 m), and it starts at the eye)
    const reach = 0.5 + 0.6 * Math.min(1, Math.max(0, (vis - 380) / 1500));
    p.fog.far = Math.min(this.fogFar / Math.sqrt(hz), vis * reach); p.fog.near = Math.min(this.fogNear / hz, vis < 1000 ? 0 : vis * 0.3);
    // the rain, round the camera
    // (none in a tunnel: it went on falling in front of the tunnel's wall, area review, 20 December)
    const rain = rainAt(w, o.clock) * (1 - (o.dark ?? 0)); this.rain = rain;
    AIR.value.set(p.fog.near, p.fog.far, Math.max(Math.min(1, Math.max(0, (3000 - vis) / 2600)), rain * 0.6));
    this.rainLines.visible = rain > 0.01;
    if (this.rainLines.visible) {
      const u = this.rainMat.uniforms as Record<string, { value: unknown }>;
      (u['uCam']!.value as THREE.Vector3).copy(o.cam); u['uTime']!.value = (o.clock % 3600);
      // snow falls slowly and drifts on the wind, short flakes rather than streaks; rain falls fast
      const sn = w.snow > 0.5;
      (u['uFall']!.value as THREE.Vector3).set(w.wind * (sn ? 0.25 : 0.3), sn ? -1.2 : -7.5, sn ? Math.sin(o.clock * 0.3) * 0.4 : 0);
      (u['uColor']!.value as THREE.Color).copy(sn ? mapColor('snow', '#eef2f6') : mapColor('rain', '#c9d3dc'));
      (u['uTrain']!.value as THREE.Vector3).set(o.dirX * o.speed, 0, o.dirZ * o.speed);
      if (o.car) { o.car.updateMatrixWorld(); this.carInv.copy(o.car.matrixWorld).invert(); (u['uCarInv']!.value as THREE.Matrix4).copy(this.carInv); (u['uCarHalf']!.value as THREE.Vector3).copy(o.carHalf); }
      else (u['uCarHalf']!.value as THREE.Vector3).set(0, -1e5, 0);
      // snow brighter than rain but fewer: flakes at a heavy fall's full count read as a white-out, not a snowfall
      u['uAlpha']!.value = (0.18 + 0.2 * (1 - night)) * (sn ? SNOW_ALPHA : 1);
      this.rainLines.geometry.setDrawRange(0, Math.round(this.nRain * rain * (sn ? SNOW_SHARE : 1)) * 2);
    }
    // the windows: the rain on them, and their night
    this.glassU.uRain.value = Math.max(rain * (w.snow > 0.5 ? 0.4 : 1), w.wet >= 0.5 ? w.wet * 0.15 : 0); this.glassU.uRainT.value = o.t; this.glassU.uRainV.value = o.speed; this.glassU.uNight.value = night;
    if (this.glass) {
      const gm = this.glass;
      // after dark the glass gives back a faint warm sheen of the lit carriage, but the lamps and platforms outside
      // still show through it (a dark, murky pane hid the whole view at dusk)
      gm.mat.opacity = gm.opacity + 0.1 * night; gm.mat.envMapIntensity = gm.env * (1 - 0.9 * night);
      gm.mat.color.copy(gm.color).lerp(mapColor('cabin-warm', '#fff1dc'), night * 0.5).multiplyScalar(1 - 0.3 * night);
    }
    for (const pm of this.paint) pm.mat.envMapIntensity = pm.env * (0.15 + 0.85 * Math.min(1, dl * 1.3)) * (1 - 0.4 * cloud);
    // the puddles and the wet
    const wet = w.wet;
    // the world's surfaces: snow lying, wet, frost (eased, so a change along the line comes on gradually)
    // (a big change, as at the start or after a jump, at once)
    const ease = (v: { value: number }, to: number) => { v.value = Math.abs(to - v.value) > 0.3 ? to : v.value + (to - v.value) * Math.min(1, o.real * 0.5); };
    ease(SURFACE.snow, w.cover); ease(SURFACE.wet, wet); ease(SURFACE.frost, w.frost ? 1 : 0);
    // the clouds' shadows drifting over the land (src/render/materials.ts weathered): only under broken cloud with the
    // sun up (a clear sky has none to cast, an overcast one is all shadow), blown along with the wind
    SURFACE.cloudCover.value = cloud;
    SURFACE.cloudShade.value = w.kind === 'fog' ? 0 : smooth(0.15, 0.35, cloud) * (1 - smooth(0.75, 0.95, cloud)) * Math.min(1, dl * 2) * (1 - night);
    const drift = (CLOUD_DRIFT + Math.abs(w.wind) * 1.5) * o.real;
    SURFACE.cloudOff.value.x -= drift * 0.94; SURFACE.cloudOff.value.y -= drift * 0.34;
    // the far hills' blue haze: a clear day's, gone under cloud and after dark
    SURFACE.haze.value = (1 - cloud) * Math.min(1, dl * 1.4) * (1 - night);
    this.puddles.visible = wet > 0.3 && w.cover < 0.5; this.puddleMat.opacity = Math.min(0.85, (wet - 0.3) * 1.3); this.puddleMat.envMapIntensity = 1.2 * (0.1 + 0.9 * dl);
    // the light near you after dark
    this.lamp.intensity = night * (o.inside ? 1.8 : o.onPlatform ? 2.8 : 0);
    this.tmpV.copy(o.cam); this.tmpV.y += o.inside ? 0.7 : 3.5; this.lamp.position.copy(this.tmpV);
    // lamps and the platforms they light, as the stations hand them over (src/render/lit.ts)
    if (this.taken < litMeshes.length) this.take();
    if (Math.abs(night - this.applied.night) > 0.01 || Math.abs(wet - this.applied.wet) > 0.01 || this.applied.frost !== w.frost) this.applyLit(night, wet, w.frost);
  }

  private take(): void {
    let found = false;
    for (; this.taken < litMeshes.length; this.taken++) {
      const { mat: m, kind: name } = litMeshes[this.taken]!;
      const mat = m as THREE.MeshLambertMaterial;
      if (!mat.isMeshLambertMaterial || this.lit.has(mat.uuid)) continue;
      const kind = name === 'lamps' ? 'lamp' : name;
      if (kind !== 'lamp' && mat.map && !mat.emissiveMap) { mat.emissiveMap = mat.map; mat.needsUpdate = true; }
      this.lit.set(mat.uuid, { mat, color: mat.color.clone(), emissive: mat.emissiveIntensity, kind }); found = true;
    }
    if (found) this.applied.night = -1;
  }

  private applyLit(night: number, wet: number, frost: boolean): void {
    this.applied = { night, wet, frost };
    const glow = mapColor('lamp-glow', '#ffcf8a'), rime = mapColor('frost', '#e6edf2');
    for (const l of this.lit.values()) {
      // a lamp's head glows warm, not white: the night's exposure does the rest
      if (l.kind === 'lamp') { l.mat.emissive.copy(l.color).lerp(glow, night); l.mat.emissiveIntensity = l.emissive + 1.1 * night; continue; }
      l.mat.color.copy(l.color).multiplyScalar(1 - 0.3 * wet * (l.kind === 'canopy' || l.kind === 'canopy-soffit' ? 0 : 1));
      if (frost && l.kind === 'platform-top') l.mat.color.lerp(rime, 0.22);
      l.mat.emissive.copy(glow); l.mat.emissiveIntensity = night * (l.kind === 'canopy-soffit' ? 0.28 : l.kind === 'canopy' ? 0.08 : 0.17);
    }
  }
}
