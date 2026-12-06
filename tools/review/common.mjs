// What the review tools share (tools/golden.mjs, tools/digest.mjs; docs/REVIEW-TOOLS.md): the game's page tokens for
// their pages, HTML escaping and a little inline Markdown, git, and a server for the built page.
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = join(dirname(fileURLToPath(import.meta.url)), '../..');

/** The page's tokens from src/ui/styles/tokens.css (its colours, type and spacing, not the world's --map-* ones), as a
 *  :root block, so the review pages wear the game's colours. */
export function pageTokens() {
  const css = readFileSync(join(root, 'src/ui/styles/tokens.css'), 'utf8');
  const first = css.slice(css.indexOf(':root{'), css.indexOf('}', css.indexOf(':root{')));
  const vars = [...first.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)].filter(([, k]) => !k.startsWith('--map-')).map(([, k, v]) => `${k}:${v.trim()}`);
  return `:root{color-scheme:dark;${vars.join(';')}}`;
}

export const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
/** Inline Markdown as the docs use it: `code`, **bold**, *italic*, [links](url). */
export const md = s => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>').replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2">$1</a>');

/** A git command's output (trimmed), or null if it fails. */
export function git(...args) {
  try { return execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 256 << 20, stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; }
}
/** A file's bytes at a revision, or null. */
export function gitBlob(rev, path) {
  try { return execFileSync('git', ['show', `${rev}:${path}`], { cwd: root, maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return null; }
}

/** Serve a build (dist/) on a free port at its base path; resolves to { url, close }. */
export async function serveDist(dist) {
  const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.txt': 'text/plain', '.png': 'image/png', '.jpg': 'image/jpeg', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.bin': 'application/octet-stream' };
  const base = (readFileSync(join(dist, 'index.html'), 'utf8').match(/src="(\/[^"]*?\/)assets\//) || [, '/'])[1];
  const server = createServer((req, res) => {
    try {
      const path = decodeURIComponent(req.url.split('?')[0]);
      if (!path.startsWith(base)) { res.writeHead(404); res.end(); return; }
      const p = join(dist, normalize(path.slice(base.length).replace(/^\/+/, '') || 'index.html'));
      if (!p.startsWith(dist) || !existsSync(p) || !statSync(p).isFile()) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream' }); res.end(readFileSync(p));
    } catch { res.writeHead(404); res.end(); }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${server.address().port}${base}`, close: () => server.close() };
}
