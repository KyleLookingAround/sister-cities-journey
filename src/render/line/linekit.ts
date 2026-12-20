// The line's shared kit for src/render/line/line.ts, stations.ts and landmarks.ts: the materials (colours from the tokens,
// through palette.ts) and the small textures painted on canvases (ballast and the track bed, brick, concrete, tactile
// paving, coping), a geometry builder that collects triangles into one buffer, and the frame along a track. Nothing
// here changes the journey; the textures' speckle uses Math.random, cosmetic only.
import * as THREE from 'three';
import type { BuildStyle } from '../../sim/packs.ts';
import { mapColor } from '../palette.ts';
import type { RailLegDef, RouteDef } from '../../sim/types.ts';
import type { Track } from '../../sim/route.ts';
import type { EndKind } from '../../sim/tracks.ts';

/** The line's measures, m (the real ones, from memory of UK practice unless said). */
export const M = {
  gauge: 1.435,          // standard gauge, between the rails' inner faces
  railHead: 0.072,       // a flat-bottom rail's head, width
  railH: 0.159,          // its height (UIC60-like)
  railFoot: 0.15,
  sleeperLen: 2.5, sleeperW: 0.26, sleeperH: 0.2, sleeperGap: 0.65,   // concrete sleepers at 650 mm centres
  ballastTop: 3.3,       // the ballast's top width round one track
  ballastDrop: 0.30,     // rail top to the ballast's top surface (the sleepers' tops stand a little above it)
  platform: 0.915,       // platform top above rail (Network Rail standard)
  contact: 5.1, catenary: 6.3, mastEvery: 58,
  sleeperLod: 120, railLod: 650,
};

// ---- materials ----
const mats = new Map<string, THREE.Material>();
/** A matte material in the colour of --map-<token>, made once; with a map, the texture tints it. */
export function matte(token: string, fallback: string, map?: THREE.Texture, opts: THREE.MeshLambertMaterialParameters = {}): THREE.MeshLambertMaterial {
  const key = `l:${token}:${map?.uuid ?? ''}:${JSON.stringify(opts)}`;
  let m = mats.get(key) as THREE.MeshLambertMaterial | undefined;
  // a texture painted in its own colours (brick, ballast) isn't tinted again
  if (!m) { m = new THREE.MeshLambertMaterial({ color: map?.userData.painted ? 0xffffff : mapColor(token, fallback), map: map ?? null, ...opts }); mats.set(key, m); }
  return m;
}
/** A shiny material (polished steel, glass): Phong, so the sun glints on it without an environment map. */
export function shiny(token: string, fallback: string, opts: THREE.MeshPhongMaterialParameters = {}): THREE.MeshPhongMaterial {
  const key = `p:${token}:${JSON.stringify(opts)}`;
  let m = mats.get(key) as THREE.MeshPhongMaterial | undefined;
  if (!m) { m = new THREE.MeshPhongMaterial({ color: mapColor(token, fallback), ...opts }); mats.set(key, m); }
  return m;
}

// ---- textures painted on canvases ----
const texs = new Map<string, THREE.CanvasTexture>();
function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')!];
}
function texture(key: string, c: HTMLCanvasElement, srgb = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; texs.set(key, t); return t;
}
// (a canvas holds sRGB, and the textures painted on it are read back as sRGB: a colour's components are linear in
// three.js, so painted as they are a token came out much darker, the far track bed near black brown where the
// sleepers drawn near it, in their material's colour, were light grey)
const srgb = (c: THREE.Color) => c.getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace);
const css = (c: THREE.Color, k = 1) => { const s = srgb(c); return `rgb(${Math.min(255, s.r * 255 * k) | 0},${Math.min(255, s.g * 255 * k) | 0},${Math.min(255, s.b * 255 * k) | 0})`; };
const rnd = () => Math.random(); // cosmetic

/** Stones: a speckle of greys and browns, tiling both ways. Drawn near white-centred so the material's colour leads. */
function speckle(g: CanvasRenderingContext2D, w: number, h: number, base: THREE.Color, n: number, size: number, spread = 0.35): void {
  g.fillStyle = css(base); g.fillRect(0, 0, w, h);
  const b = srgb(base);
  for (let i = 0; i < n; i++) {
    const k = 1 - spread / 2 + rnd() * spread, x = rnd() * w, y = rnd() * h, r = size * (0.5 + rnd());
    const warm = rnd() < 0.3 ? 1.08 : 1;
    g.fillStyle = `rgb(${Math.min(255, b.r * 255 * k * warm) | 0},${Math.min(255, b.g * 255 * k) | 0},${Math.min(255, b.b * 255 * k / warm) | 0})`;
    g.beginPath(); g.ellipse(x, y, r, r * (0.6 + rnd() * 0.4), rnd() * Math.PI, 0, Math.PI * 2); g.fill();
    // wrap at the edges so it tiles
    if (x < r) { g.beginPath(); g.ellipse(x + w, y, r, r * 0.8, 0, 0, Math.PI * 2); g.fill(); }
    if (y < r) { g.beginPath(); g.ellipse(x, y + h, r, r * 0.8, 0, 0, Math.PI * 2); g.fill(); }
  }
}
/** Loose ballast for the shoulders and cesses: 1 m square per repeat. */
export function ballastTex(): THREE.CanvasTexture {
  const hit = texs.get('ballast'); if (hit) return hit;
  const [c, g] = canvas(128, 128); speckle(g, 128, 128, mapColor('ballast', '#8a847a'), 900, 2.2, 0.55);
  const t = texture('ballast', c); t.userData.painted = true; return t;
}
/** The track bed seen from afar: ballast across BED m with the sleepers and the rails painted on, BED_ALONG m of line per
 *  repeat (four sleepers), so far off, where the sleepers and rails aren't drawn, the track still reads as track, and
 *  the mipmaps blur it smoothly instead of shimmering. */
export const BED = 3.4, BED_ALONG = M.sleeperGap * 4;
export function bedTex(): THREE.CanvasTexture {
  const hit = texs.get('bed'); if (hit) return hit;
  const W = 256, H = 192, px = W / BED, [c, g] = canvas(W, H);
  // (the ballast between and round the rails a shade under the loose ballast's own, for the rust and brake dust and
  // the rails' shadows, so the far bed reads as the near track does with its sleepers and rails drawn: art-direction)
  speckle(g, W, H, mapColor('ballast', '#8a847a').clone().multiplyScalar(0.8), 1800, 2, 0.55);
  const sl = mapColor('sleeper', '#a9a49a'), rail = mapColor('rail-web', '#4a3a30');
  for (let i = 0; i < 4; i++) {
    const y = (i + 0.5) * H / 4, hh = M.sleeperW * px;
    g.fillStyle = css(sl, 0.92); g.fillRect(W / 2 - M.sleeperLen / 2 * px, y - hh / 2, M.sleeperLen * px, hh);
    g.fillStyle = css(sl, 0.7); g.fillRect(W / 2 - M.sleeperLen / 2 * px, y + hh / 2 - 2, M.sleeperLen * px, 2);
  }
  for (const s of [-1, 1]) { const x = W / 2 + s * (M.gauge / 2 + M.railHead / 2) * px; g.fillStyle = css(rail, 0.8); g.fillRect(x - 2.5, 0, 5, H); g.fillStyle = css(mapColor('rail-head', '#c9ccd0'), 0.9); g.fillRect(x - 1, 0, 2, H); }
  const t = texture('bed', c); t.userData.painted = true; return t;
}
/** Brick in stretcher bond, BRICK_W by BRICK_H m per repeat, each brick a little different. */
export const BRICK_W = 1.2, BRICK_H = 0.6;
export function brickTex(token = 'brick', fallback = '#7a3f2e'): THREE.CanvasTexture {
  const key = 'brick:' + token, hit = texs.get(key); if (hit) return hit;
  const W = 256, H = 128, [c, g] = canvas(W, H), base = mapColor(token, fallback), mortar = mapColor('mortar', '#b9ad9c');
  g.fillStyle = css(mortar); g.fillRect(0, 0, W, H);
  const bw = W / 5, bh = H / 8;   // 0.24 m by 0.075 m with the joints
  // each course a touch lighter or darker than the next, each brick within it, a few burnt dark (courses read from afar)
  for (let r = 0; r < 8; r++) { const course = 0.9 + rnd() * 0.16; for (let i = -1; i < 6; i++) {
    const x = i * bw + (r % 2 ? bw / 2 : 0), k = (0.84 + rnd() * 0.24) * course, burnt = rnd() < 0.14 ? 0.7 : 1;
    g.fillStyle = css(base, k * burnt); g.fillRect(x + 1.5, r * bh + 1.5, bw - 3, bh - 3);
  } }
  // soot and weathering streaks, light
  for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(30,20,15,${0.03 + rnd() * 0.05})`; g.fillRect(rnd() * W, 0, 2 + rnd() * 6, H); }
  const t = texture(key, c); t.userData.painted = true; return t;
}
/** Concrete with a faint mottle, 2 m per repeat. */
export function concreteTex(): THREE.CanvasTexture {
  const hit = texs.get('concrete'); if (hit) return hit;
  const [c, g] = canvas(128, 128); speckle(g, 128, 128, new THREE.Color(1, 1, 1), 500, 3, 0.12);
  return texture('concrete', c);
}
/** Tactile paving: rows of blisters, 0.4 m per repeat (white, the material's buff tints it). */
export function tactileTex(): THREE.CanvasTexture {
  const hit = texs.get('tactile'); if (hit) return hit;
  const [c, g] = canvas(64, 64); g.fillStyle = '#e8e8e8'; g.fillRect(0, 0, 64, 64);
  for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) {
    const x = 5.3 + i * 10.6, y = 5.3 + j * 10.6;
    g.fillStyle = '#ffffff'; g.beginPath(); g.arc(x - 0.8, y - 0.8, 3.2, 0, 7); g.fill();
    g.fillStyle = '#b8b8b8'; g.beginPath(); g.arc(x + 1.2, y + 1.2, 2.2, 0, 7); g.fill();
  }
  g.strokeStyle = '#a0a0a0'; g.lineWidth = 1; g.strokeRect(0.5, 0.5, 63, 63);
  return texture('tactile', c);
}
/** Coping stones along a platform's edge: slabs with joints, 1.8 m per repeat (two slabs). */
/** Dressed stone in courses (a viaduct's in the Alps): blocks about 0.4 by 0.3 m on a brick's mapping (5 bricks across
 *  and 8 courses up a repeat), grey and buff one from the next, thin light joints. */
export function masonryTex(): THREE.CanvasTexture {
  const hit = texs.get('masonry'); if (hit) return hit;
  const W = 256, H = 128, [c, g] = canvas(W, H), base = mapColor('masonry', '#9a9384');
  g.fillStyle = '#c9c2b4'; g.fillRect(0, 0, W, H);
  for (let r = 0; r < 2; r++) for (let i = -1; i < 4; i++) {
    const bw = W / 3, x = i * bw + (r % 2 ? bw / 2 : 0), k = 0.8 + rnd() * 0.35, warm = rnd() < 0.4 ? 1.06 : 1;
    g.fillStyle = css(new THREE.Color(base.r * k * warm, base.g * k, base.b * k / warm)); g.fillRect(x + 2, r * H / 2 + 2, bw - 4, H / 2 - 4);
  }
  for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(40,36,30,${0.05 + rnd() * 0.08})`; g.fillRect(rnd() * W, rnd() * H, 1 + rnd() * 2, 1 + rnd() * 2); }
  const t = texture('masonry', c); t.userData.painted = true; return t;
}
export function copingTex(): THREE.CanvasTexture {
  const hit = texs.get('coping'); if (hit) return hit;
  const [c, g] = canvas(128, 32); speckle(g, 128, 32, new THREE.Color(0.95, 0.95, 0.94), 200, 1.5, 0.1);
  g.fillStyle = '#8a8a88'; g.fillRect(0, 0, 2, 32); g.fillRect(64, 0, 2, 32);
  return texture('coping', c);
}

/** Platform paving: 600 mm slabs, four by four per repeat (PAVE m), each a shade different, with darker joints. Near
 *  white, so the material's colour tints it. */
export const PAVE = 2.4;
export function pavingTex(): THREE.CanvasTexture {
  const hit = texs.get('paving'); if (hit) return hit;
  const W = 256, [c, g] = canvas(W, W), q = W / 4;
  speckle(g, W, W, new THREE.Color(0.93, 0.93, 0.92), 900, 1.4, 0.12);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { const k = rnd() * 0.12 - 0.06; g.fillStyle = k > 0 ? `rgba(255,255,255,${k})` : `rgba(0,0,0,${-k})`; g.fillRect(i * q, j * q, q, q); }
  // a stain or two, and the joints
  for (let i = 0; i < 6; i++) { g.fillStyle = `rgba(40,35,30,${0.04 + rnd() * 0.05})`; g.beginPath(); g.ellipse(rnd() * W, rnd() * W, 6 + rnd() * 14, 4 + rnd() * 10, rnd() * 3, 0, 7); g.fill(); }
  g.fillStyle = 'rgba(70,70,70,0.4)'; for (let i = 0; i < 4; i++) { g.fillRect(i * q, 0, 2, W); g.fillRect(0, i * q, W, 2); }
  return texture('paving', c);
}
/** A palisade's bars: one bar per repeat (0.15 m), the gaps transparent (for alphaTest). */
export function palesTex(): THREE.CanvasTexture {
  const hit = texs.get('pales'); if (hit) return hit;
  const [c, g] = canvas(16, 64); g.clearRect(0, 0, 16, 64); g.fillStyle = '#ffffff'; g.fillRect(6, 0, 4, 64);
  g.beginPath(); g.moveTo(5, 4); g.lineTo(8, 0); g.lineTo(11, 4); g.fill();
  const t = texture('pales', c); t.wrapT = THREE.ClampToEdgeWrapping; return t;
}
/** A canopy's valance: boarding with pointed ends hanging below it, one board per repeat (0.15 m), cut out by alphaTest. */
export function valanceTex(): THREE.CanvasTexture {
  const hit = texs.get('valance'); if (hit) return hit;
  const [c, g] = canvas(16, 64); g.clearRect(0, 0, 16, 64); g.fillStyle = '#ffffff';
  g.fillRect(1, 0, 14, 50); g.beginPath(); g.moveTo(1, 50); g.lineTo(8, 63); g.lineTo(15, 50); g.fill();
  g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(0, 0, 1, 54); g.fillRect(0, 8, 16, 2);
  const t = texture('valance', c); t.wrapT = THREE.ClampToEdgeWrapping; return t;
}

/** A canopy's soffit: profiled metal decking, a rib every 0.3 m (eight per 2.4 m repeat), near white. */
export function deckingTex(): THREE.CanvasTexture {
  const hit = texs.get('decking'); if (hit) return hit;
  const [c, g] = canvas(128, 16); g.fillStyle = '#f4f4f2'; g.fillRect(0, 0, 128, 16);
  for (let i = 0; i < 8; i++) { const x = i * 16; g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(x, 0, 3, 16); g.fillStyle = 'rgba(255,255,255,0.6)'; g.fillRect(x + 3, 0, 2, 16); }
  return texture('decking', c);
}

// ---- a geometry builder: triangles into one buffer per material ----
export class Builder {
  pos: number[] = []; nor: number[] = []; uv: number[] = []; idx: number[] = [];
  get count(): number { return this.pos.length / 3; }
  v(x: number, y: number, z: number, nx: number, ny: number, nz: number, u = 0, w = 0): number {
    this.pos.push(x, y, z); this.nor.push(nx, ny, nz); this.uv.push(u, w); return this.count - 1;
  }
  tri(a: number, b: number, c: number): void { this.idx.push(a, b, c); }
  quad(a: number, b: number, c: number, d: number): void { this.idx.push(a, b, c, a, c, d); }
  /** A flat quad from four corners (counter-clockwise seen from the front), its normal worked out, uv per metre. */
  face(p: THREE.Vector3Like[], uvs?: [number, number][]): void {
    const [a, b, c] = p as [THREE.Vector3Like, THREE.Vector3Like, THREE.Vector3Like];
    const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z, vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const i0 = this.count; p.forEach((q, k) => this.v(q.x, q.y, q.z, nx, ny, nz, uvs?.[k]?.[0] ?? 0, uvs?.[k]?.[1] ?? 0));
    for (let k = 1; k < p.length - 1; k++) this.tri(i0, i0 + k, i0 + k + 1);
  }
  /** A quad of four vertices already added, wound so it faces (nx, ny, nz). */
  orient(a: number, b: number, c: number, d: number, nx: number, ny: number, nz: number): void {
    const P = this.pos, ax = P[3 * a]!, ay = P[3 * a + 1]!, az = P[3 * a + 2]!;
    const ux = P[3 * b]! - ax, uy = P[3 * b + 1]! - ay, uz = P[3 * b + 2]! - az, vx = P[3 * c]! - ax, vy = P[3 * c + 1]! - ay, vz = P[3 * c + 2]! - az;
    const gx = uy * vz - uz * vy, gy = uz * vx - ux * vz, gz = ux * vy - uy * vx;
    if (gx * nx + gy * ny + gz * nz >= 0) this.quad(a, b, c, d); else this.quad(a, d, c, b);
  }
  /** A flat quad facing (nx, ny, nz), whatever order its corners come in. */
  faceN(p: THREE.Vector3Like[], n: [number, number, number], uvs?: [number, number][]): void {
    const i0 = this.count; p.forEach((q, k) => this.v(q.x, q.y, q.z, n[0], n[1], n[2], uvs?.[k]?.[0] ?? 0, uvs?.[k]?.[1] ?? 0));
    this.orient(i0, i0 + 1, i0 + 2, i0 + 3, n[0], n[1], n[2]);
  }
  /** A square beam from a to b, `size` thick, its sides square to the horizontal (sx, sz) (not along it). */
  beam(a: THREE.Vector3Like, b: THREE.Vector3Like, size: number, sx: number, sz: number): void {
    const vx = b.x - a.x, vy = b.y - a.y, vz = b.z - a.z, l = Math.hypot(vx, vy, vz) || 1, ux = vx / l, uy = vy / l, uz = vz / l;
    let wx = sx, wz = sz; const wl = Math.hypot(wx, wz) || 1; wx /= wl; wz /= wl;
    const nx = uy * wz, ny = uz * wx - ux * wz, nz = -uy * wx, h = size / 2;
    const C = (q: THREE.Vector3Like, i: number, j: number) => ({ x: q.x + wx * h * i + nx * h * j, y: q.y + ny * h * j, z: q.z + wz * h * i + nz * h * j });
    for (const [i, j, fi, fj] of [[1, 1, 1, 0], [1, -1, 0, -1], [-1, -1, -1, 0], [-1, 1, 0, 1]] as const) {
      const [i2, j2] = i === j ? [i, -j] : [-i, j];
      this.faceN([C(a, i, j), C(b, i, j), C(b, i2, j2), C(a, i2, j2)], [wx * fi + nx * fj, ny * fj, wz * fi + nz * fj]);
    }
  }
  /** An axis-free box from its centre, its along (unit, horizontal) direction, size along/up/across. */
  box(cx: number, cy: number, cz: number, dx: number, dz: number, along: number, up: number, across: number, uvScale = 1): void {
    const ax = dx * along / 2, az = dz * along / 2, rx = -dz * across / 2, rz = dx * across / 2, h = up / 2;
    const P = (sa: number, sy: number, sr: number) => ({ x: cx + ax * sa + rx * sr, y: cy + h * sy, z: cz + az * sa + rz * sr });
    const u = (a: number, b: number): [number, number][] => [[0, 0], [a * uvScale, 0], [a * uvScale, b * uvScale], [0, b * uvScale]];
    this.face([P(-1, 1, -1), P(-1, 1, 1), P(1, 1, 1), P(1, 1, -1)], u(across, along));      // top
    this.face([P(-1, -1, -1), P(1, -1, -1), P(1, -1, 1), P(-1, -1, 1)], u(along, across));  // bottom
    this.face([P(-1, -1, 1), P(1, -1, 1), P(1, 1, 1), P(-1, 1, 1)], u(along, up));          // right side
    this.face([P(1, -1, -1), P(-1, -1, -1), P(-1, 1, -1), P(1, 1, -1)], u(along, up));      // left side
    this.face([P(1, -1, 1), P(1, -1, -1), P(1, 1, -1), P(1, 1, 1)], u(across, up));         // front (+along)
    this.face([P(-1, -1, -1), P(-1, -1, 1), P(-1, 1, 1), P(-1, 1, -1)], u(across, up));     // back
  }
  /** A profile [across, up] swept straight along U for `len` from O (its middle across at W = 0), smooth-shaded
   *  across the profile; uv runs along (per uScale m) and round the profile (per vScale m). */
  sweep(O: THREE.Vector3Like, U: { x: number; z: number }, len: number, profile: [number, number][], uScale = 1, vScale = 1): void {
    const W = { x: -U.z, z: U.x }, n = profile.length;
    const nrm = profile.map((_, j) => { const a = profile[Math.max(0, j - 1)]!, b = profile[Math.min(n - 1, j + 1)]!; const tw = b[0] - a[0], ty = b[1] - a[1], l = Math.hypot(tw, ty) || 1; return [-ty / l, tw / l] as const; });
    let run = 0; const i0 = this.count;
    for (let j = 0; j < n; j++) {
      if (j) run += Math.hypot(profile[j]![0] - profile[j - 1]![0], profile[j]![1] - profile[j - 1]![1]);
      const [w, y] = profile[j]!, [nw, ny] = nrm[j]!;
      for (const e of [0, len]) this.v(O.x + U.x * e + W.x * w, O.y + y, O.z + U.z * e + W.z * w, W.x * nw, ny, W.z * nw, e / uScale, run / vScale);
    }
    for (let j = 0; j + 1 < n; j++) { const a = i0 + 2 * j; const [nw, ny] = nrm[j]!; this.orient(a, a + 1, a + 3, a + 2, W.x * nw, ny, W.z * nw); }
  }
  geometry(): THREE.BufferGeometry | null {
    if (!this.idx.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere(); return g;
  }
  mesh(mat: THREE.Material, name?: string): THREE.Mesh | null {
    const g = this.geometry(); if (!g) return null; const m = new THREE.Mesh(g, mat); if (name) m.name = name; m.matrixAutoUpdate = false; m.updateMatrix(); return m;
  }
}

/** A polyline in the ground plane with its chainage, its frame at any distance along, and points every so often. */
export class Path2 {
  readonly xs: number[]; readonly zs: number[]; readonly ss: number[]; readonly length: number;
  constructor(pts: { x: number; z: number }[]) {
    this.xs = pts.map(p => p.x); this.zs = pts.map(p => p.z); this.ss = [0];
    for (let i = 1; i < pts.length; i++) this.ss.push(this.ss[i - 1]! + Math.hypot(this.xs[i]! - this.xs[i - 1]!, this.zs[i]! - this.zs[i - 1]!));
    this.length = this.ss[this.ss.length - 1]!;
  }
  private vd: number[] | null = null;
  /** Each vertex's direction: the mean of the segments either side, so a ribbon bends without kinks. */
  private dirs(): number[] {
    if (this.vd) return this.vd;
    const n = this.xs.length, out: number[] = [];
    const seg = (k: number) => { const l = this.ss[k + 1]! - this.ss[k]! || 1; return [(this.xs[k + 1]! - this.xs[k]!) / l, (this.zs[k + 1]! - this.zs[k]!) / l] as const; };
    for (let i = 0; i < n; i++) { const a = seg(Math.max(0, i - 1)), b = seg(Math.min(n - 2, i)); let dx = a[0] + b[0], dz = a[1] + b[1]; const l = Math.hypot(dx, dz) || 1; out.push(dx / l, dz / l); }
    return this.vd = out;
  }
  /** Position and unit direction at s. */
  at(s: number): { x: number; z: number; dx: number; dz: number } {
    const n = this.ss.length, d = this.dirs(); s = Math.max(0, Math.min(this.length, s));
    let lo = 0, hi = n - 2; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (this.ss[m]! <= s) lo = m; else hi = m - 1; }
    const i = lo, L = this.ss[i + 1]! - this.ss[i]! || 1, t = Math.max(0, Math.min(1, (s - this.ss[i]!) / L));
    let dx = d[2 * i]! * (1 - t) + d[2 * i + 2]! * t, dz = d[2 * i + 1]! * (1 - t) + d[2 * i + 3]! * t; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    return { x: this.xs[i]! + (this.xs[i + 1]! - this.xs[i]!) * t, z: this.zs[i]! + (this.zs[i + 1]! - this.zs[i]!) * t, dx, dz };
  }
  /** Stations along it from a to b at most `step` apart, always including both ends and every vertex between. */
  stations(a: number, b: number, step: number): number[] {
    const out = [a]; let last = a;
    for (let i = 0; i < this.ss.length; i++) { const s = this.ss[i]!; if (s <= a + 0.01 || s >= b - 0.01) continue; while (s - last > step) { last += step; out.push(last); } out.push(s); last = s; }
    while (b - last > step) { last += step; out.push(last); }
    if (b - last > 0.01) out.push(b);
    return out;
  }
}

// ---- what the line's builders share ----

/** The ground the line stands on (src/render/line/line.ts's Ground). */
export interface GroundLike { heightAt(x: number, z: number): number; railLevel(x: number, z: number): number;
  /** Whether nothing grows at (x, z): water, the sea, a beach (where the page knows). */
  bare?(x: number, z: number): boolean }
/** A track the line draws: a run's (the trains the passenger can take) or a neighbour's (leg.lines). */
export interface DrawnTrack {
  path: Path2; kind: 'run' | 'line'; electrified: boolean; ref?: string; service?: string; covered?: boolean; tunnel?: boolean;
  /** How much lower its bed sits than a run's, so beds where tracks meet never fight for the same depth. */
  sink: number;
  /** What its ends are, where it's from the leg's network: a buffer stop, a switch where it leaves another track, or
   *  open. */
  ends?: [EndKind, EndKind];
}
export interface LineCtx {
  route: RouteDef; leg: RailLegDef; ground: GroundLike;
  /** The region's style pack at a point (its bridges' materials, src/sim/packs.ts), where the page has the packs. */
  styleAt?: (x: number, z: number) => BuildStyle;
  /** Where this group's main track starts along its leg (a section's cut; 0 for a leg built whole): what's placed by
   *  rule along the leg (the overhead's portals) is placed on the leg's chainage, wherever a build cut it. */
  from?: number;
  /** Whether the railway at chainage s was already drawn by a leg before this one (its lineside things are that leg's). */
  shared?: (s: number) => boolean;
  /** Whether (x, z) is where a tram runs in the street (its rails set in the paving: no ballast, sleepers, fences or
   *  lineside clutter); absent where the leg never does. */
  street?: (x: number, z: number) => boolean;
  /** The default run's track (chainage, side) and the same as a Path2. */
  main: Track; mainPath: Path2;
  tracks: DrawnTrack[];
  /** The tracks in a grid, to find those beside a point. */
  index: TrackIndex;
  xz(lat: number, lon: number): { x: number; z: number };
  /** The rail top at (x, z). */
  railY(x: number, z: number): number;
  /** Across the formation at the default run's chainage s: the outermost tracks' offsets (negative left, positive
   *  right of travel), from every drawn track within 25 m. */
  formation(s: number): [number, number];
  /** The group of the 100 m cell a point is in (cells keep frustum culling and the levels of detail local). */
  cell(x: number, z: number): THREE.Group;
  /** The group of the 500 m chunk a point is in, for what's merged and always drawn (beds, the overhead line's steel,
   *  buffer stops): fewer draw calls, still culled by the frustum. */
  chunk(x: number, z: number): THREE.Group;
  /** The group of the 2.5 km block a point is in, the blocks centred on the region's origin: for the near-empty kinds
   *  (wires, insulators, cable troughs), a call or two wherever the camera is; `size` another, as finely centred. */
  block(x: number, z: number, size?: number): THREE.Group;
}

/** Every drawn track sampled every metre in a grid of 5 m cells, to find the tracks beside a point: where tracks
 *  meet (the long timbers under a turnout) and how far a portal of the overhead line must span. */
export class TrackIndex {
  private cells = new Map<number, number[]>();
  /** per sample: track index, chainage, x, z, dx, dz */
  private t: number[] = []; private s: number[] = []; private x: number[] = []; private z: number[] = []; private dx: number[] = []; private dz: number[] = [];
  constructor(readonly tracks: DrawnTrack[]) {
    tracks.forEach((tr, i) => {
      for (let s = 0; s <= tr.path.length; s += 1) {
        const p = tr.path.at(s), k = this.t.length;
        this.t.push(i); this.s.push(s); this.x.push(p.x); this.z.push(p.z); this.dx.push(p.dx); this.dz.push(p.dz);
        const key = TrackIndex.key(Math.floor(p.x / 5), Math.floor(p.z / 5)); let c = this.cells.get(key); if (!c) { c = []; this.cells.set(key, c); } c.push(k);
      }
    });
  }
  private static key(i: number, j: number): number { return (i + 30000) * 60000 + (j + 30000); }
  /** Where the line through (x, z) across (rx, rz) meets each track within `reach` of (x, z) and running within
   *  acos(minDot) of `along`: per track its offset along (rx, rz), chainage and direction, from the sample nearest the
   *  line (within 0.8 m of it). `out` is reused. */
  across(x: number, z: number, rx: number, rz: number, reach: number, minDot: number, out: Map<number, { o: number; s: number; dot: number }>): Map<number, { o: number; s: number; dot: number }> {
    out.clear();
    const ax = rz, az = -rx;   // along: square to (rx, rz)
    const best = new Map<number, number>();
    const i0 = Math.floor((x - reach) / 5), i1 = Math.floor((x + reach) / 5), j0 = Math.floor((z - reach) / 5), j1 = Math.floor((z + reach) / 5);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const c = this.cells.get(TrackIndex.key(i, j)); if (!c) continue;
      for (const k of c) {
        const vx = this.x[k]! - x, vz = this.z[k]! - z, o = vx * rx + vz * rz; if (Math.abs(o) > reach) continue;
        const dot = this.dx[k]! * ax + this.dz[k]! * az; if (Math.abs(dot) < minDot) continue;
        // the distance off the cross line, measured along the track
        const a = Math.abs((vx * ax + vz * az) / Math.abs(dot)); if (a > 0.8) continue;
        const ti = this.t[k]!; if (best.has(ti) && best.get(ti)! <= a) continue;
        best.set(ti, a); out.set(ti, { o, s: this.s[k]!, dot });
      }
    }
    return out;
  }
  /** How far (x, z) is from the nearest track's middle, up to `max`. */
  clearance(x: number, z: number, max: number): number {
    let best = max;
    for (let i = Math.floor((x - max) / 5); i <= Math.floor((x + max) / 5); i++) for (let j = Math.floor((z - max) / 5); j <= Math.floor((z + max) / 5); j++) {
      const c = this.cells.get(TrackIndex.key(i, j)); if (!c) continue;
      for (const k of c) best = Math.min(best, Math.hypot(this.x[k]! - x, this.z[k]! - z));
    }
    return best;
  }
  /** The nearest track's sample to (x, z) within `max`: its track index, chainage and direction; null if none. */
  nearest(x: number, z: number, max: number): { t: number; s: number; dx: number; dz: number; d: number } | null {
    let best = max, bk = -1;
    for (let i = Math.floor((x - max) / 5); i <= Math.floor((x + max) / 5); i++) for (let j = Math.floor((z - max) / 5); j <= Math.floor((z + max) / 5); j++) {
      const c = this.cells.get(TrackIndex.key(i, j)); if (!c) continue;
      for (const k of c) { const d = Math.hypot(this.x[k]! - x, this.z[k]! - z); if (d < best) { best = d; bk = k; } }
    }
    return bk < 0 ? null : { t: this.t[bk]!, s: this.s[bk]!, dx: this.dx[bk]!, dz: this.dz[bk]!, d: best };
  }
  /** Across the tracks at (x, z), square to (dx, dz): the offsets of the outermost tracks of the formation the nearest
   *  track to (x, z) is in (out through gaps under `gap` m), or null. */
  spread(x: number, z: number, dx: number, dz: number, gap = 7): [number, number] | null {
    const all = [...this.across(x, z, -dz, dx, 45, 0.9, this.tmp).values()].map(e => e.o).sort((a, b) => a - b);
    if (!all.length) return null;
    let k = 0; for (let i = 1; i < all.length; i++) if (Math.abs(all[i]!) < Math.abs(all[k]!)) k = i;
    let a = k, b = k; while (a > 0 && all[a]! - all[a - 1]! < gap) a--; while (b < all.length - 1 && all[b + 1]! - all[b]! < gap) b++;
    return [all[a]!, all[b]!];
  }
  private tmp = new Map<number, { o: number; s: number; dot: number }>();
}
