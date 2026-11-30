// The poster design system (docs/DESIGN.md, Local culture): a poster is a genre's layout (gig, club night, theatre,
// exhibition, circus, market, travel, fair, comedy, film, sport, advert, public notice, lost cat) drawn in a style
// from the packs (`poster-style` items: Swiss grid and grotesque, the French affiche, the British railway poster, the
// German Plakat, 70s psychedelia, 80s neon, modern flat, the fly-poster), whose typefaces, palettes, shapes and motifs
// are data. So two gig posters rarely look alike, and a gig in Fürth doesn't look like one in Stockport.
// A poster's variant is its age and whether it's pasted over older ones: fresh, weathered (faded, streaked by rain) or
// old (torn, sun-bleached), and on hoardings layered over the bills beneath, their torn edges showing. All drawn on the
// decal atlas's canvas once, by rule; every choice a hash of the poster's own text, so it's the same every journey.
import { unit, type Decal, type Design } from '../../sim/packs.ts';
import { family } from './fonts.ts';
import { drawMotif, hasMotif } from './motifs.ts';

type G = CanvasRenderingContext2D;
/** The variants a poster can be painted in: age (0 fresh, 1 weathered, 2 old) plus 3 when pasted over older bills. */
export const POSTER_VARIANTS = 6;
/** A poster slot's variant, from its key and the week: most are fresh or weathered, some old; hoardings layer. */
export function posterVariant(key: string, layered: boolean): number {
  const r = unit(key + ':age'), age = r < 0.5 ? 0 : r < 0.85 ? 1 : 2;
  return age + (layered && unit(key + ':layers') < 0.55 ? 3 : 0);
}

interface Ctx {
  d: Decal; ds: Design; P: string; A: string; I: string; X: string; fT: string; fB: string; left: boolean;
  r: (i: number) => number; w: number; h: number;
}
const DESIGN0: Design = { genre: 'event', style: 'plain', era: 'modern', fonts: [], shapes: [], motifs: [], case: 'title', align: 'centre', texture: 'paper' };

/** Paint a poster (or a billboard, or a notice) into w by h px at the origin. */
export function paintPoster(g: G, d: Decal, w: number, h: number, variant: number): void {
  const age = variant % 3, layered = variant >= 3;
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineCap = 'round';
  if (!layered) { body(g, d, w, h, age); return; }
  // older bills beneath, then this one pasted over them, its edge torn where it's peeled
  under(g, d, w, h);
  const ix = w * 0.04, iy = h * 0.03, iw = w * 0.92, ih = h * 0.93;
  g.save();
  g.beginPath(); torn(g, ix, iy, iw, ih, (i: number) => unit(`${d.id}:${d.lines.join()}:tear:${i}`), age >= 1); g.clip();
  g.translate(ix, iy); body(g, d, iw, ih, age);
  g.restore();
  // a scrap of a newer bill over one corner
  if (unit(`${d.id}:${d.lines.join()}:scrap`) < 0.2) {
    const sx = unit(d.id + ':sx') < 0.5 ? 0 : w * 0.7, sw = w * 0.3, sh = h * 0.16;
    g.save(); g.beginPath(); torn(g, sx, h - sh, sw, sh, i => unit(`${d.id}:scrap:${i}`), true); g.clip();
    g.fillStyle = col(d, 3, '#e8e2d0'); g.fillRect(sx, h - sh, sw, sh); g.fillStyle = col(d, 2, '#141414');
    fitText(g, 'SALE', sw * 0.7, sh * 0.5, 'display'); g.fillText('SALE', sx + sw / 2, h - sh / 2); g.restore();
  }
}

/** The poster itself: its genre's layout in its style, its surface, then its age. */
function body(g: G, d: Decal, w: number, h: number, age: number): void {
  const ds = d.design ?? DESIGN0, c = ctxOf(g, d, ds, w, h);
  g.save();
  (LAYOUTS[ds.genre] ?? event)(g, c);
  g.restore();
  texture(g, c);
  weather(g, c, age);
}

function ctxOf(_g: G, d: Decal, ds: Design, w: number, h: number): Ctx {
  const seed = `${d.id}:${d.lines.join('/')}:${ds.style}`;
  return {
    d, ds, w, h, P: col(d, 0, '#f2ece0'), A: col(d, 1, '#c0392b'), I: col(d, 2, '#141414'), X: col(d, 3, col(d, 1, '#c0392b')),
    fT: ds.fonts[0] ?? 'sans', fB: ds.fonts[1] ?? ds.fonts[0] ?? 'sans', left: ds.align === 'left', r: i => unit(`${seed}:${i}`),
  };
}
const col = (d: Decal, i: number, dflt: string) => d.palette[i] ?? dflt;

// ---- type ----
/** Text in the style's case. */
function cased(c: Ctx, t: string): string { return c.ds.case === 'upper' ? t.toUpperCase() : c.ds.case === 'lower' ? t.toLowerCase() : t; }
const FILE_FONTS = ['display', 'grotesk', 'didone', 'script', 'hand'];
/** Set the font so the text fits maxW wide and at most maxH tall; the size in px. */
function fitText(g: G, t: string, maxW: number, maxH: number, role: string, bold = true): number {
  const weight = FILE_FONTS.includes(role) ? '' : bold ? 'bold ' : '';
  let px = Math.max(5, Math.floor(maxH));
  g.font = `${weight}${px}px ${family(role)}`;
  const m = g.measureText(t).width;
  if (m > maxW) { px = Math.max(5, Math.floor(px * maxW / m)); g.font = `${weight}${px}px ${family(role)}`; }
  return px;
}
/** Words over up to `n` lines, as big as fits w by h; drawn from y (the first line's middle) down. Returns the bottom. */
function title(g: G, c: Ctx, t: string, x: number, y: number, w: number, h: number, n = 2, role = c.fT): number {
  t = cased(c, t);
  const words = t.split(' ').filter(Boolean);
  // try one line, then two, ... keep the size that's largest
  let best: { lines: string[]; px: number } = { lines: [t], px: 0 };
  for (let k = 1; k <= Math.min(n, Math.max(1, words.length)); k++) {
    const per = Math.ceil(words.length / k), lines: string[] = [];
    for (let i = 0; i < words.length; i += per) lines.push(words.slice(i, i + per).join(' '));
    const lh = h / lines.length;
    let px = Infinity; for (const l of lines) px = Math.min(px, fitText(g, l, w, lh * 0.9, role));
    if (px > best.px) best = { lines, px };
  }
  fitText(g, best.lines[0]!, Infinity, best.px, role);
  const lh = best.px * (role === 'display' ? 0.95 : 1.08);
  g.textAlign = c.left ? 'left' : 'center';
  best.lines.forEach((l, i) => g.fillText(l, c.left ? x : x + w / 2, y + best.px * 0.5 + i * lh));
  g.textAlign = 'center';
  return y + best.lines.length * lh;
}
/** The info lines (venue, date, doors), stacked from y within w by h. */
function info(g: G, c: Ctx, lines: string[], x: number, y: number, w: number, h: number, ink = c.I): void {
  if (!lines.length) return;
  const lh = Math.min(h / lines.length, c.h * 0.065);
  g.fillStyle = ink; g.textAlign = c.left ? 'left' : 'center';
  lines.forEach((l, i) => { fitText(g, cased(c, l), w, lh * 0.78, i === 0 ? c.fB : 'sans', i === 0); g.fillText(cased(c, l), c.left ? x : x + w / 2, y + lh * (i + 0.5)); });
  g.textAlign = 'center';
}
const head = (c: Ctx) => c.d.lines[0] ?? '';
const rest = (c: Ctx) => c.d.lines.slice(1);

// ---- shapes: the styles' vocabulary ----
function shape(g: G, c: Ctx, name: string, x: number, y: number, w: number, h: number, a = c.A, b = c.X, ink = c.I): void {
  const r = c.r, cx = x + w / 2, cy = y + h / 2, s = Math.min(w, h);
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
  switch (name) {
    case 'circle': g.fillStyle = a; g.beginPath(); g.arc(x + w * (0.35 + r(1) * 0.3), y + h * (0.35 + r(2) * 0.3), s * (0.32 + r(3) * 0.12), 0, Math.PI * 2); g.fill();
      if (r(4) < 0.6) { g.fillStyle = b; g.globalAlpha = 0.85; g.beginPath(); g.arc(x + w * (0.25 + r(5) * 0.5), y + h * (0.25 + r(6) * 0.5), s * 0.16, 0, Math.PI * 2); g.fill(); }
      break;
    case 'rings': for (let k = 7; k > 0; k--) { g.fillStyle = k % 2 ? a : b; g.beginPath(); g.arc(cx, cy, s * 0.075 * k, 0, Math.PI * 2); g.fill(); } break;
    case 'bars': g.translate(cx, cy); g.rotate(-0.5 + r(1) * 0.3); for (let k = -8; k <= 8; k++) { g.fillStyle = k % 2 ? a : b; g.fillRect(k * s * 0.09, -s, s * 0.05, s * 2); } break;
    case 'stripes': for (let k = 0; k < 9; k++) { g.fillStyle = k % 2 ? a : b; g.fillRect(x, y + k * h / 9, w, h / 9 + 1); } break;
    case 'grid': {
      g.strokeStyle = ink; g.globalAlpha = 0.35; g.lineWidth = Math.max(1, s * 0.006);
      for (let k = 1; k < 6; k++) { g.beginPath(); g.moveTo(x + k * w / 6, y); g.lineTo(x + k * w / 6, y + h); g.stroke(); g.beginPath(); g.moveTo(x, y + k * h / 6); g.lineTo(x + w, y + k * h / 6); g.stroke(); }
      g.globalAlpha = 1; g.fillStyle = a; g.fillRect(x + Math.floor(r(1) * 4) * w / 6, y + Math.floor(r(2) * 4) * h / 6, w / 3, h / 3);
      g.fillStyle = b; g.fillRect(x + Math.floor(r(3) * 5) * w / 6, y + Math.floor(r(4) * 5) * h / 6, w / 6, h / 6);
      break;
    }
    case 'triangle': g.fillStyle = a; g.beginPath(); g.moveTo(x + w * r(1) * 0.3, y + h); g.lineTo(x + w * (0.4 + r(2) * 0.3), y + h * 0.05); g.lineTo(x + w, y + h * (0.7 + r(3) * 0.3)); g.fill();
      g.fillStyle = b; g.globalAlpha = 0.8; g.beginPath(); g.moveTo(x, y + h * 0.2); g.lineTo(x + w * 0.5, y + h * 0.9); g.lineTo(x, y + h); g.fill(); break;
    case 'wave': for (let k = 0; k < 6; k++) { g.fillStyle = k % 2 ? a : b; g.beginPath(); g.moveTo(x, y + h); for (let i = 0; i <= 20; i++) g.lineTo(x + i * w / 20, y + h * (0.15 + k * 0.15) + Math.sin(i * 0.8 + k + r(1) * 6) * h * 0.05); g.lineTo(x + w, y + h); g.fill(); } break;
    case 'swirl': for (let k = 9; k > 0; k--) { g.fillStyle = [a, b, ink, c.P][k % 4]!; g.beginPath(); for (let i = 0; i <= 48; i++) { const t = i / 48 * Math.PI * 2, rr = s * 0.06 * k * (1 + 0.12 * Math.sin(t * 5 + k * 0.9 + r(1) * 6)); g.lineTo(cx + Math.cos(t) * rr * 1.1, cy + Math.sin(t) * rr); } g.fill(); } break;
    case 'sunburst': { g.translate(x + w / 2, y + h * (r(1) < 0.5 ? 1 : 0.5)); for (let k = 0; k < 24; k++) { g.fillStyle = k % 2 ? a : b; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, s * 2, k * Math.PI / 12, (k + 1) * Math.PI / 12); g.fill(); } break; }
    case 'halftone': { g.fillStyle = a; const n = 12; for (let i = 0; i < n; i++) for (let j = 0; j < n * h / w; j++) { const px = x + (i + 0.5) * w / n, py = y + (j + 0.5) * w / n, t = 1 - Math.hypot(px - x - w * 0.7, py - y - h * 0.3) / (s * 1.1); if (t > 0) { g.beginPath(); g.arc(px, py, w / n * 0.5 * t, 0, Math.PI * 2); g.fill(); } } break; }
    case 'arc': for (let k = 0; k < 4; k++) { g.strokeStyle = k % 2 ? a : b; g.lineWidth = s * 0.08; g.beginPath(); g.arc(x + (r(1) < 0.5 ? 0 : w), y + h, s * (0.3 + k * 0.16), 0, Math.PI * 2); g.stroke(); } break;
    case 'dots': g.fillStyle = a; for (let k = 0; k < 28; k++) { g.beginPath(); g.arc(x + w * r(10 + k), y + h * r(50 + k), s * (0.02 + r(90 + k) * 0.06), 0, Math.PI * 2); g.fill(); } break;
    case 'zigzag': g.strokeStyle = a; g.lineWidth = s * 0.05; for (let k = 0; k < 5; k++) { g.beginPath(); for (let i = 0; i <= 10; i++) g.lineTo(x + i * w / 10, y + h * (0.15 + k * 0.18) + (i % 2 ? -1 : 1) * h * 0.04); g.stroke(); g.strokeStyle = k % 2 ? a : b; } break;
    case 'checker': { const n = 8, cs = w / n; for (let i = 0; i < n; i++) for (let j = 0; j * cs < h; j++) if ((i + j) % 2) { g.fillStyle = a; g.fillRect(x + i * cs, y + j * cs, cs, cs); } break; }
    case 'blob': g.fillStyle = a; g.beginPath(); for (let i = 0; i <= 32; i++) { const t = i / 32 * Math.PI * 2, rr = s * (0.32 + 0.08 * Math.sin(t * 3 + r(1) * 6) + 0.05 * Math.cos(t * 5 + r(2) * 6)); g.lineTo(cx + Math.cos(t) * rr, cy + Math.sin(t) * rr); } g.fill(); break;
    case 'sunset': {
      // the 80s sun, banded, over a grid floor
      const sy = y + h * 0.62, sr = s * 0.36, grad = g.createLinearGradient(0, sy - sr, 0, sy);
      grad.addColorStop(0, b); grad.addColorStop(1, a); g.fillStyle = grad; g.beginPath(); g.arc(cx, sy, sr, Math.PI, 0); g.fill();
      g.fillStyle = c.I; for (let k = 0; k < 5; k++) g.fillRect(x, sy - sr * (0.1 + k * 0.17), w, sr * 0.035 * (5 - k));
      g.fillStyle = c.I; g.fillRect(x, sy, w, y + h - sy);
      g.strokeStyle = a; g.lineWidth = Math.max(1, s * 0.008);
      for (let k = -8; k <= 8; k++) { g.beginPath(); g.moveTo(cx + k * w * 0.02, sy); g.lineTo(cx + k * w * 0.2, y + h); g.stroke(); }
      for (let k = 1; k < 6; k++) { const yy = sy + (y + h - sy) * (k / 6) ** 1.8; g.beginPath(); g.moveTo(x, yy); g.lineTo(x + w, yy); g.stroke(); }
      break;
    }
    case 'chevron': g.fillStyle = a; for (let k = 0; k < 4; k++) { const yy = y + h * (0.1 + k * 0.22); g.beginPath(); g.moveTo(x, yy); g.lineTo(cx, yy + h * 0.12); g.lineTo(x + w, yy); g.lineTo(x + w, yy + h * 0.08); g.lineTo(cx, yy + h * 0.2); g.lineTo(x, yy + h * 0.08); g.fill(); g.fillStyle = k % 2 ? a : b; } break;
    case 'columns': {
      // a Bauhaus composition: a block, a disc and a half-disc
      g.fillStyle = a; g.fillRect(x + w * r(1) * 0.2, y + h * 0.1, w * 0.42, h * 0.8);
      g.fillStyle = b; g.beginPath(); g.arc(x + w * 0.66, y + h * 0.36, s * 0.26, 0, Math.PI * 2); g.fill();
      g.fillStyle = ink; g.beginPath(); g.arc(x + w * 0.62, y + h, s * 0.3, Math.PI, 0); g.fill();
      break;
    }
    case 'frame': g.strokeStyle = a; g.lineWidth = s * 0.03; g.strokeRect(x + s * 0.04, y + s * 0.04, w - s * 0.08, h - s * 0.08); g.lineWidth = s * 0.01; g.strokeRect(x + s * 0.08, y + s * 0.08, w - s * 0.16, h - s * 0.16); break;
    default: break;
  }
  g.restore();
}
/** One of the style's shapes for this poster (or `dflt`). */
const pickShape = (c: Ctx, dflt: string, i = 0) => c.ds.shapes.length ? c.ds.shapes[Math.floor(c.r(200 + i) * c.ds.shapes.length)]! : dflt;
/** The poster's motif: its own, else one of the style's, else `dflt`. */
const pickMotif = (c: Ctx, dflt: string) => (hasMotif(c.d.motif) ? c.d.motif! : c.ds.motifs.length ? c.ds.motifs[Math.floor(c.r(300) * c.ds.motifs.length)]! : dflt);

// ---- the genres' layouts ----
type Layout = (g: G, c: Ctx) => void;

function gig(g: G, c: Ctx): void {
  const { w, h } = c, m = w * 0.07;
  g.fillStyle = c.P; g.fillRect(0, 0, w, h);
  if (c.left) {
    // the Swiss grid: the graphic up and to the right, the name ranged left under it, the details in a column
    shape(g, c, pickShape(c, 'circle'), w * 0.18, h * 0.04, w * 0.8, h * 0.52);
    g.fillStyle = c.I; g.fillRect(m, h * 0.6, w - 2 * m, Math.max(1, h * 0.006));
    g.fillStyle = c.A; title(g, c, head(c), m, h * 0.62, w - 2 * m, h * 0.2, 2);
    info(g, c, rest(c), m, h * 0.83, w * 0.7, h * 0.14);
    return;
  }
  if (c.r(1) < 0.5) {
    shape(g, c, pickShape(c, 'rings'), 0, 0, w, h * 0.62);
    g.fillStyle = c.I; g.fillRect(0, h * 0.62, w, h * 0.38);
    g.fillStyle = c.P; title(g, c, head(c), m, h * 0.64, w - 2 * m, h * 0.18, 2);
    info(g, c, rest(c), m, h * 0.83, w - 2 * m, h * 0.15, c.A);
  } else {
    g.fillStyle = c.A; title(g, c, head(c), m, h * 0.04, w - 2 * m, h * 0.26, 3);
    shape(g, c, pickShape(c, 'bars'), m, h * 0.32, w - 2 * m, h * 0.46);
    if (hasMotif(c.d.motif)) drawMotif(g, c.d.motif!, w * 0.3, h * 0.38, w * 0.4, h * 0.34, [c.I, c.P, c.A]);
    info(g, c, rest(c), m, h * 0.8, w - 2 * m, h * 0.17);
  }
}

function club(g: G, c: Ctx): void {
  const { w, h } = c, m = w * 0.07, dark = lum(c.I) < 0.3 ? c.I : '#0d0b14';
  g.fillStyle = dark; g.fillRect(0, 0, w, h);
  const sh = pickShape(c, 'sunset');
  shape(g, c, sh, 0, h * 0.2, w, h * 0.55, c.A, c.X, dark);
  // the name in neon: a glow, a bright core
  g.save(); g.shadowColor = c.A; g.shadowBlur = w * 0.04; g.fillStyle = c.P === dark ? '#ffffff' : c.P;
  title(g, c, head(c), m, h * 0.04, w - 2 * m, h * 0.2, 2); g.restore();
  info(g, c, rest(c), m, h * 0.78, w - 2 * m, h * 0.19, c.X);
}

function theatre(g: G, c: Ctx): void {
  const { w, h } = c, m = w * 0.1;
  g.fillStyle = c.P; g.fillRect(0, 0, w, h);
  shape(g, c, 'frame', 0, 0, w, h, c.A);
  drawMotif(g, pickMotif(c, 'mask'), w * 0.3, h * 0.08, w * 0.4, h * 0.3, [c.A, c.X, c.P]);
  g.fillStyle = c.I; title(g, c, head(c), m, h * 0.42, w - 2 * m, h * 0.24, 3, c.fT);
  g.fillStyle = c.A; g.fillRect(w * 0.35, h * 0.69, w * 0.3, Math.max(1, h * 0.006));
  info(g, c, rest(c), m, h * 0.72, w - 2 * m, h * 0.2);
}

function exhibition(g: G, c: Ctx): void {
  const { w, h } = c, m = w * 0.07;
  g.fillStyle = c.P; g.fillRect(0, 0, w, h);
  shape(g, c, pickShape(c, 'columns'), 0, 0, w, h * 0.7);
  g.fillStyle = c.I; const left = c.left; c.left = true;
  title(g, c, head(c), m, h * 0.72, w - 2 * m, h * 0.13, 2);
  info(g, c, rest(c), m, h * 0.86, w - 2 * m, h * 0.12); c.left = left;
}

function circus(g: G, c: Ctx): void {
  const { w, h } = c;
  g.fillStyle = c.P; g.fillRect(0, 0, w, h);
  shape(g, c, 'sunburst', 0, 0, w, h, c.A, c.P);
  // the name arched over, outlined
  const t = cased(c, head(c)).toUpperCase(), R = w * 0.62;
  const px = fitText(g, t, w * 1.1, h * 0.12, c.fT);
  g.save(); g.translate(w / 2, h * 0.14 + R); const total = g.measureText(t).width / R; let a = -total / 2;
  for (const ch of t) { const cw = g.measureText(ch).width / R; g.save(); g.rotate(a + cw / 2); g.translate(0, -R);
    g.strokeStyle = c.I; g.lineWidth = px * 0.18; g.strokeText(ch, 0, 0); g.fillStyle = c.X === c.A ? '#ffffff' : c.X; g.fillText(ch, 0, 0); g.restore(); a += cw; }
  g.restore();
  drawMotif(g, pickMotif(c, 'star'), w * 0.3, h * 0.36, w * 0.4, h * 0.3, [c.X, c.I, c.P]);
  g.fillStyle = c.I; g.fillRect(0, h * 0.74, w, h * 0.26);
  info(g, c, rest(c), w * 0.06, h * 0.76, w * 0.88, h * 0.22, '#ffffff');
}

function market(g: G, c: Ctx): void {
  const { w, h } = c, m = w * 0.1;
  g.fillStyle = c.P; g.fillRect(0, 0, w, h);
  g.globalAlpha = 0.35; shape(g, c, 'checker', 0, 0, w, h * 0.08, c.A); shape(g, c, 'checker', 0, h * 0.92, w, h * 0.08, c.A); g.globalAlpha = 1;
  g.fillStyle = c.A; title(g, c, head(c), m, h * 0.1, w - 2 * m, h * 0.22, 2, c.ds.fonts[0] ?? 'script');
  const ms = c.ds.motifs.length ? c.ds.motifs : ['apple', 'flowers', 'grapes'];
  for (let i = 0; i < 3; i++) drawMotif(g, hasMotif(c.d.motif) && i === 1 ? c.d.motif! : ms[(i + Math.floor(c.r(7) * ms.length)) % ms.length]!, w * (0.06 + i * 0.3), h * 0.38, w * 0.28, h * 0.22, [c.A, c.X, c.P]);
  info(g, c, rest(c), m, h * 0.66, w - 2 * m, h * 0.24);
}

const BY_TRAIN: Record<string, string> = { en: 'by train', de: 'mit der Bahn', fr: 'en train', it: 'in treno', rm: 'cun il tren', nl: 'met de trein' };
function travel(g: G, c: Ctx): void {
  const { w, h } = c, lg = c.d.lang.slice(0, 2), seaside = ['tower', 'boat', 'ship', 'gull', 'wave'].includes(c.d.motif ?? '');
  // the railway poster's flat colour: a sky, a sun, far hills, the sea or fields, the place's landmark
  const sky = g.createLinearGradient(0, 0, 0, h * 0.7); sky.addColorStop(0, c.X); sky.addColorStop(1, c.P);
  g.fillStyle = sky; g.fillRect(0, 0, w, h);
  g.fillStyle = mix(c.P, '#ffffff', 0.5); g.beginPath(); g.arc(w * (0.2 + c.r(1) * 0.6), h * 0.2, w * 0.12, 0, Math.PI * 2); g.fill();
  const hill = (y0: number, amp: number, colour: string, k: number) => { g.fillStyle = colour; g.beginPath(); g.moveTo(0, h); for (let i = 0; i <= 16; i++) g.lineTo(i * w / 16, y0 + Math.sin(i * 0.7 + k + c.r(2) * 5) * amp + Math.sin(i * 1.9 + k) * amp * 0.4); g.lineTo(w, h); g.fill(); };
  hill(h * 0.5, h * 0.03, mix(c.A, c.P, 0.55), 1);
  if (seaside) { g.fillStyle = mix(c.A, '#1f4f8a', 0.6); g.fillRect(0, h * 0.58, w, h * 0.3); g.strokeStyle = mix(c.P, '#ffffff', 0.6); g.lineWidth = Math.max(1, h * 0.005); for (let k = 0; k < 5; k++) { g.beginPath(); g.moveTo(w * c.r(10 + k), h * (0.62 + k * 0.04)); g.lineTo(w * c.r(10 + k) + w * 0.15, h * (0.62 + k * 0.04)); g.stroke(); } g.fillStyle = mix(c.P, '#e8c88a', 0.6); g.fillRect(0, h * 0.78, w, h * 0.1); }
  else hill(h * 0.6, h * 0.04, mix(c.A, c.I, 0.4), 3);
  drawMotif(g, hasMotif(c.d.motif) ? c.d.motif! : 'sun', w * 0.18, h * 0.2, w * 0.64, h * 0.56, [c.I, c.A, c.P]);
  // the name in a band, the line under
  g.fillStyle = c.I; g.fillRect(0, h * 0.8, w, h * 0.2);
  g.fillStyle = c.P; title(g, c, head(c), w * 0.06, h * 0.805, w * 0.88, h * 0.12, 1, c.fT);
  const sub = rest(c)[0] ?? BY_TRAIN[lg] ?? BY_TRAIN.en!;
  fitText(g, cased(c, sub), w * 0.8, h * 0.05, c.fB); g.fillStyle = c.A; g.fillText(cased(c, sub), w / 2, h * 0.955);
  const tag = rest(c)[1]; if (tag) { g.fillStyle = c.I; fitText(g, tag, w * 0.86, h * 0.05, c.fB, false); g.fillText(tag, w / 2, h * 0.06); }
}

function fair(g: G, c: Ctx): void {
  const { w, h } = c, m = w * 0.08;
  g.fillStyle = c.P; g.fillRect(0, 0, w, h);
  shape(g, c, pickShape(c, 'sunburst'), 0, h * 0.3, w, h * 0.42, mix(c.A, c.P, 0.6), c.P);
  drawMotif(g, 'bunting', 0, 0, w, h * 0.16, [c.A, c.X, c.I]);
  g.fillStyle = c.A; title(g, c, head(c), m, h * 0.15, w - 2 * m, h * 0.18, 2);
  drawMotif(g, pickMotif(c, 'star'), w * 0.3, h * 0.38, w * 0.4, h * 0.3, [c.A, c.X, c.P]);
  info(g, c, rest(c), m, h * 0.74, w - 2 * m, h * 0.22);
}

function event(g: G, c: Ctx): void {
  const { w, h } = c, m = w * 0.08;
  g.fillStyle = c.P; g.fillRect(0, 0, w, h);
  const sh = pickShape(c, 'blob');
  shape(g, c, sh, 0, h * 0.28, w, h * 0.44, mix(c.A, c.P, 0.25), mix(c.X, c.P, 0.5));
  if (hasMotif(c.d.motif) || c.ds.motifs.length) drawMotif(g, pickMotif(c, 'star'), w * 0.3, h * 0.34, w * 0.4, h * 0.32, [c.I, c.P, c.A]);
  g.fillStyle = c.A; title(g, c, head(c), m, h * 0.05, w - 2 * m, h * 0.22, 2);
  info(g, c, rest(c), m, h * 0.74, w - 2 * m, h * 0.22);
}

function advert(g: G, c: Ctx): void {
  const { w, h } = c, wide = w > h * 1.4, m = Math.min(w, h) * 0.07;
  g.fillStyle = c.P; g.fillRect(0, 0, w, h);
  // a split field, a product shape, the slogan big
  g.fillStyle = c.A; g.beginPath(); g.moveTo(0, 0); g.lineTo(w * (wide ? 0.55 : 1), 0); g.lineTo(w * (wide ? 0.42 : 1), h * (wide ? 1 : 0.42)); g.lineTo(0, h * (wide ? 1 : 0.52)); g.fill();
  const px = wide ? w * 0.7 : w * 0.25, py = wide ? h * 0.12 : h * 0.44, pw = wide ? w * 0.26 : w * 0.5, ph = wide ? h * 0.76 : h * 0.3;
  if (hasMotif(c.d.motif)) drawMotif(g, c.d.motif!, px, py, pw, ph, [c.X, c.I, c.P]);
  else { g.fillStyle = c.X; g.beginPath(); g.ellipse(px + pw / 2, py + ph / 2, pw * 0.3, ph * 0.45, 0, 0, Math.PI * 2); g.fill(); g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(px + pw * 0.38, py + ph * 0.15, pw * 0.06, ph * 0.6); }
  g.fillStyle = c.P; const left = c.left; c.left = true;
  title(g, c, head(c), m, wide ? h * 0.12 : h * 0.06, wide ? w * 0.4 : w - 2 * m, wide ? h * 0.5 : h * 0.3, 3);
  info(g, c, rest(c), m, wide ? h * 0.68 : h * 0.78, wide ? w * 0.36 : w - 2 * m, wide ? h * 0.26 : h * 0.18, wide ? c.P : c.I);
  c.left = left;
}

function notice(g: G, c: Ctx): void {
  const { w, h } = c, m = w * 0.08;
  g.fillStyle = c.P; g.fillRect(0, 0, w, h);
  g.fillStyle = c.A; g.fillRect(0, 0, w, h * 0.06); g.fillRect(0, h * 0.94, w, h * 0.06);
  g.strokeStyle = c.A; g.lineWidth = w * 0.02; g.strokeRect(w * 0.05, h * 0.09, w * 0.9, h * 0.82);
  g.fillStyle = c.A; title(g, c, head(c), m * 1.4, h * 0.2, w - 2.8 * m, h * 0.28, 3, 'sans');
  info(g, c, rest(c), m * 1.4, h * 0.56, w - 2.8 * m, h * 0.26);
}

function lostcat(g: G, c: Ctx): void {
  const { w, h } = c;
  g.fillStyle = '#f7f6f0'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#1a1a1a'; const cc = { ...c, ds: { ...c.ds, case: 'upper' } };
  title(g, cc, head(c), w * 0.08, h * 0.03, w * 0.84, h * 0.15, 1, 'hand');
  // a photocopied photo: grey, the cat
  g.fillStyle = '#b9b7b0'; g.fillRect(w * 0.18, h * 0.2, w * 0.64, h * 0.34);
  drawMotif(g, 'cat', w * 0.22, h * 0.22, w * 0.56, h * 0.3, ['#3b3a38', '#3b3a38', '#b9b7b0']);
  info(g, c, rest(c), w * 0.08, h * 0.56, w * 0.84, h * 0.24, '#1a1a1a');
  // the tear-off tabs with the number
  g.strokeStyle = '#555'; g.lineWidth = 1;
  for (let k = 0; k < 7; k++) { const x = k * w / 7; g.beginPath(); g.moveTo(x, h * 0.82); g.lineTo(x, h); g.stroke(); if (c.r(k) < 0.35) g.clearRect(x + 1, h * 0.84, w / 7 - 2, h * 0.16); }
  g.beginPath(); g.moveTo(0, h * 0.82); g.lineTo(w, h * 0.82); g.stroke();
}

const LAYOUTS: Record<string, Layout> = {
  gig, club, theatre, exhibition, circus, market, travel, fair, event, comedy: event, quiz: event, film: exhibition, sport: event,
  advert, notice, lostcat,
};

// ---- surface and age ----
function texture(g: G, c: Ctx): void {
  const { w, h } = c, t = c.ds.texture;
  if (t === 'halftone') { g.fillStyle = 'rgba(0,0,0,0.07)'; const n = Math.max(4, Math.round(w / 6)); for (let i = 0; i < n; i++) for (let j = 0; j < n * h / w; j++) if ((i + j) % 2) g.fillRect(i * w / n, j * w / n, w / n * 0.45, w / n * 0.45); }
  else if (t === 'grain') { g.fillStyle = 'rgba(0,0,0,0.1)'; for (let k = 0; k < (w * h) / 60; k++) g.fillRect(w * c.r(1000 + k), h * c.r(5000 + k), 1, 1); }
  else if (t === 'riso') { g.globalCompositeOperation = 'multiply'; g.globalAlpha = 0.12; g.fillStyle = c.X; g.fillRect(w * 0.012, h * 0.008, w, h); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; }
  const grad = g.createLinearGradient(0, 0, w, h); grad.addColorStop(0, 'rgba(255,255,255,0.1)'); grad.addColorStop(1, 'rgba(0,0,0,0.1)'); g.fillStyle = grad; g.fillRect(0, 0, w, h);
}
/** Sun and rain on a poster by its age: faded towards the paper's white and its reds first, streaked, creased, torn. */
function weather(g: G, c: Ctx, age: number): void {
  const { w, h } = c;
  if (age === 0) { g.fillStyle = 'rgba(0,0,0,0.06)'; g.fillRect(0, h * 0.5, w, 1); return; }
  g.save();
  g.globalCompositeOperation = 'saturation'; g.fillStyle = `rgba(128,128,128,${age === 1 ? 0.3 : 0.6})`; g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = 'screen'; g.fillStyle = `rgba(70,60,40,${age === 1 ? 0.12 : 0.26})`; g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = 'source-over';
  // rain streaks from the top edge
  g.strokeStyle = 'rgba(40,36,30,0.16)'; g.lineWidth = Math.max(1, w * 0.008);
  for (let k = 0; k < 4 + age * 4; k++) { const x = w * c.r(400 + k); g.beginPath(); g.moveTo(x, 0); g.lineTo(x + w * 0.01, h * (0.2 + c.r(450 + k) * 0.6)); g.stroke(); }
  // a crease and the paste's bubbles
  g.fillStyle = 'rgba(0,0,0,0.1)'; g.fillRect(0, h * (0.3 + c.r(500) * 0.4), w, Math.max(1, h * 0.004));
  if (age === 2) {
    g.globalCompositeOperation = 'destination-out';
    const corner = Math.floor(c.r(501) * 4), cx = corner % 2 ? w : 0, cy = corner > 1 ? h : 0, s = Math.min(w, h) * (0.15 + c.r(502) * 0.2);
    g.beginPath(); g.moveTo(cx, cy); for (let i = 0; i <= 6; i++) { const t = i / 6; g.lineTo(cx + (cx ? -1 : 1) * s * t + (c.r(510 + i) - 0.5) * s * 0.2, cy + (cy ? -1 : 1) * s * (1 - t)); } g.fill();
    g.globalCompositeOperation = 'source-over';
  }
  g.restore();
}

/** The older bills under a layered poster: two or three, offset, in other colours, their type in strips. */
function under(g: G, d: Decal, w: number, h: number): void {
  const r = (i: number) => unit(`${d.id}:under:${i}`);
  const cols = ['#d9cfb8', '#c9433a', '#2e4b7a', '#e2b33c', '#3c6e4f', '#e8e2d0', '#1e1e1e', '#d77fa1'];
  for (let k = 0; k < 3; k++) {
    const x = (r(k) - 0.5) * w * 0.3, y = (r(k + 5) - 0.5) * h * 0.2, bg = cols[Math.floor(r(k + 10) * cols.length)]!, fg = cols[Math.floor(r(k + 20) * cols.length)]!;
    g.fillStyle = bg; g.fillRect(x, y, w, h);
    g.fillStyle = fg; for (let i = 0; i < 4; i++) g.fillRect(x + w * 0.1, y + h * (0.15 + i * 0.2), w * (0.4 + r(k * 10 + i + 30) * 0.5), h * 0.07);
  }
  g.fillStyle = 'rgba(60,50,40,0.25)'; g.fillRect(0, 0, w, h);
}
/** A rectangle's outline with one or two edges torn: a jagged run along them. */
function torn(g: G, x: number, y: number, w: number, h: number, r: (i: number) => number, rough: boolean): void {
  const n = 14, j = Math.min(w, h) * (rough ? 0.08 : 0.03), side = Math.floor(r(0) * 4);
  const edge = (ax: number, ay: number, bx: number, by: number, e: number) => {
    for (let i = 0; i <= n; i++) { const t = i / n, jag = side === e ? (r(i + e * 20 + 1) * j * 2.2) : (r(i + e * 20 + 1) - 0.5) * j * 0.3;
      const nx = by - ay, ny = ax - bx, L = Math.hypot(nx, ny) || 1; g.lineTo(ax + (bx - ax) * t + nx / L * jag, ay + (by - ay) * t + ny / L * jag); }
  };
  g.moveTo(x, y); edge(x, y, x + w, y, 0); edge(x + w, y, x + w, y + h, 1); edge(x + w, y + h, x, y + h, 2); edge(x, y + h, x, y, 3); g.closePath();
}

// ---- colour ----
function rgb(c: string): [number, number, number] { const n = parseInt(c.slice(1, 7), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
/** Relative brightness 0 to 1 of a #rrggbb colour. */
export function lum(c: string): number { if (!/^#[0-9a-f]{6}/i.test(c)) return 0.5; const [r, g, b] = rgb(c); return (0.299 * r + 0.587 * g + 0.114 * b) / 255; }
/** a mixed with b, t of b. */
export function mix(a: string, b: string, t: number): string {
  if (!/^#[0-9a-f]{6}/i.test(a) || !/^#[0-9a-f]{6}/i.test(b)) return a;
  const x = rgb(a), y = rgb(b); return '#' + x.map((v, i) => Math.round(v + (y[i]! - v) * t).toString(16).padStart(2, '0')).join('');
}
