# Area review

A standing review that goes region by region through every built region in `src/data/network/network.json`, takes
screenshots at phone size, judges each place against the real one (from the data and the culture packs, no aerials),
fixes what can be fixed by rule, and proposes the rest (`docs/IDEAS.md`, Area review). Shots come from the `review-*`
moments in `tools/shots.mjs` (six a region: `platform`, `seat`, `outside`, `high`, `town`, `dusk`), written to
`build/shots/` (git-ignored), the first round's before shots in `build/shots/before/`.

## Round 1 (29 November 2026)

Six moments at phone size (390 x 844) in every region, first station to last: Greater Manchester (Stockport to
Piccadilly), Heilbronn (Neckarsulm to Heilbronn Hbf), Béziers (Béziers to Agde), Fürth and Nuremberg (Cadolzburg to
Nürnberg Hbf), the Albula line (Thusis to St. Moritz). The Channel route (St Pancras to Paris Nord) didn't settle in
25 minutes in the headless browser and has no shots this round (next round: fewer moments, a longer wait).

### Fixed, by rule

- **Every region, trees through the window** (`phone-review-manchester-seat`, `phone-review-beziers-town` before): the
  tree tool's spread is the crown's radius, but the renderer's clearance treated it as a diameter, so a big lineside crown
  hung over the track and filled the window. Crowns now stop 3.4 m from the line, trimmed to fit
  (`src/render/buildings.ts`, CROWN_CLEAR).
- **France and the Alps, British trains** (`phone-review-beziers-outside`, `phone-review-albula-high`): Régiolis and the
  RhB's Capricorn fell through to a Class 323 in Northern colours. Now a TER unit in SNCF grey with a blue band and a
  metre-gauge unit in Rhaetian red (`src/sim/units.ts`), for every line the builder names so.
- **Short cars, blank end bays** (`phone-review-beziers-town`, `phone-review-albula-seat`, `phone-review-albula-town`
  after the unit fix: a solid beige wall at the window, at first taken for the ground over the train): the renderer dropped a window running past a car's end
  margin instead of trimming it, so cars under about 19 m (the FLIRT stand-in at Heilbronn and Nuremberg too) had no
  end-bay windows. Now trimmed (`src/render/train.ts`).
- **Germany, Switzerland, France, Belgium: British platforms** (`phone-review-heilbronn-platform`): brick faces, buff
  blister paving and a yellow line everywhere. Now from the sign style (`src/data/countries/signs.json`): concrete
  faces, pale tactile strip and a white line on the continent; SNCF's and SNCB's station buildings in pale stone,
  Switzerland's rendered.
- **Everywhere outside Britain, British houses** (`phone-review-fuerth-outside`): chimney stacks with rows of pots at the
  party walls, and bay windows, on Franconian houses. Now a style-pack value (`chimneys`, `bays`): the `gb` pack keeps
  them, everywhere else gets a plain chimney and a flat front (`src/render/world/dress.ts`, `src/sim/packs.ts`).
- **Occitanie and Hauts-de-France, only the country pack**: Béziers and Agde, Calais and Lille had France's broad pack
  only. New regional packs `fr/occitanie` (Occitan on the walls, féria, vendanges, rugby, the Canal du Midi, a regional
  paper, a Languedoc build style) and `fr/hauts-de-france` (Ch'ti words, the Braderie, carnival, friteries, a Nord build
  style). `phone-review-beziers-town` after shows L'Écho du Midi on the seat.
- **Every page, the overheard line behind Window / Ahead** (`phone-review-manchester-seat`): it now sits above the
  buttons in portrait (`src/ui/styles/overheard.css`).
- **The Channel route's name**: its region was called "London St. Pancras International" on the loading screen; now
  "London to Paris" (`data/lines/london-paris.json`, `regionName`).
- **The tool's palettes, Switzerland and Austria** (`phone-review-albula-platform`: red brick and slate round Thusis):
  `tools/osm-to-world.mjs` had no CH or AT palette, so their squares fell through to Britain's suburbs. Added; the hosted
  tiles keep the old look until they're rebuilt (proposed).

### Proposed (docs/IDEAS.md, Area review)

Rebuild the Albula and Béziers world tiles; Eurostar's unit and announcements; units by the
stretch a train runs, not the whole corridor; the Glacier Express; the TER operator for Narbonne to Avignon; vines for
the Languedoc; Kent's pack; tree clearance by height.

### Checks

`npm run rules`, `npm test` (207 pass), `npm run build`, and `node tools/check.mjs` perf, crossing, tier0, ride,
layout and camera (results in the round's message).
