# ideas

Serves: every card (the roadmap and the ideas are this stream's: `docs/ROADMAP.md`, `docs/IDEAS.md`).

## Status

20 December 2026, closing for the restart (the owner: "bring all your current sessions to a close"): every roadmap change is green and landed (a698cbe2, landed as a5f052ea). Now has two cards, in the founder's order: R28 "Four showcase journeys pass the photo check" (R24, R2 and R13 folded in; first step `tools/photocheck.mjs`; gaps: where things are, ground cover, structures, trees, light), then the feature lane's R27 Walk the train, with R14 Go to what you saw taking its place after R27's slice 3. Next: R25, R10, R14, R26 (night work waits until the four pass by day), R6, R4. History is in `docs/ROADMAP-ARCHIVE.md`. Open for the owner: questions 38 (supporter address) and 39 (domain), and whether cable cars get a card (Inbox). Rounds run every 12 hours when restarted; paused tonight. For the next session: commit docs by path, never with `-a` (the start hook's lockfile change must not be committed).

7 December 2026: the roadmap reworked into cards with stable IDs (R1 to R14), owners, next steps and done-when tests, limits on Now and Next, an Inbox and a daily round; R13 (the world on the device) and R14 (a journey that goes on) brought forward on the owner's word; the owner's decisions kept as a dated log; the open questions down to the four on hold (funding and marketing).

## Next

- Collect every stream's Process proposals into one ranked list in the roadmap and send the coordinator the top ten (by about 09:30 UTC, 7 December).
- Each round: fold `docs/streams/*.md` into the cards, triage the Inbox, keep Now and Next in order of value.

## Found

- `docs/IDEAS.md` has grown past 850 lines; ideas repeat across sections and are hard for a stream to find by area.
- Owner asks arrive in bursts of five to ten an hour; each became its own commit, push, Check run and report.

## Suggestions

- Streams name the cards they serve (`Serves: R…`) so rounds match work to cards without guessing (in the template since 7 December).

## Process

1. **Ideas as a structured list.** *Waste*: the ideas file is long prose; streams can't find what's relevant to their area, and ideas get written twice. *Change*: one line per idea with an ID, its area (from `docs/OWNERS.md`), its status and the data it needs, so a tool can list a stream's ideas, and the ideas stream merges duplicates by ID. *Saving*: a stream finds its ideas in seconds rather than reading 850 lines; fewer duplicates. *Cost*: a few hours to convert, done by this stream.
2. **Card status from the notes, by a tool.** *Waste*: each round rereads every stream file and hand-copies status into the roadmap's cards, which drift between rounds. *Change*: each stream's notes carry `Serves: R…` and one status line per card it serves; the digest (data-cache) prints each card's latest status and owner, and the round only checks and orders them. *Saving*: rounds in minutes; the owner always sees current status. *Cost*: a small addition to `tools/digest.mjs` (data-cache) and one line per stream.
3. **Batch the owner's asks.** *Waste*: a burst of owner asks became many tiny commits, pushes, Check runs and reports. *Change*: asks land in the roadmap's Inbox as they come and are written up together in one commit, push and summary per round (or within the hour), unless the owner wants an answer now. *Saving*: a fifth of the pushes and messages from this stream, and fewer Check runs. *Cost*: answers can arrive up to an hour later.
