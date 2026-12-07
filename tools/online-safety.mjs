// Proves a game account can't touch the other app sharing the Supabase project: signs in as a game player and tries
// to read and write public.items, public.members, public.pinterest_seen and the "photos" bucket, to call
// public.is_household, and to reach the game's own schema through the REST API. Every attempt must come back empty or
// refused; it reads no row of the other app (a refusal, or an empty answer, is all it looks at). It also checks
// that public sign-up is still off. Run: node tools/online-safety.mjs <username> <password>
import { createClient } from '@supabase/supabase-js';
import { execFileSync } from 'node:child_process';
import { REF } from './supabase.mjs';

const URL = `https://${REF}.supabase.co`, KEY = 'sb_publishable_E0xA6gHtdzBXfFSMFSpA9g_Qra8VBNu';
const [username, password] = process.argv.slice(2);
if (!username || !password) { console.error('usage: node tools/online-safety.mjs <username> <password>'); process.exit(1); }

const sb = createClient(URL, KEY, { auth: { persistSession: false } });
const { data: signed, error: signErr } = await sb.auth.signInWithPassword({ email: `${username.toLowerCase()}@players.twin-towns.invalid`, password });
if (signErr || !signed.session) { console.error('sign-in failed:', signErr?.message); process.exit(1); }
console.log('signed in as a game player; app_metadata.app =', signed.user.app_metadata?.app);

let failed = 0;
const expect = (what, ok, note) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${note ? ` (${note})` : ''}`); if (!ok) failed++; };

for (const table of ['items', 'members', 'pinterest_seen']) {
  // count only, never the rows: a head request says how many rows the player can see
  const { count, error } = await sb.from(table).select('*', { count: 'exact', head: true });
  expect(`can't read public.${table}`, !!error || count === 0, error ? error.message : `sees ${count}`);
  const ins = await sb.from(table).insert({});
  expect(`can't insert into public.${table}`, !!ins.error, ins.error?.message ?? 'insert went through');
  const upd = await sb.from(table).update({}).neq('id', '00000000-0000-0000-0000-000000000000').select('id', { head: true, count: 'exact' });
  expect(`can't change public.${table}`, !!upd.error || !upd.count, upd.error?.message ?? `changed ${upd.count}`);
}
const list = await sb.storage.from('photos').list('', { limit: 1 });
expect("can't list the photos bucket", !!list.error || (list.data ?? []).length === 0, list.error?.message ?? `sees ${list.data?.length}`);
const up = await sb.storage.from('photos').upload(`tt-safety-${Date.now()}.txt`, new Blob(['x']), { upsert: false });
expect("can't upload to the photos bucket", !!up.error, up.error?.message ?? 'upload went through');
const rpc = await sb.rpc('is_household');
expect('is_household() is false for a game player', !!rpc.error || rpc.data === false, rpc.error?.message ?? String(rpc.data));
const tt = await sb.schema('twin_towns').from('players').select('*', { head: true, count: 'exact' });
expect("the game's schema isn't exposed through the REST API", !!tt.error, tt.error?.message ?? 'reachable');

// public sign-up must still be off
const open = await createClient(URL, KEY, { auth: { persistSession: false } }).auth.signUp({ email: `tt-probe-${Date.now()}@players.twin-towns.invalid`, password: 'probe-pass-123' });
expect('public sign-up is still off', !!open.error, open.error?.message ?? 'a user was created');
const auth = JSON.parse(execFileSync('curl', ['-sS', '-H', `Authorization: Bearer ${process.env.SUPABASE_ACCESS_TOKEN || 'dummy'}`, `https://api.supabase.com/v1/projects/${REF}/config/auth`], { encoding: 'utf8' }));
expect('auth config disable_signup is true', auth.disable_signup === true);

await sb.auth.signOut();
console.log(failed ? `${failed} failed` : 'all safe');
process.exit(failed ? 1 : 0);
