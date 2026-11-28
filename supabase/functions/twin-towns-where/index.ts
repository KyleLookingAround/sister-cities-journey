// Twin Towns Express: where a player is riding, for "join a player". Signed-in game players only (the caller's own
// session token, checked here: it must be a game account, marked in app_metadata by the sign-up function).
//   { op: 'set', route, slot, run, seat, open }  this player is on that departure (slot) and train (run), in that seat
//   { op: 'clear' }                               this player has stopped riding with others
//   { op: 'find', name }                          the departure, train and seat of the player with exactly that name
//                                                 (ignoring case), if they're riding now and let others join them
// A find answers the same "not found" for a name that doesn't exist, a player who's offline and one who said No one;
// it never lists anyone, and each player may try only a few names in ten minutes. Rows older than two minutes count
// as offline and are cleared as it goes. Deno, on Supabase Edge Functions; deployed by tools/supabase.mjs.
import { createClient } from 'npm:@supabase/supabase-js@2.86.0';
import postgres from 'npm:postgres@3.4.7';

const FRESH = '2 minutes', FINDS = 10;
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const reply = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const short = (x: unknown) => typeof x === 'string' && x.length > 0 && x.length <= 64;
const int = (x: unknown, lo: number, hi: number) => typeof x === 'number' && Number.isInteger(x) && x >= lo && x <= hi;

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply(405, { error: 'Not allowed.' });
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: who } = token ? await admin.auth.getUser(token) : { data: { user: null } };
  if (!who.user || who.user.app_metadata?.app !== 'twin-towns') return reply(401, { error: 'Please sign in.' });
  const me = who.user.id;
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return reply(400, { error: 'Something went wrong.' }); }

  const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { prepare: false, max: 1 });
  try {
    if (body.op === 'set') {
      if (!short(body.route) || !int(body.slot, 0, 2 ** 31 - 1) || !short(body.run) || !int(body.seat, -1, 999) || typeof body.open !== 'boolean') return reply(400, { error: 'Something went wrong.' });
      const [p] = await sql`select username from twin_towns.players where user_id = ${me}`;
      if (!p) return reply(401, { error: 'Please sign in.' });
      await sql`insert into twin_towns.whereabouts (user_id, username, route, slot, run, seat, open, updated_at)
        values (${me}, ${p.username}, ${body.route as string}, ${body.slot as number}, ${body.run as string}, ${body.seat as number}, ${body.open as boolean}, now())
        on conflict (user_id) do update set username = excluded.username, route = excluded.route, slot = excluded.slot, run = excluded.run,
          seat = excluded.seat, open = excluded.open, updated_at = now()`;
      return reply(200, { ok: true });
    }
    if (body.op === 'clear') {
      await sql`delete from twin_towns.whereabouts where user_id = ${me}`;
      return reply(200, { ok: true });
    }
    if (body.op === 'find') {
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      await sql`delete from twin_towns.find_attempts where at < now() - interval '1 hour'`;
      await sql`delete from twin_towns.whereabouts where updated_at < now() - interval '1 hour'`;
      const [n] = await sql`select count(*)::int as n from twin_towns.find_attempts where user_id = ${me} and at > now() - interval '10 minutes'`;
      if ((n?.n ?? 0) >= FINDS) return reply(429, { error: 'Too many tries. Please wait a few minutes.' });
      await sql`insert into twin_towns.find_attempts (user_id) values (${me})`;
      if (!/^[A-Za-z0-9_-]{3,20}$/.test(name)) return reply(200, { found: null });
      const [w] = await sql`select route, slot, run, seat from twin_towns.whereabouts
        where lower(username) = lower(${name}) and user_id <> ${me} and open and updated_at > now() - ${FRESH}::interval`;
      return reply(200, { found: w ? { route: w.route, slot: w.slot, run: w.run, seat: w.seat } : null });
    }
    return reply(400, { error: 'Something went wrong.' });
  } catch (e) {
    console.error('where failed', e instanceof Error ? e.message : String(e));
    return reply(500, { error: 'Something went wrong.' });
  } finally {
    await sql.end({ timeout: 2 });
  }
});
