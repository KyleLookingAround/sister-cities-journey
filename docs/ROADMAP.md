# Roadmap

Where this is going, in the order it's likely to come. The owner decides what moves up.

## 1. The first slice (now)

Stockport to Manchester Piccadilly as a passenger, on the Northern stopper: board at Stockport platform 4, ride over the viaduct through Heaton Chapel and Levenshulme, past Ardwick, arrive at Piccadilly. A 3D world from the real data seen from a window seat, drag to look around, time control (true pace, faster, skip to the next thing worth seeing), synthesised sound and spoken announcements. Screenshots at phone and desktop sizes for the owner before going further.

## 2. Make the slice feel real

- Photographs from your seat, kept in an album with the place and time.
- Check your ticket; a departure board on the platform with the real calling pattern.
- Other passengers on the platform and in the carriage, getting on and off.
- Walking: down the platform, through the doors, to your seat, rather than a cut.
- Weather (rain on the window, low cloud) and the light through the day; a late train.
- Better unit models: the real Northern stock on this line, inside and out.
- Recorded or better-voiced announcements (see the open questions).

## 3. Connections

- Walk legs: across Piccadilly's concourse, a street, a footbridge.
- A second rail leg with a connection that can be missed; the next service if it is.
- The station as a place: concourse, boards, shops, from OSM and photographs.

## 4. Towards the twin towns

The routes, as data, each leg built from map data for its own region:

- **Stockport to Heilbronn**: Stockport to London (West Coast Main Line), London St Pancras to Brussels or Paris (Eurostar, the Channel Tunnel), then on by ICE to Frankfurt or Mannheim, and a regional train to Heilbronn.
- **Stockport to Béziers**: Stockport to London, Eurostar to Paris, TGV to Montpellier or Béziers (the Canal du Midi's Fonserannes locks are in view near the line), arriving in Béziers.
- Alternatives by coach and ferry (Dover to Calais; Hull or Newcastle to the Continent).
- Long routes need regions (docs/DESIGN.md, The frame) and the long dull stretches need skip.

## 5. More routes

Newcastle to Amsterdam by ferry, Dover to Calais, and others as data: a route file and its tiles, nothing in code.

## Elevation outside England

The Environment Agency's LIDAR covers England only. What stands in elsewhere (to confirm before each region is built):

- **Wales and Scotland** (if a route crosses them): Natural Resources Wales LIDAR (OGL) and the Scottish Remote Sensing Portal's LIDAR (OGL) where they cover the line; otherwise Ordnance Survey Terrain 50 (OGL).
- **France**: IGN's RGE ALTI (1 m, from LIDAR where surveyed, Licence Ouverte / Etalab) for the terrain, and LIDAR HD (IGN's national programme, being published region by region) for building heights where it's out; otherwise BD TOPO's building heights.
- **Germany**: each Land publishes its own: Baden-Württemberg (Heilbronn) has the DGM1 terrain and LoD2 buildings from LGL BW under open data licences (Datenlizenz Deutschland); Hesse and Rhineland-Palatinate likewise for the ICE route. Copernicus GLO-30 as a fallback.
- **Netherlands**: AHN (Actueel Hoogtebestand Nederland, 0.5 m LIDAR, CC0) and 3D BAG for building heights (CC BY).
- **The Channel and the sea**: a flat sea; EMODnet bathymetry if the ferry's wake ever needs it.
- **Anywhere uncovered**: Copernicus DEM GLO-30 (30 m, free with attribution) for terrain, and OSM's `height` and `building:levels` for buildings, else two storeys.

Each source's licence and attribution goes in `docs/DATA.md` and the page's credits when it's first used.

## Open questions for the owner

Answers change the slice or the plan; until answered, the slice takes the default given.

1. **Which train?** The slice rides the Northern stopper calling at Heaton Chapel and Levenshulme (default), not an Avanti or CrossCountry express that runs through them non-stop. Which do you want?
2. **Which unit?** The stoppers here have been Class 323s and are now often Class 331s; the slice draws a generic three-car Northern electric unit. Which should it be, and is a close stand-in acceptable until it's modelled properly?
3. **Which seat?** The default window seat faces forwards on the right-hand side going north; the setting lets the player choose. Which side should be the default? (Each side's view from the viaduct is different; the screenshots show both.)
4. **Real timetable?** The slice uses an illustrative Saturday-morning time. Should the game follow a real timetable (that needs a timetable source: National Rail's open data needs a free registration, which only you can do), or is "plausible" enough for now?
5. **Announcement voices.** The device's own text-to-speech varies a lot between phones. Are recorded announcements wanted later (they'd need recording or licensing), or is synthesised speech fine?
6. **The door-to-door start.** Should the journey begin at a front door in Stockport and walk to the station, or on the platform? The slice starts on the platform.
7. **Which twin town first** after the slice, and by which way: Heilbronn via the Channel Tunnel and ICE, or Béziers via Paris and the TGV? And are ferries wanted on those routes (Dover to Calais) as an alternative?
8. **The name.** Twin Towns Express is the working title; the repository is sister-cities-journey. Keep it?
9. **Publishing.** The site deploys from `main` through GitHub Actions; Pages needs "Source: GitHub Actions" turned on in the repository's settings once. May sessions push straight to `main` in the prototype phase, as in The Commute?
10. **Dev tools.** The scaffold uses the same dev tools as The Commute (TypeScript, Vite, tsx for the tests, Playwright for checks and screenshots), with Three.js the only runtime dependency. Is that within your "ask before adding a dependency"?
