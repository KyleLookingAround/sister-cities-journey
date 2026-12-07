// Window Seat: take a "Report a problem" from the page. Anyone may send one (Solo, no account); nobody can read one
// through here: the only answer is "kept" or a plain reason. A report is checked and cut to size (rules.ts: the kind,
// a note of at most 500 characters, the moment as plain JSON, an optional small JPEG), then let in only while the
// switch is on, this device has sent fewer than ten today (a hash of the address salted with the day and a secret,
// never the address, cleared after a day and not joined to the report), everyone fewer than 200, and the rows and
// bytes kept are under their caps. The picture goes to the window-seat-tiles bucket under reports/, named by the
// report's random id. Deno, on Supabase Edge Functions; deployed by tools/supabase.mjs.
import { createClient } from 'npm:@supabase/supabase-js@2.86.0';
import postgres from 'npm:postgres@3.4.7';
import { ANSWER, CAPS, admit, clean } from './rules.ts';

const BUCKET = 'window-seat-tiles';
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const reply = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

async function hashDevice(ip: string, salt: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(salt), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`window-seat-report:${new Date().toISOString().slice(0, 10)}:${ip}`));
  return Array.from(new Uint8Array(sig), b => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply(405, { error: 'Not allowed.' });
  if (Number(req.headers.get('content-length') ?? 0) > CAPS.body * 4) return reply(413, { error: ANSWER['too big'].error });
  let text: string;
  try { text = await req.text(); } catch { return reply(400, { error: ANSWER['not a report'].error }); }
  const r = clean(text);
  if ('error' in r) { const a = ANSWER[r.error as keyof typeof ANSWER] ?? ANSWER['not a report']; return reply(a.status, { error: a.error }); }

  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { prepare: false, max: 1 });
  try {
    const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0]!.trim() || 'unknown';
    const device = await hashDevice(ip, service);
    const out = await sql.begin(async tx => {
      // one at a time, so two sends can't both slip under a cap
      await tx`select pg_advisory_xact_lock(hashtext('twin_towns.reports'))`;
      await tx`delete from twin_towns.report_attempts where at < now() - interval '1 day'`;
      const [sw] = await tx`select is_on from twin_towns.switches where name = 'reports'`;
      const [a] = await tx`select count(*) filter (where device_hash = ${device})::int as mine, count(*)::int as today from twin_towns.report_attempts`;
      const [k] = await tx`select count(*)::int as rows, coalesce(sum(bytes), 0)::bigint as bytes, coalesce(sum(picture_bytes), 0)::bigint as picture_bytes from twin_towns.reports`;
      const verdict = admit({ on: sw?.is_on === true, mine: a?.mine ?? 0, today: a?.today ?? 0, rows: k?.rows ?? 0, bytes: Number(k?.bytes ?? 0), pictureBytes: Number(k?.picture_bytes ?? 0) }, { bytes: r.bytes, picture: r.picture?.length ?? 0 });
      if (!verdict.ok) return verdict;
      await tx`insert into twin_towns.report_attempts (device_hash) values (${device})`;
      const id = crypto.randomUUID(), picture = verdict.picture && r.picture ? `reports/${id}.jpg` : null;
      await tx`insert into twin_towns.reports (id, kind, note, ctx, bytes, picture, picture_bytes)
        values (${id}, ${r.kind}, ${r.note}, ${tx.json(r.ctx as never)}, ${r.bytes}, ${picture}, ${picture ? r.picture!.length : 0})`;
      return { ...verdict, id, path: picture };
    });
    if (!out.ok) { const a = ANSWER[out.why]; return reply(a.status, { error: a.error }); }
    let pictured = false;
    if (out.path && r.picture) {
      // the bucket takes only text/plain (its settings are left as they are): the JPEG's bytes go up labelled so
      const admin = createClient(Deno.env.get('SUPABASE_URL')!, service, { auth: { persistSession: false, autoRefreshToken: false } });
      const up = await admin.storage.from(BUCKET).upload(out.path, r.picture, { contentType: 'text/plain', upsert: false });
      pictured = !up.error;
      if (up.error) await sql`update twin_towns.reports set picture = null, picture_bytes = 0 where id = ${out.id}`;
    }
    return reply(200, { ok: true, picture: pictured });
  } catch (e) {
    console.error('report failed', e instanceof Error ? e.message : String(e));
    return reply(500, { error: 'Something went wrong. Please try again.' });
  } finally {
    await sql.end({ timeout: 2 });
  }
});
