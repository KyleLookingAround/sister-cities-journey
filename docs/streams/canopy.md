# canopy

## Status

- **Trees from the canopy height map** (30 November 2026): every built square without a surface model takes its trees from Meta and WRI's global 1 m canopy height map (`tools/line/chm.mjs`, `tools/line/canopy.mjs`; docs/DATA.md, Trees from the canopy height map). Tier 0 keeps OSM's woods by rule: the map can't be read by the page (no CORS, stored a row at a time).
- **Fences, walls and gardens** (30 November 2026): OSM's barriers and the canopy's hedges in the tiles, the rest by rule from the style packs (`src/render/world/bounds.ts`; docs/DATA.md, Fences, walls and hedges). Gardens stop at the railway's edge, at a boundary already there and at mapped open land; panels follow the ground.
- **Trees by kind** (6 December 2026, from the trailer review's second item): each tree's species by rule from the region's pack (`build.trees`: `broad` and `conifers` weights; willow by mapped water; poplars along roads and rivers where the region plants them), drawn as its own proportions of a few shared crowns (`src/render/trees.ts`): a clump of lobes for the broadleaves and Scots pine, a cone in tiers for spruce and larch, so the variety costs no draw calls and each crown costs the faces the single ball it replaced did (80 near, 320 near on High, 16 far). Young trees are slimmer; a wood's biggest clumps have an understorey shrub at their edge (near, on High). Season and snow are the climate stream's (`src/sim/foliage.ts`, the weathered materials).

- **Hedgerow standards, field gates, a cheaper bare crown** (6 December 2026): a tree standing on a hedge is a standard (oak or ash most often, crown clear above the hedge); hedges laid by rule have a tree every `fields.treeEvery`; each rule field has a five-bar gate in its edge nearest a street. A bare tree's twig haze is 20 faces (was 80): 37k triangles back at Levenshulme desktop-high, 33k on phone-low, for the trams' parked cars.

## Next

- Stiles, and gates in mapped hedges and walls: both need OSM's nodes (barrier=gate, stile) and footpaths in the tiles, a re-upload with the junctions stream.
- Far crowns as impostors: at Levenshulme the far trees are about 32k triangles of 1.47M, so they'd give back 20k at most; not worth it yet.
- Garden kinds by the houses' age.

## Found

- The "brown slabs" along Stockport–Piccadilly (round 5 strips) are not the garden boundaries: with the boundary meshes not built at all they remain (at 1.25 and 2.75 km, Outside high). Passed to the slice-polish session with the perf rows of that frame; not traced to one mesh.
- Of the UK's linear-feature datasets none is open: UKCEH's Woody Linear Features (bespoke licence), the Countryside Survey (all rights reserved), the RPA's hedge and wall layers, OS NGD Field Boundary (premium).

## Suggestions

- The species mixes are from memory in each pack; a regional forestry inventory (Germany's Bundeswaldinventur, France's IGN forest map, the UK's National Forest Inventory) could set them by data where open.
