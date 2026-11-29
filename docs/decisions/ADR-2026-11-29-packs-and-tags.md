# Packs and tags: culture and style everywhere, more specific over time

29 November 2026. Accepted (the owner's design).

## Context

Every place along every route should feel local (posters, graffiti, phrases, football, food, pubs, newspapers, festivals, accents, building styles), and the game will grow across Europe. Hand-making each place doesn't scale; one generic pack makes everywhere the same.

## Decision

Content comes in **packs** at three levels, joined by **tags**:

- **Packs**: a **country** pack (United Kingdom, France, Germany…), **regional** packs (North West England, Greater Manchester, Occitanie, Baden-Württemberg…) and **local** packs (Stockport, Levenshulme, Manchester city centre, Béziers, Heilbronn…). Each is data (`src/data/packs/<country>/<region>/<local>.json`).
- **Items carry tags**: every item (a poster, a graffiti style, a phrase, a newspaper masthead, a scarf colour, a shop-sign style, a building style part, an announcement accent, a festival by date) has tags such as `football`, `rain`, `brewery`, `terrace`, `student`, `market`, `canal`, `coast`, `christmas`.
- **Locations link to tags**: a place's tags come from its packs (inherited down the levels) and from the map (OSM land use and amenities near it: a stadium gives `football`, a university `student`, a canal `canal`, terraced streets `terrace`), plus the date and weather (`christmas`, `bonfire`, `rain`).
- **Most specific wins**: when the world needs an item for a place (a wall wants a poster, a passenger wants a scarf, a shop wants a sign), it draws from the items whose tags match, preferring local over regional over country, weighted and seeded so the same journey shows the same things.

So a new country gets a broad pack and is instantly lived-in everywhere; over time regional and local packs add the specific (Stockport's hats, Manchester's bee, the Béziers feria), and they take over where they exist.

The same mechanism serves the building generator's style packs (docs/decisions/ADR-2026-11-28-world-by-rules.md): wall, roof and window styles are items with tags, chosen by country, region and place.

## Consequences

Adding culture is writing data, not code. Packs must be checked for tone and for real names, logos and artwork that belong to others (made-up bands; real places and heritage as text). Tags from the map make some places feel right without anyone writing a word about them; places that matter get local packs.

## What else uses packs and tags

Anything that varies by country, region, place, operator, era or season, so a new place inherits a believable default and gets more specific over time:

- **Sound**: announcement voices and phrasing templates, chimes (the National Rail chime, SNCF's four notes, DB's gong), door beeps by unit, sirens (two-tone, pin-pon, the German wail), birds by habitat and season, church bells, street hubbub.
- **Language**: announcements, signs, the boards' wording, overheard snippets, newspaper mastheads; UI text stays the player's language.
- **Railway look**: station kits (canopies, furniture, gates, footbridges) by country, manager and era; signage typefaces and colours by operator (tags like `operator:northern`, `operator:db`); rolling stock, liveries and interiors by operator; departure board styles (UK dot matrix, French split-flap, DB white on blue); ticket designs (orange-and-cream, SNCF, DB).
- **Street furniture**: lamp posts, bins, bollards, post boxes (red pillar boxes, yellow La Poste), phone boxes, bus stops, road markings and kerbs, road signs.
- **Traffic and vehicles**: the car mix, taxis (black cabs), buses and their liveries, by country and city.
- **Nature and climate**: tree and hedge species by climate region, autumn colours and blossom by month, weather by region and month.
- **People**: clothing by season, region and event (scarves on match days, umbrellas in the rain), crowd demand patterns by local habit (lunch hours, market days).
- **Disruption**: causes and wording by country ("leaves on the line", "grève", "Signalstörung").
- **Secrets and lore**: journal facts, stamps and postcard designs by place.

Each starts as a country pack with broad items and gains regional and local items as the routes reach them.
