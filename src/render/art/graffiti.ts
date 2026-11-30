// Graffiti's real forms, each drawn by its own rules (docs/DESIGN.md, Local culture): a tag (a quick marker or spray
// signature, letters leaning and jostling, a swoosh, drips), a throw-up (fat bubble letters, a fill and an outline, a
// shine or two), a piece (wildstyle-ish lettering: letters overlapping and kinked, arrows off them, a fill that fades,
// highlights, a 3D block shadow, a cloud behind), a stencil (sprayed through a cut-out, its bridges and overspray), a
// cluster of stickers, a paste-up (a printed figure on paper, wheat-pasted, its edges lifting) and a buffed patch (grey
// roller paint over what was there, a ghost of it showing). A crew's hand (round, sharp, wild) shapes its letters.
// Everything is a hash of the piece's own text and variant: the same wall looks the same every journey.
import { unit, type Decal } from '../../sim/packs.ts';
import { family } from './fonts.ts';
import { drawMotif, drawSilhouette, hasMotif } from './motifs.ts';

type G = CanvasRenderingContext2D;
const FALLBACK = ['#141414', '#f2f2f2', '#e2553a', '#2a3b8f'];
const col = (d: Decal, i: number) => d.palette[i] ?? d.palette[i % Math.max(1, d.palette.length)] ?? FALLBACK[i % 4]!;
const wob = (d: Decal, v: number, i: number) => unit(`${d.id}:${d.lines.join()}:${v}:${i}`);

/** Paint a piece of graffiti of any form into w by h px. */
export function paintGraffiti(g: G, d: Decal, w: number, h: number, v: number): void {
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineCap = 'round';
  const t = d.lines[0] ?? '';
  switch (d.style) {
    case 'throwup': return throwup(g, d, t, w, h, v);
    case 'piece': return piece(g, d, t, w, h, v);
    case 'stencil': return stencil(g, d, t, w, h, v);
    case 'sticker': case 'stickers': return stickers(g, d, w, h, v);
    case 'pasteup': return pasteup(g, d, w, h, v);
    case 'buff': return buff(g, d, w, h, v);
    default: return tag(g, d, t, w, h, v);
  }
}

/** Fit the font to w by h; px. */
function fit(g: G, t: string, w: number, h: number, role: string, weight = ''): number {
  let px = Math.max(6, Math.floor(h)); g.font = `${weight}${px}px ${family(role)}`;
  const m = g.measureText(t).width; if (m > w) { px = Math.max(6, Math.floor(px * w / m)); g.font = `${weight}${px}px ${family(role)}`; }
  return px;
}
/** Letters one by one along the middle, each nudged, turned and scaled by the hand; returns each one's centre and size. */
function letters(g: G, d: Decal, t: string, v: number, px: number, overlap: number, jitter: number): { ch: string; x: number; y: number; a: number; s: number }[] {
  const ws = [...t].map(ch => g.measureText(ch).width * (1 - overlap));
  const total = ws.reduce((a, b) => a + b, 0); let x = -total / 2;
  return [...t].map((ch, i) => {
    const cw = ws[i]!, o = { ch, x: x + cw / 2, y: (wob(d, v, 10 + i) - 0.5) * px * jitter, a: (wob(d, v, 30 + i) - 0.5) * jitter * 0.9, s: 1 + (wob(d, v, 50 + i) - 0.5) * jitter * 0.5 };
    x += cw; return o;
  });
}
function drips(g: G, d: Decal, v: number, xs: number, y: number, w: number, px: number, ink: string, n: number): void {
  g.strokeStyle = ink; g.lineWidth = Math.max(1, px * 0.035);
  for (let k = 0; k < n; k++) {
    const x = xs + wob(d, v, 70 + k) * w, len = px * (0.15 + wob(d, v, 80 + k) * 0.6);
    g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + len); g.stroke();
    g.beginPath(); g.arc(x, y + len, g.lineWidth * 0.8, 0, Math.PI * 2); g.fillStyle = ink; g.fill();
  }
}

function tag(g: G, d: Decal, t: string, w: number, h: number, v: number): void {
  const ink = col(d, 0), spray = wob(d, v, 0) < 0.5;
  g.save(); g.translate(w / 2, h / 2); g.rotate((wob(d, v, 1) - 0.65) * 0.3); g.transform(1, 0, -0.2 - wob(d, v, 2) * 0.25, 1, 0, 0);
  const role = d.hand === 'sharp' ? 'display' : 'hand', px = fit(g, t, w * 0.8, h * 0.72, role);
  const ls = letters(g, d, t, v, px, 0.12, 0.35);
  if (spray) { g.strokeStyle = ink; g.globalAlpha = 0.18; g.lineWidth = px * 0.12; for (const l of ls) { g.save(); g.translate(l.x, l.y); g.rotate(l.a); g.strokeText(l.ch, 0, 0); g.restore(); } g.globalAlpha = 1; }
  g.fillStyle = ink; g.strokeStyle = ink; g.lineWidth = Math.max(1, px * 0.04);
  for (const l of ls) { g.save(); g.translate(l.x, l.y); g.rotate(l.a); g.scale(l.s, l.s); g.fillText(l.ch, 0, 0); g.strokeText(l.ch, 0, 0); g.restore(); }
  const total = Math.abs(ls[0] ? ls[ls.length - 1]!.x - ls[0].x : 0) + px * 0.5;
  // the underline swoosh, a crown or a star now and then
  g.lineWidth = Math.max(1.5, px * 0.07); g.beginPath(); g.moveTo(-total / 2, px * 0.55); g.quadraticCurveTo(0, px * (0.62 + wob(d, v, 3) * 0.3), total / 2 + px * 0.4, px * 0.3); g.stroke();
  if (wob(d, v, 4) < 0.3) { g.beginPath(); const x0 = ls[0]?.x ?? 0; g.moveTo(x0 - px * 0.2, -px * 0.5); g.lineTo(x0 - px * 0.1, -px * 0.8); g.lineTo(x0, -px * 0.6); g.lineTo(x0 + px * 0.1, -px * 0.8); g.lineTo(x0 + px * 0.2, -px * 0.5); g.stroke(); }
  if (spray) drips(g, d, v, -total / 2, px * 0.3, total, px, ink, 3);
  g.restore();
}

function throwup(g: G, d: Decal, t: string, w: number, h: number, v: number): void {
  const fill = col(d, 0), line = col(d, 1), shadow = d.palette[2];
  g.save(); g.translate(w / 2, h / 2); g.rotate((wob(d, v, 1) - 0.5) * 0.12);
  const sharp = d.hand === 'sharp', role = sharp ? 'display' : 'grotesk';
  const px = fit(g, t, w * 0.72, h * (sharp ? 0.7 : 0.56), role);
  const ls = letters(g, d, t, v, px, sharp ? 0.05 : 0.18, 0.28);
  g.lineJoin = sharp ? 'miter' : 'round';
  const each = (f: (l: (typeof ls)[number]) => void) => { for (const l of ls) { g.save(); g.translate(l.x, l.y); g.rotate(l.a); g.scale(l.s, l.s * 1.08); f(l); g.restore(); } };
  // the shadow, the outline, the fill swollen over it, the fill
  if (shadow) { g.save(); g.translate(px * 0.1, px * 0.1); g.strokeStyle = shadow; g.lineWidth = px * 0.4; each(l => g.strokeText(l.ch, 0, 0)); g.restore(); }
  g.strokeStyle = line; g.lineWidth = px * 0.36; each(l => g.strokeText(l.ch, 0, 0));
  g.strokeStyle = fill; g.lineWidth = px * 0.22; each(l => g.strokeText(l.ch, 0, 0));
  g.fillStyle = fill; each(l => g.fillText(l.ch, 0, 0));
  // a quick fill: thin streaks where the can ran out, the letters' insides outlined faintly
  g.strokeStyle = line; g.lineWidth = Math.max(1, px * 0.03); g.globalAlpha = 0.45; each(l => g.strokeText(l.ch, 0, 0)); g.globalAlpha = 1;
  // shines
  g.strokeStyle = '#ffffff'; g.lineWidth = Math.max(1, px * 0.05);
  for (let k = 0; k < Math.min(4, ls.length); k++) { const l = ls[Math.floor(wob(d, v, 20 + k) * ls.length)]!; g.beginPath(); g.arc(l.x - px * 0.12, l.y - px * 0.18, px * 0.1, Math.PI * 1.1, Math.PI * 1.6); g.stroke(); }
  g.restore();
}

function piece(g: G, d: Decal, t: string, w: number, h: number, v: number): void {
  const a = col(d, 0), b = col(d, 1), line = col(d, 2), hi = col(d, 3);
  // a cloud behind: bubbles and a wash of the second colour, stars
  g.save(); g.globalAlpha = 0.6; g.fillStyle = b;
  for (let k = 0; k < 11; k++) { g.beginPath(); g.ellipse(w * (0.08 + 0.84 * wob(d, v, k)), h * (0.3 + 0.4 * wob(d, v, k + 20)), h * (0.16 + 0.2 * wob(d, v, k + 40)), h * 0.22, 0, 0, Math.PI * 2); g.fill(); }
  g.globalAlpha = 1; g.restore();
  g.save(); g.translate(w / 2, h * 0.48); g.transform(1, -0.05, -0.15, 1, 0, 0);
  const px = fit(g, t, w * 0.76, h * 0.62, 'grotesk');
  const wild = d.hand !== 'round', ls = letters(g, d, t, v, px, wild ? 0.2 : 0.1, wild ? 0.5 : 0.25);
  const each = (f: (ch: string) => void) => { for (const l of ls) { g.save(); g.translate(l.x, l.y); g.rotate(l.a); g.scale(l.s, l.s); f(l.ch); g.restore(); } };
  // the 3D block: the letters stepped down and right in the line colour
  g.fillStyle = line; for (let k = 6; k > 0; k--) { g.save(); g.translate(px * 0.025 * k, px * 0.025 * k); each(ch => g.fillText(ch, 0, 0)); g.restore(); }
  // arrows off a few letters (the wildstyle's kicks)
  if (wild) for (let k = 0; k < Math.min(3, ls.length); k++) {
    const l = ls[Math.floor(wob(d, v, 90 + k) * ls.length)]!, ang = -Math.PI / 2 + (wob(d, v, 95 + k) - 0.5) * 2.2, r0 = px * 0.4, r1 = px * 0.85;
    g.save(); g.translate(l.x, l.y); g.rotate(ang);
    g.fillStyle = line; g.beginPath(); g.moveTo(r0, -px * 0.1); g.lineTo(r1, 0); g.lineTo(r0, px * 0.1); g.fill();
    g.fillStyle = a; g.beginPath(); g.moveTo(r0, -px * 0.06); g.lineTo(r1 - px * 0.08, 0); g.lineTo(r0, px * 0.06); g.fill(); g.restore();
  }
  g.strokeStyle = line; g.lineWidth = px * 0.15; each(ch => g.strokeText(ch, 0, 0));
  const grad = g.createLinearGradient(0, -px / 2, 0, px / 2); grad.addColorStop(0, a); grad.addColorStop(0.55, b); grad.addColorStop(1, a);
  g.fillStyle = grad; each(ch => g.fillText(ch, 0, 0));
  // a band of the highlight colour through the fill, then the edge highlights
  g.save(); g.globalCompositeOperation = 'source-atop'; g.fillStyle = hi; g.globalAlpha = 0.35; g.fillRect(-w, -px * 0.05, w * 2, px * 0.08); g.restore();
  g.strokeStyle = hi; g.lineWidth = Math.max(1, px * 0.03); g.globalAlpha = 0.85; g.save(); g.translate(-px * 0.02, -px * 0.03); each(ch => g.strokeText(ch, 0, 0)); g.restore(); g.globalAlpha = 1;
  g.restore();
  // stars and a shine, the crew's or writer's name small under
  g.fillStyle = hi; for (let k = 0; k < 3; k++) star(g, w * (0.06 + 0.88 * wob(d, v, 60 + k)), h * (0.1 + 0.18 * wob(d, v, 65 + k)), h * 0.05, 4);
  const by = d.lines[1]; if (by) { g.fillStyle = line; fit(g, by, w * 0.3, h * 0.11, 'hand'); g.fillText(by, w * 0.78, h * 0.9); }
}

function stencil(g: G, d: Decal, t: string, w: number, h: number, v: number): void {
  const ink = col(d, 0);
  const fig = hasMotif(d.motif);
  if (fig) drawSilhouette(g, d.motif!, w * 0.04, h * 0.05, t ? h * 0.9 : w * 0.92, h * 0.9, ink);
  if (t) {
    const x0 = fig ? h * 0.95 : 0, px = fit(g, t.toUpperCase(), (w - x0) * 0.92, h * 0.55, 'grotesk');
    g.fillStyle = ink; g.fillText(t.toUpperCase(), x0 + (w - x0) / 2, h / 2);
    // the stencil's bridges: thin gaps through the letters
    g.globalCompositeOperation = 'destination-out'; g.fillRect(0, h / 2 - px * 0.04, w, Math.max(1, px * 0.06)); g.globalCompositeOperation = 'source-over';
  }
  // overspray round it
  g.globalAlpha = 0.16; g.fillStyle = ink; for (let k = 0; k < 70; k++) g.fillRect(w * wob(d, v, k), h * (0.1 + 0.8 * wob(d, v, k + 100)), 1.5, 1.5); g.globalAlpha = 1;
}

function stickers(g: G, d: Decal, w: number, h: number, v: number): void {
  // a cluster slapped on a pipe or a sign: rectangles and discs, overlapping, a white edge, a name or a mark on each
  const names = d.lines.length ? d.lines : ['ZEPH'];
  for (let k = 0; k < 7; k++) {
    const s = Math.min(w, h) * (0.28 + wob(d, v, k) * 0.2), x = w * (0.1 + wob(d, v, k + 10) * 0.8), y = h * (0.15 + wob(d, v, k + 20) * 0.7);
    const bg = col(d, k % Math.max(1, d.palette.length)), round = wob(d, v, k + 30) < 0.35, name = names[k % names.length]!;
    g.save(); g.translate(x, y); g.rotate((wob(d, v, k + 40) - 0.5) * 0.6);
    g.fillStyle = '#f4f4ee'; if (round) { g.beginPath(); g.arc(0, 0, s * 0.55, 0, Math.PI * 2); g.fill(); } else g.fillRect(-s * 0.7, -s * 0.38, s * 1.4, s * 0.76);
    g.fillStyle = bg; if (round) { g.beginPath(); g.arc(0, 0, s * 0.48, 0, Math.PI * 2); g.fill(); } else g.fillRect(-s * 0.64, -s * 0.32, s * 1.28, s * 0.64);
    g.fillStyle = lumOf(bg) > 0.55 ? '#141414' : '#f4f4ee';
    fit(g, name, s * (round ? 0.8 : 1.15), s * 0.4, k % 2 ? 'grotesk' : 'hand'); g.fillText(name, 0, 0);
    g.restore();
  }
}

function pasteup(g: G, d: Decal, w: number, h: number, v: number): void {
  // newsprint, wheat-pasted: wrinkled, its edges ragged and lifting, a figure printed in black
  const paper = '#ecebe4', ink = col(d, 0);
  g.save(); g.beginPath();
  const n = 18; for (let i = 0; i < n; i++) { const t = i / n * Math.PI * 2, rx = w * 0.46, ry = h * 0.46, k = 0.94 + wob(d, v, i) * 0.06;
    g.lineTo(w / 2 + Math.sign(Math.cos(t)) * Math.min(rx, Math.abs(Math.cos(t)) * rx * 1.6) * k, h / 2 + Math.sign(Math.sin(t)) * Math.min(ry, Math.abs(Math.sin(t)) * ry * 1.6) * k); }
  g.closePath(); g.fillStyle = paper; g.fill(); g.clip();
  drawMotif(g, hasMotif(d.motif) ? d.motif! : 'eye', w * 0.1, h * 0.06, w * 0.8, h * (d.lines[0] ? 0.7 : 0.88), [ink, ink, paper], ink);
  // halftone over the print
  g.fillStyle = 'rgba(236,235,228,0.5)'; for (let i = 0; i < w; i += 4) for (let j = (i / 4) % 2 ? 2 : 0; j < h; j += 4) g.fillRect(i, j, 1.5, 1.5);
  if (d.lines[0]) { g.fillStyle = ink; fit(g, d.lines[0].toUpperCase(), w * 0.8, h * 0.14, 'display'); g.fillText(d.lines[0].toUpperCase(), w / 2, h * 0.86); }
  // wrinkles
  g.strokeStyle = 'rgba(0,0,0,0.12)'; g.lineWidth = 1; for (let k = 0; k < 5; k++) { g.beginPath(); g.moveTo(w * wob(d, v, 50 + k), 0); g.lineTo(w * wob(d, v, 60 + k), h); g.stroke(); }
  g.restore();
}

function buff(g: G, d: Decal, w: number, h: number, v: number): void {
  const grey = col(d, 0);
  // the ghost of what was there, then the roller's patch over it, its edge rough, the roller's lines through it
  g.save(); g.globalAlpha = 0.5; g.translate(w / 2, h / 2); g.rotate(-0.1); g.fillStyle = ['#1d2a6b', '#7a1730', '#111418'][Math.floor(wob(d, v, 1) * 3)]!;
  fit(g, 'ZXKR', w * 0.7, h * 0.5, 'hand'); g.fillText(['ZXKR', 'MOTE', 'ARK'][Math.floor(wob(d, v, 2) * 3)]!, 0, 0); g.restore();
  g.fillStyle = grey; g.beginPath();
  const n = 10; g.moveTo(w * 0.04, h * 0.08);
  for (let i = 0; i <= n; i++) g.lineTo(w * (0.04 + 0.92 * i / n), h * (0.04 + wob(d, v, 10 + i) * 0.08));
  for (let i = 0; i <= n; i++) g.lineTo(w * (0.96 - wob(d, v, 30 + i) * 0.04), h * (0.08 + 0.84 * i / n));
  for (let i = n; i >= 0; i--) g.lineTo(w * (0.04 + 0.92 * i / n), h * (0.88 + wob(d, v, 50 + i) * 0.08));
  g.closePath(); g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.08)'; g.lineWidth = Math.max(1, h * 0.04);
  for (let k = 0; k < 6; k++) { const y = h * (0.15 + k * 0.13); g.beginPath(); g.moveTo(w * 0.06, y); g.lineTo(w * 0.94, y + (wob(d, v, 70 + k) - 0.5) * h * 0.05); g.stroke(); }
}

function star(g: G, x: number, y: number, r: number, n = 5): void {
  g.beginPath();
  for (let i = 0; i < n * 2; i++) { const a = -Math.PI / 2 + i * Math.PI / n, rr = i % 2 ? r * 0.4 : r; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
  g.closePath(); g.fill();
}
function lumOf(c: string): number { if (!/^#[0-9a-f]{6}/i.test(c)) return 0.5; const n = parseInt(c.slice(1, 7), 16); return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; }
