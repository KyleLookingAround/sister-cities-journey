# art-direction

## Status

The look's target is written down in docs/ART.md. Live on main (stage 1):
- ground cover by region and season (`src/sim/land.ts` on the season's `fields`, packs' `build.land`), the terrain's
  greens retinted to the region's grass, close-up grass and soil, mapped vineyards, orchards, meadows and heath;
- water reflecting the live sky through a fresnel;
- the carriage exposed against the view;
- house fronts varied by era;
- each region's air (`grade.haze`).

Stage 2 (this branch): each region's sun and shadow (`grade.sun`, `grade.shadow`), a little more moon and sky-glow at
night, a muddy margin round water, and contact shade round building feet painted into the cover.

## Next

- A sharper look at night ground from the golden views once they land.
- Shallow water near the edge (lighter, greener) in the cover shader.
- Roof courses (slates and tiles) close up in the façade shader.

## Found

- Building in other streams' areas, done as the minimum and noted here: junctions' `src/render/buildings.ts` (the
  cover painting: field kinds, shore margin, contact shade; the water shader), `src/render/terrain.ts` (`groundDetail`:
  the grass retint and close-up texture; moorland left as it was) and `src/render/world/facade.ts` (house window eras).
  The owner was messaged on 5 December before stage 2 and agreed (keep the bank under the water; the sea 'u' and
  beaches 'n' get no extra margin).
- The comb of evenly spaced bands on gentle ground and water (Exeter to Plymouth, 6 December) is the terrain's
  decimetre heights stepping every ~30 m on a 0.3% slope, lit through the vertex normals: passed to junctions with fixes
  (normals over a wider stencil). Ruled out on the way, and fixed anyway: the shaders' sin hashes (now sin-free and
  wrapped, exact far from the origin) and field patterns finer than 4 px in the cover (now never drawn that fine).
- Three desktop-High perf moments (walk-in-concourse, levenshulme, decals-cutting) were a few draw calls over their
  budgets on the coordinator's branch on 5 December (e1e5e50), the same as before these changes.

## Suggestions

- An aerial-photo colour sample per region (docs/DATA.md, the EA aerial idea) would set the grass palettes from data
  rather than from memory.
- A per-region saturation and contrast grade would need a custom tone map with uniforms in every material; the light
  (sun, shadow, warmth, haze) carries the colour script for now at no cost.
