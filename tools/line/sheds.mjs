// Whether a station's building or roof is a train shed: a roof over the tracks themselves, where at least 60 m of
// running track lies more than 3 m inside its outline (an island's canopy overhangs its tracks by a metre or two; St
// Pancras's, Paddington's, Temple Meads' and the Gare du Nord's are mapped as building=train_station with no height).
// The one rule for the built lines (tools/line/core.mjs) and the skeleton's stations (tools/line/skeleton-platforms.mjs).
//
//    overTracks(ring, rails)   ring: the outline as {x, z} metres (not closed); rails: the running tracks near it, each
//                              an array of {x, z} in the same frame
//    shedKind(tags, over)      'shed', 'canopy' or 'building' for a building=roof or a station building, by its tags and
//                              whether it's over the tracks

const DEEP = 3, ALONG = 60, STEP = 5;

function inPoly(q, P) {
  let c = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a.z > q.z) !== (b.z > q.z) && q.x < (b.x - a.x) * (q.z - a.z) / (b.z - a.z) + a.x) c = !c; }
  return c;
}
function toSeg(q, a, b) {
  const dx = b.x - a.x, dz = b.z - a.z, L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.z - a.z) * dz) / L2));
  return Math.hypot(a.x + dx * t - q.x, a.z + dz * t - q.z);
}

/** Whether ALONG m of the rails lie more than DEEP m inside the ring. */
export function overTracks(ring, rails) {
  if (ring.length < 3) return false;
  const deep = q => { if (!inPoly(q, ring)) return false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) if (toSeg(q, ring[j], ring[i]) < DEEP) return false; return true; };
  const xs = ring.map(q => q.x), zs = ring.map(q => q.z), x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
  let inside = 0;
  for (const rp of rails) {
    for (let i = 1; i < rp.length; i++) {
      const a = rp[i - 1], b = rp[i];
      if (Math.max(a.x, b.x) < x0 || Math.min(a.x, b.x) > x1 || Math.max(a.z, b.z) < z0 || Math.min(a.z, b.z) > z1) continue;
      const L = Math.hypot(b.x - a.x, b.z - a.z), n = Math.max(1, Math.ceil(L / STEP));
      for (let k = 0; k < n; k++) { const u = (k + 0.5) / n; if (deep({ x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u })) inside += L / n; }
      if (inside >= ALONG) return true;
    }
  }
  return false;
}

/** A building=roof is a shed with a round roof, over 15 m high or over the tracks, else a canopy; a station building is
 *  a shed over the tracks, else a building. */
export function shedKind(t, over) {
  if (t.building === 'roof') return t['roof:shape'] === 'round' || +(t.height ?? 0) > 15 || over ? 'shed' : 'canopy';
  return over ? 'shed' : 'building';
}
