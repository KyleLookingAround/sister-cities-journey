// The recorded beds (docs/IDEAS.md, A soundscape you'd leave on): steady recordings under the synthesis for what doesn't
// follow the sim second by second (a carriage's roll, rain on the roof, a station's hall). CC0 only, from Freesound.
//   node tools/sound-beds.mjs search [bed ...]  finds CC0 candidates for each bed on Freesound's site (its API wants a key),
//                                        downloads their previews to data/raw/sound/ (git-ignored) and ranks them:
//                                        the steadiest 24 s of each (fewest sudden sounds, least level swing), then low
//                                        sharpness and least like static; writes data/raw/sound/candidates.json
//   node tools/sound-beds.mjs make [bed=id ...]   cuts the named beds (every bed, the best ranked, when none is) into a seamless loop
//                                        (its 24 s, the end crossfaded into the start), levels it, high-cuts it, and
//                                        encodes it (mono, 22.05 kHz, 48 kbit/s MP3) to public/sound/<bed>.mp3, with its
//                                        credit in src/data/soundscape.json's beds
// Needs ffmpeg. Every candidate's licence is read from its own page and must say Creative Commons 0.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { analyse } from './audio-analyse.mjs';

const root = new URL('..', import.meta.url).pathname, raw = join(root, 'data/raw/sound'), pub = join(root, 'public/sound');
const SR = 22050, LOOP = 24, FADE = 3;
/** The level every recording is brought to (EBU R128 integrated, LUFS); the sound check holds each file to it (LOUD_TARGET). */
const LUFS = -20;
/** The beds and what to look for. */
export const BEDS = {
  carriage: ['train interior', 'inside train moving', 'train ride interior', 'train carriage ambience'],
  rain: ['rain roof', 'rain car roof', 'rain window', 'rain tin roof'],
  station: ['train station ambience', 'railway station hall', 'station concourse', 'train station crowd'],
  surf: ['waves beach', 'surf waves', 'sea waves rocks', 'stormy sea'],
  gale: ['strong wind', 'wind storm', 'gale wind', 'howling wind'],
};
/** The beds kept for a moment (fetched by the page only when the mix wants them). */
const MOMENT = new Set(['surf', 'gale']);
const UA = { 'user-agent': 'window-seat-sound-tool' };
// politely: two seconds between requests, and a busy site (429) waited out
const sleep = ms => new Promise(r => setTimeout(r, ms));
let last = 0;
async function get(url, binary = false) {
  for (let tries = 0; ; tries++) {
    await sleep(Math.max(0, last + 2000 - Date.now())); last = Date.now();
    const r = await fetch(url, { headers: UA });
    if (r.status === 429 && tries < 5) { await sleep(15000 * (tries + 1)); continue; }
    if (!r.ok) throw new Error(`${r.status} ${url}`);
    return binary ? Buffer.from(await r.arrayBuffer()) : r.text();
  }
}
/** Decode an audio file to mono samples at SR (ffmpeg). */
function decode(file) {
  const buf = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-'], { maxBuffer: 1 << 30 });
  return new Float32Array(buf.buffer, buf.byteOffset, buf.length / 4);
}
/** The steadiest LOOP seconds of a recording: the window with the least spread of its 0.5 s levels. */
function steadiest(mono) {
  const step = SR / 2, n = Math.floor(mono.length / step), lv = [];
  for (let i = 0; i < n; i++) { let s = 0; for (let k = i * step; k < (i + 1) * step; k++) s += mono[k] * mono[k]; lv.push(10 * Math.log10(s / step + 1e-12)); }
  const w = LOOP * 2; let best = null;
  for (let i = 0; i + w <= n; i++) {
    const seg = lv.slice(i, i + w), mean = seg.reduce((a, b) => a + b, 0) / w, sd = Math.sqrt(seg.reduce((a, b) => a + (b - mean) ** 2, 0) / w);
    if (!best || sd < best.sd) best = { at: i * 0.5, sd, mean };
  }
  return best;
}

async function search(only) {
  mkdirSync(raw, { recursive: true });
  const file = join(raw, 'candidates.json'), out = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  for (const [bed, queries] of Object.entries(BEDS).filter(([b]) => !only.length || only.includes(b))) {
    const ids = new Map();
    for (const q of queries) {
      const html = await get(`https://freesound.org/search/?q=${encodeURIComponent(q)}&f=${encodeURIComponent('license:"Creative Commons 0"')}&s=${encodeURIComponent('Rating highest first')}`);
      for (const m of html.matchAll(/href="(\/people\/([^/"]+)\/sounds\/(\d+)\/)"/g)) if (!ids.has(m[3])) ids.set(m[3], { page: 'https://freesound.org' + m[1], author: m[2] });
    }
    const list = [];
    for (const [id, c] of [...ids].slice(0, 10)) {
      try {
        const page = await get(c.page);
        if (!/Creative Commons 0/.test(page)) continue;                     // CC0 only, from the sound's own page
        const dur = Number((page.match(/duration="([\d.]+)"/) ?? [])[1]);
        if (!(dur >= LOOP + 2)) continue;
        const preview = (page.match(/https:\/\/cdn\.freesound\.org\/previews\/[^"]+-hq\.mp3/) ?? [])[0];
        if (!preview) continue;
        const title = ((page.match(/<title>Freesound - ([^<]+?) by /) ?? [])[1] ?? '').trim();
        const file = join(raw, `${bed}-${id}.mp3`);
        if (!existsSync(file)) writeFileSync(file, await get(preview, true));
        const mono = decode(file), s = steadiest(mono);
        if (!s) continue;
        const seg = mono.subarray(Math.round(s.at * SR), Math.round((s.at + LOOP) * SR)), a = analyse(Array.from(seg), SR);
        // the lower the better: level swing, sudden sounds, static, sharpness
        const score = s.sd + a.loudWindows * 0.15 + a.flatness * 4 + a.bands.high * 40;
        list.push({ id, title, author: c.author, page: c.page, preview, file, duration: dur, at: s.at, sd: +s.sd.toFixed(2), loud: a.loudWindows, flatness: a.flatness, high: a.bands.high, rmsDb: a.rmsDb, score: +score.toFixed(2) });
      } catch (e) { console.log(`  ${bed} ${id}: ${e.message}`); }
    }
    list.sort((a, b) => a.score - b.score); out[bed] = list;
    console.log(`${bed}: ${list.length} CC0 candidates; best ${list.slice(0, 3).map(c => `${c.id} "${c.title}" by ${c.author} (score ${c.score})`).join('; ')}`);
  }
  writeFileSync(join(raw, 'candidates.json'), JSON.stringify(out, null, 1));
}

function make(picks) {
  const cands = JSON.parse(readFileSync(join(raw, 'candidates.json'), 'utf8'));
  mkdirSync(pub, { recursive: true });
  const dataFile = join(root, 'src/data/soundscape.json'), data = JSON.parse(readFileSync(dataFile, 'utf8'));
  data.beds = data.beds ?? {};
  for (const bed of Object.keys(BEDS).filter(b => !Object.keys(picks).length || b in picks)) {
    const c = picks[bed] ? cands[bed].find(x => x.id === picks[bed]) : cands[bed][0];
    if (!c) { console.log(`${bed}: no candidate`); continue; }
    const out = join(pub, `${bed}.mp3`), a = Math.max(c.at, FADE), end = a + LOOP;
    // the loop: the FADE s before `end` crossfaded into the run from `a - FADE` to `end - FADE`, so its end runs into its
    // start; low-cut at 60 Hz, high-cut at 7 kHz, then levelled to -20 LUFS in two passes (one fixed gain, so
    // the level can't drift across the seam)
    // (the file read twice: one input split into two trims comes out empty)
    const graph = `[0:a]aformat=channel_layouts=mono,atrim=${end - FADE}:${end},asetpts=PTS-STARTPTS[tail];` +
      `[1:a]aformat=channel_layouts=mono,atrim=${a - FADE}:${end - FADE},asetpts=PTS-STARTPTS[rest];` +
      `[tail][rest]acrossfade=d=${FADE}:c1=tri:c2=tri,highpass=f=60,lowpass=f=7000`;
    const err = execFileSync('sh', ['-c', `ffmpeg -hide_banner -i "$0" -i "$0" -filter_complex "$1" -map '[out]' -f null - 2>&1`, c.file, graph + `,loudnorm=I=${LUFS}:TP=-3:LRA=7:print_format=json[out]`], { encoding: 'utf8' });
    const m = JSON.parse(err.slice(err.lastIndexOf('{'), err.lastIndexOf('}') + 1));
    const ln = `loudnorm=I=${LUFS}:TP=-3:LRA=7:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true`;
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', c.file, '-i', c.file, '-filter_complex', `${graph},${ln}[out]`, '-map', '[out]', '-ar', String(SR), '-ac', '1', '-b:a', '48k', out]);
    data.beds[bed] = { file: `sound/${bed}.mp3`, seconds: LOOP, title: c.title.replace(/\.(wav|mp3|flac|aiff?)$/i, ""), author: c.author, source: c.page, licence: 'CC0 1.0', ...(MOMENT.has(bed) ? { moment: true } : {}), note: `the steadiest ${LOOP} s of Freesound sound ${c.id} (from ${a - FADE} s), looped with a ${FADE} s crossfade, levelled and filtered by tools/sound-beds.mjs` };
    console.log(`${bed}: ${c.id} "${c.title}" by ${c.author} → public/sound/${bed}.mp3 (${Math.round(statSync(out).size / 1024)} kB)`);
  }
  writeFileSync(dataFile, JSON.stringify(data, null, 2) + '\n');
}

const [cmd, ...rest] = process.argv.slice(2);
if (cmd === 'search') await search(rest);
else if (cmd === 'make') make(Object.fromEntries(rest.map(a => a.split('='))));
else console.log('usage: node tools/sound-beds.mjs search | make [bed=id ...]');
