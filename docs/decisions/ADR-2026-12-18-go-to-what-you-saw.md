# Go to what you saw

18 December 2026. Accepted (the owner asked for a big feature to be planned and designed, and chose the three open points the same day). It finishes R14, a journey that goes on, whose done-when it is.

## Context

A journey already goes on: you stay on the platform when you arrive, the onward card offers the next trains out, and where you last arrived is kept on the device (`src/app/traveller.ts`, `src/ui/onward.ts`). The sim already notices sights you look at (`src/sim/secrets.ts`), works out which side they're on (`sideOf`), plans across the network (`plan` in `src/sim/network.ts`, trams included) and walks a passenger along a path (`src/sim/walk.ts`). What's missing is the tap that names what you see, a plan to a sight rather than a station, the walk out of the station through the town, and the arrival at the door.

## Decision

**The player.** Tap the view and, if a sight is near the tap, a small card names it: what it is, one line about it, which side and how far, and Go there. Nothing is written on the glass by default; a setting, off by default, shows faint names over the most prominent sights as they come into view (the owner). Every sight tapped or noticed goes in What I've seen, a page of the journal, each with Go there.

**Go there mid-journey** gets off where it's nearest (the owner): if this train calls at a station nearer the sight, the passenger gets off there; otherwise they ride to the end and go on from there. The onward card leads with the way to the sight.

**The walk** follows the map's footways and pavements from the station's exit to the sight's entrance (its mapped entrance, else the nearest point on a footway to its outline), routed on the device; stretches the map doesn't have fade out and in, as unmapped walks through stations do. Walks of up to an hour are offered, with skip to speed through (the owner); beyond an hour from every station, the card says "Not reachable yet" and names the nearest station. A bus for the last stretch can come later. At the door the passenger stands facing the sight, free to look round and take a photograph, and the onward card offers the trains from the nearest station.

**By rule.** A sight is anything mapped with a name: the corridors' landmarks and secrets, and the map's points of interest (from OpenFreeMap's tiles on the device: castles, monuments, museums, towers, stadiums, piers, peaks, churches with a Wikidata id), its prominence from the map's rank and the landmark's size. One-line descriptions come from Wikidata at build time, in a small file per country, in each language the game speaks. Nothing is listed by hand.

**In the sim, pure.** `sightAt` (the sight nearest a tap, from the eyes, weighted by prominence, hidden by the ground) beside the Noticer; `planTo` (stations within an hour's walk, each scored by train time plus walk, the best chosen; seeded like `plan`); the walk leg as today's `Walk`. The page and the view only ask.

**Saved on the device.** What I've seen has its own versioned key, like the journal. A journey's save carries its destination, so `SAVE_VERSION` rises.

## Slices

1. **What's that?** The tap and the card on built lines, with the faint-names setting. Done when, on Stockport to Piccadilly, tapping the viaduct, the Hat Works, the Town Hall and Beetham Tower each gives the right card, in a seeded `sights` check that taps where each one appears.
2. **Go there.** `planTo`, getting off where nearest, the footways walk and the arrival. Done when R14's own test passes on a phone: ride Stockport to Piccadilly, tap Beetham Tower, be taken there, stand within 30 m of its door facing it, then take a train on.
3. **Everywhere.** Sights from the map's points of interest on every line, and the descriptions files. Done when 200 sights drawn by seed across the network each plan a trip or say why not, in a test, and taps on the three sleepers find sights.
4. **What I've seen.** The journal's page, and visiting stamps it as the logbook's first page (R20), with no counts or totals. Done when a sight tapped one day is reached from the journal the next, with nothing sent from the device.

## Budgets

No cost per frame: the pick runs only on a tap, under 2 ms on a mid-range phone, and the card shows within 100 ms of the tap. The footways for a walk are built in a worker, only for the squares it crosses. Hosted data is the descriptions files only, measured before upload and capped at 20 MB for Europe.

## Owners

A new stream, onward, owns the feature end to end (the tap, the cards, the arrival, What I've seen) and takes over the onward card and the journal from slice-polish, which isn't running; it starts when the night trains reach iconic. Skeleton-europe builds `planTo` and the descriptions files; world-on-device builds the footways graph and draws the squares round a destination in full; area-review adds golden views at four doors and gives its verdict before players see it.

## Consequences

A sight far from the line stands outside the corridor tier 0 draws, so its town is plain until the world built on the device (R13) draws those squares. Old journey saves are dropped when `SAVE_VERSION` rises (allowed before the first release). Faint names, if switched on, are drawn on a timer, not every frame.
