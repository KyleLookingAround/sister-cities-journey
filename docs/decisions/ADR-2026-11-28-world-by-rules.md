# The world by rules, not by place

28 November 2026. Accepted (the owner liked fixing the look for the whole world rather than one place; this applies the same thinking to making it).

## Context

The game will cover many routes across Europe. Anything done by hand for one place has to be done again everywhere else, and hand-made places drift apart in look and quality. The data (OpenStreetMap, elevation, building heights) is everywhere; the rules that turn it into a world can be too.

## Decision

The world is generated from data by rules that apply everywhere, with hand work kept to a short list of named exceptions:

- **One pipeline, many inputs.** Per-country adapters only fetch and convert elevation and building heights; everything after writes the same tile formats and runs the same code.
- **Rules from tags and context.** A building's look comes from its tags, footprint, height, age and the region: building type and era give the roof, windows, chimneys and materials. Roads give kerbs, markings and lamps by class. Railways give sleepers, ballast and overhead wires where electrified, signals and mileposts by line type. Stations are assembled from parts by size and facilities. Trees and ground cover follow the region's climate and the season.
- **Region style packs as data.** Each region has a pack of palettes, materials and proportions (Stockport's red brick and slate, Béziers' stone and terracotta, Heilbronn's render and plain tiles), chosen by location, so a new region is a new pack, not new code.
- **Infer what's missing, by rule.** Heights from elevation where tags lack them, roof shapes from the surface model, building age from patterns where OSM has no date, each inference marked in the data.
- **Global quality passes.** Lighting, materials, distance, level of detail and colour are tuned once for every place.
- **Exceptions are named.** Landmarks (Stockport Viaduct, the Pyramid, Piccadilly's train shed) are a curated list per route, drawn by their own parts, and every exception is data with a note.
- **Checked everywhere.** Tools check every tile (floating or buried buildings, missing heights, holes, overlaps, budgets) and shoot screenshots every few kilometres along each route into contact sheets for review, so problems are found by sweep, not by luck.

### One generator for every building (the owner, 29 November 2026)

Stations are not a special case: one building generator makes every building, stations included, anywhere, from the same inputs:

- **Shape**: the footprint and parts from OpenStreetMap; height and roof form fitted from a surface model (England's LIDAR; elsewhere the country's 3D building models where open, e.g. the German states' LoD2, France's heights, the Netherlands' 3D BAG), else OSM tags, else a rule by type.
- **Kind and era**: from OSM tags (building, start_date, building:architecture, heritage), Wikidata (opening date, architect, heritage designation) and national heritage registers where open (Historic England's listings); each inference marked.
- **Style pack by region and era**: walls, windows, roofs, doors, chimneys and trim as parts, chosen by kind, era and region (Victorian brick and slate in the north of England, stone and terracotta in the Languedoc, render and plain tiles in Württemberg).
- **Railway kit by era and operator**: canopies (valanced, ridge-and-furrow, flat modern), sheds, footbridges, subways, signage by the station's manager, all placed from the station's mapped parts and walkable data.
- **Landmarks** stay a short named list drawn by their own parts.



A new route or country costs data and a style pack rather than modelling. Fixing a rule fixes it everywhere, and a bad rule shows everywhere, so the checks and contact sheets matter. Some places will look generic until their landmarks are added.
