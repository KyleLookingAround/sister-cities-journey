// How the journey pages and their pictures name a sight (tools/pages/html.mjs, tools/pages/pictures.mjs): the map's
// own name, its first letter a capital; an iconic journey's hero by its display name where its entry gives one
// (src/data/iconic.json `heroName`: `hero` stays the map's name, for finding the sight); and no name at all where the
// map's is only the kind of thing ("Bridge", "Galleria"), which then reads as the kind ("a bridge"). Plain, pure.

/** Whether a structure's or a sight's name is no name of its own: the kind alone, in the languages the map uses (or,
 *  on a page not in English, a name the line builder wrote in English from what it crosses: "Viaduct over a road"). */
export function isGeneric(x, code = 'en') {
  const name = (x.name ?? '').trim();
  return !name || new RegExp(`^(the |a |an )?(${x.kind}|bridge|br[uü]cke|viadukt|pont|ponte|viadotto|viaduc|galleria|tunnel|traforo|unnamed)$`, 'i').test(name)
    || /^covered way$/i.test(name) || (code !== 'en' && /^(viaduct|bridge|tunnel) (over|under)\b/i.test(name));
}
/** A name to start a phrase with: the map's own, its first letter a capital (OSM's "linea ponte vecchio"). */
export const upper = name => name.replace(/^\p{Ll}/u, c => c.toUpperCase());
/** A sight's name on a page: its display name (English pages), else the map's with a capital, else null (no name). */
export function shownName(x, code = 'en') {
  if (x.label && code === 'en') return x.label;
  return isGeneric(x, code) ? null : upper(x.name);
}
/** A sight in a caption: its name, else what it is ("a bridge", "a tunnel"). */
export function captionName(x) {
  const n = shownName(x); if (n) return n;
  const w = (x.name ?? '').trim().toLowerCase();
  return x.kind === 'tunnel' ? 'a tunnel' : /^(viaduct|bridge)$/.test(w) ? `a ${w}` : x.kind === 'viaduct' ? 'a bridge' : 'a landmark';
}

/** How a tunnel hero is framed, by its kind (as golden view nightjet-la-fornace frames Galleria La Fornace): from
 *  alongside, a little off the track (`view`), `dt` s after the train reaches the mouth (`mouth`: the ride's feature by
 *  that name), so the mouth, the hill above it and the train going in are all in view; from above, short of the mouth,
 *  the train stood in the cutting with the mouth out of the picture. */
const TUNNEL = { mouth: true, dt: 2, view: { preset: 'alongside', dist: 45 } };

/** An iconic journey's hero as the picture's subject: a viaduct at its middle, a tunnel as the train goes in, a
 *  landmark as it's passed, called by its display name where it has one; null where the route has nothing of that name
 *  (the rule's choice then). */
export function heroTarget(j, hero, heroName = null) {
  const h = hero.toLowerCase(), named = x => x.name.toLowerCase() === h || x.name.toLowerCase().includes(h);
  const call = x => heroName ?? captionName(x);
  const st = (j.structures ?? []).find(named);
  if (st) return st.kind === 'tunnel'
    ? { km: Math.max(0.2, st.km - 0.05), side: 'left', sight: st.name, ...TUNNEL, alt: `The train going into ${call(st)}, ${Math.round(st.km)} km from ${j.from.name}` }
    : { km: st.km + st.length / 2000, side: 'left', sight: st.name, alt: `The train crossing ${call(st)}, ${Math.round(st.km)} km from ${j.from.name}` };
  const m = (j.sights ?? []).find(x => x.kind === 'landmark' && named(x));
  return m ? { km: m.km, side: m.side ?? 'left', sight: m.name, alt: `The view from the train as it passes ${call(m)}, ${m.km} km from ${j.from.name}` } : null;
}
/** What the picture looks at: the landmark with most to say about it, else the longest viaduct, else halfway. */
export function target(j) {
  // (a landmark scores by what the map says of it: its height most, then its arches, tower, age, material; not within a
  // km of either end, nor within 400 m of a stop, where the platform's fence would stand in front of it)
  const score = s => { const d = s.detail ?? {}; return (typeof d.height === 'number' ? Math.min(6, d.height / 8) : 0) + (d.arches ? 3 : 0) + (d.tower ? 2 : 0) + (d.skyline ? 2 : 0) + (d.built ? 1 : 0) + (d.material ? 1 : 0); };
  const nearStop = km => j.stops.some(st => st.km !== null && Math.abs(st.km - km) < 0.4);
  // (and further along counts: journeys from one station share its first sights, so each looks at its own part of the line)
  const start = Math.min(3, j.distanceKm * 0.15), along = s => score(s) + 3 * (s.km / j.distanceKm);
  const marks = j.sights.filter(s => s.kind === 'landmark' && s.side && s.km > start && s.km < j.distanceKm - 1 && !nearStop(s.km)).sort((a, b) => along(b) - along(a) || a.km - b.km);
  const best = marks[0];
  if (best) return { km: best.km, side: best.side, sight: best.name, alt: `The view from the train on the ${best.side} as it passes ${captionName(best)}, ${best.km} km from ${j.from.name}` };
  const v = [...(j.structures ?? [])].filter(s => s.kind === 'viaduct').sort((a, b) => b.length - a.length)[0];
  if (v && !nearStop(v.km)) return { km: v.km + v.length / 2000, side: 'left', sight: v.name, alt: `The view from the train crossing ${captionName(v)}, ${Math.round(v.km)} km from ${j.from.name}` };
  return { km: j.distanceKm / 2, side: 'left', alt: `The view from the train halfway from ${j.from.name} to ${j.to.name}` };
}
