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

Stage 3 (this branch): roof courses, long blank walls' piers, Longsight's shed, the sea capped short of a mirror,
and houses' windows leaning by their form (terraces sashes, semis casements; canopy's suggestion, the same rule as
the gardens' `eraOf`, packed into the façade seed until that lands, then called directly).

Stage 4 (this branch): local stone by pack (`build.stone`): South Devon's red cliffs, cuttings and sand; golden
`dawlish-red-cliffs` added. Lakes' and rivers' shallows, a faint band inside every mapped water. South Devon's red ploughland
(`build.stone.soil`); golden `devon-red-fields` added. The land rule's tests, overwritten by the landing tests' file of
the same name, are back as `test/landcover.test.ts`.

## Next

In order; the top one is under way.

1. Night ground and the dusk grade from the golden views, once junctions lowers the formation under yards' sidings
   (the black yard at the Gare du Nord was the ground over the beds, not the ballast's tone).
2. A colour script check along whole lines (linestrip) in each region of the table in docs/ART.md.

## Found

- Longsight's long plain brown wall (golden stk-longsight-ahead) isn't a building: it's a lineside boundary (its colour
  is --map-bound-wood), so the façade's blank-wall piers don't reach it; passed to canopy (src/render/world/bounds.ts).

- Building in other streams' areas, done as the minimum and noted here: junctions' `src/render/buildings.ts` (the
  cover painting: field kinds, shore margin, contact shade; the water shader), `src/render/terrain.ts` (`groundDetail`:
  the grass retint and close-up texture; moorland left as it was) and `src/render/world/facade.ts` (house window eras).
  The owner was messaged on 5 December before stage 2 and agreed (keep the bank under the water; the sea 'u' and
  beaches 'n' get no extra margin).
- The comb of dark straight lines over far fields and water (Exeter to Plymouth, found by junctions, 6 December) was the
  cover painting: each field's edge stroke drew the canvas's last path, its stripes, unclipped across the whole square
  (restore() doesn't put the path back). Fixed by tracing the outline again. Fixed on the way: the far cover layer is
  painted at its own size instead of shrunk from the near one (a moiré of fine stripes); the shaders' sin hashes are
  now sin-free and wrapped (exact far from the origin); every noise octave in the ground, cover and weather shaders
  fades before a pixel covers a fifth of its cell; field patterns are never drawn finer than 4 px.
- Junctions' coast at Dawlish Warren leaves a strip of no cover between the sand and the sea (passed on).

## Suggestions

- An aerial-photo colour sample per region (docs/DATA.md, the EA aerial idea) would set the grass palettes from data
  rather than from memory.
- A per-region saturation and contrast grade would need a custom tone map with uniforms in every material; the light
  (sun, shadow, warmth, haze) carries the colour script for now at no cost.
