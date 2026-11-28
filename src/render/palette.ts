// The world's colours, read from the design tokens (src/ui/styles/tokens.css) so the scene and the page share one
// palette. Each caller names its token and a fallback, so a token missing from the stylesheet never turns magenta.
import * as THREE from 'three';

let css: CSSStyleDeclaration | null = null;
const cache = new Map<string, THREE.Color>();

/** The colour of the token --map-<name>, read once. */
export function mapColor(name: string, fallback: string): THREE.Color {
  let c = cache.get(name);
  if (!c) {
    if (!css && typeof getComputedStyle === 'function') css = getComputedStyle(document.documentElement);
    const v = css?.getPropertyValue('--map-' + name).trim();
    c = new THREE.Color(v || fallback); cache.set(name, c);
  }
  return c;
}
