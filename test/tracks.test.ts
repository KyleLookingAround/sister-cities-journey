// The tracks as OSM maps them (src/data/routes/stockport-piccadilly.tracks.json, src/sim/tracks.ts): joined into
// strands that run on smoothly through the switches, every run of the leg lying on drawn track, every buffer stop at a
// strand's end, and Piccadilly's platforms each beside a track.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { RailLegDef, RouteDef } from '../src/sim/types.ts';
import { strands, withTracks, type TracksDef } from '../src/sim/tracks.ts';
import { toXZ, type XZ } from '../src/sim/geo.ts';
import { Track, runIds, runOf } from '../src/sim/route.ts';
import { trainLength, unitFor } from '../src/sim/units.ts';

const base = JSON.parse(readFileSync(new URL('../src/data/routes/stockport-piccadilly.json', import.meta.url), 'utf8')) as RouteDef;
const more = JSON.parse(readFileSync(new URL('../src/data/routes/stockport-piccadilly.tracks.json', import.meta.url), 'utf8')) as TracksDef;
const route = withTracks(base, more);
const leg = route.legs.find(l => l.kind === 'rail') as RailLegDef;
const S = strands(leg.network!, route.origin);

/** The distance from p to the nearest strand (and that strand's index). */
function nearest(p: XZ): [number, number] {
  let best = Infinity, bi = -1;
  S.forEach((s, i) => { for (let k = 1; k < s.pts.length; k++) { const a = s.pts[k - 1]!, b = s.pts[k]!, ex = b.x - a.x, ez = b.z - a.z, L2 = ex * ex + ez * ez || 1, u = Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.z - a.z) * ez) / L2)), d = Math.hypot(p.x - a.x - ex * u, p.z - a.z - ez * u); if (d < best) { best = d; bi = i; } } });
  return [best, bi];
}

test('the leg has its network, and the strands use every piece once', () => {
  assert.ok(leg.network && leg.network.pieces.length > 100);
  const used = S.flatMap(s => s.pieces);
  assert.equal(new Set(used).size, used.length);
  assert.equal(used.length, leg.network!.pieces.filter(p => p.points.length > 1).length);
});

test('strands bend smoothly: no kink sharper than 7 degrees between 2 m steps', () => {
  let worst = 0, where = '';
  for (const s of S) for (let k = 2; k < s.pts.length; k++) {
    const a = s.pts[k - 2]!, b = s.pts[k - 1]!, c = s.pts[k]!;
    const l1 = Math.hypot(b.x - a.x, b.z - a.z), l2 = Math.hypot(c.x - b.x, c.z - b.z); if (l1 < 0.5 || l2 < 0.5) continue;
    const ang = Math.acos(Math.max(-1, Math.min(1, ((b.x - a.x) * (c.x - b.x) + (b.z - a.z) * (c.z - b.z)) / (l1 * l2)))) * 180 / Math.PI;
    if (ang > worst) { worst = ang; where = `${leg.network!.pieces[s.pieces[0]!]!.osm} at ${b.x.toFixed(0)},${b.z.toFixed(0)}`; }
  }
  assert.ok(worst < 7, `a kink of ${worst.toFixed(1)} degrees on ${where}`);
});

test('a strand that leaves another at a switch leaves it within 12 degrees', () => {
  for (const s of S) for (const [i, end] of s.ends.entries()) {
    if (end !== 'diverge') continue;
    const p = i === 0 ? s.pts[0]! : s.pts[s.pts.length - 1]!, q = i === 0 ? s.pts[Math.min(2, s.pts.length - 1)]! : s.pts[Math.max(0, s.pts.length - 3)]!;
    const dx = q.x - p.x, dz = q.z - p.z, l = Math.hypot(dx, dz) || 1;
    // the best-aligned other strand through p
    let best = -1;
    S.forEach(o => { if (o === s) return; for (let k = 1; k < o.pts.length; k++) { const a = o.pts[k - 1]!, b = o.pts[k]!; if (Math.hypot(a.x - p.x, a.z - p.z) > 3) continue; const L = Math.hypot(b.x - a.x, b.z - a.z) || 1; best = Math.max(best, Math.abs(((b.x - a.x) * dx + (b.z - a.z) * dz) / (L * l))); } });
    if (best < 0) continue;   // a strand ending on the data's edge beside nothing
    assert.ok(best > Math.cos(12 * Math.PI / 180), `strand of ${leg.network!.pieces[s.pieces[0]!]!.osm} leaves at ${(Math.acos(best) * 180 / Math.PI).toFixed(1)} degrees`);
  }
});

test('every run the passenger can take lies on drawn track (within 0.35 m)', () => {
  for (const id of runIds(leg)) {
    const r = runOf(leg, id);
    // its first 120 m run on straight from OSM's track to where the run starts (tools/osm-to-route.mjs extends the
    // first segment back), so they're not on the map's track
    for (const [la, lo] of r.track.slice(6)) { const [d] = nearest(toXZ(la, lo, route.origin)); assert.ok(d < 0.35, `${id}: ${d.toFixed(2)} m off drawn track at ${la},${lo}`); }
  }
});

test("each run ends at the buffer stop of its Piccadilly platform's road", () => {
  const buffers = leg.network!.nodes.filter(n => n.kind === 'buffer').map(n => toXZ(n.at[0], n.at[1], route.origin));
  for (const id of runIds(leg)) {
    const r = runOf(leg, id), [la, lo] = r.track[r.track.length - 1]!, p = toXZ(la, lo, route.origin);
    const d = Math.min(...buffers.map(b => Math.hypot(b.x - p.x, b.z - p.z)));
    assert.ok(d < 1.5, `${id} ends ${d.toFixed(1)} m from a buffer stop`);
  }
});

test('every buffer stop ends a strand', () => {
  const ends = S.flatMap(s => [s.pts[0]!, s.pts[s.pts.length - 1]!]);
  for (const n of leg.network!.nodes.filter(n => n.kind === 'buffer')) {
    const p = toXZ(n.at[0], n.at[1], route.origin);
    assert.ok(ends.some(e => Math.hypot(e.x - p.x, e.z - p.z) < 0.5), `buffer ${n.osm} is not a strand's end`);
  }
});

test("Piccadilly's numbered platforms each have a track along their edge", () => {
  for (const pl of route.places.piccadilly!.platforms!) {
    if (!/^\d+$/.test(pl.id) || !pl.outline) continue;
    const ring = pl.outline.map(([la, lo]) => toXZ(la, lo, route.origin));
    const close = ring.filter(p => { const [d] = nearest(p); return d > 0.8 && d < 3.6; }).length;
    assert.ok(close >= 1, `platform ${pl.id}: no track along it`);
  }
});

test("Stockport's platforms 0 to 4 each have a track along their edge, and its tracks run from beyond Edgeley Junction to the viaduct's north end", () => {
  const st = route.places.stockport!;
  for (const id of ['0', '1;2', '3', '4']) {
    const pl = st.platforms!.find(p => p.id === id)!, ring = pl.outline!.map(([la, lo]) => toXZ(la, lo, route.origin));
    assert.ok(ring.filter(p => { const [d] = nearest(p); return d > 0.8 && d < 3.6; }).length >= 2, `platform ${id}: no track along it`);
  }
  const c = toXZ(st.lat, st.lon, route.origin);
  // Edgeley Junction No. 1 (where the Buxton line leaves) is about 1.05 km south; the viaduct's north end 0.7 km north
  const pts = S.flatMap(s => s.pts);
  assert.ok(pts.some(p => p.z - c.z > 1150 && Math.abs(p.x - c.x) < 400), 'no track beyond Edgeley Junction');
  assert.ok(pts.some(p => p.z - c.z < -660 && Math.abs(p.x - c.x) < 400), "no track to the viaduct's north end");
  // the Buxton line's two tracks leaving it, carried on south past the main lines' curve west
  const buxton = S.filter(s => s.pts.some(p => p.z - c.z > 1100 && p.x - c.x > -120));
  assert.ok(buxton.length >= 2, `${buxton.length} tracks towards Hazel Grove`);
  const bufs = leg.network!.nodes.filter(n => n.kind === 'buffer').map(n => toXZ(n.at[0], n.at[1], route.origin)).filter(p => Math.hypot(p.x - c.x, p.z - c.z) < 250);
  assert.ok(bufs.length >= 6, `${bufs.length} buffer stops in Stockport's sidings`);
});

test('every train standing at Stockport (each run and its platform alteration) stands on drawn track beside its platform, the whole train', () => {
  for (const id of runIds(leg)) {
    const r = runOf(leg, id), c = r.calls.find(q => q.place === 'stockport'); if (!c) continue;
    const tr = new Track(r.track, route.origin), len = trainLength(unitFor(r.service));
    const pf = route.places.stockport!.platforms!.find(p => p.id === c.platform)!, ring = pf.outline!.map(([la, lo]) => toXZ(la, lo, route.origin));
    for (let s = c.at - len / 2; s <= c.at + len / 2; s += 5) {
      const p = tr.at(s), [d] = nearest(p);
      assert.ok(d < 0.45, `${id}: ${d.toFixed(2)} m off drawn track at ${s.toFixed(0)} m`);
      let e = Infinity; for (let i = 0; i < ring.length; i++) { const a = ring[i]!, b = ring[(i + 1) % ring.length]!, ex = b.x - a.x, ez = b.z - a.z, u = Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.z - a.z) * ez) / (ex * ex + ez * ez || 1))); e = Math.min(e, Math.hypot(a.x + ex * u - p.x, a.z + ez * u - p.z)); }
      assert.ok(e > 0.8 && e < 3.2, `${id} at platform ${c.platform}: its edge ${e.toFixed(2)} m from the track at ${s.toFixed(0)} m`);
    }
  }
});
