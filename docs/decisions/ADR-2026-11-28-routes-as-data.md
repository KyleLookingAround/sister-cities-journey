# Routes as data

28 November 2026. Accepted; superseded on 29 November 2026 by `ADR-2026-11-29-network-as-data.md` (a journey is now a path through a shared network, planned, not a file). Kept for the reasoning.

## Context

The game should grow route by route (Stockport to Heilbronn and Béziers, then Newcastle to Amsterdam, Dover to Calais) without each one being a programme. The pleasure is that it's the real journey, so the line's shape, its calls and what's beside it have to come from map data.

## Decision

A journey is a route file (`src/data/routes/<id>.json`, shapes in `src/sim/types.ts`): places, then legs (rail and walk now; coach and ferry later), each rail leg with its real track geometry from OpenStreetMap, rail levels, line speeds, calls, stations passed, features and announcements. Which side a landmark is on is computed from its position and the track (`sideOf` in `src/sim/route.ts`), never typed in. The world round a route is tiles made by the tools from OpenStreetMap and elevation data, in the route's frame (`src/sim/geo.ts`).

## Consequences

A new route is data plus tiles. A route that's wrong is fixed in its data or by rerunning a tool, with a `note` saying where each number came from. Long routes need regions with their own origins (not built yet; `docs/DESIGN.md`, The frame).
