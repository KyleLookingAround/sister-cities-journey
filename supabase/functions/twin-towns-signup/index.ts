// Twin Towns Express: make a game account. Public sign-up stays off in this shared project, so this is the only way
// in: a username and a password, no email (and so no recovery). It checks the name (3 to 20 letters, digits, _ or -,
// unique ignoring case, nothing offensive) and the password (at least 8 characters), limits each address to a few
// sign-ups an hour (stored as a salted hash, never the address), then makes the auth user with a made-up address
// <username>@players.twin-towns.invalid, confirmed, marked as a game account in app_metadata (which only the service
// role can set) and user_metadata, and records the player in twin_towns.players. Errors are plain and say nothing
// about whether a name exists, except "That name's taken" here at sign-up.
// Deno, on Supabase Edge Functions; deployed by tools/supabase.mjs. The service role key never leaves the server.
import { createClient } from 'npm:@supabase/supabase-js@2.86.0';
import postgres from 'npm:postgres@3.4.7';

const DOMAIN = 'players.twin-towns.invalid';
const PER_IP_HOUR = 5, ALL_HOUR = 300;
// a short list of words no name may contain (lower case, with digits read as the letters they stand in for)
const BLOCK = ['fuck', 'shit', 'cunt', 'nigg', 'fag', 'slut', 'whore', 'rape', 'nazi', 'hitler', 'wank', 'twat', 'bitch', 'dick', 'cock', 'pussy', 'retard', 'spastic', 'paki', 'kike', 'chink', 'tranny', 'admin', 'moderator', 'official', 'support'];

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const reply = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

export function nameProblem(name: string): string | null {
  if (!/^[A-Za-z0-9_-]{3,20}$/.test(name)) return 'Names are 3 to 20 letters, digits, _ or -.';
  const plain = name.toLowerCase().replace(/[_-]/g, '').replace(/0/g, 'o').replace(/1/g, 'i').replace(/3/g, 'e').replace(/4/g, 'a').replace(/5/g, 's').replace(/7/g, 't');
  if (BLOCK.some(w => plain.includes(w))) return 'Please choose another name.';
  return null;
}

async function hashIp(ip: string, salt: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(salt), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode('twin-towns:' + ip));
  return Array.from(new Uint8Array(sig), b => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply(405, { error: 'Not allowed.' });
  let body: { username?: unknown; password?: unknown };
  try { body = await req.json(); } catch { return reply(400, { error: 'Something went wrong. Please try again.' }); }
  const username = typeof body.username === 'string' ? body.username.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const bad = nameProblem(username);
  if (bad) return reply(400, { error: bad });
  if (password.length < 8 || password.length > 72) return reply(400, { error: 'Passwords are 8 to 72 characters.' });

  const url = Deno.env.get('SUPABASE_URL')!, service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { prepare: false, max: 1 });
  try {
    const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0]!.trim() || 'unknown';
    const ipHash = await hashIp(ip, service);
    await sql`delete from twin_towns.signup_attempts where at < now() - interval '1 day'`;
    const [mine] = await sql`select count(*)::int as n from twin_towns.signup_attempts where ip_hash = ${ipHash} and at > now() - interval '1 hour'`;
    const [all] = await sql`select count(*)::int as n from twin_towns.signup_attempts where at > now() - interval '1 hour'`;
    if ((mine?.n ?? 0) >= PER_IP_HOUR || (all?.n ?? 0) >= ALL_HOUR) return reply(429, { error: 'Too many new accounts from here. Please try again later.' });
    const [attempt] = await sql`insert into twin_towns.signup_attempts (ip_hash, ok) values (${ipHash}, false) returning id`;

    const [taken] = await sql`select 1 as x from twin_towns.players where lower(username) = lower(${username})`;
    if (taken) return reply(409, { error: "That name's taken." });

    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    const email = `${username.toLowerCase()}@${DOMAIN}`;
    const { data, error } = await admin.auth.admin.createUser({
      email, password, email_confirm: true,
      app_metadata: { app: 'twin-towns' },
      user_metadata: { app: 'twin-towns', username },
    });
    if (error || !data.user) {
      const dup = error && (error.code === 'email_exists' || error.status === 422 && /already/i.test(error.message));
      return reply(dup ? 409 : 400, { error: dup ? "That name's taken." : 'Something went wrong. Please try again.' });
    }
    try {
      await sql`insert into twin_towns.players (user_id, username) values (${data.user.id}, ${username})`;
    } catch {
      await admin.auth.admin.deleteUser(data.user.id);
      return reply(409, { error: "That name's taken." });
    }
    await sql`update twin_towns.signup_attempts set ok = true where id = ${attempt!.id}`;
    return reply(200, { ok: true, username });
  } catch (e) {
    console.error('sign-up failed', e instanceof Error ? e.message : String(e));
    return reply(500, { error: 'Something went wrong. Please try again.' });
  } finally {
    await sql.end({ timeout: 2 });
  }
});
