// Murals composed by rule from the motif library (docs/DESIGN.md, Local culture): a painted ground (a sky, a sunburst,
// bands, blocks of colour, or the motif's own pattern repeated), the place's motif big (the Manchester bee, Stockport's
// hat, the viaduct, the Franconian rake, a vine, the mountains), its little ones round it, and the words on a ribbon
// or in big letters; brushed, with the wall's courses showing faintly through. Every choice a hash of the mural's own.
import { unit, type Decal } from '../../sim/packs.ts';
import { family } from './fonts.ts';
import { drawMotif } from './motifs.ts';
import { mix } from './posters.ts';

type G = CanvasRenderingContext2D;
const GROUNDS = ['sky', 'sunburst', 'bands', 'blocks', 'pattern'];
/** Small companions for a motif, scattered round it. */
const COMPANION: Record<string, string> = { bee: 'honeycomb', grapes: 'vine', flowers: 'flowers', star: 'star', heart: 'heart', sun: 'sun', mountain: 'edelweiss', rose: 'rose' };

export function paintMural(g: G, d: Decal, w: number, h: number): void {
  const a = d.palette[0] ?? '#e2553a', b = d.palette[1] ?? '#f2d23c', bg = d.palette[2] ?? '#2a3b8f', r = (i: number) => unit(`${d.id}:${d.lines.join()}:${i}`);
  const motif = d.motif ?? 'heart', text = d.lines[0] ?? '';
  // the painted panel, its corners rounded and rough
  g.save(); g.beginPath(); const rr = Math.min(w, h) * 0.06;
  g.moveTo(rr, 0); g.lineTo(w - rr, 0); g.quadraticCurveTo(w, 0, w, rr); g.lineTo(w, h - rr); g.quadraticCurveTo(w, h, w - rr, h); g.lineTo(rr, h); g.quadraticCurveTo(0, h, 0, h - rr); g.lineTo(0, rr); g.quadraticCurveTo(0, 0, rr, 0); g.clip();
  const ground = GROUNDS[Math.floor(r(1) * GROUNDS.length)]!;
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  if (ground === 'sky') { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, mix(bg, '#ffffff', 0.25)); gr.addColorStop(1, mix(bg, b, 0.4)); g.fillStyle = gr; g.fillRect(0, 0, w, h); }
  else if (ground === 'sunburst') { g.save(); g.translate(w * 0.3, h * 0.5); for (let k = 0; k < 20; k++) { g.fillStyle = k % 2 ? mix(bg, b, 0.3) : bg; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, w * 1.5, k * Math.PI / 10, (k + 1) * Math.PI / 10); g.fill(); } g.restore(); }
  else if (ground === 'bands') { for (let k = 0; k < 6; k++) { g.fillStyle = [bg, mix(bg, a, 0.3), mix(bg, b, 0.35)][k % 3]!; g.beginPath(); g.moveTo(0, h * k / 6); g.bezierCurveTo(w * 0.3, h * (k / 6 - 0.08), w * 0.7, h * (k / 6 + 0.08), w, h * k / 6); g.lineTo(w, h); g.lineTo(0, h); g.fill(); } }
  else if (ground === 'blocks') { for (let k = 0; k < 5; k++) { g.fillStyle = [mix(bg, a, 0.35), mix(bg, b, 0.4), mix(bg, '#ffffff', 0.2)][k % 3]!; g.beginPath(); g.moveTo(w * r(10 + k), 0); g.lineTo(w * r(20 + k), h); g.lineTo(w * r(20 + k) + w * 0.18, h); g.lineTo(w * r(10 + k) + w * 0.1, 0); g.fill(); } }
  else { const small = COMPANION[motif] ?? motif, s = h * 0.22; g.globalAlpha = 0.25; for (let i = 0; i * s < w + s; i++) for (let j = 0; j * s < h + s; j++) drawMotif(g, small, i * s * 1.1 + (j % 2) * s * 0.55, j * s, s, s, [b, a, bg]); g.globalAlpha = 1; }
  // the motif, big; its companions scattered
  const left = text ? r(2) < 0.7 : false, mw = text ? Math.min(w * 0.46, h * 0.9) : h * 0.9;
  const mx = text ? (left ? w * 0.04 : w - mw - w * 0.04) : (w - mw) / 2;
  const comp = COMPANION[motif];
  if (comp && ground !== 'pattern') for (let k = 0; k < 4; k++) { const s = h * (0.12 + r(30 + k) * 0.1); drawMotif(g, comp, w * r(40 + k) * 0.9, h * r(50 + k) * 0.8, s, s, [a, b, bg]); }
  g.save(); g.shadowColor = 'rgba(0,0,0,0.3)'; g.shadowOffsetX = h * 0.015; g.shadowOffsetY = h * 0.02;
  drawMotif(g, motif, mx, h * 0.05, mw, h * 0.9, [a, b, bg]); g.restore();
  if (text) {
    const tx = left ? w * 0.52 : w * 0.04, tw = w * 0.44, role = r(3) < 0.5 ? 'grotesk' : r(3) < 0.8 ? 'script' : 'didone';
    if (r(4) < 0.5) {
      // a ribbon
      g.fillStyle = b; g.beginPath(); g.moveTo(tx - w * 0.02, h * 0.38); g.lineTo(tx + tw + w * 0.02, h * 0.34); g.lineTo(tx + tw, h * 0.5); g.lineTo(tx + tw + w * 0.02, h * 0.66); g.lineTo(tx - w * 0.02, h * 0.62); g.lineTo(tx, h * 0.5); g.closePath(); g.fill();
      g.fillStyle = bg; fitIn(g, text, tw * 0.86, h * 0.2, role); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, tx + tw / 2, h * 0.5);
    } else {
      fitIn(g, text, tw, h * 0.45, role); g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = mix(bg, '#000000', 0.4); g.fillText(text, tx + tw / 2 + h * 0.02, h * 0.52); g.fillStyle = a; g.fillText(text, tx + tw / 2, h * 0.5);
    }
  }
  // brushwork and the wall's courses through the paint
  g.globalAlpha = 0.08; g.fillStyle = '#000000'; for (let y = 0; y < h; y += Math.max(3, h / 26)) g.fillRect(0, y, w, 1);
  g.globalAlpha = 0.07; g.fillStyle = '#ffffff'; for (let k = 0; k < 14; k++) g.fillRect(w * r(60 + k), h * r(80 + k), w * 0.12, Math.max(1, h * 0.01));
  g.globalAlpha = 1;
  g.restore();
}
function fitIn(g: G, t: string, w: number, h: number, role: string): void {
  const weight = ['grotesk', 'script', 'didone', 'display', 'hand'].includes(role) ? '' : 'bold ';
  let px = Math.max(6, Math.floor(h)); g.font = `${weight}${px}px ${family(role)}`;
  const m = g.measureText(t).width; if (m > w) { px = Math.max(6, Math.floor(px * w / m)); g.font = `${weight}${px}px ${family(role)}`; }
}
