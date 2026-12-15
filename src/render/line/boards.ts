// Departure boards and station clocks by country (docs/DESIGN.md, Boards and clocks by country): a board's face drawn on
// a canvas in its country's look (src/data/countries/signs.json, boards: Britain's amber dot matrix and black LCD, DB's
// blue and white, SNCF's navy with yellow times, SBB's blue, NS's blue under a yellow head, the SNCB's black, ÖBB's dark
// with a red head), its words in the station's language and its times as the country writes them (src/sim/boards.ts);
// and the station clocks, one canvas per kind of clock shared by every station that has it (the Swiss clock's red
// second hand sweeping round in 58.5 s and pausing at the top). tick() redraws a clock when its hands move (a second for
// the Swiss, a minute for the rest) and a station's board when its first train has gone: a few small canvases a
// second at most, nothing per frame.
import * as THREE from 'three';
import { mapColor } from '../palette.ts';
import { boardKit, fmtTime, infoOf, type BoardKit, type ClockLook, type Departure } from '../../sim/boards.ts';

const hex = (name: string, fb: string): string => '#' + mapColor(name, fb).getHexString();
const SANS = '"Helvetica Neue", Helvetica, Arial, "Liberation Sans", sans-serif', MONO = 'ui-monospace, Menlo, "DejaVu Sans Mono", monospace';

export interface BoardLine { time: string; dest: string; plat: string; info: string; late?: boolean }

/** Draw a departure board's face: a case, the panel, the title (in a head band where the look has one), the column
 *  heads, and up to as many rows as fit; led and lcd boards in Britain's way, flat ones in the continent's. */
export function drawBoard(x: CanvasRenderingContext2D, W: number, H: number, kit: BoardKit, title: string, rows: BoardLine[], foot = '', maxRows = 8): void {
  const L = kit.look, w = kit.words, led = L.look === 'led';
  x.fillStyle = hex(L.bg, '#16181b'); x.fillRect(0, 0, W, H);
  const m = Math.round(H * 0.035); x.fillStyle = hex(L.panel, '#050505'); x.fillRect(m, m, W - 2 * m, H - 2 * m);
  const font = (px: number, bold = false) => `${bold ? 700 : led ? 400 : 500} ${Math.round(px)}px ${led ? MONO : SANS}`;
  x.textBaseline = 'middle'; x.textAlign = 'left';
  const headH = H * (maxRows <= 3 ? 0.24 : 0.14), pad = W * 0.03;
  if (L.head) { x.fillStyle = hex(L.head, '#ffffff'); x.fillRect(m, m, W - 2 * m, headH); }
  x.fillStyle = L.head ? hex(L.headInk ?? L.ink, '#0a2a7a') : hex(L.ink, '#ffffff');
  x.font = font(headH * 0.6, true); x.fillText(title, pad, m + headH / 2);
  // the columns: time, destination, platform, information
  const cols = [pad, W * 0.2, W * 0.72, W * 0.82], rowsTop = m + headH + H * 0.02;
  const colH = maxRows <= 3 ? 0 : H * 0.07;
  if (colH) { x.font = font(colH * 0.7); x.fillStyle = hex(L.dim, '#8a6200'); [w.time, w.dest, w.plat, w.info].forEach((t, i) => x.fillText(t, cols[i]!, rowsTop + colH / 2)); }
  const rowH = (H - m - (rowsTop + colH) - (foot ? H * 0.08 : H * 0.02)) / maxRows;
  rows.slice(0, maxRows).forEach((r, i) => {
    const y = rowsTop + colH + rowH * (i + 0.5);
    x.font = font(rowH * 0.62, !led); x.fillStyle = hex(L.time, '#ffb000'); x.fillText(r.time, cols[0]!, y);
    x.fillStyle = hex(L.ink, '#ffb000'); x.font = font(rowH * 0.62);
    let d = r.dest; while (x.measureText(d).width > cols[2]! - cols[1]! - W * 0.015 && d.length > 4) d = d.slice(0, -1);
    x.fillText(d, cols[1]!, y); x.fillText(r.plat, cols[2]!, y);
    x.fillStyle = r.late ? hex(L.late, '#ff7a3a') : hex(L.dim, '#8a6200'); x.font = font(rowH * 0.5);
    let n = r.info; while (x.measureText(n).width > W - m - cols[3]! - 4 && n.length > 3) n = n.slice(0, -1);
    x.fillText(n, cols[3]!, y);
  });
  if (foot) { x.font = font(H * 0.05); x.fillStyle = hex(L.late, '#ff7a3a'); x.fillText(foot, pad, H - m - H * 0.04); }
  // a dot matrix's dots: a fine dark grid over the lettering
  if (led) {
    x.fillStyle = 'rgba(0,0,0,0.55)'; const s = Math.max(3, Math.round(H / 90));
    for (let yy = m; yy < H - m; yy += s) x.fillRect(m, yy, W - 2 * m, 1);
    for (let xx = m; xx < W - m; xx += s) x.fillRect(xx, m, 1, H - 2 * m);
  }
}

/** A station clock's face and hands at a clock time (s since midnight). */
function drawClock(x: CanvasRenderingContext2D, S: number, c: ClockLook, t: number): void {
  const r = S / 2, ink = hex(c.ink, '#111214');
  x.clearRect(0, 0, S, S);
  x.fillStyle = hex(c.case, '#2a2d31'); x.beginPath(); x.arc(r, r, r - 1, 0, Math.PI * 2); x.fill();
  x.fillStyle = hex(c.face, '#fbfbf8'); x.beginPath(); x.arc(r, r, r * 0.9, 0, Math.PI * 2); x.fill();
  x.save(); x.translate(r, r); x.fillStyle = ink;
  if (c.marks === 'bars') for (let k = 0; k < 60; k++) { const big = k % 5 === 0; x.save(); x.rotate(k * Math.PI / 30); x.fillRect(-(big ? r * 0.035 : r * 0.012), -r * 0.84, big ? r * 0.07 : r * 0.024, big ? r * 0.2 : r * 0.07); x.restore(); }
  else { x.font = `600 ${Math.round(r * 0.22)}px ${SANS}`; x.textAlign = 'center'; x.textBaseline = 'middle'; for (let k = 1; k <= 12; k++) { const a = k * Math.PI / 6; x.fillText(String(k), Math.sin(a) * r * 0.68, -Math.cos(a) * r * 0.68); } }
  const day = ((t % 43200) + 43200) % 43200, mins = Math.floor(day / 60), sec = day % 60;
  const hand = (a: number, len: number, w: number, tail = 0.18) => { x.save(); x.rotate(a); x.fillRect(-w / 2, -r * len, w, r * (len + tail)); x.restore(); };
  hand((mins / 720) * Math.PI * 2, 0.5, r * 0.1);
  hand(((mins % 60) / 60) * Math.PI * 2, 0.78, r * 0.075);
  if (c.second) {
    // the Swiss way: round in 60 - stop seconds, then held at the top until the minute
    const run = 60 - (c.stop ?? 0), a = Math.min(1, sec / run) * Math.PI * 2;
    x.fillStyle = hex(c.second, '#d4121a'); hand(a, 0.6, r * 0.028, 0.3);
    if (c.disc) { x.save(); x.rotate(a); x.beginPath(); x.arc(0, -r * 0.58, r * 0.1, 0, Math.PI * 2); x.fill(); x.restore(); }
    x.beginPath(); x.arc(0, 0, r * 0.04, 0, Math.PI * 2); x.fill();
  }
  x.restore();
}

interface ClockFace { look: ClockLook; cv: HTMLCanvasElement; tex: THREE.CanvasTexture; shown: number }
const clocks = new Map<string, ClockFace>();
/** The shared texture for a kind of clock (src/data/countries/signs.json, clocks). */
export function clockTex(id: string, look: ClockLook): THREE.CanvasTexture {
  let c = clocks.get(id);
  if (!c) {
    const cv = document.createElement('canvas'); cv.width = cv.height = 128;
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    c = { look, cv, tex, shown: -1 }; drawClock(cv.getContext('2d')!, 128, look, 9 * 3600); clocks.set(id, c);
  }
  return c.tex;
}

interface StationBoard { kit: BoardKit; title: string; deps: Departure[]; cv: HTMLCanvasElement; tex: THREE.CanvasTexture; first: number }
/** One board face per station (kept, as the running-in boards are, for a station drawn again when the train nears it). */
const boards = new Map<string, StationBoard>();
const ROWS = 3;
/** A station's platform board: its next trains from the timetable, in its country's look, redrawn as each one goes. */
export function stationBoardTex(key: string, styleId: string, title: string, deps: Departure[], from: number): THREE.CanvasTexture {
  const had = boards.get(key); if (had) return had.tex;
  const kit = boardKit(styleId), cv = document.createElement('canvas'); cv.width = 512; cv.height = 160;
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const b: StationBoard = { kit, title, deps, cv, tex, first: -1 };
  boards.set(key, b); paint(b, from);
  return tex;
}
function paint(b: StationBoard, clock: number): void {
  let i = b.deps.findIndex(d => d.dep >= clock - 30); if (i < 0) i = b.deps.length;
  if (i === b.first) return; b.first = i;
  const rows = b.deps.slice(i, i + ROWS).map(d => ({ time: fmtTime(d.dep, b.kit.time), dest: d.dest, plat: d.plat, info: infoOf(b.kit.words, 0) }));
  drawBoard(b.cv.getContext('2d')!, b.cv.width, b.cv.height, b.kit, b.title, rows, '', ROWS);
  b.tex.needsUpdate = true;
}

let lastTick = -1;
/** The clocks' hands and the boards' first trains at a clock time (s): redrawn only when they change. */
export function tickBoards(clock: number): void {
  const s = Math.floor(clock); if (s === lastTick) return; lastTick = s;
  for (const c of clocks.values()) {
    const key = c.look.second ? s : Math.floor(s / 60); if (key === c.shown) continue;
    c.shown = key; drawClock(c.cv.getContext('2d')!, 128, c.look, s); c.tex.needsUpdate = true;
  }
  for (const b of boards.values()) paint(b, clock);
}
