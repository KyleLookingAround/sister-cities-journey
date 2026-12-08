// Riding with friends, the panels (docs/decisions/ADR-2026-12-07-guests-by-invite.md). No account: "Ride with a friend"
// on the start screen (and in the settings) makes a party and a link to send; a friend who opens the link types a name
// once (kept on their device, shown to the party only) and is beside them. The party gathers on the platform and the
// train's clock starts when the one who made it taps Start journey. While riding, a small pill says who's here and has
// a Wave and a few set phrases (no chat). Solo is the default, and with the setting off none of this is on the page.
import './styles/account.css';
import { h, text, ICON } from './dom.ts';
import { sheet, type Sheet } from './sheet.ts';
import { row } from './rows.ts';
import { PHRASES, nameOk } from '../sim/shared.ts';
import type { AccountUi } from './account.ts';

export function buildFriends(o: {
  /** In a party now, and whether this device made it. */
  riding: boolean; mine: boolean; name: string | null;
  /** Make a party (the page reloads into it). */
  begin(): void;
  /** Leave the party (the page reloads to Solo). */
  leave(): void;
  setName(name: string): void;
  /** The link to send. */
  link(): string;
  /** A wave (0) or a set phrase (PHRASES). */
  say(i: number): void;
}): AccountUi {
  // the sheet: your name, the link, who's here, Leave
  const nameIn = h('input', { type: 'text', name: 'guest', autocomplete: 'nickname', autocapitalize: 'off', spellcheck: 'false', maxlength: 20, placeholder: 'Your name', 'aria-label': 'Your name' }) as HTMLInputElement;
  const nameErr = h('p', { class: 'acct-err', role: 'alert', hidden: true });
  const nameGo = h('button', { class: 'btn primary', type: 'submit' }, o.mine ? 'OK' : 'Join');
  const invited = h('p', { class: 'muted acct-note' }, o.mine ? 'Friends see this name. It stays on this device; no account, no email.' : 'A friend has asked you to ride with them. Friends see this name; it stays on this device.');
  const form = h('form', { class: 'acct-form' }, nameIn, nameErr, nameGo, invited) as HTMLFormElement;
  const asName = h('b', {}), linkIn = h('input', { type: 'text', readonly: true, 'aria-label': 'The link to send', class: 'ride-link' }) as HTMLInputElement;
  const copied = h('span', { class: 'muted', role: 'status' });
  const copy = h('button', { class: 'btn', type: 'button', 'data-copy': '' }, 'Copy link');
  const share = h('button', { class: 'btn', type: 'button', hidden: typeof navigator.share !== 'function' }, 'Share');
  const here = h('p', { class: 'ride-here', role: 'status' });
  const hint = h('p', { class: 'muted acct-note' }, o.mine ? 'Send the link to a friend. The train waits on the platform until you tap Start journey.' : 'The train leaves when the friend who asked you starts the journey.');
  const leaveBtn = h('button', { class: 'btn', type: 'button', onclick: () => o.leave() }, o.mine ? 'End the party' : 'Leave');
  const inParty = h('div', { class: 'acct-in', hidden: true },
    h('div', { class: 'row' }, h('span', {}, 'Riding as ', asName), leaveBtn),
    ...(o.mine ? [h('div', { class: 'acct-join' }, h('div', { class: 'label' }, 'Ride with me'), h('div', { class: 'acct-joinrow' }, linkIn, copy, share), copied)] : []),
    here, hint);
  const s: Sheet = sheet({ label: 'Ride with friends', cls: 'for-account', panel: 'acct', focus: () => (form.hidden ? null : nameIn) }, form, inParty);
  form.addEventListener('submit', e => {
    e.preventDefault();
    const n = nameIn.value.trim();
    if (!nameOk(n)) { text(nameErr, 'Names are 3 to 20 letters, digits, _ or -.'); nameErr.hidden = false; return; }
    nameErr.hidden = true; o.setName(n);
    if (!o.mine) s.close();
  });
  copy.addEventListener('click', async () => {
    const link = o.link();
    try { await navigator.clipboard.writeText(link); text(copied, 'Copied'); } catch { linkIn.select(); text(copied, 'Select the link and copy it'); }
  });
  share.addEventListener('click', () => { void navigator.share?.({ title: 'Window Seat', text: 'Ride with me', url: o.link() }).catch(() => null); });

  // the start screen's panel and the settings row
  const who = h('span', { class: 'muted' }), openBtn = h('button', { class: 'btn', type: 'button', 'data-friends': '', onclick: () => (o.riding ? s.open() : o.begin()) }, o.riding ? 'Friends' : 'Ride with a friend');
  const start = h('div', { class: 'panel together' }, h('div', { class: 'row' }, h('div', { class: 'acct-who' }, h('span', { class: 'label' }, 'Riding'), who), openBtn));
  const settingsWho = h('span', { class: 'muted' });
  const settings = h('div', { class: 'acct-settings' },
    row('Riding', h('button', { class: 'btn', type: 'button', onclick: () => (o.riding ? s.open() : o.begin()) }, o.riding ? 'Friends' : 'Ride with a friend'), { row: 'riding', note: settingsWho }));

  // the pill over the ride
  const count = h('span', {}), with_ = h('span', { class: 'muted', hidden: true });
  const phrases = h('div', { class: 'panel phrases', hidden: true },
    ...PHRASES.slice(1).map((p, i) => h('button', { class: 'btn', type: 'button', onclick: () => { o.say(i + 1); phrases.hidden = true; } }, p)));
  const short = h('span', {}, '0');
  const tog = h('button', { class: 'btn pill-toggle', type: 'button', 'aria-expanded': 'false', 'aria-label': 'Riding with friends', onclick: () => { const on = !pill.classList.contains('open'); pill.classList.toggle('open', on); tog.setAttribute('aria-expanded', String(on)); if (!on) phrases.hidden = true; } },
    h('span', { 'aria-hidden': 'true', html: ICON.people }), short);
  const pill = h('div', { class: 'panel others-pill', hidden: !o.riding },
    tog, h('div', { class: 'pill-words' }, count, with_),
    h('button', { class: 'btn', type: 'button', 'data-wave': '', onclick: () => o.say(0) }, 'Wave'),
    h('button', { class: 'btn', type: 'button', 'aria-label': 'Say something', onclick: () => { phrases.hidden = !phrases.hidden; } }, 'Say'),
    phrases);

  let named: string | null = o.name, lead: string | null = null, friends: string[] = [], status = 'off', began = false;
  const list = (n: string[]) => (n.length <= 1 ? n.join('') : `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]!}`);
  const words = (): void => {
    const live = status === 'live', hereNow = live && friends.length > 0;
    const line = !o.riding ? 'Solo' : !named ? 'Tell your friends your name' : status === 'error' ? 'Offline: riding alone' : !live ? 'Joining…'
      : o.mine ? (hereNow ? `${list(friends)} ${friends.length === 1 ? 'is' : 'are'} here` : 'No one here yet: send the link')
      : lead ? (began ? `Riding with ${list([lead, ...friends.filter(f => f !== lead)])}` : `Waiting for ${lead} to start`) : 'Looking for your friend…';
    text(who, line); text(settingsWho, line); text(here, o.riding && named ? line : ''); text(count, line);
    text(short, live ? String(friends.length) : '–');
    with_.hidden = true;
    pill.classList.toggle('solo', !named);
  };
  const ui: AccountUi = {
    start, settings, sheet: s, pill,
    setName(name) {
      named = name; form.hidden = !o.riding || !!name; inParty.hidden = !o.riding || !name; text(asName, name ?? '');
      if (o.mine && name) linkIn.value = o.link();
      words();
      // a friend arriving by a link with no name yet is asked for one straight away
      if (o.riding && !name && !s.isOpen()) setTimeout(() => { if (!named && !s.isOpen()) s.open(); }, 400);
    },
    setCount(_onTrain, _here, st) { status = st; words(); },
    setSlot() { /* a party's clock is its own: no departure to name */ },
    setClock(own, canChange, running) { began = !!running; document.body.classList.toggle('own-clock', own && canChange); words(); },
    setParty(l, f) { lead = l; friends = f; document.body.classList.toggle('following', !o.mine); words(); },
  };
  ui.setName(o.name);
  return ui;
}
