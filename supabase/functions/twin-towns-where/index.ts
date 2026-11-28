// Twin Towns Express: where a player is riding, for "join a player". Signed-in game players only (the caller's own
// session token, checked here: it must be a game account, marked in app_metadata by the sign-up function).
//   { op: 'set', route, slot, run, seat, open, copy, party }  this player is on that departure (slot), copy of it and
//                                                 train (run), in that seat; party: their party's own-clock token or null
//   { op: 'clear' }                               this player has stopped riding with others
//   { op: 'find', name }                          the departure, copy, train, seat and party of the player with that name
//                                                 (ignoring case), if they're riding now and let others join them
// A find answers the same "not found" for a name that doesn't exist, a player who's offline and one who said No one;
// it never lists anyone, and each player may miss only ten times in ten minutes (and look up 120 times in all, for a
// party member following their lead). Rows older than two minutes count
// as offline and are cleared as it goes. Deno, on Supabase Edge Functions; deployed by tools/supabase.mjs.
import { createClient } from 'npm:@supabase/supabase-js@2.86.0';
import postgres from 'npm:postgres@3.4.7';

const FRESH = '2 minutes', MISSES = 10, FINDS = 120;
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const reply = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const short = (x: unknown) => typeof x === 'string' && x.length > 0 && x.length <= 64;
const int = (x: unknown, lo: number, hi: number) => typeof x === 'number' && Number.isInteger(x) && x >= lo && x <= hi;
const isToken = (x: unknown) => x === null || x === undefined || (typeof x === 'string' && /^[a-z0-9]{8,24}$/.test(x));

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
      if (!short(body.route) || !int(body.slot, 0, 2 ** 31 - 1) || !short(body.run) || !int(body.seat, -1, 999) || typeof body.open !== 'boolean' || !(body.copy === undefined || int(body.copy, 0, 99)) || !isToken(body.party)) return reply(400, { error: 'Something went wrong.' });
      const [p] = await sql`select username from twin_towns.players where user_id = ${me}`;
      if (!p) return reply(401, { error: 'Please sign in.' });
      const copy = (body.copy as number | undefined) ?? 0, party = (body.party as string | null | undefined) ?? null;
      await sql`insert into twin_towns.whereabouts (user_id, username, route, slot, run, seat, open, copy, party, updated_at)
        values (${me}, ${p.username}, ${body.route as string}, ${body.slot as number}, ${body.run as string}, ${body.seat as number}, ${body.open as boolean}, ${copy}, ${party}, now())
        on conflict (user_id) do update set username = excluded.username, route = excluded.route, slot = excluded.slot, run = excluded.run,
          seat = excluded.seat, open = excluded.open, copy = excluded.copy, party = excluded.party, updated_at = now()`;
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
      const [n] = await sql`select count(*) filter (where not hit)::int as miss, count(*)::int as n from twin_towns.find_attempts
        where user_id = ${me} and at > now() - interval '10 minutes'`;
      if ((n?.miss ?? 0) >= MISSES || (n?.n ?? 0) >= FINDS) return reply(429, { error: 'Too many tries. Please wait a few minutes.' });
      const [w] = /^[A-Za-z0-9_-]{3,20}$/.test(name) ? await sql`select route, slot, run, seat, copy, party from twin_towns.whereabouts
        where lower(username) = lower(${name}) and user_id <> ${me} and open and updated_at > now() - ${FRESH}::interval` : [];
      await sql`insert into twin_towns.find_attempts (user_id, hit) values (${me}, ${!!w})`;
      return reply(200, { found: w ? { route: w.route, slot: w.slot, run: w.run, seat: w.seat, copy: w.copy, party: w.party } : null });
    }
    return reply(400, { error: 'Something went wrong.' });
  } catch (e) {
    console.error('where failed', e instanceof Error ? e.message : String(e));
    return reply(500, { error: 'Something went wrong.' });
  } finally {
    await sql.end({ timeout: 2 });
  }
});
