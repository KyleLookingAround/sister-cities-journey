# The coordinator's runbook

One session coordinates the streams. This is what it does, so a new session can take the job over without the old one's memory. The streams' own rules are in `docs/STREAM-BRIEF.md`; who owns what is in `docs/OWNERS.md`.

## What the coordinator is for

Most of the work runs without it: streams pick their own next job, tell each other about faults, and land by themselves when green (`docs/STREAM-BRIEF.md`, Don't wait to be told, and Landing). The coordinator does what nobody else can:

- **Order across areas**: which of two jobs goes first when they touch the same files, and who takes a job that fits nobody.
- **The owner's voice**: passing the owner's asks to the right stream, bringing decisions to the owner, and keeping what's on hold on hold.
- **Budgets**: draw calls and triangles, bytes per kilometre, hosted storage, the number of sessions.
- **The coordinator branch and `main`**: a red full Check, a conflict between two streams, `main` with commits of its own.
- **Shared files without an owner** (`docs/OWNERS.md` marks them "the coordinator"), such as `public/sw.js`.

The founder (`docs/FOUNDER.md`, from 20 December 2026) holds the game's direction and how it is built, below the owner and above the coordinator. Carry out its calls through the streams, tell it when one can't be carried out, and ask it when a choice is about direction rather than order. It sits outside the rotation: two short reviews a day.

## Each time it wakes

A scheduled task wakes the coordinator session every two hours for this sweep (the owner, 8 December 2026: "automate any and all processes that you can"); it acts only on what needs a decision and otherwise ends with a one-line status. Messages from streams and the owner wake it between sweeps.

1. Read what the streams sent. Act only on what needs a decision; a report of green work that has landed needs no reply.
2. `node tools/land.mjs sweep --dry-run`: what would land, what is held and why.
3. `node tools/green.mjs $(git rev-parse origin/<coordinator branch>)`: the full Check on the head. `node tools/green.mjs origin/main` adds how main's last publish went: a failed or cancelled one (`PUBLISH CANCELLED`) means the live site didn't move; every Land summary and the top of the digest say so too until one goes green.
   - **Red** (automatic): Land opens or updates the issue "Coordinator branch is red" with the failed groups and the most likely culprit, and closes it when a full Check is green (the newest finished one, even while a newer run is going, unless a red run newer than it is being rerun). With one clear culprit (a landing that reaches the failed groups by name, and more of them than any other), Land reverts that landing with a new commit once the branch has been red an hour with no newer landing from that stream; the stream's next green push lands again. With no clear culprit (likely flaky), Land runs the failed groups once more. Read the issue; act only when Land says it's leaving it to you (a revert that didn't apply, or still red after the rerun). Never force, never rewrite.
   - **Pushing to the coordinator branch by hand** is cheap now: docs alone run no browser group and never hold landings; batch them anyway.
   - **Green but `main` hasn't moved**: Land runs at the end of that Check and every quarter of an hour, so this should last minutes at most; if it lasts longer, read the latest Land run's summary, tell the checks-and-landing stream, and run Land by hand (Actions → Land → Run workflow).
4. A branch that conflicts or sits more than 60 commits back: tell its stream to merge the coordinator branch in. (Automatic for the second: Land keeps the issue "Branches too far behind to land", listing those with a commit in the last three days; a conflicting branch's own Check says so at the top.) Merge by hand only when two streams' changes meet in one file and neither can see the other's.
5. A stream with nothing to do and nothing in its area on the roadmap: give it the most valuable unowned job, or let the session end.

Also automatic, with nothing to do unless they say so: the daily digest (the Digest workflow at 06:47 UTC: the page as its artifact, its headlines in the run's summary, and the issue "Storage past its report line" when the tiles bucket passes 600 MB or the site 500 MB; the bucket's figure there is the reading your sweep pushes: run `node tools/rawstore.mjs forecast --write` and push `data/storage.json` with the sweep's other changes); flaky checks (counted per check in the digest, `node tools/flakes.mjs`; the checks-and-landing stream tells each one's owner); a stream head whose push started no Check (Land starts one); a failed or cancelled publish (said in green.mjs for main, every Land summary and atop the digest).

## Telling the owner

- **When it matters, not when it happens**: a decision needed, a fault players can see, something the owner asked for reaching `main`, a budget about to be passed.
- **Otherwise once a day**: the digest (`node tools/digest.mjs`, `docs/REVIEW-TOOLS.md`).
- Plain UK English, players' words, what changed and what it means. A check that wasn't run is said so.

## Decisions

- The owner's open questions live in `docs/ROADMAP.md` with a default each; only the ideas stream edits it. Send every answer to the ideas stream to record, with the date and who gave it.
- Before answering for the owner (when they've said the coordinator may), read the terms of any outside service yourself, and write the conditions into the answer.
- **On hold whoever asks** (`docs/ROADMAP.md`, On hold): funding, and the parts of marketing that touch the outside world. Only the owner, in person, lifts these.
- **Improve anything** (the owner, 13 December 2026: "also refactor, change, delete, improve anything to make it better"): refactoring, changing and deleting code, tools, checks and docs is approved for every stream in its own area, without asking (docs/STREAM-BRIEF.md, Make it better as you go). It covers the repository, not stored data: deletions in the bucket or the database still go to the owner.
- **Ask the owner first**: a new dependency beyond Three.js and the dev tools, a new hosted service, deleting stored data, going round a provider's limit, passing a storage budget.
- A stream may refuse an approval passed on by the coordinator when its own brief from the owner says otherwise. Don't work round that: ask the owner to tell that session directly.

## Sessions

- Start few and restart as others finish (the owner).
- **Rotation, four at a time** (the owner, 13 December 2026: "pick 3 to restart and rotate through the sessions", then "fourth" the same day): four streams run at once, to make the weekly allowance last. Each gets its next jobs and is told to report and stop when they're done. When one stops, start the next in the queue below; a stream with nothing left goes to the back, and one blocked on the owner is skipped. Area-review and ideas are also woken out of turn for one short job when something lands that they rate or fold in. If the allowance runs out, everything stops; on the reset, carry on from where the queue was. Keep the queue true here.
  - Order the queue by reach first (the owner, 13 December: "remember the goal is to scale to as much of the world as we can"): work that brings more of the world in, or detail to more of it by rule, comes before polish on one place.
  - Running: world-on-device, pipeline and the raw store, art-direction (from 13 December, 09:40 UTC) and architecture (the owner, 13 December, "start the architecture stream now"). Junctions stopped on 14 December, 00:20 UTC, with its 13 December list done; at its start, tell it: world-on-device changed skyOpen in src/render/terrain.ts to read the ground without the formation's carve, and made src/render/world.ts ask a square's map tiles alongside its heights, and samples the sky's openness about every 8 m and blends, and architecture is making RailLine.level's nearest-segment search faster (exact) in the same file, and world-on-device made src/render/world/bounds.ts keep field edges and their hedgerow trees 10 m off the track (c576cace, 15 December), both approved by the coordinator on 14 December to get tier 0's settle under the fetch group's 94 s; still to do when it next starts: the gate uploads for canopy, the junctions pass on other built lines. (Area-review's round 31 brown band in the Albula snow was art-direction's scree, fixed in d2f5fa4.)
  - Next, in order: cities (trains that look like the real ones, built in Blender: the owner, 13 December, "and trains that look like the real ones. remember you have tools like blender"; headless Blender is `pip install bpy` (5.3.1, Python 3.13), about 1.1 GB, exporting glTF; the Paddington–Bristol path after; then the sleeper berth for night trains, the owner's choice on 15 December, "night trains": a first-person cabin and its window per operator, see the ideas stream's card), junctions (at its start, tell it: architecture's start-time trace on 15 December found drawCover and paintCover in src/world/ take 1.9 s of the main thread between the first frame and world ready at Stockport on 4x CPU, and run again after each jump; spreading or caching them is the biggest start saving left in its area; architecture tried painting the start's covers in the worker from the start (start 28.5 → 27.1 s at 4x), but nearCover paints at most 4 at a time there, so some near squares showed their far layer: doing it properly means the start waiting on the worker's covers while makeLine runs, junctions' call, 16 December; and RailLine.level now looks in 50 m cells over a 200 m grid in terrain.ts, 6be91635), skeleton-europe (at its start, tell it: architecture edited src/sim/borders.ts and borders.json for drivesLeft on 13 December; the crossing check's tunnel test is being made robust by architecture, 14 December: read its note; architecture is splitting the skeleton's stations by country, loading the journey's countries before the start screen and the rest after, handed to it by the coordinator on 14 December because the station index cost 664 KB of 797 before every skeleton journey: read its note under Found in skeleton-europe.md; architecture's renderer folders (job 5) wait until fewer streams are busy in the renderer, and it is tracing tier 0's pre-start map tiles (1.1 MB of Plymouth's 3.8 MB) to propose to world-on-device, which owns src/render/tier0/; and the skeleton's night trains are all build-network.mjs's 'Sleeper coaches' stand-in, but a Nightjet runs under the operator 'ÖBB' in OSM, so telling night trains apart needs a night-train kind (from OSM's `brand`, or the route's night service) rather than an operator row, which would also retire brands.json's interim München–Roma exception; European Sleeper could have its own row; found by cities, 16 December), slice-polish (its first job: the viaduct string course and parapet line, and pier and arch shapes by rule for brick viaducts, art-direction's proposal under Found in docs/streams/art-direction.md, 20 December; at its start, tell it: architecture is sectioning every leg over about 3 km in src/render/line/line.ts, cuts kept 400 m from stations and outside features, so the start screen waits only for the near sections, and is making buildLine decide which leg draws each track piece, station, landmark and signal up front in route order, so stations.ts and landmarks.ts take their claims from the build context instead of their own registries; approved by the coordinator on 14 and 15 December; world-on-device changed the bed's material in src/render/line/line.ts from polygonOffsetFactor 1 to factor 0, units 1, because the slope's share let tier 0's ground cover the far bed on long straights (Dublin → Cork), and in d3c29ba3 gave the painted bed and its shoulders 0.4 of the sun's direct light (BED_SUN), because the flat far bed read a third lighter than the sleepers near in clear sun, 15 December), trams (at its start, tell it: in src/render/roads.ts car-park spaces take about 430 of the 500 parked-car slots, so one-way streets seldom show kerb cars; pipeline found it tracing a roads check, 15 December), sound, canopy (at its start, tell it: architecture changed src/render/line/lineside.ts to take signals' claims from the line build's context, 15 December), area-review, ideas, artwork (at its start, tell it: since architecture sectioned short legs on 15 December, a section built after the decal atlas is sealed picks other posters and graffiti; decals should be chosen by place, not by build order).
  - When a stream starts, its brief includes its section of docs/reviews/audit-2026-12-13.md (the owner's "improve anything", 13 December); the running five have theirs.
  - Skipped while blocked on the owner: online (its Supabase local stack question). When it next runs, it removes the switched-off account path, audit section online item 2 (the owner, 13 December, "yes"): repository code, and the deployed signup and where functions, never an auth setting or an existing auth user. A stream whose brief is done either takes an area nobody owns or ends.
- The architecture review (the owner, 13 December 2026, "go ahead with all"): the architecture stream takes the start-up file, schemas, workers, late loading and the renderer in systems; world-on-device takes one world builder for hosted and device squares; pipeline and the raw store takes the big data out of the code bundles and git. Ideas keeps the card on the roadmap.
- A new stream gets: the project notes, `docs/STREAM-BRIEF.md`, its area's row in `docs/OWNERS.md`, its branch `stream/<name>`, and its first three jobs in order.
- The sessions are written down here (the owner, 7 December 2026) so a new coordinator can reach them with send_message. An id only works from the owner's own account. Keep the table true when a session starts, ends or changes its area.

| Stream | Branch | Session |
| --- | --- | --- |
| junctions | `stream/junctions` | `session_01T2czAH24agaX7665y5JUpL` |
| skeleton-europe | `stream/skeleton-europe` | `session_01T2czAFeYFCKymWtgdFta51` |
| cities | `stream/cities` | `session_01T2czAKCCL6yKdJo9tepqgr` (fresh on 15 December for the Blender trial; the earlier session, `session_01T2czAL3v2xtdKTNz55t39e`, ran out of disk for bpy) |
| slice-polish (also `src/render/line/line.ts`) | `stream/slice-polish` | `session_01T2czAJEsn8BiXxrrLXeh25` |
| trams | `stream/trams` | `session_01T2czAH9Hem3aEqTUskCh9B` |
| artwork, and the journey and station pages | `stream/artwork` | `session_01T2czAGLa2qHkGqpQPvZKJj` |
| art-direction | `stream/art-direction` | `session_01T2czAKiZhecD1vfq1ah6Jo` |
| canopy | `stream/canopy` | `session_01T2czAL9n1FsQBP6EVmQKWx` |
| area-review | `stream/area-review` | `session_01T2czAH4viQK4ej3th7QDxW` |
| ideas | `stream/ideas` | `session_01T2czALBGo8SFc4UY75JzPU` |
| sound (was process) | `stream/process` | `session_01T2czAKZqaz43A9MAG3nHSU` |
| pipeline and the raw store (was data-cache) | `stream/streaming` | `session_01T2czAGmTz4Pe1jc8bGtmV6` |
| world-on-device | `stream/tier0-scenery` | `session_01T2czAKaq77cjFu9vs2BUZL` |
| architecture (from 13 December 2026) | `stream/architecture` | `session_01T2czAJwmfNZ8DLFcuPsgva` |
| founder (direction and how the game is built; from 20 December 2026) | `stream/founder` | `session_01T2czAFmQVLAMBypiTBnywD` |
| online (reports in the game, playing with others; from 7 December 2026) | `stream/online` | `session_01T2czAJkL5thosEbiFoYDMh` |

## Keeping this true

Change this file in the same commit as a change to how coordination works. If the coordinator finds itself doing the same thing by hand three times, it becomes a tool, a check or a rule in the stream brief.
