// Where roads meet the railway, on a sample of lines: every street in the world squares that crosses the passenger's track
// does so on a bridge or viaduct carrying the line, under an overbridge, over a tunnel, or at a level crossing the
// corridor has (OSM's railway=level_crossing, tools/line/junctions.mjs), never through the rails at their level with
// nothing there; every level crossing has its point and the road's line where OSM maps it; the squares carry the roads on
// bridges and the waterways mapped as lines (format v3, tools/line/junctions.mjs), the gates and stiles (v4, tools/line/
// bounds.mjs) in their squares with a kind and a direction, and each road bridge decodes with a
// width and two ends; the squares by the coast carry the sea closed from OSM's coastline (tools/line/coast.mjs): open
// water within 120 m of the line at Dawlish, the sea wall before Teignmouth and Blackpool's promenade, none at Stockport; and the
// bridge rule draws a deck between its ends, never under the ground it crosses (the hosted squares are fetched, and
// cached in data/raw/junction-tiles/). And in a browser, at Preston with the Caledonian Sleeper standing at its call:
// nothing the world or the line draws (a road deck, a station's roof, a beam) stands less than the clearance (4.8 m)
// over its rails for 600 m either way. OSM maps Preston's train shed as building=train_station round the platforms,
// and drawn as a building its flat roof, a storey over the ground, crossed the sleeper's coach (20 December); a station
// building over 40 m of the tracks is now their shed.
// Covers: src/render/line/stations.ts src/page/hooks.ts tools/line/coast.mjs tools/line/bounds.mjs tools/line/barriers.mjs src/render/line/junctions.ts src/render/world/bridges.ts src/render/world/tiles.ts src/render/terrain.ts src/render/line/landmarks.ts src/render/tier0/osm.ts src/render/tier0/scenery.ts tools/line/junctions.mjs tools/osm-to-world.mjs tools/line/core.mjs src/data/network/corridors/*.json src/data/world/*.txt src/data/regions/*/tiles.json
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { register } from 'tsx/esm/api';

register();
const { decodeWorld } = await import('../../src/render/world/tiles.ts');
const { drawBridge } = await import('../../src/render/world/bridges.ts');
const { Builder } = await import('../../src/render/world/builder.ts');

// the sample: the first slice (bundled squares), a LIDAR line out of Stockport, the Hope Valley, the Rangaubahn (level
// crossings), Béziers to Agde and the Albula; each corridor with how many unexplained crossings it may have, as found on
// 30 November 2026 (OSM's own gaps, where the terrain carries the road over or under the line: a bridge not tagged on
// the track's way, a road over a short cut-and-cover gallery on the Albula, a road through a station's yard mapped
// across the tracks), so a new gap or a lost crossing fails
const SAMPLE = { 'stockport-piccadilly': 0, 'stockport-hazel-grove': 1, 'hazel-grove-sheffield': 3, 'cadolzburg-nurnberg-hauptbahnhof': 2, 'beziers-agde': 3, 'thusis-st-moritz': 10 };
const STRUCT = ['viaduct', 'bridge', 'tunnel', 'overbridge'];
// where the sea should (and shouldn't) be within 120 m of the line: a corridor and a point on it
const SEA = [['exeter-st-davids-plymouth', 50.580696, -3.464305, 'Dawlish', true], ['exeter-st-davids-plymouth', 50.557439, -3.480934, 'the sea wall before Teignmouth', true],
  ['blackpool-north-pleasure-beach-t1', 53.814513, -3.055882, 'Blackpool Tower', true], ['stockport-piccadilly', 53.4054, -2.1635, 'Stockport', false]];

export default async function ({ ok, root, open, slow = 1 }) {
  await gauge(open, ok, slow);
  const R = join(root, 'src/data'), net = JSON.parse(readFileSync(join(R, 'network/network.json'), 'utf8'));
  const cache = join(root, 'data/raw/junction-tiles'); mkdirSync(cache, { recursive: true });
  const setsOf = region => { const r = net.regions[region]; return r ? [...(r.tiles ? [r.tiles] : []), ...(r.more ?? [])] : []; };
  async function tiles(region) {
    const out = new Map();
    if (region === 'manchester') for (const f of readdirSync(join(R, 'world'))) if (f.endsWith('.txt')) out.set(f.slice(0, -4), { file: join(R, 'world', f) });
    for (const set of setsOf(region)) {
      const d = join(R, 'regions', set, 'world'); if (existsSync(d)) for (const f of readdirSync(d)) if (!out.has(f.slice(0, -4))) out.set(f.slice(0, -4), { file: join(d, f) });
      const mf = join(R, 'regions', set, 'tiles.json'); if (!existsSync(mf)) continue;
      const m = JSON.parse(readFileSync(mf, 'utf8')), dir = m.worldDir ?? 'world';
      for (const k of m.world ?? []) if (!out.has(k)) out.set(k, { url: `${m.url}/${dir}/${k}.txt`, cache: join(cache, `${set}_${dir}_${k}.txt`) });
    }
    return out;
  }
  async function text(t) {
    if (t.file) return readFileSync(t.file, 'utf8');
    if (existsSync(t.cache)) return readFileSync(t.cache, 'utf8');
    const r = await fetch(t.url).catch(() => null); if (!r?.ok) return null;
    const s = await r.text(); writeFileSync(t.cache, s); return s;
  }
  const seg = (ax, az, bx, bz, cx, cz, dx, dz) => { const r1 = bx - ax, r2 = bz - az, s1 = dx - cx, s2 = dz - cz, den = r1 * s2 - r2 * s1; if (Math.abs(den) < 1e-9) return null; const t = ((cx - ax) * s2 - (cz - az) * s1) / den, u = ((cx - ax) * r2 - (cz - az) * r1) / den; return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { t, x: ax + r1 * t, z: az + r2 * t } : null; };

  let v3 = 0, bridges = 0, badBridges = 0, gates = 0; const badGates = [];
  for (const [id, allowed] of Object.entries(SAMPLE)) {
    const file = join(R, 'network/corridors', id + '.json'); if (!existsSync(file)) { ok(`junctions: ${id} is in the network`, false, 'no corridor'); continue; }
    const c = JSON.parse(readFileSync(file, 'utf8')), O = net.regions[c.region]?.origin, kLon = 111320 * Math.cos(O.lat * Math.PI / 180);
    const xz = ([la, lo]) => ({ x: (lo - O.lon) * kLon, z: (O.lat - la) * 111320 });
    const tr = c.paths.main.track.map(xz), S = [0]; for (let i = 1; i < tr.length; i++) S.push(S[i - 1] + Math.hypot(tr[i].x - tr[i - 1].x, tr[i].z - tr[i - 1].z));
    const crossings = c.features.filter(f => f.kind === 'crossing');
    ok(`junctions: ${id}'s level crossings each have a point, a road and a note`, crossings.every(f => f.at && f.note && f.detail), crossings.filter(f => !f.at).map(f => f.id).join(', '));
    const all = await tiles(c.region), keys = new Set(tr.map(p => `${Math.floor(p.x / 1000)}_${Math.floor(p.z / 1000)}`));
    const bad = [], seen = []; let n = 0;
    for (const k of keys) {
      const t = all.get(k); if (!t) continue;
      const s = await text(t); if (!s) continue;
      const sq = decodeWorld(k, s); if (+(sq.head.v ?? 2) >= 3) v3++;
      const [gi, gj] = k.split('_').map(Number);
      for (const g of sq.gates ?? []) { gates++; if (!'gwksx'.includes(g.kind) || g.x < gi * 1000 - 1 || g.x > gi * 1000 + 1001 || g.z < gj * 1000 - 1 || g.z > gj * 1000 + 1001 || !(g.yaw >= 0 && g.yaw < Math.PI)) badGates.push(`${k} ${g.kind}`); }
      for (const b of sq.bridges ?? []) { bridges++; if (!(b.w > 0 && b.pts.length >= 4)) badBridges++; }
      for (const cv of sq.cover) {
        if (cv.cls !== 'r') continue;
        for (let q = 2; q < cv.pts.length; q += 2) for (let i = 1; i < tr.length; i++) {
          const a = tr[i - 1], b = tr[i], x = seg(a.x, a.z, b.x, b.z, cv.pts[q - 2], cv.pts[q - 1], cv.pts[q], cv.pts[q + 1]); if (!x) continue;
          const sAt = S[i - 1] + x.t * (S[i] - S[i - 1]);
          if (seen.some(p => Math.hypot(p.x - x.x, p.z - x.z) < 3)) continue;   // the same street in two squares' margins
          seen.push(x); n++;
          if (c.features.some(f => STRUCT.includes(f.kind) && sAt >= f.from - 8 && sAt <= f.to + 8)) continue;
          if (crossings.some(f => Math.abs(f.from - sAt) < 15)) continue;
          bad.push(`${Math.round(sAt)} m (${cv.w} m street)`);
        }
      }
    }
    ok(`junctions: on ${id} no street crosses the rails with no bridge or level crossing (${n} crossings, ${crossings.length} level crossings)`, bad.length <= allowed, `${bad.length} unexplained (${allowed} allowed): ${bad.slice(0, 12).join('; ')}`);
  }
  // the sea by the line: the squares round each point, their sea areas (A u), the nearest edge or inside within 120 m
  for (const [id, lat, lon, name, want] of SEA) {
    const file = join(R, 'network/corridors', id + '.json'); if (!existsSync(file)) { ok(`junctions: ${id} is in the network`, false, 'no corridor'); continue; }
    const c = JSON.parse(readFileSync(file, 'utf8')), O = net.regions[c.region]?.origin, kLon = 111320 * Math.cos(O.lat * Math.PI / 180);
    const x = (lon - O.lon) * kLon, z = (O.lat - lat) * 111320, all = await tiles(c.region);
    let near = Infinity;
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      const k = `${Math.floor(x / 1000) + di}_${Math.floor(z / 1000) + dj}`, t = all.get(k); if (!t) continue;
      const s = await text(t); if (!s) continue;
      for (const cv of decodeWorld(k, s).cover) {
        if (cv.cls !== 'u') continue;
        const P = cv.pts, n = P.length / 2; let inside = false;
        for (let a = 0, b = n - 1; a < n; b = a++) {
          const ax = P[a * 2], az = P[a * 2 + 1], bx = P[b * 2], bz = P[b * 2 + 1];
          if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) inside = !inside;
          const ex = bx - ax, ez = bz - az, u = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1e-9)));
          near = Math.min(near, Math.hypot(ax + ex * u - x, az + ez * u - z));
        }
        if (inside) near = 0;
      }
    }
    ok(`junctions: ${want ? 'the sea within 120 m of the line' : 'no sea by the line'} at ${name}`, want ? near <= 120 : near > 120, near === Infinity ? 'no sea in the squares round it' : `nearest sea ${Math.round(near)} m`);
  }
  ok('junctions: the squares carry the roads on bridges and waterways (format v3)', v3 > 0, `${v3} squares in v3`);
  ok('junctions: the squares\' gates and stiles (G lines, v4) decode in their squares with a kind and a direction', badGates.length === 0, `${gates} gates; ${badGates.slice(0, 6).join(', ')}`);
  ok('junctions: every road on a bridge has a width and two ends', bridges > 0 && badBridges === 0, `${bridges} bridges, ${badBridges} bad`);
  // the rule: a deck straight between its ends over a dip (a river 4 m down), never under the ground at the ends
  const b = new Builder(), ground = (x) => (Math.abs(x) < 10 ? -4 : 0), tris = drawBridge(b, { w: 8, pts: [-14, 0, 14, 0] }, (x) => ground(x), 'brick');
  const ys = []; for (let k = 1; k < b.pos.length; k += 3) ys.push(b.pos[k]);
  ok('junctions: a bridge is drawn over a river with its deck at the banks\' level and piers or abutments below', tris > 20 && Math.max(...ys) > 0.9 && Math.min(...ys) < -1, `${tris} triangles, ${Math.min(...ys).toFixed(1)} to ${Math.max(...ys).toFixed(1)} m`);
  const none = drawBridge(new Builder(), { w: 8, pts: [-14, 0, 14, 0] }, (x) => ground(x), 'brick', () => true);
  ok('junctions: a bridge over the passenger\'s railway is left to the line', none === 0, String(none));
}

/** At Preston, the Caledonian Sleeper at its call: nothing within the clearance over its rails, 600 m either way. */
async function gauge(open, ok, slow) {
  const { ctx, page, errs } = await open({ width: 640, height: 360 }, { seed: 1 });
  try {
    await ctx.addInitScript(() => { window.__from = 'london-euston'; window.__to = 'fort-william'; window.__when = 'night'; try { localStorage.setItem('twin-towns-prefs-v1', JSON.stringify({ quality: 'low', sound: false, hintSeen: true })); } catch { /* the defaults */ } });
    await page.goto(page.url().split('?')[0] + '?at=23:00');
    await page.waitForSelector('html[data-sim="ready"]', { timeout: 180000 * slow });
    await page.evaluate(() => window.__view.ready);
    const at = await page.evaluate(() => {
      const j = window.__journey; j.begin(false); j.pause(true);
      const r = j.runs().find(x => /caledonian-sleeper/i.test(x.id) && !x.cancelled); if (r) { j.choose(r.id); j.begin(false); j.pause(true); }
      const e = j.events().find(x => x.id === 'call:preston'); if (!e) return null; j.jumpTo(e.t + 20); return { run: j.run, s: j.snapshot().s };
    });
    ok('junctions: the Caledonian Sleeper calls at Preston', !!at && /caledonian/.test(at.run), JSON.stringify(at));
    if (!at) return;
    // (once the world is in: nothing pending, counted, never timed)
    for (let i = 0, still = 0; i < 180 && still < 3; i++) { await page.waitForTimeout(1000); still = (await page.evaluate(() => window.__view.stats().world?.pending ?? 0)) === 0 ? still + 1 : 0; }
    const g = await page.evaluate(s => window.__view.gauge(s, 600), at.s);
    ok('junctions: at Preston nothing stands within 4.8 m over the sleeper\'s rails for 600 m either way (no road deck, no roof)', g.n > 200 && g.hits.length === 0, `${g.n} points; ${g.hits.slice(0, 6).map(h => `${h.name} ${h.y} m at ${h.s}`).join('; ')}`);
    ok('junctions: and no page errors at Preston', errs.length === 0, errs.slice(0, 2).join(' | '));
  } finally { await ctx.close(); }
}
