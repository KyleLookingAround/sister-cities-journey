// The typefaces the posters, signs and graffiti are painted in (docs/DATA.md, Fonts): five small open-licence fonts
// (SIL Open Font Licence 1.1, src/render/fonts/), the Latin subset of each, loaded once before the decal atlas is
// painted, so every device paints the same letters. The packs name a face by its role; each falls back to the device's
// own if a font couldn't load.
//   display   a tall condensed capital face (Bebas Neue): fly-posters, railway posters, club nights
//   grotesk   a heavy grotesque (Archivo Black): Swiss and German posters, billboards, throw-ups
//   didone    a fat-face serif (Abril Fatface): French affiches, theatre bills, shop fascias
//   script    a round brush script (Pacifico): markets, seaside, 50s and 70s lettering, café signs
//   hand      a marker hand (Sedgwick Ave Display): tags, lost-cat notices, handwritten boards
//   sans, serif, round   the device's own (no file)
const URLS = import.meta.glob<string>('../fonts/*.woff2', { query: '?url', import: 'default', eager: true });

const FILES: Record<string, string> = { display: 'bebas-neue', grotesk: 'archivo-black', didone: 'abril-fatface', script: 'pacifico', hand: 'sedgwick-ave-display' };
const FALLBACK: Record<string, string> = {
  display: '"Bebas Neue", Impact, "Arial Narrow", sans-serif',
  grotesk: '"Archivo Black", "Arial Black", Helvetica, sans-serif',
  didone: '"Abril Fatface", Didot, "Bodoni 72", Georgia, serif',
  script: 'Pacifico, "Brush Script MT", cursive',
  hand: '"Sedgwick Ave Display", "Marker Felt", "Comic Sans MS", cursive',
  sans: '"Arial Narrow", "Helvetica Neue", Arial, sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
  round: '"Arial Rounded MT Bold", "Trebuchet MS", Verdana, sans-serif',
};
/** The CSS family list for a role (an unknown role is the device's sans). */
export function family(role: string | undefined): string {
  const f = FILES[role ?? ''];
  return f ? `"WS ${role}", ${FALLBACK[role!]}` : FALLBACK[role ?? ''] ?? FALLBACK.sans!;
}

let loading: Promise<void> | null = null;
/** Load the fonts (once); resolves when they're ready or after `ms`, whichever comes first, never rejects. */
export function loadFonts(ms = 4000): Promise<void> {
  if (loading) return loading;
  if (typeof FontFace === 'undefined' || typeof document === 'undefined') return (loading = Promise.resolve());
  const all = Object.entries(FILES).map(async ([role, file]) => {
    const url = Object.entries(URLS).find(([p]) => p.endsWith(`/${file}.woff2`))?.[1]; if (!url) return;
    try { const f = new FontFace(`WS ${role}`, `url(${url})`); await f.load(); document.fonts.add(f); } catch { /* the device's own then */ }
  });
  return (loading = Promise.race([Promise.all(all).then(() => undefined), new Promise<void>(r => setTimeout(r, ms))]));
}
