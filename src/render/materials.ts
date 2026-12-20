// The look's shared materials and shader pieces, so a rule tuned once applies to everything drawn with it
// (docs/decisions/ADR-2026-11-28-world-by-rules.md, docs/reviews/look-2026-11-29.md):
// - LOOK: the scene's light as uniforms (the sky's fill colour and the night), set by src/render/scene.ts each frame.
// - soften(mat): the sky's soft rim round a shape's edge and a little wrap of the fill into its shaded side, so people,
//   trees and trains read as round under a low sun instead of as flat-lit facets with black undersides.
// - clumps(mat): leafy masses broken into clumps by a fixed 3D noise of where they are, so a crown reads as foliage.
// - Halos: soft round glows round lamps after dark, one instanced draw of camera-facing quads for many lamps, faded
//   by distance and night; no bloom pass, so nothing extra per frame. Low draws them too: they are cheap.
// Drawn only: nothing here changes the journey.
import * as THREE from 'three';
import { mapColor } from './palette.ts';
import { AIR, FILL, NIGHT, SELF_LIT, SELF_TINT, SURFACE, UNEXPOSE } from './scene.ts';

/** The scene's light, shared by every material that adopts the look (src/render/scene.ts sets it each frame). */
export const LOOK = {
  /** The sky's fill (the hemisphere light's sky colour times its intensity), for rims and wraps. */
  uFill: FILL,
  uNight: NIGHT,
};

/** Glass that doesn't flare: the sun's direct highlight on a pane is a faint glint, as clear glass reflects only a few
 *  per cent (the shiny metalness the panes carry for the sky's reflection made a low sun behind you a big white disc
 *  mirrored in the windscreen ahead), and none at all where the light shines through the pane towards the eye. */
export function glassy<T extends THREE.MeshStandardMaterial>(mat: T): T {
  const prev = mat.onBeforeCompile.bind(mat), prevKey = mat.customProgramCacheKey.bind(mat);
  const line = 'reflectedLight.directSpecular += irradiance * BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, material );';
  mat.onBeforeCompile = (s, r) => {
    prev(s, r);
    s.fragmentShader = s.fragmentShader.replace('#include <lights_physical_pars_fragment>', THREE.ShaderChunk.lights_physical_pars_fragment.replace(line,
      line.replace(';', ' * 0.03 * (1.0 - smoothstep(0.55, 0.9, -dot(directLight.direction, geometryViewDir)));')));
  };
  mat.customProgramCacheKey = () => prevKey() + '|glassy';
  return mat;
}

/** Add the sky's soft rim (strength `rim`) and a wrap of the fill into the shaded side (`wrap`) to a lit material. */
export function soften<T extends THREE.MeshLambertMaterial | THREE.MeshStandardMaterial>(mat: T, rim = 0.35, wrap = 0.3): T {
  const prev = mat.onBeforeCompile.bind(mat), prevKey = mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile = (s, r) => {
    prev(s, r);
    s.uniforms.uFill = LOOK.uFill;
    s.fragmentShader = 'uniform vec3 uFill;\n' + s.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{
  vec3 vE = normalize(vViewPosition);
  float ndv = clamp(abs(dot(normal, vE)), 0.0, 1.0);
  // the rim: the sky seen past the edge, lighting it softly; the wrap: some of the fill reaching round into the shade
  totalEmissiveRadiance += uFill * diffuseColor.rgb * (${rim.toFixed(3)} * pow(1.0 - ndv, 2.5) + ${wrap.toFixed(3)} * 0.25);
}`);
  };
  mat.customProgramCacheKey = () => prevKey() + `|soft${rim}/${wrap}`;
  mat.needsUpdate = true;
  return mat;
}

/** Sunbeams (crepuscular rays): bright and dark shafts fanning out from the sun, as a low sun shines through broken
 *  cloud, by the angle round the sun (about 22 broad shafts with gaps, a finer flicker, drifting slowly). Shared by the sky (src/render/sky.ts)
 *  and the haze over the land (weathered's fog), so the beams run on down over the hills. Needs uRays and uRayOff. */
export const RAYS_GLSL = /* glsl */ `uniform float uRays; uniform float uRayOff;
float rayCell(float a, float k, float off) {
  float x = (a / 6.2831853 + 0.5) * k + off, i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  float i0 = mod(i, k), i1 = mod(i + 1.0, k);
  return mix(fract(sin(i0 * 12.9898 + k) * 43758.5453), fract(sin(i1 * 12.9898 + k) * 43758.5453), f);
}
float sunRays(vec3 fd, vec3 sd) {
  vec3 u = normalize(cross(sd, vec3(0.0, 1.0, 0.0)) + vec3(1e-4, 0.0, 0.0)), v = cross(u, sd);
  float a = atan(dot(fd, v), dot(fd, u));
  // broad shafts with gaps between (a sky through broken cloud is mostly plain), a finer flicker within them
  float n = smoothstep(0.3, 0.85, rayCell(a, 22.0, uRayOff)) * 0.75 + rayCell(a, 61.0, -uRayOff * 1.7) * 0.25;
  return n;
}`;

/** The weather on a surface, by rule for every place (src/render/scene.ts SURFACE, set from src/sim/weather.ts): snow
 *  settles on what faces the sky (the ground, roofs, banks to about 60 degrees, treetops), in patches as it starts, whole
 *  once it lies deep; rain darkens the ground and the roofs; a frost greys them pale. A few instructions in the
 *  fragment shader and two varyings: no draw calls, no textures. */
export function weathered<T extends THREE.MeshLambertMaterial | THREE.MeshStandardMaterial>(mat: T, o: { steep?: boolean } = {}): T {
  if (mat.userData.weathered) return mat;
  mat.userData.weathered = true;
  const prev = mat.onBeforeCompile.bind(mat), prevKey = mat.customProgramCacheKey.bind(mat);
  const uniforms = { uSunDir: SURFACE.sunDir, uSkyGlow: SURFACE.skyGlow, uRays: SURFACE.rays, uRayOff: SURFACE.rayOff, uCloudShade: SURFACE.cloudShade, uCloudCover: SURFACE.cloudCover, uCloudOff: SURFACE.cloudOff, uSnow: SURFACE.snow, uWet: SURFACE.wet, uFrost: SURFACE.frost, uSnowCol: { value: mapColor('snow', '#eef2f6') }, uRime: { value: mapColor('frost', '#e6edf2') }, uRock: { value: mapColor('winter-rock', '#6f6a5f') } };
  mat.onBeforeCompile = (s, r) => {
    prev(s, r);
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = 'varying vec3 vWxN; varying vec3 vWxP;\n' + s.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
{
#ifdef USE_INSTANCING
  vWxN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal); vWxP = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
#else
  vWxN = normalize(mat3(modelMatrix) * objectNormal); vWxP = (modelMatrix * vec4(transformed, 1.0)).xyz;
#endif
}`);
    s.fragmentShader = `varying vec3 vWxN; varying vec3 vWxP;
uniform float uCloudShade; uniform float uCloudCover; uniform vec2 uCloudOff; uniform vec3 uSunDir; uniform vec3 uSkyGlow;
${RAYS_GLSL}
uniform float uSnow; uniform float uWet; uniform float uFrost; uniform vec3 uSnowCol; uniform vec3 uRime; uniform vec3 uRock;
// (how much snow lies on this pixel, for what's painted after it to lay it again: the crags, src/render/terrain.ts)
float gSnowLie = 0.0;
float wxHash(vec2 p) { vec3 p3 = fract(vec3(mod(p, 4096.0).xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float wxNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(wxHash(i), wxHash(i + vec2(1.0, 0.0)), f.x), mix(wxHash(i + vec2(0.0, 1.0)), wxHash(i + vec2(1.0, 1.0)), f.x), f.y); }
` + s.fragmentShader.replace('#include <specularmap_fragment>', `#include <specularmap_fragment>
if (uSnow + uWet + uFrost > 0.0) {
  float up = smoothstep(0.45, 0.85, normalize(vWxN).y);
  // (eased to its mean before a pixel covers a fifth of a cell, so wet or snowy ground far off has no lattice)
  float wfw = length(fwidth(vWxP.xz));
  float n = mix(wxNoise(vWxP.xz / 7.0), 0.5, smoothstep(1.4, 3.5, wfw)) * 0.6 + mix(wxNoise(vWxP.xz / 1.7), 0.5, smoothstep(0.34, 0.85, wfw)) * 0.4;
  diffuseColor.rgb *= 1.0 - 0.3 * uWet * up;
  diffuseColor.rgb = mix(diffuseColor.rgb, uRime, uFrost * up * (0.25 + 0.2 * n));
  // snow holds on slopes up to about 60 degrees (the railway's cut and filled banks among them), thinning to the
  // steepest crags
  float upS = smoothstep(0.22, 0.55, normalize(vWxN).y);
  float lie = clamp((uSnow * 1.5 - (1.0 - upS) * 1.2) * 1.4 - (1.0 - n) * (1.0 - uSnow) * 1.2, 0.0, 1.0) * upS;
  gSnowLie = lie * 0.92;
  diffuseColor.rgb = mix(diffuseColor.rgb, uSnowCol, gSnowLie);${o.steep ? `
  // the ground too steep to hold the snow (crags, the railway's steepest cut faces): winter rock and dead grass, not green
  diffuseColor.rgb = mix(diffuseColor.rgb, uRock * (0.85 + 0.3 * n), uSnow * (1.0 - upS) * 0.75);` : ''}
}`);
    // the clouds' shadows: patches some hundreds of metres across drifting over the land, in the sun's light only (the
    // sky's fill goes on), the sunlit ground between a touch brighter for the contrast
    s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
if (uCloudShade > 0.0) {
  vec2 cq = (vWxP.xz + uCloudOff) / 520.0;
  float cn = wxNoise(cq) * 0.65 + wxNoise(cq * 2.7 + 11.0) * 0.35;
  float under = smoothstep(0.64 - 0.3 * uCloudCover, 0.69 - 0.3 * uCloudCover, cn);
  float k = mix(1.0 + 0.3 * uCloudShade, 1.0 - 0.75 * uCloudShade, under);
  reflectedLight.directDiffuse *= k; reflectedLight.directSpecular *= k;
}`);
    // the haze glows towards the sun as the sky does (the same warm brightening, src/render/sky.ts), so the far hills
    // melt into the light against a low sun at golden hour rather than standing flat grey against it. What's drawn
    // after (the valleys' blue distance, src/render/terrain.ts skyShade) takes the same colour.
    s.fragmentShader = s.fragmentShader.replace('#include <fog_fragment>', `#ifdef USE_FOG
vec3 gFogCol = fogColor;
{ vec3 fd = normalize(vWxP - cameraPosition); float fs = max(dot(fd, uSunDir), 0.0);
  gFogCol += uSkyGlow * (pow(fs, 6.0) * 0.14 + pow(fs, 40.0) * 0.1) * (1.0 - 0.5 * clamp(fd.y, 0.0, 1.0));
  if (uRays > 0.0) gFogCol += uSkyGlow * uRays * (sunRays(fd, uSunDir) - 0.35) * pow(fs, 4.0) * 0.22; }
#define fogColor gFogCol
#endif
#include <fog_fragment>`);
  };
  mat.customProgramCacheKey = () => prevKey() + (o.steep ? '|weathered-steep' : '|weathered');
  mat.needsUpdate = true;
  return mat;
}

/** An interior lit by its own lamps (an unlit material): drawn at the brightness the exposure model gives it against the
 *  view (src/render/scene.ts SELF_LIT, docs/ART.md), tinted by the daylight in it or the lamps at night. */
export function selfLit<T extends THREE.MeshBasicMaterial>(mat: T): T {
  const prev = mat.onBeforeCompile.bind(mat), prevKey = mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile = (s, r) => {
    prev(s, r);
    s.uniforms.uSelfLit = SELF_LIT; s.uniforms.uSelfTint = SELF_TINT;
    s.fragmentShader = 'uniform float uSelfLit; uniform vec3 uSelfTint;\n' + s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= uSelfLit * uSelfTint;');
  };
  mat.customProgramCacheKey = () => prevKey() + '|selflit';
  mat.needsUpdate = true;
  return mat;
}

/** Break a leafy mass into clumps: a fixed noise of world position (two sizes) lightens and shades it. */
export function clumps<T extends THREE.MeshLambertMaterial>(mat: T, scale = 0.9, depth = 0.32): T {
  const prev = mat.onBeforeCompile.bind(mat), prevKey = mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile = (s, r) => {
    prev(s, r);
    s.vertexShader = 'varying vec3 vClumpW;\n' + s.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
#ifdef USE_INSTANCING
vClumpW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
#else
vClumpW = (modelMatrix * vec4(transformed, 1.0)).xyz;
#endif`);
    s.fragmentShader = `varying vec3 vClumpW;
float kHash(vec3 p) { vec3 p3 = fract(mod(p, 4096.0) * 0.1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
float kNoise(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(kHash(i), kHash(i + vec3(1,0,0)), f.x), mix(kHash(i + vec3(0,1,0)), kHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(kHash(i + vec3(0,0,1)), kHash(i + vec3(1,0,1)), f.x), mix(kHash(i + vec3(0,1,1)), kHash(i + vec3(1,1,1)), f.x), f.y), f.z); }
` + s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
{
  float fwK = length(fwidth(vClumpW));
  float k = kNoise(vClumpW * ${scale.toFixed(3)}) * 0.65 + kNoise(vClumpW * ${(scale * 2.7).toFixed(3)}) * 0.35;
  // clumps lit at their tops and shaded in their gaps, faded where they'd be under a pixel (no shimmer far off)
  diffuseColor.rgb *= 1.0 + (smoothstep(0.25, 0.75, k) - 0.5) * ${(depth * 2).toFixed(3)} * (1.0 - smoothstep(0.4, 2.5, fwK));
}`);
  };
  mat.customProgramCacheKey = () => prevKey() + `|clumps${scale}/${depth}`;
  mat.needsUpdate = true;
  return mat;
}

/** A soft round glow, drawn once on a canvas. */
let haloTex: THREE.Texture | null = null;
function haloTexture(): THREE.Texture {
  if (haloTex) return haloTex;
  const s = 64, cv = document.createElement('canvas'); cv.width = cv.height = s;
  const g = cv.getContext('2d');
  if (g) {
    const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.07, 'rgba(255,255,255,0.5)'); r.addColorStop(0.3, 'rgba(255,255,255,0.12)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, s, s);
  }
  haloTex = new THREE.CanvasTexture(cv); return haloTex;
}

/** The halos' material: camera-facing quads (in the vertex shader), additive, warm, up only after dark, faded out
 *  within a few metres (a lamp beside you is its lantern, not a disc of glow) and far off. One material for all. */
let haloMat: THREE.ShaderMaterial | null = null;
export function haloMaterial(): THREE.ShaderMaterial {
  if (haloMat) return haloMat;
  haloMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    uniforms: { uMap: { value: haloTexture() }, uColor: { value: mapColor('halo', '#ffc47e') }, uNight: NIGHT, uAir: AIR },
    vertexShader: /* glsl */ `
      varying vec2 vUv; varying float vA; uniform float uNight; uniform vec3 uAir;
      void main(){
        vUv = uv;
        vec4 c = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float d = -c.z, size = instanceMatrix[0][0];
        // a halo grows less than its distance (so far lamps still twinkle) and fades out far off
        // in fog or rain the glow spreads wider and softer, and shows nearer
        float s = size * mix(0.55, 1.0, smoothstep(4.0, 40.0, d)) * (1.0 + 1.3 * uAir.z);
        c.xy += position.xy * s;
        // gone close up, where you see the lantern itself rather than its glow in the air, and far off
        // and is lost in fog as anything else is, so nothing shines through it from beyond what the fog allows
        vA = uNight * smoothstep(mix(8.0, 2.0, uAir.z), mix(30.0, 10.0, uAir.z), d) * (1.0 - smoothstep(900.0, 2200.0, d))
          * (1.0 - smoothstep(uAir.x, uAir.y, d)) * mix(1.0, 0.7, uAir.z);
        gl_Position = projectionMatrix * c;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap; uniform vec3 uColor; varying vec2 vUv; varying float vA;
      void main(){ float a = texture2D(uMap, vUv).a * vA;  /* the glow is in the alpha: the canvas keeps its colour white everywhere */ if (a < 0.003) discard; gl_FragColor = vec4(uColor * a * 0.32, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  return haloMat;
}

/** A halo for each point (x, y, z triples), `size` m across: one instanced mesh, hidden by day (call `haloNight`). */
export function halos(points: ArrayLike<number>, size: number): THREE.InstancedMesh | null {
  const n = Math.floor(points.length / 3); if (!n) return null;
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), haloMaterial(), n);
  const m = new THREE.Matrix4();
  for (let k = 0; k < n; k++) { m.makeScale(size, size, size); m.setPosition(points[k * 3]!, points[k * 3 + 1]!, points[k * 3 + 2]!); mesh.setMatrixAt(k, m); }
  mesh.name = 'halos'; mesh.matrixAutoUpdate = false; mesh.renderOrder = 4; mesh.computeBoundingSphere(); mesh.visible = false;
  return mesh;
}

/** Water drawn as its own surface (a river laid level under a viaduct, src/render/world/under.ts): the same look as the
 *  cover's water (src/render/buildings.ts, docs/ART.md, Water), a dark body that takes little light and the sky as it
 *  is now in it by Schlick's fresnel (2% looking down, nearly all at a glance: the horizon's colour, which the fog
 *  follows, and the sky's fill overhead), ripples and a slow swell eased out with distance, and no sun's highlight
 *  (a Phong highlight under the twilight exposure turned a whole river white). */
export function waterSurface(o: { polygonOffset?: boolean; polygonOffsetFactor?: number; polygonOffsetUnits?: number } = {}): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ color: mapColor('cover-water', '#3c5464').clone().multiplyScalar(0.42), ...o });
  const uniforms = { uFillW: FILL, uUnexpose: UNEXPOSE, uWaterSky: { value: mapColor('water-sky', '#7d93a8') } };
  mat.onBeforeCompile = s => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = 'varying vec2 vWaterXZ;\n' + s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvWaterXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
    s.fragmentShader = `varying vec2 vWaterXZ;
uniform vec3 uFillW; uniform vec3 uWaterSky; uniform float uUnexpose;
float wsHash(vec2 p) { vec3 p3 = fract(vec3(mod(p, 4096.0).xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float wsNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(wsHash(i), wsHash(i + vec2(1.0, 0.0)), f.x), mix(wsHash(i + vec2(0.0, 1.0)), wsHash(i + vec2(1.0, 1.0)), f.x), f.y); }
` + s.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{
  vec3 up = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz), toEye = normalize(vViewPosition);
  float fwW = length(fwidth(vWaterXZ));
  float ripple = mix(wsNoise(vWaterXZ * vec2(0.35, 1.4)) * 0.6 + wsNoise(vWaterXZ * vec2(1.6, 0.5)) * 0.4, 0.5, smoothstep(0.12, 0.35, fwW));
  float swell = mix(wsNoise(vWaterXZ * vec2(0.012, 0.03)) * 0.6 + wsNoise(vWaterXZ * vec2(0.05, 0.025) + 4.0) * 0.4, 0.5, smoothstep(4.0, 10.0, fwW));
  float cosT = clamp(dot(up, toEye) + (ripple - 0.5) * 0.18, 0.0, 1.0);
  // (water isn't a mirror: its waves tilt it towards the higher, bluer sky and cap what it reflects even at a glance)
  float fres = min(0.6, 0.02 + 0.98 * pow(1.0 - cosT, 5.0));
#ifdef USE_FOG
  vec3 horizonC = fogColor;
#else
  vec3 horizonC = uWaterSky;
#endif
  totalEmissiveRadiance += mix(horizonC * uUnexpose, uFillW * 0.4, smoothstep(0.0, 0.4, cosT + 0.1)) * fres * 0.9 * (0.82 + 0.36 * swell);
}`);
  };
  mat.customProgramCacheKey = () => 'water-surface';
  return mat;
}
