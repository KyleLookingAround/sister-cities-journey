// The Coverage map: a canvas drawn from Natural Earth's units (each country's file loaded only when it has data), filled by
// each region's overall score (skeleton regions in a colour of their own, units with no stations left plain), with the
// lines by tier and the stations over them, labels that keep clear of each other, and pan, pinch and wheel zoom.
// Nothing here is in the game's bundle: it's the Coverage page's own script.
import type { Area, Country, Coverage, Layer, Planned, Topo } from './coverage-types.ts';

// the Vite loaders for the files a country has, by path (none when the lines have not been generated yet)
// (import.meta.glob is declared in src/render/terrain.ts)
const topoFiles = import.meta.glob<() => Promise<Topo>>('../data/coverage-map/[A-Z][A-Z].json', { import: 'default' });
const layerFiles = import.meta.glob<() => Promise<Layer>>('../data/coverage/*.json', { import: 'default' });
const key = (files: Record<string, unknown>, iso: string): string | undefined => Object.keys(files).find(f => f.endsWith(`/${iso}.json`));

const COS = 0.64;   // longitude's squeeze at about 50 degrees north: x = lon * COS, y = -lat, in degrees
const X = (lon: number): number => lon * COS, Y = (lat: number): number => -lat;
const MIN_SCALE = 6, MAX_SCALE = 60000, DETAIL = 16;   // pixels per map unit: the farthest out, the closest in, and where lines and stations appear

interface Unit { name: string; area: number; path: Path2D; bbox: [number, number, number, number]; rings: number[][] }
interface Loaded { iso: string; units: Unit[]; coast: Path2D; border: Path2D; inner: Path2D }
interface Lines { s: Path2D; t: Path2D; T: Path2D; b: Path2D; raw: Layer['lines']; stations: number[] }
export interface Toggles { built: boolean; skeleton: boolean; trams: boolean; stations: boolean }
export interface MapHooks { select(area: number | null, planned: string | null, country: string | null): void }
interface Box { x0: number; y0: number; x1: number; y1: number }
const inRing = (r: number[], x: number, y: number): boolean => {
  let c = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const xi = r[i]!, yi = r[i + 1]!, xj = r[j]!, yj = r[j + 1]!;
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
};
const hex = (s: string): [number, number, number] => { const m = s.trim().replace('#', ''); const v = m.length === 3 ? m.split('').map(c => c + c).join('') : m; return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)]; };

export class CoverageMap {
  readonly canvas: HTMLCanvasElement;
  toggles: Toggles = { built: true, skeleton: true, trams: true, stations: true };
  private ctx: CanvasRenderingContext2D;
  private cx = 0; private cy = 0; private scale = 20;
  private w = 300; private h = 200; private dpr = 1;
  private backdrop: { rings: number[][] }[] = [];
  private loaded = new Map<string, Loaded>();
  private lines = new Map<string, Lines>();
  private loading = new Set<string>();
  private colours: Record<string, string> = {};
  private ramp: [number, number, number][] = [];
  private selected: { area: number | null; planned: string | null; country: string | null } = { area: null, planned: null, country: null };
  private highlight: Path2D | null = null;
  private pointers = new Map<number, { x: number; y: number }>();
  private moved = 0; private downAt = 0; private pinch = 0;
  private dirty = true; private anim = 0;
  private labelsOf: { text: string; x: number; y: number; prio: number; kind: 'country' | 'area' | 'planned' }[] = [];

  constructor(private d: Coverage, backdrop: { countries: { rings: number[][] }[]; unit: number }, private hooks: MapHooks, private plannedAll: Planned[]) {
    this.canvas = document.createElement('canvas'); this.canvas.className = 'map'; this.canvas.tabIndex = 0;
    this.canvas.setAttribute('role', 'application'); this.canvas.setAttribute('aria-label', 'Map of the regions built and in outline. Drag to move, pinch or scroll to zoom, tap a region for its card; the list of regions below does the same by keyboard.');
    this.ctx = this.canvas.getContext('2d')!;
    // the backdrop, as rings in map units
    this.backdrop = backdrop.countries.map(c => ({ rings: c.rings.map(r => r.map((v, i) => (i % 2 ? Y(v * backdrop.unit) : X(v * backdrop.unit)))) }));
    this.readTokens();
    addEventListener('resize', () => this.resize());
    matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => { this.readTokens(); this.rebuildBorders(); this.dirty = true; });
    new ResizeObserver(() => this.resize()).observe(this.canvas);
    this.bind();
    this.resize();
    for (const c of d.countries) if (c.shapes && c.areas) void this.loadCountry(c);
    void this.loadLines('+');
    const tick = (): void => { if (this.dirty) { this.dirty = false; this.draw(); } requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }

  // ---- tokens: the colours are the page's (src/ui/styles/tokens.css), read again when the scheme changes
  private readTokens(): void {
    const cs = getComputedStyle(document.body), t = (n: string): string => cs.getPropertyValue(n).trim();
    for (const n of ['--cov-sea', '--cov-land', '--cov-land-built', '--cov-border', '--cov-border-strong', '--cov-nodata', '--cov-skeleton', '--cov-skel-line', '--cov-skel-dot', '--cov-tram', '--cov-built', '--cov-select', '--cov-label', '--cov-halo', '--cov-planned', '--accent', '--ink', '--cov-district']) this.colours[n] = t(n);
    this.ramp = [0, 1, 2, 3, 4].map(i => hex(t(`--cov-ramp-${i}`) || '#888888'));
  }
  /** The colour for a score, along the ramp. */
  rampAt(score: number): string {
    const f = Math.max(0, Math.min(1, score / 100)) * (this.ramp.length - 1), i = Math.min(this.ramp.length - 2, Math.floor(f)), t = f - i, a = this.ramp[i]!, b = this.ramp[i + 1]!;
    return `rgb(${a.map((v, k) => Math.round(v + (b[k]! - v) * t)).join(',')})`;
  }
  private fillOf(area: number): string {
    if (area < 0) return this.colours['--cov-nodata']!;
    const a = this.d.areas[area]!;
    if (!a.built) return this.colours['--cov-skeleton']!;
    const r = this.d.regions.find(x => x.id === a.id);
    return r ? this.rampAt(r.overall) : this.colours['--cov-skeleton']!;
  }

  // ---- the files
  private async loadCountry(c: Country): Promise<void> {
    const f = key(topoFiles, c.id); if (!f || this.loaded.has(c.id)) return;
    const t = await topoFiles[f]!(); if (this.loaded.has(c.id)) return;
    const arcs = t.arcs.map(a => { const o: number[] = []; let x = 0, y = 0; for (let i = 0; i < a.length; i += 2) { x += a[i]!; y += a[i + 1]!; o.push(X(x * t.unit), Y(y * t.unit)); } return o; });
    const cells = this.d.cells[c.id] ?? [];
    const units: Unit[] = t.units.map(([, name, refs], ui) => {
      const rings = refs.map(ref => { const pts: number[] = []; for (const r of ref) { const a = r < 0 ? arcs[~r]! : arcs[r]!; if (r < 0) { for (let i = a.length - 2; i >= (pts.length ? 2 : 0); i -= 2) pts.push(a[i]!, a[i + 1]!); } else for (let i = pts.length ? 2 : 0; i < a.length; i += 2) pts.push(a[i]!, a[i + 1]!); } return pts; });
      const path = new Path2D(); let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (const r of rings) { for (let i = 0; i < r.length; i += 2) { const x = r[i]!, y = r[i + 1]!; if (i) path.lineTo(x, y); else path.moveTo(x, y); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } path.closePath(); }
      return { name, area: cells[ui] ?? -1, path, bbox: [x0, y0, x1, y1], rings };
    });
    const l: Loaded = { iso: c.id, units, coast: new Path2D(), border: new Path2D(), inner: new Path2D() };
    this.loaded.set(c.id, l); this.arcsOf.set(c.id, { arcs, sides: t.sides });
    this.rebuildBorders(); this.dirty = true;
  }
  private arcsOf = new Map<string, { arcs: number[][]; sides: number[][] }>();
  /** Arcs are drawn by what's on each side: the coast and the country's edge, a border between regions, or (faintly) between two units of one. */
  private rebuildBorders(): void {
    for (const [iso, l] of this.loaded) {
      const o = this.arcsOf.get(iso); if (!o) continue;
      l.coast = new Path2D(); l.border = new Path2D(); l.inner = new Path2D();
      o.arcs.forEach((a, i) => {
        const s = o.sides[i]!, p = s.length < 2 ? l.coast : (l.units[s[0]!]!.area !== l.units[s[1]!]!.area ? l.border : l.inner);
        for (let k = 0; k < a.length; k += 2) { if (k) p.lineTo(a[k]!, a[k + 1]!); else p.moveTo(a[k]!, a[k + 1]!); }
      });
    }
  }
  private async loadLines(iso: string): Promise<void> {
    const f = key(layerFiles, iso); if (!f || this.lines.has(iso) || this.loading.has(iso)) return;
    this.loading.add(iso);
    const layer = await layerFiles[f]!();
    const L: Lines = { s: new Path2D(), t: new Path2D(), T: new Path2D(), b: new Path2D(), raw: layer.lines, stations: layer.stations };
    for (const ln of layer.lines) { const p = L[ln.t]; for (let i = 0; i < ln.p.length; i += 2) { const x = X(ln.p[i + 1]!), y = Y(ln.p[i]!); if (i) p.lineTo(x, y); else p.moveTo(x, y); } }
    this.lines.set(iso, L); this.loading.delete(iso); this.makeHighlight(); this.dirty = true;
  }
  /** The files for the countries in view (once zoomed in enough to see their lines). */
  private wanted(): void {
    if (this.scale < DETAIL) return;
    const v = this.view();
    for (const c of this.d.countries) if (c.bbox && c.stations) { const [x0, y0, x1, y1] = c.bbox; if (X(x1) + 1 >= v.x0 && X(x0) - 1 <= v.x1 && Y(y0) + 1 >= v.y0 && Y(y1) - 1 <= v.y1) void this.loadLines(c.id); }
  }

  // ---- the view
  private view(): Box { const hw = this.w / 2 / this.scale, hh = this.h / 2 / this.scale; return { x0: this.cx - hw, x1: this.cx + hw, y0: this.cy - hh, y1: this.cy + hh }; }
  private resize(): void {
    const r = this.canvas.getBoundingClientRect(); this.dpr = Math.min(2, devicePixelRatio || 1);
    this.w = Math.max(1, r.width); this.h = Math.max(1, r.height);
    this.canvas.width = Math.round(this.w * this.dpr); this.canvas.height = Math.round(this.h * this.dpr);
    if (!this.started && r.width > 50 && r.height > 50) { this.started = true; this.fitTo(this.initialBox(), false); } else this.dirty = true;
  }
  private started = false;
  private initialBox(): Box {
    // the country with the most built places, else the first built one: the UK to start
    const best = [...this.d.countries].filter(c => c.bbox).sort((a, b) => b.builtStations - a.builtStations || b.stations - a.stations)[0];
    const b = best?.bbox ?? [-10, 49, 2, 59];
    return { x0: X(b[0] - 0.4), x1: X(b[2] + 0.4), y0: Y(Math.max(b[3], 56) + 0.5), y1: Y(Math.min(b[1], 50.5) - 0.5) };
  }
  /** Fit a box (map units) to the picture, easing there. */
  fitTo(b: Box, ease = true, pad = 0.12): void {
    const w = Math.max(b.x1 - b.x0, 0.05) * (1 + pad * 2), h = Math.max(b.y1 - b.y0, 0.05) * (1 + pad * 2);
    const s = Math.max(MIN_SCALE, Math.min(MAX_SCALE, Math.min(this.w / w, this.h / h)));
    this.goTo((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, s, ease);
  }
  fitHome(): void { this.fitTo(this.initialBox()); }
  fitEurope(): void { this.fitTo({ x0: X(-11), x1: X(32), y0: Y(64), y1: Y(36) }, true, 0); }
  fitLatLon(pts: [number, number][]): void {
    const xs = pts.map(p => X(p[1])), ys = pts.map(p => Y(p[0]));
    this.fitTo({ x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }, true, 0.4);
  }
  fitArea(area: number): void {
    const a = this.d.areas[area]!, pts: [number, number][] = [[a.lat, a.lon]];
    const cells = this.d.cells[a.country] ?? [], l = this.loaded.get(a.country);
    if (l) l.units.forEach((u, i) => { if (cells[i] === area) { pts.push([-u.bbox[1], u.bbox[0] / COS], [-u.bbox[3], u.bbox[2] / COS]); } });
    this.fitLatLon(pts);
  }
  zoomBy(f: number, px = this.w / 2, py = this.h / 2, ease = true): void {
    const s = Math.max(MIN_SCALE, Math.min(MAX_SCALE, this.scale * f)), k = s / this.scale;
    const mx = this.cx + (px - this.w / 2) / this.scale, my = this.cy + (py - this.h / 2) / this.scale;
    this.goTo(mx - (mx - this.cx) / k, my - (my - this.cy) / k, s, ease);
  }
  private goTo(cx: number, cy: number, s: number, ease: boolean): void {
    cancelAnimationFrame(this.anim);
    const from = { cx: this.cx, cy: this.cy, ls: Math.log(this.scale) }, to = { cx, cy, ls: Math.log(s) }, t0 = performance.now();
    const ms = ease && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 380 : 0;
    const step = (now: number): void => {
      const t = ms ? Math.min(1, (now - t0) / ms) : 1, e = t * t * (3 - 2 * t);
      this.cx = from.cx + (to.cx - from.cx) * e; this.cy = from.cy + (to.cy - from.cy) * e; this.scale = Math.exp(from.ls + (to.ls - from.ls) * e);
      this.dirty = true; this.wanted();
      if (t < 1) this.anim = requestAnimationFrame(step);
    };
    step(t0);
  }

  // ---- what's selected
  select(area: number | null, planned: string | null = null, country: string | null = null): void { this.selected = { area, planned, country }; this.makeHighlight(); this.dirty = true; }
  private makeHighlight(): void {
    const a = this.selected.area; if (a === null) { this.highlight = null; return; }
    const p = new Path2D();
    for (const l of this.loaded.values()) l.units.forEach(u => { if (u.area === a) p.addPath(u.path); });
    this.highlight = p;
  }
  setToggles(t: Toggles): void { this.toggles = t; this.dirty = true; }
  /** Where a point is on the picture, in CSS pixels (for the check, and the page's own use). */
  project(lat: number, lon: number): { x: number; y: number } { return { x: this.w / 2 + (X(lon) - this.cx) * this.scale, y: this.h / 2 + (Y(lat) - this.cy) * this.scale }; }
  /** Whether a country's units are drawn yet (for the check). */
  get shapesLoaded(): string[] { return [...this.loaded.keys()]; }
  get linesLoaded(): string[] { return [...this.lines.keys()]; }
  get state(): { cx: number; cy: number; scale: number } { return { cx: this.cx, cy: this.cy, scale: this.scale }; }

  // ---- the pointer: drag, pinch, wheel, tap
  private bind(): void {
    const c = this.canvas, at = (e: PointerEvent): { x: number; y: number } => { const r = c.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    c.addEventListener('pointerdown', e => { c.setPointerCapture(e.pointerId); this.pointers.set(e.pointerId, at(e)); if (this.pointers.size === 1) { this.moved = 0; this.downAt = performance.now(); } this.pinch = this.span(); cancelAnimationFrame(this.anim); });
    c.addEventListener('pointermove', e => {
      const p = this.pointers.get(e.pointerId); if (!p) return; const n = at(e);
      if (this.pointers.size === 1) { this.cx -= (n.x - p.x) / this.scale; this.cy -= (n.y - p.y) / this.scale; this.moved += Math.abs(n.x - p.x) + Math.abs(n.y - p.y); }
      this.pointers.set(e.pointerId, n);
      if (this.pointers.size === 2) {
        const s = this.span(), mid = this.mid(); this.moved += 99;
        if (this.pinch > 0 && s > 0) { const k = s / this.pinch, ns = Math.max(MIN_SCALE, Math.min(MAX_SCALE, this.scale * k)), kk = ns / this.scale; const mx = this.cx + (mid.x - this.w / 2) / this.scale, my = this.cy + (mid.y - this.h / 2) / this.scale; this.cx = mx - (mx - this.cx) / kk; this.cy = my - (my - this.cy) / kk; this.scale = ns; }
        this.pinch = s;
      }
      this.dirty = true; this.wanted();
    });
    const up = (e: PointerEvent): void => {
      const p = this.pointers.get(e.pointerId); this.pointers.delete(e.pointerId);
      if (p && this.pointers.size === 0 && this.moved < 8 && performance.now() - this.downAt < 600) this.tap(p.x, p.y);
      this.pinch = this.span();
    };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
    c.addEventListener('wheel', e => { e.preventDefault(); const r = c.getBoundingClientRect(); this.zoomBy(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top, false); }, { passive: false });
    c.addEventListener('dblclick', e => { const r = c.getBoundingClientRect(); this.zoomBy(2, e.clientX - r.left, e.clientY - r.top); });
    c.addEventListener('keydown', e => {
      const step = 60 / this.scale;
      if (e.key === 'ArrowLeft') this.cx -= step; else if (e.key === 'ArrowRight') this.cx += step; else if (e.key === 'ArrowUp') this.cy -= step; else if (e.key === 'ArrowDown') this.cy += step;
      else if (e.key === '+' || e.key === '=') { this.zoomBy(1.5); return; } else if (e.key === '-') { this.zoomBy(1 / 1.5); return; } else return;
      e.preventDefault(); this.dirty = true; this.wanted();
    });
  }
  private span(): number { const p = [...this.pointers.values()]; return p.length === 2 ? Math.hypot(p[0]!.x - p[1]!.x, p[0]!.y - p[1]!.y) : 0; }
  private mid(): { x: number; y: number } { const p = [...this.pointers.values()]; return p.length === 2 ? { x: (p[0]!.x + p[1]!.x) / 2, y: (p[0]!.y + p[1]!.y) / 2 } : { x: this.w / 2, y: this.h / 2 }; }
  private tap(px: number, py: number): void {
    const mx = this.cx + (px - this.w / 2) / this.scale, my = this.cy + (py - this.h / 2) / this.scale;
    // a planned region's dot, then a built or skeleton region's unit, then the country
    for (const p of this.plannedAll) for (const [la, lo] of p.points) if (Math.hypot((X(lo) - mx) * this.scale, (Y(la) - my) * this.scale) < 14) { this.hooks.select(null, p.id, null); return; }
    for (const l of this.loaded.values()) for (const u of l.units) {
      const b = u.bbox; if (mx < b[0] || mx > b[2] || my < b[1] || my > b[3]) continue;
      let inside = false; for (const r of u.rings) if (inRing(r, mx, my)) inside = !inside;
      if (inside) { if (u.area >= 0) this.hooks.select(u.area, null, null); else this.hooks.select(null, null, l.iso); return; }
    }
    this.hooks.select(null, null, null);
  }

  // ---- drawing
  private draw(): void {
    const g = this.ctx, k = this.colours, s = this.scale, dpr = this.dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = k['--cov-sea']!; g.fillRect(0, 0, this.w, this.h);
    const tx = this.w / 2 - this.cx * s, ty = this.h / 2 - this.cy * s, px = (x: number): number => x * s + tx, py = (y: number): number => y * s + ty;
    const v = this.view();
    // the backdrop: every country in outline, under the units
    g.setTransform(dpr * s, 0, 0, dpr * s, dpr * tx, dpr * ty); g.lineJoin = 'round';
    g.fillStyle = k['--cov-land']!; g.strokeStyle = k['--cov-border']!; g.lineWidth = 1 / s;
    for (const c of this.backdrop) { const p = new Path2D(); for (const r of c.rings) { for (let i = 0; i < r.length; i += 2) { if (i) p.lineTo(r[i]!, r[i + 1]!); else p.moveTo(r[i]!, r[i + 1]!); } p.closePath(); } g.fill(p); g.stroke(p); }
    // the units, each filled by its region
    for (const l of this.loaded.values()) {
      for (const u of l.units) { const b = u.bbox; if (b[2] < v.x0 || b[0] > v.x1 || b[3] < v.y0 || b[1] > v.y1) continue; g.fillStyle = this.fillOf(u.area); g.fill(u.path, 'evenodd'); }
      g.strokeStyle = k['--cov-district']!; g.lineWidth = 0.6 / s; g.stroke(l.inner);
      g.strokeStyle = k['--cov-border-strong']!; g.lineWidth = 1.2 / s; g.stroke(l.border); g.lineWidth = 1 / s; g.stroke(l.coast);
    }
    if (this.highlight) { g.fillStyle = k['--cov-select']!; g.fill(this.highlight, 'evenodd'); g.strokeStyle = k['--accent']!; g.lineWidth = 2 / s; g.stroke(this.highlight); }
    // the lines, quietest first
    if (s >= DETAIL) {
      const t = this.toggles; g.lineCap = 'round';
      for (const L of this.lines.values()) {
        if (t.skeleton) { g.strokeStyle = k['--cov-skel-line']!; g.lineWidth = (s > 150 ? 1.2 : 0.8) / s; g.stroke(L.s); }
        if (t.trams) { g.strokeStyle = k['--cov-tram']!; g.lineWidth = 1.4 / s; g.stroke(L.t); g.lineWidth = 2 / s; g.stroke(L.T); }
        if (t.built) { g.strokeStyle = k['--cov-built']!; g.lineWidth = 2.6 / s; g.stroke(L.b); }
      }
    }
    // planned regions: a dashed line and hollow dots
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.strokeStyle = k['--cov-planned']!; g.fillStyle = k['--cov-sea']!; g.lineWidth = 2; g.setLineDash([5, 5]);
    for (const p of this.plannedAll) { g.beginPath(); p.points.forEach(([la, lo], i) => (i ? g.lineTo(px(X(lo)), py(Y(la))) : g.moveTo(px(X(lo)), py(Y(la))))); if (p.points.length > 1) g.stroke(); }
    g.setLineDash([]);
    for (const p of this.plannedAll) for (const [la, lo] of p.points) { g.beginPath(); g.arc(px(X(lo)), py(Y(la)), 4, 0, 6.3); g.fill(); g.stroke(); }
    // the stations
    if (this.toggles.stations && s >= DETAIL) {
      const big = s > 400;
      for (const L of this.lines.values()) {
        const st = L.stations;
        for (let i = 0; i < st.length; i += 4) {
          const x = px(X(st[i + 1]!)), y = py(Y(st[i]!)); if (x < -6 || y < -6 || x > this.w + 6 || y > this.h + 6) continue;
          const kind = st[i + 2]!;
          if (kind === 1) { g.fillStyle = k['--cov-built']!; g.fillRect(x - 3, y - 3, 6, 6); g.strokeStyle = k['--cov-halo']!; g.lineWidth = 1; g.strokeRect(x - 3, y - 3, 6, 6); }
          else if (kind === 2) { if (this.toggles.trams && s >= 60) { g.fillStyle = k['--cov-tram']!; const r = big ? 2.4 : 1.6; g.fillRect(x - r, y - r, r * 2, r * 2); } }
          else if (s >= 120) { g.fillStyle = k['--cov-skel-dot']!; const r = big ? 2.4 : 1.4; g.fillRect(x - r, y - r, r * 2, r * 2); }
        }
      }
    }
    this.labels(g, px, py);
  }

  /** Labels, most important first, each kept only if it clears those already placed. */
  private labels(g: CanvasRenderingContext2D, px: (x: number) => number, py: (y: number) => number): void {
    const s = this.scale, out: typeof this.labelsOf = [], cs = this.selected;
    if (s < DETAIL) for (const c of this.d.countries) if (c.bbox && (c.areas || this.loaded.has(c.id))) out.push({ text: c.name.toUpperCase(), x: (X(c.bbox[0]) + X(c.bbox[2])) / 2, y: Y((c.bbox[1] + c.bbox[3]) / 2), prio: 1000 + c.stations, kind: 'country' });
    const nearAll = s >= DETAIL * 0.6;
    this.d.areas.forEach((a, i) => { if (a.built || nearAll || i === cs.area) out.push({ text: a.name, x: X(a.lon), y: Y(a.lat), prio: (a.built ? 500 : 0) + (i === cs.area ? 2000 : 0) + Math.min(300, a.stations), kind: 'area' }); });
    for (const p of this.plannedAll) { const f = p.points[0]; if (f) out.push({ text: p.name, x: X(f[1]), y: Y(f[0]), prio: 400, kind: 'planned' }); }
    out.sort((a, b) => b.prio - a.prio);
    g.font = '600 11px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'; g.textBaseline = 'middle'; g.textAlign = 'center'; g.lineJoin = 'round';
    const placed: [number, number, number, number][] = [];
    for (const l of out) {
      const x = px(l.x), y = py(l.y); if (x < -40 || y < -10 || x > this.w + 40 || y > this.h + 10) continue;
      const wd = g.measureText(l.text).width + 6, r: [number, number, number, number] = [x - wd / 2, y - 7, x + wd / 2, y + 7];
      if (placed.some(q => r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1])) continue;
      placed.push(r);
      g.lineWidth = 3; g.strokeStyle = this.colours['--cov-halo']!; g.fillStyle = l.kind === 'planned' ? this.colours['--cov-planned']! : this.colours['--cov-label']!;
      g.strokeText(l.text, x, y); g.fillText(l.text, x, y);
    }
  }
}
