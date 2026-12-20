// The buildings' material: vertex colours, and on the walls a façade drawn in the shader from the `facade` attribute
// (u across the wall in window bays, v up it in storeys, the façade's kind, and a number for the building), so every
// window, door, shopfront and curtain wall costs no geometry and no texture. Each fades to the wall's average where a bay
// is only a few pixels across, so nothing shimmers far off. Glass reflects the sky, more at a glancing angle. After dark
// (the scene's NIGHT) a share of the windows is lit warm, each its own by a hash of its cell and building: more in flats
// and houses than in offices, every shopfront, few in a church or a mill; far off the wall glows by the lit share.
import * as THREE from 'three';
import { mapColor } from '../palette.ts';
import { LATE, NIGHT } from '../scene.ts';

/** The façades' kinds (the attribute's third number) and the bay and storey they're laid out in, metres. */
export const FACADE = {
  NONE: 0,
  HOUSE: 1,      // sash windows with sills: a house's side and back
  BANDS: 2,      // offices and flats: bands of wide windows
  CURTAIN: 3,    // a curtain wall: glass panels on a grid of mullions, a spandrel at each floor
  SHED: 4,       // cladding, ribbed, no windows
  MILL: 5,       // a mill or warehouse: tall windows close together, stone sills and lintels
  CHURCH: 6,     // tall pointed windows, far apart
  FRONT: 7,      // a house's front: a door and a window to each house below (the bay window's in front of it), windows above
  SHOP: 8,       // a shopfront and fascia below, windows above
  CLAD: 9,       // newer flats: cladding panels in two or three tones, windows set in them
  BAY: 10,       // a bay window's face: one wide window
  BLANK: 11,     // a long blank wall (12 m or more): piers every bay, a plinth and a coping, brick courses close up
} as const;
export const LAYOUT: Record<number, { across: number; storey: number }> = {
  1: { across: 3.4, storey: 2.8 }, 2: { across: 2.4, storey: 3.4 }, 3: { across: 1.5, storey: 3.6 }, 4: { across: 0.9, storey: 99 },
  5: { across: 2.6, storey: 3.5 }, 6: { across: 4.2, storey: 99 }, 7: { across: 2.4, storey: 2.8 }, 8: { across: 3.0, storey: 3.2 },
  9: { across: 2.0, storey: 3.0 }, 10: { across: 99, storey: 99 }, 11: { across: 4.5, storey: 99 },
};

/** The region's colours on the façades (src/render/regionlook.ts sets them from the style packs as the train moves:
 *  the doors' paints, the window frames, shutters and their share, window boxes in summer and their flowers), shared
 *  by every façade material; the tokens' colours until a region says otherwise. */
export const FACADE_LOOK = {
  uDoorA: { value: new THREE.Color() }, uDoorB: { value: new THREE.Color() }, uDoorC: { value: new THREE.Color() }, uDoorD: { value: new THREE.Color() },
  uFrame: { value: new THREE.Color() }, uShutterA: { value: new THREE.Color() }, uShutterB: { value: new THREE.Color() }, uShutters: { value: 0 },
  uBoxes: { value: 0 }, uFlowerA: { value: new THREE.Color() }, uFlowerB: { value: new THREE.Color() },
};
let lookReady = false;
/** The tokens' colours for the façades' paints (before any region's). */
export function facadeDefaults(): { doors: THREE.Color[]; frame: THREE.Color; shutters: THREE.Color[]; flowers: THREE.Color[] } {
  return {
    doors: [mapColor('bld-door-a', '#24272c'), mapColor('bld-door-b', '#2e3f5e'), mapColor('bld-door-c', '#2f4a3a'), mapColor('bld-door-d', '#6b2b2b')],
    frame: mapColor('bld-frame', '#e4e0d6'), shutters: [mapColor('bld-shutter-a', '#5d7f95'), mapColor('bld-shutter-b', '#4f6f4f')],
    flowers: [mapColor('bld-flower-a', '#d2384a'), mapColor('bld-flower-b', '#f0f0e8')],
  };
}
function initLook(): void {
  if (lookReady) return; lookReady = true;
  const d = facadeDefaults(), L = FACADE_LOOK;
  L.uDoorA.value.copy(d.doors[0]!); L.uDoorB.value.copy(d.doors[1]!); L.uDoorC.value.copy(d.doors[2]!); L.uDoorD.value.copy(d.doors[3]!);
  L.uFrame.value.copy(d.frame); L.uShutterA.value.copy(d.shutters[0]!); L.uShutterB.value.copy(d.shutters[1]!); L.uFlowerA.value.copy(d.flowers[0]!); L.uFlowerB.value.copy(d.flowers[1]!);
}

export function facadeMaterial(): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const c = (name: string, fb: string) => ({ value: mapColor(name, fb) });
  initLook();
  const uniforms = {
    uGlass: c('bld-window', '#2a323c'), uSky: c('bld-window-sky', '#8ea3b5'), uGlassSky: c('bld-glass-sky', '#b4c6d6'), ...FACADE_LOOK,
    uLintel: c('bld-lintel', '#cbbfa6'), uFascia: c('bld-fascia', '#2f3337'), uMullion: c('bld-mullion', '#39414a'), uSpandrel: c('bld-spandrel', '#47525d'),
    uCladA: c('bld-clad-a', '#cfcbc1'), uCladB: c('bld-clad-b', '#8e908c'), uCladC: c('bld-clad-c', '#a7653f'),
    uLit: c('bld-window-lit', '#ffc978'), uLitCool: c('bld-window-lit-cool', '#e9eef2'), uNight: NIGHT, uLate: LATE,
  };
  mat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = 'attribute vec4 facade;\nvarying vec4 vFacade;\nvarying vec3 vFacadeW;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvFacade = facade;\nvFacadeW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = `varying vec4 vFacade; varying vec3 vFacadeW;
uniform vec3 uGlass; uniform vec3 uSky; uniform vec3 uFrame; uniform vec3 uGlassSky;
uniform vec3 uDoorA; uniform vec3 uDoorB; uniform vec3 uDoorC; uniform vec3 uDoorD;
uniform vec3 uShutterA; uniform vec3 uShutterB; uniform float uShutters; uniform float uBoxes; uniform vec3 uFlowerA; uniform vec3 uFlowerB;
uniform vec3 uLit; uniform vec3 uLitCool; uniform float uNight; uniform float uLate;
uniform vec3 uLintel; uniform vec3 uFascia; uniform vec3 uMullion; uniform vec3 uSpandrel; uniform vec3 uCladA; uniform vec3 uCladB; uniform vec3 uCladC;
float fHash(vec3 p) { vec3 p3 = fract(mod(p, 4096.0) * 0.1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
float fHash2(vec2 p) { vec3 p3 = fract(vec3(mod(p, 4096.0).xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
// the lit windows far off, too small to draw one by one: grouped into blocks of 2, 4, 8... windows each side, as many as
// keep a block a couple of pixels across, each lit or not by the share's odds (blended between two sizes, so nothing
// pops), so a far wall is dark with points and patches of light, not the lit windows' mean spread over it as a glow
float farLit(vec2 c, float fwc, float seed, float share) {
  float L = clamp(log2(max(fwc, 1e-4) / 0.3), 0.0, 5.0), n0 = floor(L), t = L - n0;
  float a = step(fHash2(floor(c / exp2(n0)) * 1.37 + vec2(seed * 3.1 + n0 * 7.3, seed * 0.7) + 17.0), share);
  float b = step(fHash2(floor(c / exp2(n0 + 1.0)) * 1.37 + vec2(seed * 3.1 + n0 * 7.3 + 7.3, seed * 0.7) + 17.0), share);
  return mix(a, b, t);
}
float fNoise(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(fHash(i), fHash(i + vec3(1,0,0)), f.x), mix(fHash(i + vec3(0,1,0)), fHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(fHash(i + vec3(0,0,1)), fHash(i + vec3(1,0,1)), f.x), mix(fHash(i + vec3(0,1,1)), fHash(i + vec3(1,1,1)), f.x), f.y), f.z); }
/** 1 inside the box lo..hi of a cell, soft by e. */
vec2 fBox(vec2 f, vec2 lo, vec2 hi, vec2 e) { return smoothstep(lo - e, lo + e, f) - smoothstep(hi - e, hi + e, f); }
` + shader.fragmentShader
      .replace('void main() {', 'void main() {\n  float gGlass = 0.0; vec3 gLit = vec3(0.0);')
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  // (the seed and kind are the same at every vertex of a face, but come through the interpolation a hair off)
  float kind = floor(vFacade.z + 0.5), seed = floor(vFacade.w + 0.5);
  // weathering: a soft mottle over every wall and roof, fading out where it would be under a pixel
  float fwW = length(fwidth(vFacadeW));
  float mottle = mix((fNoise(vFacadeW * 0.35) - 0.5) * 0.7 + (fNoise(vFacadeW * 1.7) - 0.5) * 0.3, 0.0, smoothstep(0.5, 3.0, fwW));
  diffuseColor.rgb *= 1.0 + mottle * 0.14;
  // a roof (no façade) a shade lighter or darker than the next building's: slates and tiles weather apart
  if (kind < 0.5 && seed > 0.5) diffuseColor.rgb *= mix(0.9, 1.08, fHash2(vec2(seed, 31.0)));
  // a pitched roof's courses close up: slates or tiles in rows up the slope (a row every 13 cm of rise), each a touch
  // lighter or darker, their joints staggered row to row; gone before a pixel covers a course
  if (kind < 0.5) {
    vec3 nV = normalize(vNormal), upV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
    float ny = dot(nV, upV), pitched = smoothstep(0.35, 0.55, ny) * (1.0 - smoothstep(0.93, 0.98, ny));
    float fwY = length(fwidth(vFacadeW.y)), roofN = (1.0 - smoothstep(0.03, 0.065, fwY)) * pitched;
    if (roofN > 0.0) {
      vec3 nW = normalize((vec4(nV, 0.0) * viewMatrix).xyz);
      vec2 along = normalize(vec2(-nW.z, nW.x) + 1e-5);
      float row = vFacadeW.y / 0.13, t = dot(vFacadeW.xz, along) / 0.3 + 0.5 * mod(floor(row), 2.0);
      float course = smoothstep(0.82, 0.95, fract(row)), joint = smoothstep(0.9, 0.97, fract(t)) * (1.0 - course);
      float tone = fHash2(vec2(floor(t), floor(row)) + seed) - 0.5;
      diffuseColor.rgb *= 1.0 + roofN * (tone * 0.12 - course * 0.22 - joint * 0.12);
    }
  }
  if (kind > 0.5) {
    vec2 c = vFacade.xy, f = fract(c), id = floor(c), fw = fwidth(c);
    // darker towards the foot of the wall (the ground's shade, the grime); a bay window's own face less so
    diffuseColor.rgb *= mix(kind > 9.5 ? 0.9 : 0.74, 1.0, smoothstep(0.0, 0.9, vFacade.y));
    float near = 1.0 - smoothstep(0.18, 0.45, max(fw.x, fw.y));
    float h = fHash2(id + seed * 13.1 + kind * 4.13);
    vec3 glass = mix(uGlass, uSky, 0.15 + 0.45 * h * h);
    // after dark: the share of this kind's windows lit, and whether this one is (its own hash, not the glass's)
    float share = kind < 1.5 ? 0.42 : kind < 2.5 ? 0.38 : kind < 3.5 ? 0.3 : kind < 4.5 ? 0.0 : kind < 5.5 ? 0.22 : kind < 6.5 ? 0.25 : kind < 7.5 ? 0.42 : kind < 8.5 ? 0.35 : kind < 9.5 ? 0.45 : 0.55;
    // (fewer as the night goes on: a fifth of them still lit in the small hours, the rest back by the morning)
    share *= 1.0 - 0.8 * uLate;
    float hl = fHash2(id * 1.37 + vec2(seed * 3.1, seed * 0.7) + 17.0);
    float isLit = step(hl, share);
    vec3 litC = (kind > 1.5 && kind < 3.5 ? mix(uLitCool, uLit, step(0.6, fract(hl * 7.0))) : uLit) * (0.6 + 0.6 * fract(hl * 13.0));
    vec2 e = max(fw, vec2(0.002));
    vec3 wall = diffuseColor.rgb;
    float storey0 = 1.0 - step(1.0, c.y);
    vec2 lo = vec2(0.3, 0.32), hi = vec2(0.7, 0.8);
    // a house's windows by its own era (a hash of the building, and of each house along a terrace's front): tall sashes,
    // wide casements, or a modern picture window, each a little larger or smaller than the next house's; the seed's low
    // bits say the house's era by its form (src/render/world/dress.ts): a terrace mostly sashes, a semi mostly casements
    float hh = kind > 6.5 && kind < 7.5 ? fHash2(vec2(floor(id.x / 2.0), seed) + 3.7) : fHash2(vec2(seed, 21.0));
    float formEra = mod(seed, 4.0);
    vec2 cut = formEra < 0.5 ? vec2(0.5, 0.82) : formEra < 1.5 ? vec2(0.8, 0.95) : vec2(0.15, 0.85);
    float era = hh < cut.x ? 0.0 : hh < cut.y ? 1.0 : 2.0, jit = fHash2(vec2(seed, 23.0)) - 0.5;
    if (kind < 1.5 || (kind > 6.5 && kind < 7.5)) {
      if (era < 0.5) { lo = vec2(0.31, 0.27); hi = vec2(0.69, 0.84); }
      else if (era < 1.5) { lo = vec2(0.2, 0.34); hi = vec2(0.8, 0.8); }
      else { lo = vec2(0.14, 0.38); hi = vec2(0.86, 0.78); }
      lo.x -= jit * 0.06; hi.x += jit * 0.06; hi.y += jit * 0.04;
      // each house's brick or render a shade off its neighbour's
      wall *= mix(0.93, 1.06, hh);
    }
    else if (kind < 2.5) { lo = vec2(0.1, 0.3); hi = vec2(0.9, 0.78); }
    else if (kind < 3.5) { lo = vec2(0.035, 0.0); hi = vec2(0.965, 1.0); }
    else if (kind < 4.5) { lo = vec2(0.45, 0.0); hi = vec2(0.55, 1.0); }
    else if (kind < 5.5) { lo = vec2(0.27, 0.2); hi = vec2(0.73, 0.84); }
    else if (kind < 6.5) { lo = vec2(0.37, 0.18); hi = vec2(0.63, 0.8); }
    else if (kind < 7.5) { lo = vec2(0.2, 0.3); hi = vec2(0.8, 0.82); }
    else if (kind < 8.5) { if (storey0 > 0.5) { lo = vec2(0.05, 0.04); hi = vec2(0.95, 0.7); } else { lo = vec2(0.28, 0.3); hi = vec2(0.72, 0.8); } }
    else if (kind < 9.5) { lo = vec2(0.16, 0.24); hi = vec2(0.66, 0.86); }
    else if (kind > 10.5) { lo = vec2(2.0); hi = vec2(2.0); }
    else { lo = vec2(0.1, 0.18); hi = vec2(0.9, 0.86); }
    vec2 inside = fBox(f, lo, hi, e);
    float win = inside.x * inside.y;
    if (kind > 3.5 && kind < 4.5) {
      // cladding: a rib each bay, lit one side and shaded the other
      float rib = smoothstep(0.0, 0.18, f.x) * (1.0 - smoothstep(0.82, 1.0, f.x));
      vec3 clad = mix(wall * 0.93, wall * mix(0.8, 1.08, rib), near);
      // what reads from the line when the ribs are gone (a depot's or a warehouse's long side): a stanchion every
      // seventh rib (about 6 m), a brick dado along the foot and an eaves band, each kept till it's under a pixel
      float bay = c.x / 7.0, bw = max(fwidth(bay), 0.002), sF = fract(bay);
      float post = (1.0 - smoothstep(0.045, 0.045 + bw * 1.5, sF)) + smoothstep(0.955 - bw * 1.5, 0.955, sF);
      float postN = 1.0 - smoothstep(0.08, 0.3, bw);
      float dado = 1.0 - smoothstep(0.14 - e.y * 0.2, 0.14 + e.y * 0.2, c.y);
      clad = mix(clad, wall * 0.6, post * postN);
      // the panels between a touch lighter at their middle (the light across a slightly bowed sheet)
      clad *= 1.0 + 0.05 * (1.0 - abs(sF - 0.5) * 2.0) * postN;
      clad = mix(clad, mix(wall, vec3(0.42, 0.25, 0.19), 0.7), dado * 0.85);
      clad = mix(clad, wall * 0.5, smoothstep(0.9, 0.93, c.y));
      diffuseColor.rgb = clad;
    } else if (kind > 2.5 && kind < 3.5) {
      // a curtain wall: each panel a touch different, a spandrel at each floor, the mullions
      float span = 1.0 - smoothstep(0.13 - e.y, 0.13 + e.y, f.y);
      vec3 pane = mix(wall * 0.55, mix(wall, uSky, 0.35), h * 0.6) * mix(0.92, 1.06, fHash2(vec2(id.y, seed)));
      vec3 cw = mix(mix(uMullion, pane, win), uSpandrel, span * win);
      diffuseColor.rgb = mix(mix(wall * 0.8, uMullion, 0.12), cw, near * 0.85 + 0.15);
      gGlass = win * (1.0 - span) * 0.85;
      gLit = litC * mix(farLit(c, max(fw.x, fw.y), seed, share) * 0.75, isLit * win * (1.0 - span), near);
    } else {
      // the glass, and its frame
      vec2 lo2 = lo + vec2(0.035, 0.03), hi2 = hi - vec2(0.035, 0.03);
      vec2 in2 = fBox(f, lo2, hi2, e);
      vec3 fr = kind > 5.5 && kind < 6.5 ? wall * 0.7 : uFrame;
      vec3 g = kind > 5.5 && kind < 6.5 ? uGlass * 0.85 : glass;
      float paneIn = in2.x * in2.y, pane = 1.0;
      // a church's window comes to a point
      if (kind > 5.5 && kind < 6.5) {
        float wdt = (hi.x - lo.x) * 0.5, top = hi.y - wdt * 1.2, dx = abs(f.x - 0.5) / wdt;
        float arch = 1.0 - smoothstep(-e.y, e.y, f.y - (top + wdt * 1.2 * (1.0 - dx * dx)));
        win *= f.y > top ? arch : 1.0; paneIn *= f.y > top ? arch : 1.0;
      }
      vec3 framed = mix(mix(wall, fr, 0.75), g, paneIn);
      // the glazing bars of a house's window: a sash's meeting rail across the middle, a casement's mullion down it
      if ((kind < 1.5 || (kind > 6.5 && kind < 7.5)) && era < 1.5) {
        float mid = era < 0.5 ? 0.5 * (lo2.y + hi2.y) : 0.5 * (lo2.x + hi2.x), at = era < 0.5 ? f.y : f.x, ee = era < 0.5 ? e.y : e.x;
        float bar = (smoothstep(mid - 0.018 - ee, mid - 0.018 + ee, at) - smoothstep(mid + 0.018 - ee, mid + 0.018 + ee, at)) * paneIn;
        framed = mix(framed, fr, bar * near);
      }
      // stone sills under houses' windows, sills and lintels in a mill
      if (kind < 1.5 || (kind > 6.5 && kind < 7.5) || kind > 8.5) {
        float sill = (smoothstep(lo.y - 0.06 - e.y, lo.y - 0.06 + e.y, f.y) - smoothstep(lo.y - e.y, lo.y + e.y, f.y)) * inside.x;
        framed = mix(framed, uFrame * 0.9, sill * (1.0 - win)); win = max(win, sill);
        // and over an older house's window a stone lintel (a brick arch read as one at this size)
        if (kind < 7.5 && era < 0.5) {
          float lin = (smoothstep(hi.y - e.y, hi.y + e.y, f.y) - smoothstep(hi.y + 0.07 - e.y, hi.y + 0.07 + e.y, f.y)) * fBox(f, lo - vec2(0.03, 0.0), hi + vec2(0.03, 0.0), e).x;
          framed = mix(framed, uLintel, lin * (1.0 - win)); win = max(win, lin);
        }
      } else if (kind > 4.5 && kind < 5.5) {
        float band = (smoothstep(lo.y - 0.05 - e.y, lo.y - 0.05 + e.y, f.y) - smoothstep(lo.y - e.y, lo.y + e.y, f.y)) + (smoothstep(hi.y - e.y, hi.y + e.y, f.y) - smoothstep(hi.y + 0.06 - e.y, hi.y + 0.06 + e.y, f.y));
        float sl = band * fBox(f, lo - vec2(0.03, 0.0), hi + vec2(0.03, 0.0), e).x;
        framed = mix(framed, uLintel, sl * (1.0 - win)); win = max(win, sl);
      }
      // the region's shutters beside a house's windows (a share of buildings), and window boxes in summer under them
      if ((kind < 1.5 || (kind > 6.5 && kind < 7.5 && storey0 < 0.5) || (kind > 1.5 && kind < 2.5)) && near > 0.01) {
        float hb = fHash2(vec2(seed, 11.0));
        if (hb < uShutters && kind < 7.5 && abs(kind - 2.0) > 0.5) {
          float sw = 0.13;
          vec2 sL = fBox(f, vec2(lo.x - sw, lo.y), vec2(lo.x - 0.01, hi.y), e), sR = fBox(f, vec2(hi.x + 0.01, lo.y), vec2(hi.x + sw, hi.y), e);
          float sh = (sL.x + sR.x) * sL.y;
          // louvres: thin darker slats across each leaf
          vec3 sc = (fHash2(vec2(seed, 5.0)) < 0.5 ? uShutterA : uShutterB) * mix(0.82, 1.0, step(0.35, fract(f.y * 22.0)));
          framed = mix(framed, sc, sh); win = max(win, sh);
        }
        if (fHash2(vec2(seed, 13.0) + id * 0.01) < uBoxes) {
          vec2 bx = fBox(f, vec2(lo.x - 0.02, lo.y - 0.14), vec2(hi.x + 0.02, lo.y - 0.05), e);
          vec2 fl = fBox(f, vec2(lo.x, lo.y - 0.06), vec2(hi.x, lo.y + 0.06), e);
          float dots = step(0.45, fNoise(vec3(c * vec2(38.0, 30.0), seed)));
          vec3 flower = mix(mix(uFlowerA, uFlowerB, step(0.6, fNoise(vec3(c * 9.0, seed + 3.0)))), vec3(0.22, 0.42, 0.2), 1.0 - dots);
          float box = bx.x * bx.y, flw = fl.x * fl.y * (0.55 + 0.45 * dots);
          framed = mix(mix(framed, vec3(0.32, 0.26, 0.22), box), flower, flw); win = max(win, max(box, flw));
        }
      }
      // a house's front: below, a door to each house (paired at the party walls), its paint the household's own
      if (kind > 6.5 && kind < 7.5 && storey0 > 0.5) {
        float house = floor(id.x / 2.0), within = mod(id.x, 2.0), doorAt = mod(house, 2.0);
        if (abs(within - doorAt) < 0.5) {
          vec2 dIn = fBox(f, vec2(0.24, 0.0), vec2(0.76, 0.82), e), dIn2 = fBox(f, vec2(0.3, 0.0), vec2(0.7, 0.7), e);
          float k = fHash2(vec2(house, seed));
          vec3 paint = k < 0.3 ? uDoorA : k < 0.5 ? uDoorB : k < 0.68 ? uDoorC : k < 0.82 ? uDoorD : uFrame * 0.95;
          // the fanlight over it, then the door
          vec3 door = mix(mix(wall, uFrame, 0.7), f.y > 0.72 ? glass : paint, dIn2.x * (f.y > 0.72 ? fBox(f, vec2(0.3, 0.73), vec2(0.7, 0.79), e).y : dIn2.y));
          framed = door; win = dIn.x * dIn.y; pane = 0.0;
        }
      }
      // a shop: the fascia over its window, the sign's colour its own
      if (kind > 7.5 && kind < 8.5 && storey0 > 0.5) {
        float fas = fBox(f, vec2(-0.1, 0.76), vec2(1.1, 0.95), e).y;
        vec3 sign = mix(uFascia, mix(uDoorB, uDoorD, step(0.5, fHash2(vec2(seed, 3.0)))), step(0.55, fHash2(vec2(seed, 7.0))));
        framed = mix(framed, sign, fas * (1.0 - win)); win = max(win, fas);
        isLit = 1.0; pane = 1.0 - fas;
      }
      // newer flats: their cladding panels
      if (kind > 8.5 && kind < 9.5) {
        float t = fHash2(vec2(floor(id.x / 2.0) + id.y * 3.0, seed));
        vec3 clad = t < 0.45 ? uCladA : t < 0.8 ? uCladB : uCladC;
        wall = mix(wall, clad * mix(0.92, 1.04, fHash2(id + 0.5)), 0.85);
        framed = mix(wall, framed, win);
      }
      float area = (hi.x - lo.x) * (hi.y - lo.y);
      vec3 far = mix(wall, glass, area * 0.55);
      diffuseColor.rgb = mix(far, mix(wall, framed, win), near);
      gGlass = win * near * 0.3;
      // a lit room isn't a flat panel: brightest up under its ceiling light and in its middle, dimmer to the frame
      vec2 rq = (f - 0.5 * (lo + hi)) / max(hi - lo, vec2(0.05));
      float room = (1.0 - 0.6 * smoothstep(0.1, 0.62, length(rq * vec2(1.0, 0.85)))) * (0.8 + 0.4 * clamp(rq.y + 0.5, 0.0, 1.0));
      gLit = litC * mix(area * 0.9 * farLit(c, max(fw.x, fw.y), seed, share), isLit * paneIn * pane * room, near);
      // a long blank wall: a pier at each bay's edge (lit one side, shaded the other), a darker plinth, a lighter coping,
      // and close up the brick courses; each eased out with distance so none shimmers
      if (kind > 10.5) {
        // (the piers by where the wall is in the world, 4.5 m apart along it, so they run on across an outline's short edges)
        vec3 nWb = normalize((vec4(normalize(vNormal), 0.0) * viewMatrix).xyz);
        float tb = dot(vFacadeW.xz, normalize(vec2(-nWb.z, nWb.x) + 1e-5)) / 4.5, fb = fract(tb), eb = max(fwidth(tb), 0.002);
        float pw = 0.07, pier = (1.0 - smoothstep(pw - eb, pw + eb, fb)) + smoothstep(1.0 - pw - eb, 1.0 - pw + eb, fb);
        float pierN = 1.0 - smoothstep(0.08, 0.25, eb);
        vec3 bw = wall * mix(1.0, mix(1.08, 0.86, step(0.5, fb)), pier * pierN);
        float plinth = 1.0 - smoothstep(0.06 - e.y, 0.06 + e.y, f.y), coping = smoothstep(0.95 - e.y, 0.95 + e.y, f.y);
        bw = mix(bw, wall * 0.78, plinth); bw = mix(bw, uLintel * 0.95, coping);
        float fwY = length(fwidth(vFacadeW.y));
        float course = (1.0 - smoothstep(0.02, 0.045, fwY)) * smoothstep(0.78, 0.9, fract(vFacadeW.y / 0.075));
        bw *= 1.0 - 0.12 * course;
        diffuseColor.rgb = bw;
      }
    }
  }
}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
if (gGlass > 0.01) {
  // the sky in the glass: more at a glancing angle, and more from the upper floors' clear view
  vec3 up = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz), toEye = normalize(vViewPosition);
  float fres = 0.15 + 0.85 * pow(1.0 - clamp(abs(dot(normal, toEye)), 0.0, 1.0), 2.0);
  totalEmissiveRadiance += uGlassSky * gGlass * fres * 0.55 * (0.8 + 0.2 * clamp(dot(normal, up) + 0.5, 0.0, 1.0)) * (1.0 - 0.9 * uNight);
}
totalEmissiveRadiance += gLit * uNight * 1.5;`);
  };
  mat.customProgramCacheKey = () => 'facade10';
  return mat;
}
