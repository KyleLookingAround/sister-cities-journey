# canopy

## Status

- **Trees from the canopy height map** (30 November 2026): every built square without a surface model takes its trees from Meta and WRI's global 1 m canopy height map (`tools/line/chm.mjs`, `tools/line/canopy.mjs`; docs/DATA.md, Trees from the canopy height map). Tier 0 keeps OSM's woods by rule: the map can't be read by the page (no CORS, stored a row at a time).
- **Fences, walls and gardens** (30 November 2026): OSM's barriers and the canopy's hedges in the tiles, the rest by rule from the style packs (`src/render/world/bounds.ts`; docs/DATA.md, Fences, walls and hedges). Gardens stop at the railway's edge, at a boundary already there and at mapped open land; panels follow the ground.
- **Trees by kind** (6 December 2026, from the trailer review's second item): each tree's species by rule from the region's pack (`build.trees`: `broad` and `conifers` weights; willow by mapped water; poplars along roads and rivers where the region plants them), drawn as its own proportions of a few shared crowns (`src/render/trees.ts`): a clump of lobes for the broadleaves and Scots pine, a cone in tiers for spruce and larch, so the variety costs no draw calls and each crown costs the faces the single ball it replaced did (80 near, 320 near on High, 16 far). Young trees are slimmer; a wood's biggest clumps have an understorey shrub at their edge (near, on High). Season and snow are the climate stream's (`src/sim/foliage.ts`, the weathered materials).

- **Hedgerow standards, field gates, a cheaper bare crown** (6 December 2026): a tree standing on a hedge is a standard (oak or ash most often, crown clear above the hedge); hedges laid by rule have a tree every `fields.treeEvery`; each rule field has a five-bar gate in its edge nearest a street. A bare tree's twig haze is 20 faces (was 80): 37k triangles back at Levenshulme desktop-high, 33k on phone-low, for the trams' parked cars.

- **Gardens by the houses' era** (6 December 2026): the garden kinds by the house's era where the pack gives one (`build.bounds.garden.eras`), the era read from its form (`eraOf` in `src/render/world/bounds.ts`): a terrace old (brick yard walls and dividers, low walls and railings in front), a pair of semis or a hipped house between the wars (close-board and privet). Other houses keep the garden's mix: of the slice's 25,800 houses 18,300 are outlines OSM hasn't told apart, median 84 m², as often a pair of semis drawn as one as a detached house, so nothing says they're newer. Britain's and the Nord's packs carry eras.
- **Trees and hedges by rule for lines with no built scenery** (6 December 2026): `canopyRule` (`src/render/canopy-rule.ts`; docs/DATA.md, Trees and hedges by rule) from the open map tiles' areas: woods in stands of their own height, scrub, parks, mapped fields hedged in the pack's share and big ones split into fields, hedgerow trees, garden trees. The world-on-device stream wires it into the tier-0 scenery. Measured wired in, phone-low: Davenport (tier0-osm) 626,090 triangles against 626,376 before, the Hope Valley near Hope 496,610 against 503,872, with the same calls; desktop-high there +2 calls for the hedges.
- **Gates and stiles from the map** (6 December 2026): OSM's gates, stiles and kissing gates on the mapped hedges and walls, and where a footpath crosses one with none mapped, a stile, kissing gate, gate or gap by the pack (`tools/line/barriers.mjs` squareAccess, G lines; docs/DATA.md, Fences, walls and hedges). 577 in the bundled squares (449 gates, 7 kissing gates, 2 swing gates, 119 paths' crossings); the hosted lines with the junctions stream's next upload.
- **Woods thinned in their middles; a pack of trees and walls for the device** (8 December 2026): a wood deeper in than 27 m keeps every other cell each way with wider crowns (Zagreb–Split's phone peak 1.42M to 0.98M); `packTreesAndWalls` and `unpackTreesAndWalls` carry a built square's surveyed trees near the line and its boundaries into the world-on-device stream's detail pack (docs/DATA.md).
- **Vineyards and orchards in rows** (8 December 2026): a vineyard's rows by rule near the line in the boundary mesh (no draw call of their own), an orchard's trees in rows where the map has none, trees in orchards drawn as fruit trees. Lausanne–Vevey through Lavaux on phone-low: about +15 to 22k triangles where the vineyards are, calls unchanged.

## Next

- The Dawlish golden view retaken once the junctions stream's section wait (a line section waits for its squares) lands: the scrub and troughs are already off the beach in play.
- The hosted lines' gates and stiles: the junctions stream is uploading them (`bounds.mjs --gates --upload`), 43 lines.
- Species mixes from the open forest inventories (BD Forêt, the National Forest Inventory, the Bundeswaldinventur) into the packs, each licence checked and credited.
- A newer era for gardens (open-plan fronts) once the tiles carry OSM's `start_date` or `building:age`, or a house's age by its street's (the junctions stream's tiles).
- Far crowns as impostors: at Levenshulme the far trees are about 32k triangles, so they'd give back 20k at most; not worth it yet.

## Found

- The built lines' squares carry no vineyard (V) or orchard (O) cover: they were built before those classes, so their vineyards are plain fields and get no rows until the junctions stream remakes their cover (told them, 8 December).

- The roadmap's "lone slab after Edale" was a mapped dry-stone wall, already drawn as one (area review, docs/reviews/areas.md). The "open country between towns bare" is Low's: the data has hedges (Exeter–Plymouth's squares 72 a square, Settle–Carlisle's 6 with 24 walls, the Pennines being walled), but Low drew none.

- The "brown slabs" along Stockport–Piccadilly (round 5 strips) are not the garden boundaries: with the boundary meshes not built at all they remain (at 1.25 and 2.75 km, Outside high). Passed to the slice-polish session with the perf rows of that frame; not traced to one mesh.
- Of the UK's linear-feature datasets none is open: UKCEH's Woody Linear Features (bespoke licence), the Countryside Survey (all rights reserved), the RPA's hedge and wall layers, OS NGD Field Boundary (premium).

## Suggestions

- The façade shader picks each house's windows (sash, casement, picture) by a hash of the building (`src/render/world/facade.ts`); it could follow `eraOf` instead, so a terrace's sashes and its brick yard walls agree.

- The species mixes are from memory in each pack; a regional forestry inventory (Germany's Bundeswaldinventur, France's IGN forest map, the UK's National Forest Inventory) could set them by data where open.

## Process

1. **A stop hook that contradicts the project notes.** In web sessions a stop hook asks, after every turn with a commit, for the tip to be re-authored as another name with a noreply address and pushed again. The project notes forbid exactly that, so each time it costs a turn of tokens to decline (eight times in one evening here), and a session that obeys it breaks the attribution rule. *Change:* drop that hook from the environment, or have it read `git config user.email` and stay quiet when the commit matches the notes' author. *Saves:* a wasted turn per commit in every stream, and the risk of a commit under the wrong name. *Costs:* nothing in the repo; it's environment configuration.
2. **Measuring a change's cost by hand.** To show a change stays in budget I build twice (base and mine, about 3 min each) and run `tools/perf.mjs` twice (about 7 min each), and to measure open country I edited `tools/perf.mjs` to add a moment and then put it back, because every tier-0 moment is suburban Davenport. *Change:* `node tools/perf.mjs --compare <ref>` (builds the ref in a worktree, cached by its sha, and prints the difference per moment and part), moments from the command line (`--at <from>:<to>:<event>:<offset>`), and a rural tier-0 moment in the standard set (Edale to Hope, the end less 150 s). *Saves:* about 20 minutes and several tool calls per budget question, and no stray edits to a shared tool. *Costs:* a worktree's disk (a build is about 60 MB); `tools/perf.mjs` is the pipeline stream's.
3. **Looking at a small thing in place.** To check a gate or stile on a hosted line I wrote a throwaway Playwright script, and `__view.pose` heights are relative to the rail, so fields below an embankment put the camera under the ground; junctions hit the same and couldn't frame one. *Change:* `__view.pose` taking `{ ground: true }` (heights over the ground at each point), and `node tools/look.mjs --from <id> --to <id> --at <lat>,<lon> [--yaw <deg>]`: rides to the nearest point of the line, settles, and shoots the spot from four sides at 9 m and eye height into `build/look/`. *Saves:* a script per question, and the false "can't see it" when the camera is underground. *Costs:* a small tool; `src/main.ts` is shared.

From the repository map, I'd want: for a path, its owner, the check groups and perf moments that exercise it, the docs that describe it, and for a tile line letter (B, G, H, T) which tool writes it, which decoder reads it, and which hosted folders carry it.
