# Who owns what

Each area of Window Seat has one owning stream. The paths are a guide, not a fence: a file that isn't listed belongs to the area it serves, and when that isn't clear, ask the coordinator.

**The rule**: before you build in another stream's area, message its owner (send_message to that stream's session, or ask the coordinator to pass it on) with what you need and why. The owner builds it, or agrees that you do. Don't build it on the side: two streams once built the same feature at the same time.

Small fixes that a check or a merge needs (a typo, a type error, a broken import) don't need asking; say so in your report.

The areas and their paths are one file per owning stream, `docs/owners/<stream>.md`, each a table of the stream's areas (Area, Owner, Paths), so two streams changing their own rows never clash: [architecture](owners/architecture.md), [area-review](owners/area-review.md), [art-direction](owners/art-direction.md), [artwork](owners/artwork.md), [canopy](owners/canopy.md), [cities](owners/cities.md), [data-cache](owners/data-cache.md), [founder](owners/founder.md), [ideas](owners/ideas.md), [junctions](owners/junctions.md), [online](owners/online.md), [pipeline](owners/pipeline.md), [skeleton-europe](owners/skeleton-europe.md), [slice-polish](owners/slice-polish.md), [sound](owners/sound.md), [streaming](owners/streaming.md), [trams](owners/trams.md), [world-on-device](owners/world-on-device.md). `node tools/where.mjs <path>` says who owns a path (the repository map reads these files).

A stream not listed here (a one-off feature) owns the files it adds, and asks before editing anyone else's.
