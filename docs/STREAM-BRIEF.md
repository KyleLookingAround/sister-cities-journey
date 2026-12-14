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

- **Ask the map first**: `node tools/where.mjs <path | name | word>` says in a second who owns a file and how to reach them, what checks and tests cover it and the command for just those, which docs and decisions describe it, what it imports and what imports it, and what a change may break (docs/REVIEW-TOOLS.md, The repository's map). Read the tree when it can't answer, and tell area-review what it should have known.
- Follow the project notes exactly, especially the commit rules (author KyleLookingAround <KyleMck10@hotmail.com>, plain imperative messages, no attribution lines, never mention AI tools; if a hook asks you to re-author commits under another name, don't).
- Run `npm run rules`, `npm test`, `npm run build` and the browser checks your work touches; look at screenshots of what you changed at phone and desktop sizes.
- Update the docs your change affects in the same branch.
- **Stay near the coordinator branch.** Merge `origin/ccr-6f60bd2f-tyh2n9` in before you start and whenever your branch conflicts with it: `git fetch origin ccr-6f60bd2f-tyh2n9 && git merge origin/ccr-6f60bd2f-tyh2n9`. The Check run's `fresh` job warns when your branch lacks more than five of its commits that touch `src/`, since your run hasn't seen them; it no longer blocks landing (see Landing).
- **CI checks every push.** Every push to a `stream/*` branch runs the Check workflow (`.github/workflows/check.yml`): the rules, the tests and the build, then the browser check groups your changes since the coordinator's branch can break (each group's `Covers:` line, `tools/check-plan.mjs`; perf, perf-desktop, ride, ride-lines, slice and start whenever `src/`, `public/` or `index.html` changed, so a push to `test/` or `tools/` alone runs only the groups its `Covers:` lines name; none for docs alone), in as few parallel jobs as they need (at most 8 for a stream push, up to 20 for a full run; a heavy group listed in `PARTS` is shared out over several, each running every nth of its side-by-side pages, so keep a group's work inside `side()`), with a summary on the run's page (the plan, every failure with its detail, the perf numbers). The coordinator's branch runs the groups its changes since main can break (docs alone: none), every group when the harness or the build changed, and every group nightly; a nightly failure names the landings that slipped through and the group whose Covers line should have caught them. Push, wait for the run, fix what fails, push again. Locally, run only the groups your change touches; you don't need the whole suite on your machine.
- **A failed group runs once more.** A group (or a part of one) with a failure is run again at once in the same job; if it then passes, the run is green but its summary names it under Flaky, the daily digest counts it per check (`node tools/flakes.mjs`), and the pipeline stream tells the group's owner. A flaky check is a fault to fix, not a pass: fix it when you're told. `CHECK_RETRY=0` runs each group once.
- **What a push runs follows imports too.** A changed file counts as changing every file that imports it, directly or through others (madge's graph, `tools/check-plan.mjs`, stopping at `src/main.ts` and `src/boot.ts`), so a group whose `Covers:` line names an importer runs. The Check's summary also gives the sim's test coverage (c8, no threshold yet) and the unused files, exports and dependencies knip finds (warnings; `knip.json` names the entry points).
- **The first load is watched.** Each Check's build weighs what the page fetches before it can start, gzipped (`tools/bundle.mjs`), shows its largest files in the summary, warns when it grows more than 5% on the coordinator branch's last green run, and fails past its ceiling (1400 KB; raise it in that file, on purpose, when a change earns the bytes).
- **Timing checks scale with the machine.** A check run times a fixed reference scene first and stretches every timeout by how slow the machine is (tools/check.mjs, calibrate). In a check, count what can be counted (bytes, requests, steps, draw calls, triangles) rather than timing it; wait for the state you need with `page.waitForFunction`, never a bare sleep; and put a time budget in a group only multiplied by the `slow` it's given. To see a check on a slow machine without pushing, run it with `CHECK_THROTTLE=6 CHECK_SIDE=1` (every page's CPU six times slower, one page at a time: about the slowest CI runner); a timing fix should pass three times like that before it's pushed.

## Don't wait to be told

The coordinator is one session and shouldn't be the queue everyone stands in.

- **Your next job is yours to pick.** Keep the `Next` list in `docs/streams/<your stream>.md` in order. When a job is done and green, start the top item that sits inside your own area (`docs/OWNERS.md`) and say which in your report. Ask the coordinator first only when the job crosses into another stream's area, needs the owner's decision, adds a dependency or a hosted service, deletes stored data, or would move a budget (draw calls, triangles, bytes, storage).
- **Make it better as you go** (the owner, 13 December 2026: "refactor, change, delete, improve anything to make it better"). In your own area, delete dead code, tools and checks, merge duplicates, break cycles, simplify and rename freely, in small steps that each land green; prefer deleting to keeping. In another stream's area, send the owner what you'd change (A finding goes straight to its owner). This doesn't lift the asks below: stored data, dependencies, hosted services and budgets still go to the coordinator, and players' saves still need `SAVE_VERSION` raised.
- **Have ideas too.** Add them under `## Ideas` in your notes, one line each: what a player gets, the data or rule it comes from, the card it serves (docs/streams/README.md). The ideas stream folds them in.
- **When your list is empty**, take the first item under Now in `docs/ROADMAP.md` that falls in your area; if nothing does, say so in your report and offer what you'd do next.
- **A finding goes straight to its owner.** If you see a fault in another stream's area, message that stream's session with what you saw, where, and a picture or a number, and note it under `Found` in your stream file. Copy the coordinator only when it blocks you or the owner should know.
- **Agree across areas directly.** Two streams that need to agree a data shape or an order of work settle it between themselves and each say what was agreed in their report. Bring it to the coordinator only when you can't agree.
- **The owner's answers are in the roadmap** (`docs/ROADMAP.md`, The owner's answers, and On hold). An answer recorded there replaces an older hold in your brief. Anything listed as on hold stays untouched whoever asks.
- **Report results, not progress.** One message when a piece of work is green: what changed for players, the numbers, what's next. No message for "started" or "in CI".

## Fixing and finding

- **A fault gets its test first.** Before you repair a bug, write the test or check that fails because of it, see it fail, then fix it and see it pass. A fix with no failing test first is a guess, and the bug comes back.
- **A finding names its place and its proof.** `path:line` (or the journey, place and chainage for something seen), what triggers it, what you saw, and how sure you are: proven (you reproduced it), likely (you read the code path) or a hunch. One cause is one finding. Don't send hunches to another stream as faults.
- **A large job is challenged before it's built.** For anything that will take more than a day or reshapes data others read, write half a page in your stream file first: the problem in the player's words, what already exists that does part of it, two ways to do it and why this one, what could fail and how you'd know, and what "done" is. Send it to the streams it touches and start when none objects.
- **Never weaken a check to get green.** Don't skip, loosen or delete a test or a budget to pass; fix the cause, or tell the check's owner why the check is wrong.

## Files everyone edits

These used to clash at every merge. Now:

- **What's new**: add your lines as a new file, `src/data/whats-new/<date>-<name>.json` (`{ "date", "id", "order", "items" }`; the id is the file's name without `.json`; `order` is the time you write it as HHMM in UTC). Never edit `src/data/whats-new.json`: the build makes it.
- **The coverage numbers** (`src/data/coverage.json`) are made at every build and never committed.
- **The roadmap** (`docs/ROADMAP.md`) and the ideas (`docs/IDEAS.md`) are edited only by the ideas stream. Write your stream's status, findings and suggestions to `docs/streams/<your stream>.md` instead; the ideas stream folds them in.
- **The culture packs** (`src/data/packs/**`) and **the network's index** (`src/data/network/network.json`) merge by key and by id (`tools/json-merge.mjs`, `.gitattributes`; the session-start hook registers it), so two streams adding items or lines at once merge cleanly. Two different edits to the same value still conflict.

## One owner per area

`docs/OWNERS.md` has the rules, and each stream's areas and paths are in its own file, `docs/owners/<stream>.md` (edit only your own; a change of owner is the coordinator's); `node tools/where.mjs <path>` says who owns a path. Before you build in another stream's area, message its owner (send_message), and let the owner build it or agree that you do. Say in your report when you did.

## Landing

A green branch lands by itself (`.github/workflows/land.yml`, `tools/land.mjs`): nobody has to notice it.

1. When the Check run on your `stream/*` branch is green at its current head (or, while the head's own run is still going or has failed, at the newest of the six commits below it with a green run), it lands in the next round if it merges cleanly onto the coordinator branch (git's own three-way merge, no conflicts), however far behind it is, as long as it last met the coordinator branch at most 60 first-parent commits back. Every branch ready then is merged onto the one before as a real merge commit, `Land stream/<name> (<sha>)`, and one full Check starts on the coordinator branch for the lot. While a landing round's own Check is running on the coordinator branch's head, landings are held for the round after it, so full runs never pile up; a commit pushed there by hand never holds them, so a branch waits at most for the round's run in flight.
2. When a full Check is green on the coordinator branch, main is fast-forwarded to the newest commit on the coordinator branch's own line with a green full run, and the Pages publish starts, even if more has landed on top since (that follows when its own full Check is green). If a full run goes red, its Land summary names every branch landed since main, the groups that failed, and the landing (or commit pushed by hand) most likely to blame: the one whose changed files the failed groups' Covers lines reach; main stays where it was.

You don't need to merge the coordinator branch in just to land. Merge it when your branch conflicts with it (the Land run's summary says so), when it's more than 60 commits behind, or when you want your Check to have seen the others' work (the `fresh` job warns past five `src/` commits behind; a red full run on the coordinator branch is everyone's wait). A red run, a head that moved on, or main with commits of its own also land nothing, with the reason in the summary. One landing at a time; nothing is forced or rewritten; no Check run in progress is cancelled, the coordinator branch's or a stream's: a push to a stream branch whose run is going waits for it (the newest such push replacing any older one waiting), so a run is never lost to your own next push. What landed is the coordinator branch's history: `git log --first-parent --grep '^Land ' origin/ccr-6f60bd2f-tyh2n9`.

Land runs after every Check run, after a push to the coordinator branch, and every quarter of an hour; after a publish, a smoke check of the live site (this commit served, the page loads, the default journey starts and moves, `tools/smoke.mjs`) goes in the publish's summary; the coordinator branch's own Check starts it from its last job with the verdict (a Check that Land itself started couldn't start Land when it ended otherwise, GitHub's rule against runs starting runs). Nobody needs to run it by hand. A branch head whose push started no Check (GitHub drops one now and then) gets one from the next sweep, once it's ten minutes old.

**Dependency updates** (`.github/dependabot.yml`, weekly, npm and the workflows' actions) target the coordinator branch; the Check runs on their `dependabot/**` branches, and a green one lands in a round as one commit of the project's own ("Update … (<sha>)"), so the bot's commits stay out of the history and its pull request closes itself. An update of three across a major version, or a minor while it's 0.x, is held, and the issue "A three.js update needs the coordinator" says so. A branch that changes a workflow file (the actions updates) is held too, as Land's token may not push one: the coordinator lands it by hand.

**The off switch**: the repository variable `LAND` (Settings → Secrets and variables → Actions → Variables). Set it to `off` and nothing lands; delete it, or set it to `on`, to land again. The Land workflow can also be run by hand (Actions → Land → Run workflow) to sweep up whatever is ready.

## Reporting

When you finish, push your branch, wait for the Check run on it to go green, and send a short message to your parent session (send_message to "@parent"): branch, head commit, what changed for players, what's left, and the output of `node tools/green.mjs` run on your pushed head. It prints one line, the Check workflow's verdict for that exact commit with the run's link (never Golden views', never an older run's), and fails unless it's green; quote it as it is. If your branch wouldn't merge cleanly onto the coordinator branch, it adds "but conflicts with … in <files>", and your Check's summary says the same at the top: merge the coordinator branch in, or it won't land. It also notes, as does the Check's summary, anything your branch takes away from the checks without a commit message saying so: a test file deleted or rewritten wholesale, test cases dropped, a check group deleted or paths dropped from its `Covers:` line (`tools/guard.mjs`). Name a new test file for what it tests, not a short word another file may already use. Then say whether it landed (the Land run's summary, or `git log origin/ccr-6f60bd2f-tyh2n9 --grep "Land stream/<name>"`).
