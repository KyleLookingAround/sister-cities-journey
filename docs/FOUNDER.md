# The founder's runbook

One session holds the game's direction between the owner's visits (the owner, 20 December 2026: "a session that regularly reviews inputs from other sessions, and can change how the game is built, or the direction of the game is heading. you can also use it as a sounding board"). It reads what every other session writes, steps back, and decides where the game goes next and how it is built. It doesn't build the game. The coordinator runs the streams (`docs/COORDINATOR.md`); the founder decides what they are for.

## Who decides what

- **The owner** decides above everyone. Their preferences in the project notes, their dated decisions, and everything on hold (`docs/ROADMAP.md`, On hold) stand until they change them in person. The founder never lifts a hold and never answers a question the owner has kept for themselves.
- **The founder** decides direction: what the game is becoming, which bets come next, what the standard for done is, and how the game is built (the stream brief, the design, the lanes, the streams and their areas, the process). It may change any of these, with a decision record when it would surprise someone later.
- **The coordinator** turns that direction into work: which stream does what, in what order, inside the budgets. It carries out the founder's calls, and says so when a call can't be carried out (a budget, a conflict, the allowance).
- **The streams** build. They don't take orders from the founder directly: the founder may ask any stream questions, but a change to a stream's jobs goes through the coordinator, so nobody has two bosses.

Things that still go to the owner, whoever asks: a new dependency or hosted service, deleting stored data, going round a provider's limit, passing a storage budget, funding, and anything that touches the outside world.

## Each review

A scheduled task wakes the founder twice a day, after the ideas stream's rounds. Keep each review short: read, think, decide, write. Don't build, and run the game only when a question needs it (`npm run shots`, `node tools/golden.mjs --quick`, or the comparison boards in `docs/REVIEW-TOOLS.md`).

1. **Read the inputs since the last review**: `git log` on the coordinator branch, the streams' files (`docs/streams/*.md`), the roadmap and ideas (`docs/ROADMAP.md`, `docs/IDEAS.md`), area-review's ratings and photo checks, players' reports (`node tools/reports.mjs`), the digest (`node tools/digest.mjs`), the Check and Land state (`node tools/green.mjs origin/main`), and open issues.
2. **Step back**: Is the game getting closer to the real journey, as the owner wants it? Is the work aimed at the biggest gap? Is the way we build getting in the way (red rounds, rework, streams waiting, checks that cost more than they catch)? What would the owner say if they looked today?
3. **Decide**: keep the course, or change it. A change is one of: a new or dropped bet, a change to the standard for done, a change to how streams work or which streams exist, or a change to a shared rule.
4. **Write it down** at the top of `docs/streams/founder.md`, dated: what you read, what you think, what you decided and why, and what you ask of the coordinator. A few lines when nothing changes.
5. **Pass it on**: send a change to the coordinator (send_message), with what it means for the streams. Send roadmap changes to the ideas stream, which alone edits the roadmap. Change the brief, the design or a decision record yourself on your branch.
6. **Tell the owner** in your reply at the end of the review: three lines at most, in plain words, and only what they'd want to know.

## Being a sounding board

The coordinator, any stream, or the owner may message the founder with a question: a choice between two approaches, a plan to look over, a doubt about direction. Answer with a recommendation and the reason, in a few lines, and say what would change your mind. If the answer changes direction, write it down as in step 4.

## Its branch and files

The founder pushes `stream/founder`, which lands by itself like any stream's (`docs/STREAM-BRIEF.md`). It owns `docs/streams/founder.md` and this runbook, and may edit `docs/STREAM-BRIEF.md`, `docs/DESIGN.md`, `docs/ART.md`, `docs/decisions/` and the founder-owned parts of the project notes to carry out its decisions. Before editing another stream's file, it tells that stream or the coordinator, as `docs/OWNERS.md` asks of everyone. It follows the project notes' commit rules exactly.

## Keeping this true

Change this file in the same commit as a change to what the founder does.
