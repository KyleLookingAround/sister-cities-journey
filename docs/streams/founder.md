# founder

The founder's reviews, newest first (docs/FOUNDER.md says what goes here).

## Where the direction stands (handover, 20 December 2026, 18:15 UTC)

For a founder session starting cold. Read docs/FOUNDER.md first, then this, then the two reviews below.

- **The standard** (the owner, 20 December): real places, judged against photos. Four showcase journeys must pass the photo check: Stockport–Piccadilly, Exeter–Plymouth by Dawlish, the West Highland over Rannoch, and the Albula. The rules are in docs/STREAM-BRIEF.md, Real places: fix in order (where things are, ground cover, structures, trees, light); every fix gets a control line that isn't a showcase; by day first, with no new night work until the four pass.
- **The measure exists:** area-review's `tools/photocheck.mjs` (39a3e51c), 41 views. Baseline: nothing recognisable (showcases 0/28, controls 0/13).
- **In flight:** the Dawlish sea wall (world-on-device, ae27afb) and the tawny moor (art-direction, 0925ad27), both in CI when this was written. Then art-direction does bridge materials from the map, then trees; world-on-device does the Dawlish coast, then structure shapes and stations, then La Fornace.
- **Running streams:** world-on-device, art-direction and area-review (realism), and cities (features: Walk the train, then Go to what you saw).
- **Roadmap:** Now is R28 (the four pass the photo check) and R27/R14 (the features). Old material is in docs/ROADMAP-ARCHIVE.md.
- **Open, for the next review:** rerun the photo check once the sea wall and moor land, and reorder by its counts. Albula photo cover is thin: Mapillary is declined, so ask the owner about Wikimedia Commons as a reference if it isn't already allowed. The roadmap's Tools table and Process list may be trimmed. Stockport's Iconic rating is not held back while it fails against photos.

## 20 December 2026, 18:05 UTC: the photo check's baseline

**Read:** the coordinator's note on area-review's photo check (39a3e51c): 41 views, nothing recognisable yet (Stockport 0/9, Dawlish 0/8, West Highland 0/8, Albula 0/3; controls 0/13). Common gaps: stone road bridges drawn as brick spans, station buildings and furniture, the Dawlish sea wall, the dark green moor, and Glenfinnan in brick rather than concrete.

**Decided:** the first two in the order (sea wall, moor) are already in CI, so structures are next anyway. Bridges and stations get owners now, without a fifth stream:
- **Art-direction:** a bridge's material from the map (`material`, `bridge:structure`) and the region's pack when the map is silent. That covers stone over cuttings and concrete at Glenfinnan, and comes after the moor and before trees.
- **World-on-device:** structure shapes (arches against flat spans) and station buildings and platform furniture by rule, after the Dawlish coast. La Fornace goes behind them, as it isn't a showcase.
- Mapillary stays declined. For the Albula's thin cover, use swisstopo's aerials, plus geotagged Wikimedia Commons photographs if the owner already counts them as an allowed reference; if not, ask the owner first.
- Rerun the photo check once the sea wall and moor land, and judge the next order by its counts.

## 20 December 2026, 18:00 UTC: first review

**Read:** the project notes, docs/FOUNDER.md, the brief, the coordinator's runbook, the roadmap's Now and Next, area-review's, art-direction's, world-on-device's and cities' notes, round 56 and the coordinator's re-judging of four views (docs/reviews/areas.md), and the last week's log (253 commits). Main is green and published at 3b0de81; no players' reports.

**What I think:**

- The switch to "real places, judged against photos" is right, and the faults it found are the right ones: they are faults of *where* and *what*, not of polish. The sea lies inland at Dawlish, Rannoch has no lochans though OSM maps hundreds, Stockport's mill blocks stand roofless. Each is a rule or data fault that is likely wrong on many other lines too, which makes them the best value in the game.
- The measure can't be met yet: `tools/photocheck.mjs`, which the brief names, doesn't exist, and "passes the photo check" had no definition. Until it does, every stream will judge its own work.
- The last day's work leaned to the night (stars, moon, town glow, halos in fog: about a third of today's commits) while the four showcase journeys are still wrong by day. Night trains are in Next, not Now; the owner's latest word is realism plus features.
- The way we build is heavy for a four-session budget: the roadmap is 767 lines and its "This week" is dated 12 December; the stream notes run to hundreds of lines. Every session pays to read them.
- The feature lane is healthy: modelled trains are on for everyone, Walk the train's first slice is in.

**Decided** (written into docs/STREAM-BRIEF.md, Real places):

1. **The photo check comes first.** Area-review builds `tools/photocheck.mjs` before more ratings: about eight fixed views per showcase journey, each beside a credited photograph from near the same place and heading, each judged recognisable, partly or not; a journey passes when every view is recognisable.
2. **Fix in order:** where things are, then ground cover, then structures, then trees, then light.
3. **Every fix has a control** on a non-showcase line with the same kind of place, so the rules aren't tuned to four places.
4. **By day first.** Art-direction finishes the lights check in hand, then moves to Rannoch's ground (bog, lochans, boulders, CORINE and geology) and the trees; no new night work until the four pass by day.
5. **Keep four running:** world-on-device, art-direction, area-review (realism) and cities (features: Walk the train, then Go to what you saw) until the four journeys pass; the rest wait.

**Asked of the coordinator:** carry out 1 to 5 through the streams: area-review's first job the photo check; world-on-device the Dawlish coast (with the Stockport roofs this round, as area-review asked), with a coastal control; art-direction Rannoch after its current step; reading the gaps as a list of rules, each with its owner.

**Asked of the ideas stream:** rework Now into two cards: "Four showcase journeys pass the photo check" (the gap list in the order above) and the feature lane's card, folding R24, R2 and R13 into the first; refresh "This week"; and shorten the roadmap by moving Done and old status to an archive file.

**What would change my mind:** if the photo check shows a showcase failing mostly on light rather than ground, the order flips for that journey; if a fix can't find a control line, it is probably a hand fix and should be a named exception instead.
