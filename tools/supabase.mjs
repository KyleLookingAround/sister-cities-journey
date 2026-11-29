// The game's backend on Supabase, through the Management API (api.supabase.com): run a query, apply the migrations
// in supabase/migrations/ in order (each records itself in twin_towns.migrations, so applying is repeatable), and
// deploy the sign-up function from supabase/functions/. The token comes from SUPABASE_ACCESS_TOKEN (in a web session
// the proxy supplies it). It goes through curl so the session's proxy and certificates apply. Never prints a key.
//   node tools/supabase.mjs query "select 1"
//   node tools/supabase.mjs migrate
//   node tools/supabase.mjs deploy twin-towns-signup
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export const REF = 'akxxnonhxipldvwsadna';
const API = `https://api.supabase.com/v1/projects/${REF}`;
const TOKEN = process.env.SUPABASE_ACCESS_TOKEN || 'dummy';

function curl(args) {
  const out = execFileSync('curl', ['-sS', '-w', '\n%{http_code}', '-H', `Authorization: Bearer ${TOKEN}`, ...args], { encoding: 'utf8', maxBuffer: 1 << 26 });
  const i = out.lastIndexOf('\n'), code = Number(out.slice(i + 1)), body = out.slice(0, i);
  if (code >= 300) throw new Error(`HTTP ${code}: ${body.slice(0, 2000)}`);
  try { return JSON.parse(body); } catch { return body; }
}

export function query(sql) {
  return curl(['-X', 'POST', '-H', 'Content-Type: application/json', `${API}/database/query`, '--data-binary', JSON.stringify({ query: sql })]);
}

export function migrate(dir = 'supabase/migrations') {
  query(`create schema if not exists twin_towns; create table if not exists twin_towns.migrations (name text primary key, applied_at timestamptz not null default now());
    alter table twin_towns.migrations enable row level security; revoke all on twin_towns.migrations from anon, authenticated;`);
  const done = new Set(query('select name from twin_towns.migrations').map(r => r.name));
  for (const f of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) {
    if (done.has(f)) { console.log(`= ${f}`); continue; }
    const sql = readFileSync(join(dir, f), 'utf8');
    query(`begin;\n${sql}\ninsert into twin_towns.migrations (name) values ('${f.replace(/'/g, "''")}');\ncommit;`);
    console.log(`+ ${f}`);
  }
}

export function deploy(slug) {
  const dir = join('supabase/functions', slug), files = readdirSync(dir).filter(f => /\.(ts|json)$/.test(f));
  const meta = { name: slug, entrypoint_path: 'index.ts', verify_jwt: false };
  const form = ['-F', `metadata=${JSON.stringify(meta)};type=application/json`, ...files.flatMap(f => ['-F', `file=@${join(dir, f)};filename=${f}`])];
  const r = curl(['-X', 'POST', ...form, `${API}/functions/deploy?slug=${encodeURIComponent(slug)}`]);
  console.log(JSON.stringify({ slug: r.slug, version: r.version, status: r.status, verify_jwt: r.verify_jwt }));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [cmd, arg] = process.argv.slice(2);
  if (cmd === 'query') console.log(JSON.stringify(query(arg), null, 1));
  else if (cmd === 'migrate') migrate();
  else if (cmd === 'deploy') deploy(arg ?? 'twin-towns-signup');
  else { console.error('usage: node tools/supabase.mjs query <sql> | migrate | deploy <slug>'); process.exit(1); }
}
