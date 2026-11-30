// Supabase Storage for the passes that make a line's world squares again (tools/line/canopy.mjs, tools/line/bounds.mjs):
// the house-reno project's public bucket window-seat-tiles, as tools/line/tiles.mjs uses it (only that bucket is
// touched). The Management API (api.supabase.com, its token from SUPABASE_ACCESS_TOKEN or the session's proxy) gives the
// project's service key, used in memory and never printed or written.
import { execFileSync } from 'node:child_process';

export const REF = 'akxxnonhxipldvwsadna', BUCKET = 'window-seat-tiles', STORAGE = `https://${REF}.supabase.co/storage/v1`, PUBLIC = `${STORAGE}/object/public/${BUCKET}`;
const TOKEN = process.env.SUPABASE_ACCESS_TOKEN || 'dummy';
let key_ = null;
export function serviceKey() {
  if (key_) return key_;
  const keys = JSON.parse(execFileSync('curl', ['-sS', '-H', `Authorization: Bearer ${TOKEN}`, `https://api.supabase.com/v1/projects/${REF}/api-keys?reveal=true`], { encoding: 'utf8' }));
  const k = keys.find(x => x.name === 'service_role')?.api_key ?? keys.find(x => x.type === 'secret')?.api_key;
  if (!k || k.includes('·')) throw new Error('no service key from the Management API');
  return (key_ = k);
}
export async function put(path, body) {
  const k = serviceKey();
  for (let tries = 0; ; tries++) {
    const r = await fetch(`${STORAGE}/object/${BUCKET}/${path}`, { method: 'POST', headers: { Authorization: `Bearer ${k}`, apikey: k, 'content-type': 'text/plain', 'x-upsert': 'true', 'cache-control': 'max-age=604800' }, body }).catch(() => null);
    if (r?.ok) return;
    if (tries >= 3) throw new Error(`upload ${path}: ${r?.status} ${(await r?.text())?.slice(0, 120)}`);
    await new Promise(res => setTimeout(res, 1500 * (tries + 1)));
  }
}
