# artwork

## Status

6 December 2026, stage 2: the art placed where it reads from the seat (docs/DESIGN.md, Local culture, "Where it reads from the seat").
- Paint on the line's own walls is drawn at rail-wall sizes: pieces run 5 to 10 m along a cutting.
- Every third board along a platform's straight back is a 48-sheet (6 by 3 m).
- Metro halls carry 4 by 3 m posters, lit at all times.
- Viaduct piers take paint at their feet. Buildings of every kind within 80 m of the line take paint, rectangles and mapped outlines alike, and a mural can fill a gable end.
- Named pubs, chippies and venues from the map sign their shopfronts.
- Hanging baskets by season; Litfaßsäulen and colonnes Morris by region.
- The poster boards' frames draw in the decals' own mesh, so a station costs one draw fewer.
- A section of a long line built after the atlas is sealed takes a painted decal of the same kind, where before it drew nothing.
- Low keeps four slots in five and draws them to 220 m; High draws to 340 m.

Stage 1 (30 November): the poster design system, graffiti's forms and crews, murals from the vector motif library, five OFL fonts, awnings and neon, colour in the streets by region, Italy's and the Netherlands' first packs.

## Next

- Close-up shots (`art-*` in tools/shots.mjs): look at them again on the merged base and before/after. Houses by the line were bare because outlines were skipped (fixed); confirm they now read at Levenshulme, Blackpool and Piccadilly's approach.
- Refetch the spots for the `streetart` and `legalwall` tags: the tool keeps them now, but one region is about 17,000 OSM API boxes, so it needs a planned run (or an extract with osmium).
- Bus-shelter adverts once the shelters by the line are drawn.

## Found

- Long lines' later sections drew no decals: their sections are built after the atlas is sealed. The fix is to paint ahead along the whole line for the cuttings and bridges, and to fall back to a painted decal of the same kind and form (`rectOr`).
- The world decals skipped every building mapped as an outline (`ring`), which is most of OSM, so houses by the line were bare.
- A camera 2 m off the track sits inside the train. Shot moments that look across from beside the train stand 4.2 m off.

## Suggestions

- A shared "solid cell" in the decal atlas lets any small dark geometry (frames, posts, brackets) join the decals' draw.
