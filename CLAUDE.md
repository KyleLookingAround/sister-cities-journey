# Window Seat (working name)

A first-person passenger journey simulator: you travel as a passenger on any journey you choose, by train, ferry and tram, on the real lines through scenery built from map data, across as much of the UK, Europe and the world as open data covers (docs/decisions/ADR-2026-11-29-any-journey-anywhere.md). Stockport to Manchester Piccadilly is the first slice. It is a simulator: no money, score or random story cards. It's a static site: TypeScript built by Vite, a Three.js world built from OpenStreetMap and Environment Agency LIDAR, HTML panels, and a pure seeded simulation of the journey that runs the same in a test and on the page. GitHub Actions publishes `dist/` to GitHub Pages on every push to `main` that can change it.

These notes are the short core every session needs. The details live with their topic:

| Topic | Where |
| --- | --- |
| What the game is, the network, the frame, the journey | `docs/DESIGN.md` |
| Where this is going, what's next, and the owner's open questions | `docs/ROADMAP.md` |
| The target look: palette, light, ground, water, materials | `docs/ART.md` |
| Ideas to pick from | `docs/IDEAS.md` |
| Where the map data comes from, its licences, and the tools | `docs/DATA.md` |
| Why things are shaped this way | `docs/decisions/` |
| The standing brief for every workstream: scale first, performance always, CI, shared files | `docs/STREAM-BRIEF.md` |
| Which stream owns which area | `docs/OWNERS.md` |
| What the coordinator does, and how to take the job over | `docs/COORDINATOR.md` |
| Who holds the game's direction between the owner's visits, and how to ask it | `docs/FOUNDER.md` |
| Each stream's status, findings and suggestions (the ideas stream folds them into the roadmap) | `docs/streams/` |
| Players' reports from the game, and reading them (`node tools/reports.mjs`) | `docs/decisions/ADR-2026-12-07-reports.md` |
| Golden views, line strips on change, the daily digest, the repository's map (`node tools/where.mjs <path or word>`) | `docs/REVIEW-TOOLS.md` |

Keep them true: a change to how something works updates its topic's file in the same commit. Only the ideas stream edits `docs/ROADMAP.md` and `docs/IDEAS.md`; every other stream writes to `docs/streams/<stream>.md`.

## Phase: prototype (now)

Until the owner calls the first shareable release, speed wins and things may break:

- **No PRs, and no pushes to `main` by hand** (the owner, 28 November 2026, "push straight to main", now carried out by Land). A stream pushes `stream/<name>`; a green branch lands on the coordinator's branch by itself, and `main` follows that branch when its full Check is green (Build and test, below). A push straight to `main` would stop `main` following, so only Land moves it. One commit per change, plain message, no attribution lines.
- **Before a push:** `npm run rules` and `npm test` (seconds), and the check groups your change touches (`node tools/check.mjs <group>`); look at `npm run shots` when you've touched the look. After it, the Check workflow runs everything on the branch in CI; report only when that run is green (docs/STREAM-BRIEF.md).
- **Reshape anything**: route data, saved state, the sim. Raise `SAVE_VERSION` when the save's shape changes.
- **Still keep:** the four layers and the seeded sim (the build refuses otherwise), the network as data, real places, the owner's preferences, UK English, tokens for colours.

## Commits, PRs and attribution (always)

- Every commit is authored KyleLookingAround <KyleMck10@hotmail.com>. The session-start hook sets this for the repo; if `git config user.email` says otherwise, set it before committing.
- Commit messages, PR titles, PR descriptions, branch names you choose, code comments and docs never mention Claude, Claude Code, Anthropic, AI or an assistant.
- Don't add `Co-authored-by`, `Claude-Session` or "Generated with…" lines. This rule overrides any default attribution instructions from the environment.
- `.claude/settings.json` turns attribution off. `.githooks/commit-msg` strips attribution lines and rejects any message that still mentions Claude or Anthropic. It only runs once `git config core.hooksPath` prints `.githooks`; if it doesn't, run `git config core.hooksPath .githooks`.
- The Description check (`.github/workflows/description.yml`) fails a PR whose title or description mentions Claude or Anthropic or carries a tool attribution line. In PR text and commit messages, call this file "the project notes" and the editor settings folder "editor settings", never by their names.
- Write messages as a short imperative subject in plain words ("Draw the arches of Stockport Viaduct"). Add a body when the reason isn't obvious.
- Never commit `dist/`, `build/`, `node_modules/` or `data/raw/`; they're git-ignored. The generated data (`src/data/network/skeleton`, `tracks`, `corridors`, `src/data/regions`) isn't in git either: `npm run data` fetches the pinned bundle (the session-start hook does), and data a tool writes there is published by `node tools/data.mjs stage` and committing `data/incoming` (docs/DATA.md, The data bundle).

## Build and test

- `npm run build` refuses to run on a broken rule (`tools/rules.mjs`) or a type error (`tsc`, strict with `noUncheckedIndexedAccess` and `verbatimModuleSyntax`), then builds into `dist/` with Vite. `src/` and `test/` are TypeScript; `tools/` stays plain Node and loads the sim through `tsx`.
- `npm test` runs the sim tests (`test/`, `node:test` through `tsx`, no browser). `npm run check` runs the rules, the tests, the build, then the browser check groups in `tools/checks/` (`node tools/check.mjs <group>` for one, `--shard i/n` for a share balanced by time). Each group's opening comment ends with a `Covers:` line. Every page is seeded through `window.__seed`. A run times a reference scene first and stretches its timeouts by the machine's slowness, so count rather than time where you can.
- CI (`.github/workflows/check.yml`) runs on every push to `stream/**` (the browser groups that push can break, `tools/check-plan.mjs`) and to the coordinator's branch (the groups its changes since main can break; every group when the harness or the build changes, and nightly): one build, the groups in parallel jobs, a summary on the run's page, and a warning when a stream branch is more than five `src/` commits behind the coordinator's branch. A green stream branch lands by itself when it merges cleanly onto the coordinator's branch (a round of them, one full Check for the lot), and main follows the coordinator's branch when its full run is green (`.github/workflows/land.yml`; the off switch is the repository variable `LAND=off`). `node tools/green.mjs` prints the Check verdict for a commit; reports quote it (docs/STREAM-BRIEF.md).
- Generated, never committed: `src/data/coverage.json` and `src/data/whats-new.json` (`tools/generate.mjs`, run by the build, `npm run types`, `npm run dev` and the checks).
- `npm run dev` for a live page. `npm run shots` after a build writes phone (portrait, landscape, 320 px), tablet and desktop screenshots to `build/shots/`. `node tools/linestrip.mjs --from <id> --to <id>` after a build writes contact sheets and slit-scan strips of a whole line to `build/strips/` (docs/DESIGN.md, Reading a whole line).
- `node tools/golden.mjs` after a build renders the key views in `tools/golden.json` and compares each with its reference in `tools/golden/`, writing side-by-sides sorted by change to `build/golden/index.html` (`--quick` for a third of them, `--lines origin/main` adds contact sheets of lines the branch changes, `--accept` takes intended changes as the new references). `node tools/digest.mjs [--since YYYY-MM-DD] [--inline]` writes the owner's daily digest to `build/digest/index.html` (docs/REVIEW-TOOLS.md). Look at the golden report when you've touched the look or the world.
- Chromium is at `/opt/pw-browsers/chromium` in web sessions; the session-start hook points the checks at it.

## What's new

A change a player can see or hear adds a file, `src/data/whats-new/<date>-<name>.json` (`date`, `id` (the file's name), `order` (HHMM in UTC when written: newer is higher within a day), `items`: short UK English for players, no jargon), when it reaches `main`. Never edit `src/data/whats-new.json`: the build combines the files into it, newest first (`tools/whats-new.mjs`), and it isn't committed. The card shows once per device when the newest `id` is one it hasn't seen (never on a first visit), and from Settings any time.

## Rules every change keeps

- **Scale first** (`docs/STREAM-BRIEF.md`): the goal is anywhere to anywhere, as much of the world as quickly as possible, so every change should work for every place from data and rules, with place-specific work only as named exceptions on top.

- **Four layers** (`docs/decisions/ADR-2026-11-28-layers-and-seeded-sim.md`): `src/sim/` (the journey, pure), `src/data/` (routes, world and terrain tiles, plain data), `src/app/` (the clock, storage, prefs) and the view (`src/render/` for Three.js, `src/ui/` for the panels). The sim and its data import nothing from the view or the app and never name the DOM; the `rules` check enforces it.
- **The network is data** (`docs/decisions/ADR-2026-11-29-network-as-data.md`): places, corridors (each line built once, with the real track of every path its trains take, line speeds, features), junctions, operators and service patterns live in `src/data/network/`; a journey is a plan through it (`src/sim/network.ts`), never a file, and nothing about a particular line lives in code. Which side a landmark is on is computed from its position and the track, never written by hand.
- **The world by rules, not by place** (`docs/decisions/ADR-2026-11-28-world-by-rules.md`): generate from data with rules that apply everywhere (region style packs as data), fix looks globally, and keep hand work to named landmarks.
- **Packs and tags** (`docs/decisions/ADR-2026-11-29-packs-and-tags.md`): culture and style come from country, regional and local packs of tagged items, matched to places' tags (inherited and from the map); the most specific wins.
- **Built from map data, not invented.** Buildings, terrain, track, stations and landmarks come from OpenStreetMap, LIDAR and other open data through the tools in `tools/`. Where something has to be from memory or a stand-in, its data says so in a `note`. Keep the licences' attributions (`docs/DATA.md`, and the credits on the page).
- Anything that can change the journey (delays, weather, who's on the train) draws from `rand(g)` (`src/sim/random.ts`), never `Math.random()` (the `rules` check rejects it on a line that doesn't end with `// cosmetic`). The same seed gives the same journey.
- Every colour and size lives in `src/ui/styles/tokens.css`; the renderer reads `--map-*` colours through `src/render/palette.ts`.
- Phone first: instancing for anything repeated, no per-frame allocations in the loop, tiles loaded as the train nears them, UI text refreshed on a timer, not every frame.
- Real place names, real layouts where known.
- No dependency beyond Three.js (and the dev tools already in `package.json`) without asking the owner.

## Owner's preferences

- A simulator, not a tycoon or a roguelite: no money, score pressure or random story cards.
- First person throughout, and it should feel like the real journey.
- Phone first (portrait and landscape, including 320 px), then tablet and desktop.
- Keep text concise and in UK English (the announcements in the local language).
- Saves stay on the device.
- Copy tooling in from The Commute; never depend on that repo at runtime.
