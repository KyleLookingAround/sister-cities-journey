import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

// The data's notes (`note`, `sourceNote` and the like) say where a number came from, for whoever edits the data; the
// page never reads them, so they're left out of what it loads. The tests, checks and tools read the files themselves.
function dropNotes(): Plugin {
  const strip = (o: unknown): unknown => Array.isArray(o) ? o.map(strip)
    : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).filter(([k]) => !/note$/i.test(k)).map(([k, v]) => [k, strip(v)])) : o;
  return {
    name: 'twin-towns-drop-notes', enforce: 'pre',
    transform(code, id) { return /[\\/]src[\\/]data[\\/].*\.json$/.test(id) ? { code: JSON.stringify(strip(JSON.parse(code))), map: null } : null; },
  };
}

// GitHub Pages serves the site under /sister-cities-journey/
export default defineConfig({
  base: process.env.GITHUB_ACTIONS ? '/sister-cities-journey/' : '/',
  build: {
    target: 'es2020', sourcemap: false, chunkSizeWarningLimit: 800,
    // world and terrain tiles are fetched as the train comes near: never inline the small ones into the script
    assetsInlineLimit: file => (file.endsWith('.txt') ? false : undefined),
    // two pages: the game and the Coverage page, which has its own script and styles and adds nothing to the game's
    rollupOptions: { input: { main: fileURLToPath(new URL('index.html', import.meta.url)), coverage: fileURLToPath(new URL('coverage.html', import.meta.url)) }, output: { manualChunks: id => (id.includes('/node_modules/three/') ? 'three' : undefined) } },
  },
  plugins: [dropNotes()],
});
