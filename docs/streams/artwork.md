# artwork

## Status

6 December 2026, stage 3:
- The buildings by the line carry paint again on lines with many stations. The line's own decals had filled the atlas before the buildings' paint was painted ahead, so every building slot was dropped (Levenshulme: 0 quads, now about 160). The buildings' share is now painted first, and the line falls back to painted decals once the atlas is full.
- A building's face is likelier to carry paint the nearer the line it stands (`nearBoost`).
- Tier-0 scenery is dressed by the same rule through the world's dressers (Stockport to Hazel Grove at tier 0: about 70 quads). No change in src/render/tier0/ was needed; this stream now owns that renderer (docs/OWNERS.md).
- Adshel posters on bus stops' shelters: a lit poster on each shelter's end panel facing the traffic, in the decals' atlas (32 on the 192's stops, one draw per bus leg). The hook in src/render/bus.ts was agreed with the trams stream through the coordinator: `buildStops` records each stop's frame on `g.userData.stops`, and `LegsView.dressStops` (src/render/legs.ts) is called with a leg's stops as they're built. Nothing else in either file changed. Tram stops' shelters can take the same poster once they expose frames the same way.
- Stations' and tram stops' glass shelters carry the same adshel posters, from the frames src/render/stations.ts records (trams' work), dressed once a station group as the line's sections are built (`dressShelters`). Counts: 10 on Stockport–Piccadilly's 13 shelters, 6 on Supertram, 3 on Metrolink to Bury. Each group is one draw, hidden beyond 45 m. They're now dressed before the culler scans the section; the limit hadn't held before. Lines with no built scenery get them by the same rule (tier 0: Stockport–Hazel Grove 5 posters, Waterloo–Clapham Junction 10).
- Headroom (7 December): phone-low crowd-arrive is 243/255 (was 246). On Low the line's decals draw to 160 m (was 220), 6 chunks to 3 there. Shelter posters are hidden beyond 45 m. The other ~7 calls the coordinator asked for are outside this area; candidates went to the coordinator (wires and far wires 8 calls for 48 triangles, cabinets 4, troughs 3, saplings 3, insulators 3).
- Street art from bulk extracts (`tools/osm-art-spots.mjs`, osmium): Manchester 14, London 54, the Channel route 201, Béziers 14, Wuppertal 29. No legal walls are mapped in these areas.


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

- Fürth's and Heilbronn's street art: Bavaria's and Baden-Württemberg's extracts aren't on OpenStreetMap France's server.
- The `art-levenshulme-*` and `art-approach-*` frames look across parks and the station throat; the houses there stand beyond 80 m. Better frames, or a longer reach for big walls (gable murals) if the budget allows.

## Found

- A fixed camera (`window.__view.pose`) held only on the train: a bus, a walk or a ferry ignored it. It holds on every leg now, and `poseXYZ` frames a mesh found in the scene (`art-adshel` stands in front of the nearest shelter's poster).
- Long lines' later sections drew no decals: their sections are built after the atlas is sealed. The fix is to paint ahead along the whole line for the cuttings and bridges, and to fall back to a painted decal of the same kind and form (`rectOr`).
- The world decals skipped every building mapped as an outline (`ring`), which is most of OSM, so houses by the line were bare.
- A camera 2 m off the track sits inside the train. Shot moments that look across from beside the train stand 4.2 m off.

## Suggestions

- A shared "solid cell" in the decal atlas lets any small dark geometry (frames, posts, brackets) join the decals' draw.
