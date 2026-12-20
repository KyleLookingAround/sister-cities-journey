// A square's ground cover painted onto a 2D canvas (src/render/buildings.ts, the cover's near and far layers): each
// area, the waterways, the coast, the shade at the buildings' feet, the hedgerows, then the streets and their markings.
// Plain data in (CoverPlan: the square's cover and the colours and paints worked out for it on the page), canvas calls
// out, nothing of three or the DOM: the same painting on the page's canvas or on an OffscreenCanvas in a background
// worker (src/workers/jobs.ts, paintCover), so where it ran never changes the picture.
import { hash } from './hash.ts';
import { SQUARE, type Cover, type Hedge } from './tiles.ts';

/** How a field is painted (src/render/land.ts fieldPaint). */
export interface CoverField { fill: string; pitch: number; width: number; ink: string; dots?: { every: number; r: number; ink: string }; tramlines?: boolean; headland: boolean }
/** Everything a square's cover painting needs, worked out on the page: the square (key "i_j"), its size in pixels, its
 *  cover, the cover's colours (the tokens), the local sand and rock, each field's paint (by the cover's index), the
 *  country's road markings, the buildings' footprints and the hedges. */
export interface CoverPlan {
  key: string; px: number; list: Cover[]; colours: Record<string, string>; sandC: string; rockC: string;
  paints: (CoverField | null)[]; roads: { centre: [number, number]; edge: boolean }; feet: number[][]; hedges: Hedge[];
}
type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** km of streets in a square's km² above which it's a town (pavements; below, grass verges): a suburb has 15 to 20. */
const TOWN_STREETS = 6;
/** m between the crowns painted on a wood's floor (its canopy as it reads from off it). */
const WOOD_CROWN = 9;
/** How much of a wood's floor is in the crowns' shade, and how strongly their lit tops show over it (20 December: at
 *  0.75 and 0.55 the two averaged back to the wood's own colour, and the Jura's floor read no darker than before). */
const WOOD_SHADE = 0.88, WOOD_LIT = 0.32;

/** Paint a square's cover at P.px across onto g (cleared first; left with the identity transform). */
export function paintCover(g: Ctx, P: CoverPlan): void {
  const { px, list, sandC, rockC } = P, [i, j] = P.key.split('_').map(Number) as [number, number], X = i * SQUARE, Z = j * SQUARE, k = px / SQUARE;
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, px, px); g.setTransform(k, 0, 0, k, -X * k, -Z * k);
  g.lineCap = 'round'; g.lineJoin = 'round';
  const trace = (pts: Float32Array) => { g.beginPath(); for (let q = 0; q < pts.length; q += 2) { const x = pts[q]!, z = pts[q + 1]!; if (q) g.lineTo(x, z); else g.moveTo(x, z); } };
  const k2 = k;
  // the areas, the big first; water with a bank of reeds and scrub round it, every area with a darker edge. Fields
  // differ one from the next by a rule (a hash of where each is): a green ley, pale grazing, stubble or ploughland,
  // with the drills or the mower's stripes across them at the field's own angle; parks and pitches get stripes too
  for (let ci = 0; ci < list.length; ci++) {
    const c = list[ci]!;
    if (c.cls === 'r') continue;
    // the sea (tools/line/coast.mjs: closed from OSM's coastline) the water's colour, open to the sky, no reed bank; an
    // island cut back out of it to the bare ground; sand, shingle and beaches over its edge
    if (c.cls === 'l') { trace(c.pts); g.closePath(); g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000'; g.fill(); g.globalCompositeOperation = 'source-over'; continue; }
    // (the sea's edge carried 1.5 m landward, so no seam of bare ground opens between it and a beach drawn over it)
    if (c.cls === 'u' || c.cls === 'n') { trace(c.pts); g.closePath(); g.fillStyle = c.cls === 'n' ? sandC : P.colours.u!; g.fill(); if (c.cls === 'u') { g.strokeStyle = P.colours.u!; g.lineWidth = 3; g.stroke(); } continue; }
    const colour = P.colours[c.cls]; if (!colour) continue;
    trace(c.pts); g.closePath();
    // water: a bank of reeds and scrub round it, then a margin of wet mud and stones at the water's edge (the fill
    // covers the inner half of each)
    if (c.cls === 'a') { g.strokeStyle = P.colours.k!; g.lineWidth = 7; g.stroke(); g.strokeStyle = P.colours.shore!; g.lineWidth = 3; g.stroke(); }
    const field = c.cls === 'f' || c.cls === 'e' || c.cls === 'V' || c.cls === 'O' || c.cls === 'M', h1 = hash(Math.round(c.pts[0]! * 3), Math.round(c.pts[1]! * 3)), h2 = hash(Math.round(c.pts[1]! * 7), Math.round(c.pts[0]! * 5));
    // a field the map says the use of (vineyard, orchard, meadow) is that; any other by the region's and the month's rule
    const paint = field ? (P.paints[ci] ?? null) : null;
    g.fillStyle = paint ? paint.fill : colour; g.fill();
    // a lake's or a river's shallows (docs/ART.md, Water): a band a few metres in from its edge in the water's key two
    // levels greener (the shader keeps it water, paler by how far off the key), clipped to the water
    if (c.cls === 'a') { g.save(); g.clip(); g.strokeStyle = P.colours.shallowLake!; g.lineWidth = 7; g.stroke(); g.restore(); trace(c.pts); g.closePath(); }
    // grass, scrub and woods a shade lighter or darker one from the next (wetter, drier, shadier)
    if (c.cls === 'p' || c.cls === 's' || c.cls === 'w' || c.cls === 'g' || c.cls === 'H') { g.fillStyle = h1 < 0.5 ? `rgba(0,0,0,${((0.5 - h1) * 0.2).toFixed(3)})` : `rgba(255,250,210,${((h1 - 0.5) * 0.14).toFixed(3)})`; g.fill(); }
    // a wood's floor as its canopy reads from off it: in the crowns' shade, with crowns' tops in a jittered WOOD_CROWN m
    // grid over it where the cover is fine enough to show them (the trees drawn stand among them; a wood's deep trees
    // are thinned, src/render/canopy-rule.ts, and between them the floor showed as open grass: the Jura, 20 December)
    if (c.cls === 'w' && P.colours.woodShade && P.colours.woodCrown) {
      g.save(); g.clip();
      let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
      for (let q = 0; q < c.pts.length; q += 2) { x0 = Math.min(x0, c.pts[q]!); x1 = Math.max(x1, c.pts[q]!); z0 = Math.min(z0, c.pts[q + 1]!); z1 = Math.max(z1, c.pts[q + 1]!); }
      x0 = Math.max(x0, X - 20); z0 = Math.max(z0, Z - 20); x1 = Math.min(x1, X + SQUARE + 20); z1 = Math.min(z1, Z + SQUARE + 20);
      g.globalAlpha = WOOD_SHADE; g.fillStyle = P.colours.woodShade; g.fillRect(x0, z0, x1 - x0, z1 - z0); g.globalAlpha = 1;
      if (WOOD_CROWN * k2 >= 4) {
        g.fillStyle = P.colours.woodCrown; g.globalAlpha = WOOD_LIT; g.beginPath();
        for (let x = Math.floor(x0 / WOOD_CROWN) * WOOD_CROWN; x < x1; x += WOOD_CROWN) for (let z = Math.floor(z0 / WOOD_CROWN) * WOOD_CROWN; z < z1; z += WOOD_CROWN) {
          const u = hash(Math.round(x), Math.round(z)), v = hash(Math.round(z) + 7, Math.round(x) + 3), cx = x + u * WOOD_CROWN, cz = z + v * WOOD_CROWN, r = WOOD_CROWN * (0.3 + 0.25 * hash(Math.round(cx), Math.round(cz)));
          g.moveTo(cx + r, cz); g.arc(cx, cz, r, 0, Math.PI * 2);
        }
        g.fill(); g.globalAlpha = 1;
      }
      g.restore();
    }
    if (field || c.cls === 'p' || c.cls === 'h') {
      g.save(); g.clip();
      let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
      for (let q = 0; q < c.pts.length; q += 2) { x0 = Math.min(x0, c.pts[q]!); x1 = Math.max(x1, c.pts[q]!); z0 = Math.min(z0, c.pts[q + 1]!); z1 = Math.max(z1, c.pts[q + 1]!); }
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, r = Math.hypot(x1 - x0, z1 - z0) / 2 + 2, a = h2 * Math.PI, ca = Math.cos(a), sa = Math.sin(a);
      // the drills, furrows, rows or mowing stripes across it at the field's own angle; never closer than 4 px (a pattern
      // finer than that beats against the cover's pixels into broad false stripes, a moiré), so fine rows are drawn as
      // every second or third row, the right number of them, and the rest left to the tone
      const fine = paint ? paint.pitch : 9, pitch = fine * Math.ceil(4 / k2 / fine - 1e-6);
      g.lineWidth = pitch * (paint ? paint.width : 0.5); g.strokeStyle = paint ? paint.ink : 'rgba(255,255,230,0.07)';
      g.beginPath();
      for (let o = -r; o <= r; o += pitch) { g.moveTo(cx + ca * -r - sa * o, cz + sa * -r + ca * o); g.lineTo(cx + ca * r - sa * o, cz + sa * r + ca * o); }
      g.stroke();
      // tramlines: the sprayer's wheel tracks, pairs of pale lines 24 m apart across a crop
      if (paint?.tramlines) {
        g.strokeStyle = 'rgba(120,100,60,0.22)'; g.lineWidth = Math.max(0.5, 0.9 / k2); g.beginPath();
        for (let o = -r + h1 * 24; o <= r; o += 24) for (const d of [-0.9, 0.9]) { g.moveTo(cx + ca * -r - sa * (o + d), cz + sa * -r + ca * (o + d)); g.lineTo(cx + ca * r - sa * (o + d), cz + sa * r + ca * (o + d)); }
        g.stroke();
      }
      // an orchard's trees in rows
      if (paint?.dots && paint.dots.every * k2 >= 4) {
        const e = paint.dots.every; g.fillStyle = paint.dots.ink; g.beginPath();
        for (let o = -r; o <= r; o += e) for (let t = -r; t <= r; t += e) { const x = cx + ca * t - sa * o, z = cz + sa * t + ca * o; g.moveTo(x + paint.dots.r, z); g.arc(x, z, paint.dots.r, 0, Math.PI * 2); }
        g.fill();
      }
      // a darker, rougher headland round a field's edge where the tractor turns
      if (paint?.headland) { trace(c.pts); g.closePath(); g.strokeStyle = 'rgba(30,40,20,0.14)'; g.lineWidth = 9; g.stroke(); }
      g.restore();
    }
    // its edge: the outline traced again (the stripes above left their own lines as the canvas's path, and restore()
    // doesn't put the path back, so stroking it unclipped drew every field's stripes across the whole square)
    trace(c.pts); g.closePath();
    g.strokeStyle = c.cls === 'a' ? 'rgba(20,30,20,0.45)' : 'rgba(0,0,0,0.2)'; g.lineWidth = c.cls === 'a' ? 1.2 : 2; g.stroke();
  }
  // the waterways mapped only as lines: a bank of reeds and scrub, then the water, a stream at least 1.5 m across
  // (their banks only where they run on land: a river's line down its mapped riverbank, a canal through the Venetian
  // lagoon, drew a bank and a shore in open water, as faint lines across it)
  const waters = list.filter(c => c.cls === '~'), areasOfWater = list.filter(c => c.cls === 'a' || c.cls === 'u');
  for (const [style, extra] of [[P.colours.k!, 3], [P.colours.shore!, 1.2], [P.colours.a!, 0]] as const) {
    const banks = extra > 0 && areasOfWater.length > 0;
    if (banks) { g.save(); g.beginPath(); g.rect(X - 50, Z - 50, SQUARE + 100, SQUARE + 100); for (const c of areasOfWater) { const p = c.pts; for (let q = 0; q < p.length; q += 2) { if (q) g.lineTo(p[q]!, p[q + 1]!); else g.moveTo(p[q]!, p[q + 1]!); } g.closePath(); } g.clip('evenodd'); }
    g.strokeStyle = style;
    for (const c of waters) { trace(c.pts); g.lineWidth = Math.max(1.5, c.w) + extra; g.stroke(); }
    if (banks) g.restore();
  }
  // the coast's lines: a sea wall's or a breakwater's stone at its width, a cliff's face a band of rock
  for (const c of list) {
    if (c.cls[0] !== 'K' || c.cls === 'Kp' || c.cls === 'Kq') continue;   // (piers are built, not painted)
    trace(c.pts); g.strokeStyle = c.cls === 'Kc' ? rockC : P.colours.stone!; g.lineWidth = Math.max(1.5, c.w); g.stroke();
  }
  // the sea's edge (docs/ART.md, Water): shallow water a few metres out from the beaches and the sea walls, and a line
  // of foam where the sea meets them, clipped to the sea so only its side is painted; the beaches painted again over
  // it. The shallows are the water's own key colour a few levels greener (so the shader still takes them as water and
  // tints them paler by how far off the key they are, src/render/buildings.ts coverPatch)
  const seas = list.filter(c => c.cls === 'u'), shores = list.filter(c => c.cls === 'n' || c.cls === 'Kw' || c.cls === 'Kb');
  if (seas.length && shores.length) {
    g.save(); g.beginPath();
    for (const c of seas) { for (let q = 0; q < c.pts.length; q += 2) { if (q) g.lineTo(c.pts[q]!, c.pts[q + 1]!); else g.moveTo(c.pts[q]!, c.pts[q + 1]!); } g.closePath(); }
    g.clip();
    for (const [style, wd] of [[P.colours.shallow!, 20], ['rgba(230,236,236,0.28)', 8], [P.colours.foam!, 3.6]] as const) {
      g.strokeStyle = style;
      for (const c of shores) { trace(c.pts); if (c.cls === 'n') g.closePath(); g.lineWidth = wd + (c.cls === 'n' ? 0 : Math.max(1.5, c.w)); g.stroke(); }
    }
    g.restore();
    for (const c of shores) if (c.cls === 'n') { trace(c.pts); g.closePath(); g.fillStyle = sandC; g.fill(); }
    for (const c of shores) if (c.cls !== 'n') { trace(c.pts); g.strokeStyle = P.colours.stone!; g.lineWidth = Math.max(1.5, c.w); g.stroke(); }
  }
  // the shade at the buildings' feet (docs/ART.md, Coherence): a soft dark band a metre or two round each footprint,
  // where the walls keep the sky's light off the ground, so a building sits in the ground instead of on it
  const feet = P.feet;
  for (const [alpha, wd] of [[0.1, 4.2], [0.13, 2.2]] as const) {
    g.strokeStyle = `rgba(0,0,0,${alpha})`; g.lineWidth = wd; g.beginPath();
    for (const cs of feet) { for (let q = 0; q < cs.length; q += 2) { if (q) g.lineTo(cs[q]!, cs[q + 1]!); else g.moveTo(cs[q]!, cs[q + 1]!); } g.closePath(); }
    g.stroke();
  }
  // the hedgerows along field edges (OSM's barrier=hedge and the LIDAR's growth by fields, src/render/world/tiles.ts),
  // painted so they read as lines across the far fields where no hedge is modelled: a soft shadow, then the hedge
  const hedges = P.hedges;
  for (const [style, extra] of [['rgba(0,0,0,0.18)', 2.2], [P.colours.hedgerow!, 0]] as const) {
    g.strokeStyle = style;
    for (const hd of hedges) { trace(hd.pts); g.lineWidth = 2.4 + Math.min(1.5, hd.h * 0.3) + extra; g.stroke(); }
  }
  // the streets, in layers so junctions join: a dark edge, the pavements (in a town; out of it a worn grass verge),
  // the carriageways, then the markings. Each street's line smoothed first (the map's corners cut twice, Chaikin's
  // way), so a bend reads as a curve, not a polygon's kinks
  const streets = list.filter(c => c.cls === 'r').map(c => ({ ...c, pts: smoothLine(c.pts) }));
  // a town where its streets are dense: more than TOWN_STREETS km of them in the square's km²
  let len = 0; for (const c of streets) for (let q = 2; q < c.pts.length; q += 2) len += Math.hypot(c.pts[q]! - c.pts[q - 2]!, c.pts[q + 1]! - c.pts[q - 1]!);
  const town = len / 1000 > TOWN_STREETS, rs = P.roads;
  const layers: [string, number][] = [['rgba(0,0,0,0.16)', 4.3], [town ? P.colours.v! : 'rgba(120,112,90,0.55)', town ? 3.5 : 1.6], [P.colours.r!, 0]];
  for (const [style, extra] of layers) {
    g.strokeStyle = style;
    for (const c of streets) { trace(c.pts); g.lineWidth = c.w + extra; g.stroke(); }
  }
  g.strokeStyle = P.colours.m!; g.lineWidth = Math.max(0.35, 0.7 / k2 / 2);
  for (const c of streets) {
    if (c.w >= 16) {
      // a dual carriageway or motorway: edge lines, the lanes' dashes each side, the central reservation
      g.setLineDash([]); g.globalAlpha = 0.85;
      for (const o of [-(c.w / 2 - 0.9), c.w / 2 - 0.9]) { trace(offset(c.pts, o)); g.stroke(); }
      g.setLineDash([3, 6]); g.globalAlpha = 0.7;
      for (const o of [-c.w / 4 - 0.4, c.w / 4 + 0.4]) { trace(offset(c.pts, o)); g.stroke(); }
      g.setLineDash([]); g.globalAlpha = 1; g.strokeStyle = P.colours.k!; const lw = g.lineWidth; g.lineWidth = 1.6; trace(c.pts); g.stroke(); g.lineWidth = lw; g.strokeStyle = P.colours.m!;
    } else if (c.w >= 10 || (!town && c.w >= 8 && !c.ow)) {
      // a two-way road's centre line by the country's dashes (a one-way street has none); out of town a main road's
      // edges lined too
      if (!c.ow) { g.setLineDash(rs.centre); g.globalAlpha = 0.75; trace(c.pts); g.stroke(); }
      if (rs.edge && !town && c.w >= 10) { g.setLineDash([]); g.globalAlpha = 0.6; for (const o of [-(c.w / 2 - 0.5), c.w / 2 - 0.5]) { trace(offset(c.pts, o)); g.stroke(); } }
    }
  }
  g.setLineDash([]); g.globalAlpha = 1;
  g.setTransform(1, 0, 0, 1, 0, 0);
}

let canvas: OffscreenCanvas | null = null;
/** Whether this place has an OffscreenCanvas that paints in 2D (not Safari before 16.4): a feature test, never the browser's name. */
export function offscreen2d(): boolean {
  try { return typeof OffscreenCanvas !== 'undefined' && !!new OffscreenCanvas(1, 1).getContext('2d'); } catch { return false; }
}
/** A square's cover painted on an OffscreenCanvas (a worker's job): its pixels, RGBA, P.px a side. */
export function paintCoverPixels(P: CoverPlan): Uint8ClampedArray {
  if (!canvas || canvas.width !== P.px) canvas = new OffscreenCanvas(P.px, P.px);
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  paintCover(g, P);
  return g.getImageData(0, 0, P.px, P.px).data;
}

/** A line cut at its corners twice (Chaikin): each segment's quarter points in place of its corners, the ends kept, so
 *  the map's few points on a bend draw as a curve. */
function smoothLine(pts: Float32Array, times = 2): Float32Array {
  let p = pts;
  for (let t = 0; t < times && p.length >= 6; t++) {
    const n = p.length / 2, out = new Float32Array((n - 2) * 4 + 4);
    out[0] = p[0]!; out[1] = p[1]!; let o = 2;
    for (let q = 0; q < n - 1; q++) {
      const ax = p[q * 2]!, az = p[q * 2 + 1]!, bx = p[q * 2 + 2]!, bz = p[q * 2 + 3]!;
      if (q > 0) { out[o++] = ax * 0.75 + bx * 0.25; out[o++] = az * 0.75 + bz * 0.25; }
      if (q < n - 2) { out[o++] = ax * 0.25 + bx * 0.75; out[o++] = az * 0.25 + bz * 0.75; }
    }
    out[o++] = p[(n - 1) * 2]!; out[o++] = p[(n - 1) * 2 + 1]!;
    p = out.subarray(0, o);
  }
  return p;
}
/** A line of x, z pairs moved o m to its right (each point along the average of its segments' normals). */
function offset(pts: Float32Array, o: number): Float32Array {
  const n = pts.length / 2, out = new Float32Array(pts.length);
  for (let q = 0; q < n; q++) {
    const a = Math.max(0, q - 1), b = Math.min(n - 1, q + 1), dx = pts[b * 2]! - pts[a * 2]!, dz = pts[b * 2 + 1]! - pts[a * 2 + 1]!, L = Math.hypot(dx, dz) || 1;
    out[q * 2] = pts[q * 2]! - dz / L * o; out[q * 2 + 1] = pts[q * 2 + 1]! + dx / L * o;
  }
  return out;
}
