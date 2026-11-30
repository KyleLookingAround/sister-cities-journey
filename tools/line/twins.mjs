// Corridors over the same track made equal: a corridor and its twin (the same two places the other way: a-b and b-a),
// and any other corridor whose trains run over the same rails for a stretch (a direct line to Oxford Road over
// Stockport Viaduct, the airport line out of Piccadilly as far as Slade Lane). What one carries that another lacks
// where both run (named landmarks someone described, cuttings' walls, a depot drawn as a building, the secrets) is
// copied across, placed on the other's track by where it stands; what both have but one knows more of (a viaduct's
// arch count, its height, when it was built) is filled in, matched by the OSM way. A corridor built by hand first
// (the first slice's, from The Commute's notes) and those built later by the route builder (tools/build-line.mjs)
// end up with the same world where they share it. Run after building any: node tools/line/twins.mjs [corridor ...]
// (only the pairs with a corridor named, else every pair). Writes the corridor files in place; prints what it copied.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..'), dir = join(root, 'src/data/network/corridors');
const R = 6371000, rad = Math.PI / 180;
/** Metres east and north of a point (a flat frame is plenty within a corridor). */
const xy = (o, p) => [(p[1] - o[1]) * rad * Math.cos(o[0] * rad) * R, (p[0] - o[0]) * rad * R];

/** A track's chainage: where a point is nearest along it, and the point at a chainage. */
function chain(track) {
  const o = track[0], pts = track.map(p => xy(o, p)), s = [0];
  for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return {
    length: s[s.length - 1],
    nearest(p) {
      const q = xy(o, p); let best = Infinity, at = 0;
      for (let i = 1; i < pts.length; i++) {
        const [ax, ay] = pts[i - 1], [bx, by] = pts[i], dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((q[0] - ax) * dx + (q[1] - ay) * dy) / L2)), d = Math.hypot(ax + dx * t - q[0], ay + dy * t - q[1]);
        if (d < best) { best = d; at = s[i - 1] + t * (s[i] - s[i - 1]); }
      }
      return { s: at, d: best };
    },
    at(c) {
      const i = Math.max(1, s.findIndex(x => x >= c)), k = i < 0 ? s.length - 1 : i, t = (c - s[k - 1]) / ((s[k] - s[k - 1]) || 1);
      const a = track[k - 1], b = track[k] ?? a; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    },
  };
}
const mid = pts => [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length];

/** What's worth copying to a twin that lacks it: a landmark someone described (its shape or height, or marked worth
 *  looking out for; not every church the builder found, which its own run gives each way), a cutting (its walls), a
 *  depot drawn as a building. */
const worth = f => (f.kind === 'landmark' && (f.detail?.shape || f.detail?.height || f.worth)) || f.kind === 'cutting' || (f.kind === 'depot' && f.detail?.shape);
/** The same thing in both: by its OSM way and kind, else by its id where the id names it (not one made from its
 *  chainage, like over-2127, which differs both ways), else by its name where that's its own (not "a road"). */
const byChainage = id => /^(over|under|crossing|tunnel|cutting|embankment)-\d+$/.test(id);
const sameAs = (a, b) => (a.osm && a.osm === b.osm && a.kind === b.kind) || (a.id === b.id && !byChainage(a.id))
  || (a.name && a.name === b.name && a.kind === b.kind && !/^(a |an |the )?(road|footpath|railway|bridge)\b/i.test(a.name) && !/^(Bridge|Viaduct) over /.test(a.name));

/** Where two tracks share the rails: within SHARE m of each other. */
const SHARE = 25;
/** Fill `to` from `from` (both corridor files) where `to` runs over the same rails; returns what it did. */
export function twin(from, to) {
  const A = chain(from.paths[from.ref ?? 'main']?.track ?? Object.values(from.paths)[0].track);
  const B = chain(to.paths[to.ref ?? 'main']?.track ?? Object.values(to.paths)[0].track);
  const done = { features: [], filled: [], secrets: [] };
  /** A chainage on `from` as one on `to`, by the point there (null where `to` doesn't run near it). */
  const map = c => { const n = B.nearest(A.at(c)); return n.d < 60 ? n.s : null; };
  /** Whether `to` runs over the same rails as `from` at chainage c (where a feature or secret of `from` is). */
  const shared = c => B.nearest(A.at(c)).d < SHARE;
  for (const f of from.features) {
    const have = to.features.find(g => sameAs(f, g));
    if (have) {
      // what one knows that the other doesn't: the detail's fields, the outline
      const add = Object.entries(f.detail ?? {}).filter(([k]) => have.detail?.[k] === undefined);
      if (add.length) { have.detail = { ...(have.detail ?? {}), ...Object.fromEntries(add) }; done.filled.push(`${have.id}: ${add.map(([k]) => k).join(', ')}`); }
      continue;
    }
    if (!worth(f) || !shared(f.from) || !shared(f.to)) continue;
    let a, b;
    if (f.at && f.from === f.to) { const n = B.nearest([f.at.lat, f.at.lon]); a = b = n.s; if (f.kind !== 'landmark' && n.d > 60) continue; }
    else { a = map(f.from); b = map(f.to); if (a === null || b === null) { if (f.kind !== 'landmark' || !f.at) continue; a = b = B.nearest([f.at.lat, f.at.lon]).s; } }
    if (f.kind === 'landmark' && f.from === f.to && f.at) { /* a landmark seen from the line: at the nearest point */ }
    const [lo, hi] = a <= b ? [a, b] : [b, a];
    const g = { ...f, from: Math.round(lo), to: Math.round(hi) };
    g.note = `${f.note ?? ''}${f.note ? ' ' : ''}(Copied from ${from.id} by tools/line/twins.mjs, placed on this track by where it stands.)`;
    if (to.features.some(x => x.id === g.id)) g.id = `${g.id}-${from.id}`;
    to.features.push(g); done.features.push(g.id);
  }
  // the secrets: each found where it stands, or at its feature, or at the same point on this track
  to.secrets ??= [];
  for (const s of from.secrets ?? []) {
    if (to.secrets.some(x => x.id === s.id)) continue;
    const at0 = typeof s.at === 'number' ? s.at : s.feature ? from.features.find(x => x.id === s.feature)?.from : undefined;
    if (at0 === undefined || !shared(at0)) continue;
    const t = { ...s };
    const f = s.feature ? to.features.find(x => x.id === s.feature) : null;
    if (f) t.at = f.from;
    else if (s.see) { const n = B.nearest([s.see.lat, s.see.lon]); t.at = Math.round(n.s); }
    else if (typeof s.at === 'number') { const m = map(s.at); if (m === null) continue; t.at = Math.round(m); }
    // a line heard anywhere on the line keeps its place in the journey's middle
    if (typeof s.at === 'number' && !s.see && !s.feature && s.at > A.length * 0.2 && s.at < A.length * 0.8) t.at = Math.round(B.length - s.at * B.length / A.length);
    to.secrets.push(t); done.secrets.push(t.id);
  }
  to.features.sort((x, y) => x.from - y.from || x.to - y.to);
  return done;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = readdirSync(dir).filter(f => f.endsWith('.json')), ids = new Set(files.map(f => f.slice(0, -5)));
  const want = process.argv.slice(2);
  const read = id => JSON.parse(readFileSync(join(dir, id + '.json'), 'utf8'));
  const pairs = [], all = new Map();
  // trams and metros are left to their own builder (tools/line/transit.mjs)
  for (const id of ids) { const c = read(id); if (c.mode === 'tram' || c.mode === 'metro' || c.tier === 0) continue; const t = (c.paths[c.ref ?? 'main'] ?? Object.values(c.paths)[0]).track; all.set(id, { c, box: [Math.min(...t.map(p => p[0])), Math.min(...t.map(p => p[1])), Math.max(...t.map(p => p[0])), Math.max(...t.map(p => p[1]))] }); }
  const meet = (a, b) => a[0] <= b[2] + 1e-3 && b[0] <= a[2] + 1e-3 && a[1] <= b[3] + 1e-3 && b[1] <= a[3] + 1e-3;
  for (const [a, A] of all) for (const [b, B] of all) {
    if (a === b || (A.c.mode ?? 'rail') !== (B.c.mode ?? 'rail') || !meet(A.box, B.box)) continue;
    if (!want.length || want.includes(a) || want.includes(b)) pairs.push([a, b]);
  }
  const changed = new Map();
  for (const [a, b] of pairs) {
    const A = all.get(a).c, B = all.get(b).c;
    const r = twin(A, B);
    if (r.features.length || r.filled.length || r.secrets.length) {
      changed.set(b, B);
      console.log(`${a} -> ${b}: ${r.features.length} features (${r.features.join(', ')}), filled ${r.filled.join('; ') || 'nothing'}, ${r.secrets.length} secrets`);
    }
  }
  for (const [id, c] of changed) writeFileSync(join(dir, id + '.json'), JSON.stringify(c) + '\n');
  console.log(`${changed.size} corridors written`);
}
