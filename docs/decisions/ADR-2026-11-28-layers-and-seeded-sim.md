# Four layers and a seeded sim

28 November 2026. Accepted.

## Context

The journey has to run the same in a test, in a screenshot and on a phone, and a delay or a missed connection has to repeat when someone reports it. The Commute already works this way and its rules check enforces it.

## Decision

Four layers: `src/sim/` (the journey: pure TypeScript, no DOM, no Three.js), `src/data/` (routes and tiles: plain data), `src/app/` (the clock, storage and prefs) and the view (`src/render/`, `src/ui/`). Anything that can change the journey draws from the seeded `rand(g)` in `src/sim/random.ts`; `Math.random()` is only for drawing and sound, on a line ending `// cosmetic`. `tools/rules.mjs` checks both, and the build refuses to run on a broken rule.

## Consequences

The sim is tested in Node with `node:test`. The view can be swapped or slimmed for a phone without touching the journey. Every page is seeded through `window.__seed`, so a check's failure repeats.
