// The rows inside a sheet (src/ui/sheet.ts), one layout for every menu: a label (and a short note under it) on the
// left and the control on the right, at least 44 px tall, grouped into short labelled sections. The controls: a switch,
// a segmented choice, a slider, and a row that opens something (a chevron at its end).
import { h, ICON } from './dom.ts';

type Kid = Node | string | null | undefined;
let uid = 0;

/** A labelled group of rows ("Sound", "Display"); no label for the top group. */
export function section(label: string | null, ...rows: Kid[]): HTMLElement {
  const id = `set-${++uid}`;
  return h('section', { class: 'set', ...(label ? { 'aria-labelledby': id } : {}) },
    label ? h('h4', { class: 'set-label', id }, label) : null, h('div', { class: 'set-rows' }, ...rows));
}

/** The left side of a row: its label and, when there is one, a note in smaller type. */
function words(label: string, note?: Kid): HTMLElement {
  return h('span', { class: 'row-text' }, h('span', { class: 'row-label' }, label), note ? h('small', { class: 'row-note' }, note) : null);
}

/** A row with any control on the right. `row` names it for the checks (data-row). */
export function row(label: string, control: Kid, o: { row?: string; note?: Kid; tag?: 'div' | 'label' } = {}): HTMLElement {
  return h(o.tag ?? 'div', { class: 'row', ...(o.row ? { 'data-row': o.row } : {}) }, words(label, o.note), control);
}

/** A switch (a checkbox drawn as a switch): its row is a label, so a tap anywhere on it flips it. */
export function toggle(label: string, on: (v: boolean, box: HTMLInputElement) => void, o: { row?: string; note?: Kid; aria?: string } = {}): { el: HTMLElement; input: HTMLInputElement } {
  const input = h('input', { type: 'checkbox', role: 'switch', class: 'switch', 'aria-label': o.aria ?? label, onchange: (e: Event) => on((e.target as HTMLInputElement).checked, e.target as HTMLInputElement) }) as HTMLInputElement;
  return { el: row(label, input, { ...o, tag: 'label' }), input };
}

/** A slider. */
export function slider(label: string, r: { min: number; max: number; step: number }, on: (v: number) => void, o: { row?: string; note?: Kid } = {}): { el: HTMLElement; input: HTMLInputElement } {
  const input = h('input', { type: 'range', min: r.min, max: r.max, step: r.step, 'aria-label': label, oninput: (e: Event) => on(Number((e.target as HTMLInputElement).value)) }) as HTMLInputElement;
  return { el: row(label, input, { ...o, tag: 'label' }), input };
}

/** A segmented choice: one of a few, the chosen one pressed. `attr` also puts each value on its button (data-<attr>). */
export function seg<T extends string>(label: string, opts: readonly (readonly [T, string])[], value: T | null, set: (v: T) => void, attr?: string): { el: HTMLElement; set(v: T): void; buttons: HTMLButtonElement[] } {
  const buttons = opts.map(([v, name]) => h('button', { type: 'button', 'aria-pressed': String(v === value), ...(attr ? { [`data-${attr}`]: v } : {}), onclick: () => { set(v); mark(v); } }, name));
  const mark = (v: T) => buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(opts[i]![0] === v)));
  return { el: h('div', { class: 'seg', role: 'group', 'aria-label': label }, ...buttons), set: mark, buttons };
}

/** A row that opens something (another sheet, a page): the whole row is the button, a chevron at its end. */
export function link(label: string, go: (() => void) | string, o: { row?: string; note?: Kid; value?: Kid } = {}): HTMLElement {
  const kids = [words(label, o.note), o.value ? h('span', { class: 'row-value' }, o.value) : null, h('span', { class: 'row-chev', html: ICON.more })];
  const attrs = { class: 'row row-link', ...(o.row ? { 'data-row': o.row } : {}) };
  return typeof go === 'string' ? h('a', { ...attrs, href: go }, ...kids) : h('button', { ...attrs, type: 'button', onclick: go }, ...kids);
}
