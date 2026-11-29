// Riding with others, the panels: the Solo / With others switch (on the start screen and in the settings), the
// account sheet (sign in, or make an account with a username and a password, and the plain warning that a forgotten
// password can't be recovered), and while riding with others a small pill with how many others are on this train,
// a Wave and a few set phrases (no chat). A lead can put their party on its own clock. Solo is the default; switching reloads into the other mode. Signing in never switches mode.
import './styles/account.css';
import { h, text, ICON } from './dom.ts';
import type { Mode } from '../app/online.ts';
import { PHRASES } from '../sim/shared.ts';
import type { Sheet } from './sheets.ts';

export interface AccountUi {
  /** For the start screen: the switch, and a line about the account when riding with others. */
  start: HTMLElement;
  /** A row for the settings sheet. */
  settings: HTMLElement;
  sheet: Sheet;
  /** Over the ride: how many others on this train, and Wave. */
  pill: HTMLElement;
  setName(name: string | null): void;
  setCount(onTrain: number, here: number, status: string): void;
  setSlot(words: string): void;
  /** The party: whose journey this player has joined (or null), and who has joined theirs. */
  setParty(lead: string | null, followers: string[]): void;
  /** The party's clock: its own (true) or the public one, and whether this player may change it (not following). */
  setClock(own: boolean, canChange: boolean): void;
}

export function buildAccount(o: {
  mode: Mode; name: string | null;
  setMode(m: Mode): void;
  signIn(name: string, password: string): Promise<string | null>;
  signUp(name: string, password: string): Promise<string | null>;
  signOut(): Promise<void>;
  /** A wave (0) or a set phrase (PHRASES). */
  say(i: number): void;
  /** "Others can join me": Anyone (true) or No one. */
  open: boolean; setOpen(v: boolean): void;
  /** Join the journey of the player with this exact name; a reason when that can't be done. */
  join(name: string): Promise<string | null>;
  leaveParty(): void;
  /** A lead takes their party onto its own clock (true) or back to the public one. */
  setPrivate(v: boolean): void;
}): AccountUi {
  const shared = o.mode === 'shared';
  const modeSwitch = () => {
    const btn = (m: Mode, label: string) => h('button', { type: 'button', 'aria-pressed': String(o.mode === m), onclick: () => { if (m !== o.mode) o.setMode(m); } }, label);
    return h('div', { class: 'seg', role: 'group', 'aria-label': 'Solo or with others' }, btn('solo', 'Solo'), btn('shared', 'With others'));
  };

  // the account sheet
  let s!: Sheet, signingUp = false;
  const user = h('input', { type: 'text', name: 'username', autocomplete: 'username', autocapitalize: 'off', spellcheck: 'false', maxlength: 20, placeholder: 'Username', 'aria-label': 'Username' }) as HTMLInputElement;
  const pass = h('input', { type: 'password', name: 'password', autocomplete: 'current-password', maxlength: 72, placeholder: 'Password', 'aria-label': 'Password' }) as HTMLInputElement;
  const err = h('p', { class: 'acct-err', role: 'alert', hidden: true });
  const note = h('p', { class: 'muted acct-note' }, 'Just a name and a password: no email, so a forgotten password can\'t be recovered. Others see your name; your saves stay on this device.');
  const go = h('button', { class: 'btn primary', type: 'submit' }, 'Sign in');
  const swap = h('button', { class: 'btn link', type: 'button' }, 'New here? Make an account');
  const title = h('h3', {}, 'Ride with others');
  const form = h('form', { class: 'acct-form' }, user, pass, err, go, swap) as HTMLFormElement;
  const outName = h('b', {}), outBtn = h('button', { class: 'btn', type: 'button' }, 'Sign out');
  // signed in, riding with others: join a player by their exact name, and whether others may join you
  const friend = h('input', { type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', maxlength: 20, placeholder: 'Their username', 'aria-label': 'Join a player: their username' }) as HTMLInputElement;
  const joinBtn = h('button', { class: 'btn', type: 'submit' }, 'Join');
  const joinErr = h('p', { class: 'acct-err', role: 'alert', hidden: true });
  const joinForm = h('form', { class: 'acct-join' }, h('div', { class: 'label' }, 'Join a player'), h('div', { class: 'acct-joinrow' }, friend, joinBtn), joinErr) as HTMLFormElement;
  joinForm.addEventListener('submit', async e => {
    e.preventDefault(); joinBtn.disabled = true; joinErr.hidden = true;
    const problem = await o.join(friend.value.trim());
    joinBtn.disabled = false;
    if (problem) { text(joinErr, problem); joinErr.hidden = false; }
  });
  const openBtn = (v: boolean, label: string) => h('button', { type: 'button', 'aria-pressed': String(o.open === v), onclick: (e: Event) => { o.setOpen(v); ((e.currentTarget as HTMLElement).parentElement!.querySelectorAll('button')).forEach(b => b.setAttribute('aria-pressed', String(b === e.currentTarget))); } }, label);
  const openRow = h('div', { class: 'row' }, h('span', {}, 'Others can join me'), h('div', { class: 'seg', role: 'group', 'aria-label': 'Others can join me' }, openBtn(true, 'Anyone'), openBtn(false, 'No one')));
  const clockBtn = (v: boolean, label: string) => h('button', { type: 'button', 'aria-pressed': String(!v), onclick: () => o.setPrivate(v) }, label);
  const clockBtns = [clockBtn(false, 'Public'), clockBtn(true, 'Own')];
  const clockRow = h('div', { class: 'row', hidden: true }, h('span', {}, 'Party clock'), h('div', { class: 'seg', role: 'group', 'aria-label': 'Party clock' }, ...clockBtns));
  const partyLine = h('span', {}), leaveBtn = h('button', { class: 'btn', type: 'button', onclick: () => o.leaveParty() }, 'Leave');
  const partyRow = h('div', { class: 'row', hidden: true }, partyLine, leaveBtn);
  const signedIn = h('div', { class: 'acct-in', hidden: true }, h('div', { class: 'row' }, h('span', {}, 'Signed in as ', outName), outBtn),
    ...(shared ? [partyRow, clockRow, openRow, joinForm] : []));
  const panel = h('div', { class: 'panel acct' },
    h('button', { class: 'btn icon close', type: 'button', 'aria-label': 'Close', html: ICON.close, onclick: () => s.close() }),
    title, form, signedIn, note);
  const el = h('div', { class: 'sheet gone', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Ride with others', inert: true }, panel);
  s = {
    el,
    open() { el.classList.remove('gone'); el.removeAttribute('inert'); if (!form.hidden) user.focus({ preventScroll: true }); },
    close() { el.classList.add('gone'); el.setAttribute('inert', ''); },
    isOpen: () => !el.classList.contains('gone'),
  };
  el.addEventListener('click', e => { if (e.target === el) s.close(); });
  addEventListener('keydown', e => { if (e.key === 'Escape' && s.isOpen()) s.close(); });
  const mark = () => {
    text(go, signingUp ? 'Make account' : 'Sign in'); text(swap, signingUp ? 'Have an account? Sign in' : 'New here? Make an account');
    pass.autocomplete = signingUp ? 'new-password' : 'current-password'; pass.placeholder = signingUp ? 'Password (8 or more characters)' : 'Password';
    err.hidden = true;
  };
  swap.addEventListener('click', () => { signingUp = !signingUp; mark(); });
  form.addEventListener('submit', async e => {
    e.preventDefault();
    go.disabled = true; err.hidden = true;
    const problem = await (signingUp ? o.signUp : o.signIn)(user.value.trim(), pass.value);
    go.disabled = false;
    if (problem) { text(err, problem); err.hidden = false; return; }
    pass.value = ''; s.close();
  });
  outBtn.addEventListener('click', async () => { outBtn.disabled = true; await o.signOut(); outBtn.disabled = false; });

  // the start screen's panel and the settings row
  const who = h('span', { class: 'muted' }), acctBtn = h('button', { class: 'btn', type: 'button', onclick: () => s.open() }, 'Sign in');
  const slotLine = h('span', { class: 'muted acct-slot' });
  const start = h('div', { class: 'panel together' },
    h('div', { class: 'row' }, h('span', { class: 'label' }, 'Riding'), modeSwitch()),
    ...(shared ? [h('div', { class: 'row' }, h('div', { class: 'acct-who' }, who, slotLine), acctBtn)] : []));
  const settingsWho = h('span', { class: 'muted' }), settingsBtn = h('button', { class: 'btn', type: 'button', onclick: () => s.open() }, 'Sign in');
  const settings = h('div', { class: 'acct-settings' },
    h('div', { class: 'row' }, h('span', {}, 'Riding'), modeSwitch()),
    ...(shared ? [h('div', { class: 'row' }, settingsWho, settingsBtn)] : []));

  // the pill over the ride
  const count = h('span', {}), with_ = h('span', { class: 'muted', hidden: true });
  const phrases = h('div', { class: 'panel phrases', hidden: true },
    ...PHRASES.slice(1).map((p, i) => h('button', { class: 'btn', type: 'button', onclick: () => { o.say(i + 1); phrases.hidden = true; } }, p)));
  // in a phone held sideways the pill is a small chip in a corner (the toggle and a count) that opens on a tap
  const short = h('span', {}, '0');
  const tog = h('button', { class: 'btn pill-toggle', type: 'button', 'aria-expanded': 'false', 'aria-label': 'Riding with others', onclick: () => { const on = !pill.classList.contains('open'); pill.classList.toggle('open', on); tog.setAttribute('aria-expanded', String(on)); if (!on) phrases.hidden = true; } },
    h('span', { 'aria-hidden': 'true', html: ICON.people }), short);
  const pill = h('div', { class: 'panel others-pill', hidden: !shared },
    tog,
    h('div', { class: 'pill-words' }, count, with_),
    h('button', { class: 'btn', type: 'button', onclick: () => o.say(0) }, 'Wave'),
    h('button', { class: 'btn', type: 'button', 'aria-label': 'Say something', onclick: () => { phrases.hidden = !phrases.hidden; } }, 'Say'),
    phrases);

  const ui: AccountUi = {
    start, settings, sheet: s, pill,
    setName(name) {
      form.hidden = !!name; signedIn.hidden = !name; text(outName, name ?? ''); text(title, name ? 'Your account' : 'Ride with others');
      note.hidden = !!name;
      text(who, name ? `Signed in as ${name}` : 'Sign in to see others'); text(acctBtn, name ? 'Account' : 'Sign in');
      text(settingsWho, name ? `Signed in as ${name}` : 'Not signed in'); text(settingsBtn, name ? 'Account' : 'Sign in');
      pill.classList.toggle('solo', !name);
    },
    setCount(onTrain, here, status) {
      text(short, status === 'live' ? String(onTrain > 0 ? onTrain : here) : '–');
      text(count, status !== 'live' ? (status === 'error' ? 'Offline: riding alone' : status === 'off' ? 'Sign in to see others' : 'Joining…')
        : onTrain > 0 ? `${onTrain} other${onTrain === 1 ? '' : 's'} on this train` : here > 0 ? `${here} other${here === 1 ? '' : 's'} on this departure` : 'No one else yet');
    },
    setSlot(words) { text(slotLine, words); },
    setClock(own, canChange) {
      clockRow.hidden = !canChange;
      clockBtns.forEach((b, k) => b.setAttribute('aria-pressed', String((k === 1) === own)));
      document.body.classList.toggle('own-clock', own && canChange);
    },
    setParty(lead, followers) {
      const words = lead ? `Travelling with ${lead}` : followers.length ? `${followers.join(', ')} ${followers.length === 1 ? 'is' : 'are'} travelling with you` : '';
      partyRow.hidden = !words; leaveBtn.hidden = !lead; text(partyLine, words);
      document.body.classList.toggle('following', !!lead);
      with_.hidden = !words; text(with_, words);
    },
  };
  ui.setName(o.name);
  return ui;
}
