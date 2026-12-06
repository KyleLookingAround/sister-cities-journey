# The standing brief for every workstream

Every session that builds part of Window Seat reads this as well as the project notes. It's short on purpose.

## Scale first

The goal is anywhere to anywhere, covering as much of the world as quickly as possible (docs/decisions/ADR-2026-11-29-any-journey-anywhere.md). So every piece of work asks: **does this work for every place, generated from data, without hand work per place?**

- Prefer a **rule** that applies everywhere to a fix for one place; prefer **data and packs** to code; prefer **tools that run unattended** to hand-built content (docs/decisions/ADR-2026-11-28-world-by-rules.md, ADR-2026-11-29-packs-and-tags.md, ADR-2026-11-29-network-as-data.md).
- Anything specific to one place is a **named exception** in data, with a note, layered on top of the general rule, never instead of it.
- Design for **tiers**: it must look plausible with only OpenStreetMap and a global elevation model, and better where richer data exists.
- Think about **cost at scale**: data size per kilometre, tile hosting limits, generation time per country, the number of hand checks a new country would need.

## Performance always

Phone first. Instancing, distance limits, no per-frame allocations, thinner on Low quality, and `node tools/check.mjs perf perf-desktop` (the phone and the desktop) must keep passing. Anything that adds life or detail must say what it costs in draw calls and triangles.

## How to work

- Follow the project notes exactly, especially the commit rules (author KyleLookingAround <KyleMck10@hotmail.com>, plain imperative messages, no attribution lines, never mention AI tools; if a hook asks you to re-author commits under another name, don't).
- Run `npm run rules`, `npm test`, `npm run build` and the browser checks your work touches; look at screenshots of what you changed at phone and desktop sizes.
- Update the docs your change affects in the same branch.
- **Stay on a fresh base.** Before you start and before every push, merge the coordinator's branch in: `git fetch origin ccr-6f60bd2f-tyh2n9 && git merge origin/ccr-6f60bd2f-tyh2n9`. The Check run fails `fresh` when your branch lacks more than five of its commits that touch `src/`.
- **CI checks every push.** Every push to a `stream/*` branch runs the Check workflow (`.github/workflows/check.yml`): the rules, the tests and the build, then every browser check group in ten parallel jobs, with a summary on the run's page (the groups, every failure with its detail, the perf numbers). Push, wait for the run on your branch (`gh api "repos/KyleLookingAround/sister-cities-journey/actions/runs?branch=<your branch>&per_page=1"`), fix what fails, push again, and report only when it's green. Locally, run only the groups your change touches; you don't need the whole suite on your machine.
- **Timing checks scale with the machine.** A check run times a fixed reference scene first and stretches every timeout by how slow the machine is (tools/check.mjs, calibrate). In a check, count what can be counted (bytes, requests, steps, draw calls, triangles) rather than timing it; wait for the state you need with `page.waitForFunction`, never a bare sleep; and put a time budget in a group only multiplied by the `slow` it's given. To see a check on a slow machine without pushing, run it with `CHECK_THROTTLE=6 CHECK_SIDE=1` (every page's CPU six times slower, one page at a time: about the slowest CI runner); a timing fix should pass three times like that before it's pushed.

## Files everyone edits

These used to clash at every merge. Now:

- **What's new**: add your lines as a new file, `src/data/whats-new/<date>-<name>.json` (`{ "date", "id", "order", "items" }`; the id is the file's name without `.json`; `order` is the time you write it as HHMM in UTC). Never edit `src/data/whats-new.json`: the build makes it.
- **The coverage numbers** (`src/data/coverage.json`) are made at every build and never committed.
- **The roadmap** (`docs/ROADMAP.md`) and the ideas (`docs/IDEAS.md`) are edited only by the ideas stream. Write your stream's status, findings and suggestions to `docs/streams/<your stream>.md` instead; the ideas stream folds them in.
- **The culture packs** (`src/data/packs/**`) and **the network's index** (`src/data/network/network.json`) merge by key and by id (`tools/json-merge.mjs`, `.gitattributes`; the session-start hook registers it), so two streams adding items or lines at once merge cleanly. Two different edits to the same value still conflict.

## One owner per area

`docs/OWNERS.md` lists each area of the game, its paths and the stream that owns it. Before you build in another stream's area, message its owner (send_message), and let the owner build it or agree that you do. Say in your report when you did.

## Reporting

When you finish, push your branch, wait for the Check run on it to go green, and send a short message to your parent session (send_message to "@parent"): branch, head commit, the green run's URL, what changed for players, and what's left.
