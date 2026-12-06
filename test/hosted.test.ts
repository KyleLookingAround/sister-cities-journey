// A hosted tile fetched with patience (src/render/world/hosted.ts): a tile the host hasn't got (Supabase's 400 with
// not_found, or 404) is asked for once and then remembered as absent for the session; a busy host (429) or a failing
// one (5xx) is asked again until it answers; a network error is tried again too.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { absentStatus, forgetAbsent, hostedText } from '../src/render/world/hosted.ts';

const answer = (status: number, body = '') => new Response(status === 204 ? null : body, { status });

test('a missing tile is asked for once, then remembered as absent', async () => {
  forgetAbsent(); let asked = 0;
  const get = async () => { asked++; return answer(400, '{"statusCode":"404","error":"not_found"}'); };
  for (let k = 0; k < 5; k++) assert.equal(await hostedText('https://host/x/world/1_2.txt', get, 5, 0), null);
  assert.equal(asked, 1);
  let asked404 = 0;
  for (let k = 0; k < 3; k++) assert.equal(await hostedText('https://host/x/world/1_3.txt', async () => { asked404++; return answer(404); }, 5, 0), null);
  assert.equal(asked404, 1);
});

test('a busy or failing host, or the network, is asked again until it answers', async () => {
  forgetAbsent(); const seq = [429, 503, -1, 200]; let k = 0;
  const get = async () => { const s = seq[k++]!; if (s < 0) throw new Error('offline'); return answer(s, s === 200 ? 'R...' : ''); };
  assert.equal(await hostedText('https://host/x/world/2_2.txt', get, 5, 0), 'R...');
  assert.equal(k, 4);
  assert.ok(!absentStatus(429) && !absentStatus(408) && !absentStatus(503) && absentStatus(400) && absentStatus(404) && absentStatus(403));
});
