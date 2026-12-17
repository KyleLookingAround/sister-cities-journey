// The departure board: each train's time, where it's going, its platform, and how it's running ("On time", "Exp
// 09:21", "Delayed", "Cancelled"), with its calling points, how many coaches and when it would get in. On the start
// screen it's how the player picks a train; on the platform a small one keeps them told.
import type { Plan } from '../sim/day.ts';
import { boardStatus } from '../sim/day.ts';
import { callName } from '../sim/calls.ts';
import { hhmm, secs } from '../sim/journey.ts';
import { h, text } from './dom.ts';

export interface BoardRow { id: string; el: HTMLElement; st: HTMLElement; more: HTMLElement; alter: HTMLElement; plan: Plan }
/** Another train leaving the station that the passenger isn't choosing between (src/sim/traffic.ts): its times
 *  (clock s: timetabled and expected), where it's going, its platform and calling points. Shown, not picked. */
export interface OtherDep { id: string; dep: number; exp: number; headsign: string; platform: string; calling: string }

/** Calling points as a board says them. */
export function calling(plan: Plan): string {
  const j = plan.journey, names = j ? j.stops.slice(1, -1).map(s => callName(s.name, s.call.only)) : [];
  if (!names.length) return 'Non-stop';
  return 'Calling at ' + (names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names[0]);
}

/** The start screen's board: at most `cap` of the trains to pick from shown until More (the chosen one always), and
 *  the other traffic behind All departures (`all` on or off, `setAll` when it's pressed). */
export interface BoardOpts { cap?: number; all?: boolean; setAll?(on: boolean): void;
  /** A base clock at a place as its local time (src/sim/zones.ts): a train's arrival abroad in that country's time. */
  local?(clock: number, place: string): string }

/** The board at a station (its name in the caption): the trains to pick from, and the others leaving. */
export function buildBoard(plans: Plan[], pick: ((id: string) => void) | null, compact = false, others: OtherDep[] = [], place = '', opts: BoardOpts = {}): { el: HTMLElement; rows: BoardRow[]; update(clock: number, chosen: string): void } {
  const rows: BoardRow[] = [];
  const list = h('div', { role: pick ? 'radiogroup' : 'list', 'aria-label': 'Departures' });
  const sorted = [...plans].sort((a, b) => secs(a.state.dep) - secs(b.state.dep));
  for (const p of sorted) {
    const j = p.journey, pf = j?.run.leg.calls[0]?.platform ?? '';
    const st = h('span', { class: 'st' }), more = h('span', { class: 'more' }), alter = h('span', { class: 'alter', hidden: true });
    const attrs = pick ? { class: 'dep', type: 'button', role: 'radio', 'aria-checked': 'false', disabled: p.state.status === 'cancelled', onclick: () => pick(p.state.id) } : { class: 'dep', role: 'listitem', 'aria-current': 'false' };
    const el = h(pick ? 'button' : 'div', attrs,
      h('span', { class: 't' }, hhmm(secs(p.state.dep))),
      h('span', { class: 'dest' }, p.state.headsign), st, more, alter);
    if (compact) more.hidden = true;
    rows.push({ id: p.state.id, el, st, more, alter, plan: p }); list.append(el);
  }
  // the other trains, in time order among the choices
  const otherRows = others.map(o => {
    const st = h('span', { class: 'st' }), el = h('div', { class: 'dep other', role: 'listitem', 'data-t': String(o.dep) },
      h('span', { class: 't' }, hhmm(o.dep)), h('span', { class: 'dest', title: o.calling }, o.headsign), st);
    return { o, el, st };
  });
  if (otherRows.length) {
    const all = [...rows.map(r => ({ t: secs(r.plan.state.dep), el: r.el })), ...otherRows.map(r => ({ t: r.o.dep, el: r.el }))].sort((a, b) => a.t - b.t);
    list.replaceChildren(...all.map(x => x.el));
  }
  // the start screen's: All departures (the other traffic, off by default), and More beyond the first few trains
  const allBtn = opts.setAll ? h('button', { class: 'all', type: 'button', 'aria-pressed': String(!!opts.all), onclick: () => opts.setAll!(!opts.all) }, 'All departures') : null;
  let open = false;
  const moreBtn = opts.cap ? h('button', { class: 'more-deps', type: 'button', hidden: true, 'aria-expanded': 'false', onclick: () => { open = !open; el.classList.toggle('open', open); moreBtn!.setAttribute('aria-expanded', String(open)); last?.(); } }) : null;
  let last: (() => void) | null = null;
  // (the small board in the corner scrolls: reachable by the keyboard, and named, for its readers)
  const el = h('div', { class: 'board' + (compact ? ' mini' : ''), ...(compact ? { tabindex: 0, role: 'region', 'aria-label': `Departures from ${place}` } : {}) }, h('div', { class: 'cap' }, h('span', {}, 'Departures'), h('span', { class: 'cap-end' }, ...(allBtn ? [allBtn] : []), h('span', {}, place))), list, ...(moreBtn ? [moreBtn] : []));
  function update(clock: number, chosen: string): void {
    last = () => update(clock, chosen);
    for (const r of otherRows) {
      const late = r.o.exp - r.o.dep >= 60;
      text(r.st, late ? 'Exp ' + hhmm(r.o.exp) : 'On time'); r.st.classList.toggle('late', late);
      r.el.hidden = clock > r.o.exp + 20;
    }
    for (const r of rows) {
      const s = boardStatus(r.plan.state, clock), j = r.plan.journey;
      text(r.st, s.text); r.st.classList.toggle('late', s.late);
      r.el.setAttribute(pick ? 'aria-checked' : 'aria-current', String(r.id === chosen));
      // gone once it's left
      if (j && clock > j.start + j.stops[0]!.dep + 20) r.el.hidden = true;
      if (!compact) {
        const pf = j?.run.leg.calls[0]?.platform, bits = [(pf ? `Plat ${pf} · ` : '') + calling(r.plan)];
        if (r.plan.state.status !== 'cancelled' && j) {
          bits.push(`${r.plan.state.short ? 'Only ' : ''}${r.plan.state.cars} coaches`);
          if (r.plan.arrives) { const end = j.stops[j.stops.length - 1]!.id; bits.push(`Arrives ${opts.local ? opts.local(r.plan.arrives, end) : hhmm(r.plan.arrives)}`); }
        } else if (r.plan.state.cause) bits.push(`Due to ${r.plan.state.cause}`);
        text(r.more, bits.join(' · '));
      }
      // the platform alteration, once it's been announced
      const alt = j?.alteration, said = alt && clock >= j!.start + alt.t;
      r.alter.hidden = !said; if (said) text(r.alter, `Now departing from platform ${alt!.to}`);
    }
    // the first few trains still to leave, the chosen one always; the rest under More
    if (opts.cap && moreBtn) {
      const live = rows.filter(r => !r.el.hidden);
      let extra = 0;
      live.forEach((r, i) => { const beyond = i >= opts.cap! && r.id !== chosen; r.el.classList.toggle('extra', beyond); if (beyond) extra++; });
      moreBtn.hidden = !extra;
      text(moreBtn, open ? 'Fewer trains' : `${extra} more train${extra === 1 ? '' : 's'}`);
    }
  }
  return { el, rows, update };
}
