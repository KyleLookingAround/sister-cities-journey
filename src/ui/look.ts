// Your look: a small drawing of the player's figure that follows each choice (coat, hat, scarf, glasses, bag), and the
// buttons for each, in a sheet of its own. Colours are the design tokens, as the figure in the scene uses them
// (--map-avatar-coat-N, --map-scarf-N). What's chosen is kept on the device (src/app/prefs.ts) and sent to the others.
import { h } from './dom.ts';
import { sheet, type Sheet } from './sheet.ts';
import { ACCENTS, BAGS, COATS, HATS, type AvatarLook } from '../sim/avatar.ts';

const v = (name: string) => `var(--map-${name})`;

/** The figure for a look, as SVG markup (fixed shapes and token colours; nothing from outside goes into it). */
export function figureSvg(a: AvatarLook): string {
  const coat = v(`avatar-coat-${a.coat + 1}`), accent = v(`scarf-${a.accent + 1}`), skin = v('skin-2'), hair = v('hair-2');
  const bagC = v('bag-2'), rucksack = a.bag === 2;
  const parts: string[] = [];
  if (rucksack) parts.push(`<rect x="31" y="54" width="58" height="44" rx="10" fill="${v('bag-1')}"/>`);
  parts.push(
    `<rect x="42" y="98" width="16" height="48" rx="6" fill="${v('legs-1')}"/><rect x="62" y="98" width="16" height="48" rx="6" fill="${v('legs-1')}"/>`,
    `<rect x="40" y="144" width="19" height="9" rx="4" fill="${v('shoe')}"/><rect x="61" y="144" width="19" height="9" rx="4" fill="${v('shoe')}"/>`,
    `<rect x="24" y="54" width="14" height="46" rx="7" fill="${coat}"/><rect x="82" y="54" width="14" height="46" rx="7" fill="${coat}"/>`,
    `<circle cx="31" cy="104" r="6" fill="${skin}"/><circle cx="89" cy="104" r="6" fill="${skin}"/>`,
    `<path d="M36 52 Q60 44 84 52 L88 112 Q60 118 32 112 Z" fill="${coat}"/>`,
    `<rect x="58.5" y="58" width="3" height="52" fill="rgba(0,0,0,.18)"/>`,
    `<rect x="53" y="42" width="14" height="12" fill="${skin}"/>`,
    `<ellipse cx="60" cy="30" rx="15" ry="17" fill="${skin}"/>`,
  );
  if (a.hat !== 1) parts.push(`<path d="M45 28 Q46 11 60 11 Q74 11 75 28 Q68 20 60 20 Q52 20 45 28 Z" fill="${hair}"/>`);
  if (a.hat === 1) parts.push(`<path d="M44 26 Q44 6 60 6 Q76 6 76 26 Z" fill="${accent}"/><rect x="43" y="22" width="34" height="8" rx="4" fill="${accent}" stroke="rgba(0,0,0,.2)"/>`);
  if (a.hat === 2) parts.push(`<path d="M43 24 Q46 9 62 10 Q80 11 79 26 Q60 20 43 24 Z" fill="${v('coat-2')}"/>`);
  if (a.hat === 3) parts.push(`<path d="M44 24 Q46 8 60 8 Q74 8 76 24 Z" fill="${v('cap-1')}"/><path d="M60 22 Q78 20 84 26 Q70 28 60 26 Z" fill="${v('cap-1')}"/>`);
  if (a.glasses) parts.push(`<g fill="none" stroke="${v('glasses')}" stroke-width="2"><circle cx="53" cy="30" r="5"/><circle cx="67" cy="30" r="5"/><path d="M58 30 h4"/></g>`);
  if (a.scarf) parts.push(`<rect x="46" y="48" width="28" height="10" rx="5" fill="${accent}"/><rect x="62" y="54" width="9" height="26" rx="3" fill="${accent}"/>`);
  if (a.bag === 1) parts.push(`<path d="M44 52 L84 108" stroke="${bagC}" stroke-width="3" fill="none"/><rect x="72" y="100" width="22" height="18" rx="4" fill="${bagC}"/>`);
  if (rucksack) parts.push(`<path d="M44 54 v26 M76 54 v26" stroke="${v('bag-1')}" stroke-width="4" fill="none"/>`);
  return `<svg viewBox="0 0 120 160" role="img" aria-label="Your look" xmlns="http://www.w3.org/2000/svg">${parts.join('')}</svg>`;
}

/** Your look, a sheet of its own: the figure at the top, following each choice, and the choices grouped beneath (coat,
 *  hat, scarf and its colour, glasses, bag). Edits `a` in place and calls `on` with it on each change; `sync` shows a
 *  look. Opened from the settings (Back returns there) and from the outside view's buttons. */
export function lookSheet(a: AvatarLook, on: (a: AvatarLook) => void): Sheet & { sync(a: AvatarLook): void } {
  const view = h('div', { class: 'look-view', 'data-look': '' });
  const marks: (() => void)[] = [];
  const pick = (label: string, key: 'coat' | 'hat' | 'accent' | 'bag', names: readonly string[], swatch?: (i: number) => string): HTMLElement => {
    const btns = names.map((n, i) => h('button', { type: 'button', 'data-i': String(i), 'aria-label': n, title: n, class: swatch ? 'sw' : '', style: swatch ? `--sw:${swatch(i)}` : '', onclick: () => { a[key] = i; on(a); paint(); } }, swatch ? '' : n));
    marks.push(() => btns.forEach((b, i) => b.setAttribute('aria-pressed', String(a[key] === i))));
    return h('div', { class: swatch ? 'seg swatches' : 'seg', role: 'group', 'aria-label': label }, ...btns);
  };
  const flag = (label: string, key: 'scarf' | 'glasses'): HTMLElement => {
    const yes = h('button', { type: 'button', onclick: () => { a[key] = true; on(a); paint(); } }, 'Yes'), no = h('button', { type: 'button', onclick: () => { a[key] = false; on(a); paint(); } }, 'No');
    marks.push(() => { yes.setAttribute('aria-pressed', String(a[key])); no.setAttribute('aria-pressed', String(!a[key])); });
    return h('div', { class: 'seg', role: 'group', 'aria-label': label }, no, yes);
  };
  const group = (label: string, ...kids: HTMLElement[]) => h('section', { class: 'look-group' }, h('h4', { class: 'set-label' }, label), ...kids);
  const paint = () => { view.innerHTML = figureSvg(a); for (const m of marks) m(); };
  const done = h('button', { class: 'btn primary', type: 'button', onclick: () => s.back() }, 'Done');
  const s = sheet({ label: 'Your look', cls: 'for-look', panel: 'look', foot: [done] }, view,
    h('div', { class: 'look-groups' },
      group('Coat', pick('Coat', 'coat', COATS, i => v(`avatar-coat-${i + 1}`))),
      group('Hat', pick('Hat', 'hat', HATS)),
      group('Scarf', flag('Scarf', 'scarf'), h('div', { class: 'look-sub' }, h('span', { class: 'row-note' }, 'Colour (scarf and beanie)'), pick('Colour', 'accent', ACCENTS, i => v(`scarf-${i + 1}`)))),
      group('Glasses', flag('Glasses', 'glasses')),
      group('Bag', pick('Bag', 'bag', BAGS)))) as Sheet & { sync(a: AvatarLook): void };
  s.sync = x => { Object.assign(a, x); paint(); };
  paint();
  return s;
}
