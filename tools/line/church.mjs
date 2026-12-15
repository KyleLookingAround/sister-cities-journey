// A church's shape from OpenStreetMap, for the church kit (src/render/line/landmark-shapes.ts): which places of worship are
// drawn as a church (a Christian one, or a building tagged church, chapel or cathedral; never a mosque, temple or
// synagogue, whose look the kit doesn't have), its stone, and its tower only where the map shows one (a bell tower or
// a tower part inside the footprint, or the church's own tower tags), at the tower's mapped height or 24 m by rule.
// Plain Node, shared by the route builder (tools/line/core.mjs) and the pass over built lines (tools/line/churches.mjs).

/** Whether these tags are a church the kit can draw. */
export function isChurch(t) {
  if (!t) return false;
  const religion = t.religion ?? '', b = t.building ?? '';
  // a ruin or a church no longer used keeps the map's own block (St Luke's in Chorlton-on-Medlock is its tower alone)
  if (t.ruins || t.historic === 'ruins' || b === 'ruins' || t.disused || t['disused:amenity'] || t['abandoned:amenity']) return false;
  if (religion && religion !== 'christian') return false;
  return /^(church|chapel|cathedral)$/.test(b) || (t.amenity === 'place_of_worship' && (religion === 'christian' || /^(church|chapel|cathedral|yes)$/.test(b)));
}
/** A part inside the footprint that's a tower (its tags). */
const isTower = t => /^(tower|bell_tower|steeple)$/.test(t['building:part'] ?? '') || t['tower:type'] === 'bell_tower' || (t.man_made === 'tower' && /bell|church/.test(t['tower:type'] ?? 'bell_tower'));
const metres = v => { const n = parseFloat(String(v ?? '')); return Number.isFinite(n) && n > 0 ? n : null; };

/** The church's detail for the kit: shape, height of its nave, its tower (0 where none is mapped), its stone; and a
 *  note of where each came from. `inside` is the tags of what OSM has within the footprint. */
export function churchDetail(t, inside) {
  const tower = inside.find(isTower) ?? (t['tower:type'] || t['building:part'] === 'tower' ? t : null);
  const th = tower ? metres(tower.height) ?? metres(tower['building:height']) ?? (metres(tower['building:levels']) ?? 0) * 4 : 0;
  const colour = /red|sandstone/.test(`${t['building:colour'] ?? ''} ${t['building:material'] ?? ''} ${t['roof:material'] ?? ''}`) ? 'red sandstone' : /brick/.test(t['building:material'] ?? '') ? 'red brick' : 'stone';
  const d = { shape: 'church', tower: tower ? Math.round(th || 24) : 0, colour };
  const h = metres(t.height); if (h) d.height = h;
  const why = tower ? (th ? `its tower ${Math.round(th)} m from OSM` : 'a tower mapped in OSM, its height 24 m by rule') : 'no tower mapped in OSM, so the nave alone';
  return { detail: d, why };
}
