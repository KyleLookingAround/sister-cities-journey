# world-on-device

What the world-on-device stream owns (docs/OWNERS.md has the rules; the owning stream edits this file, and a change of owner is the coordinator's).

| Area | Owner | Paths |
| --- | --- | --- |
| The tier-0 renderer (scenery by rule round skeleton lines) and the world built on the device (the shared open-terrain reader, the detail pack) | world-on-device (from artwork, 6 December 2026; artwork keeps the dressing of tier-0 buildings through `src/render/art/decals.ts`, so tier 0 keeps producing `WorldSquare` pieces) | `src/render/tier0/**`, `src/render/device/**`, `docs/decisions/ADR-2026-12-06-world-on-device.md`, `src/render/perf.ts` |
