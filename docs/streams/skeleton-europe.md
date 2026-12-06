# skeleton-europe

The planner, the timetable and the tier-0 skeleton: every station and passenger line of the countries built, by rule from OpenStreetMap (tools/build-network.mjs).

## Status

- The skeleton covers Great Britain, France, Belgium, the Netherlands, Luxembourg, Germany, Switzerland, Austria, Italy, Spain, Denmark, Portugal, Czechia, Poland, Sweden, Norway, Ireland, Finland and Slovakia: 27,268 stations, the index about 410 KB gzipped, each country's lines loaded only for a journey through it.
- Sleepers are their own trains (the Caledonian, Nightjets, EuroNights, the Intercités de nuit, the Nattåg): once a night, true times, leaving to arrive about 07:30, a short one spread to about seven hours (Prague to Vienna 23:22 to 06:41), never sold for a hop under two hours. Day trains are in by half past midnight.
- The planner counts a wait at a change between 23:00 and 06:00 twice, so a night in a berth beats one on a platform.
- Timetabled tourist lines kept (the Flåm line, the Bernina Express); two-language station names shown in the signs' lead language (Bodø).
- Play lengths at true pace, morning: Manchester to Fürth 449 min, London to Zürich 223, Paris to Lisbon 777 (7 changes), Oslo to Bodø 775, Stockholm to Narvik 718, Dublin to Cork 81, Bratislava to Košice 242.

## Next

- Hungary, Slovenia, Croatia and Greece: OpenStreetMap France serves no extract for them, and download.geofabrik.de and overpass-api.de are refused by this container's egress proxy (30 November); they wait for a source.
- The frame across hundreds of kilometres: legs measured in their own frame, so Stockport to Paris and Manchester to Fürth ride on built lines end to end.

## Found

- Finland has few route relations in OpenStreetMap (60): Helsinki to Rovaniemi has only the night train.
- The train look by country (src/data/countries/trains.json) covers seven countries; Italy, Spain, Poland, the Nordic countries, Ireland and Slovakia fall back to Britain's.

## Suggestions

- Country packs of train looks for the skeleton's other countries (the units' owner).
- A pick-up-only and set-down-only flag for calls, for sleepers and international trains that don't carry local passengers.
