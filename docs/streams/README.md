# Stream notes

One file per stream, `docs/streams/<stream>.md`, written only by that stream: its status, what's next, what it found, and what it suggests for the roadmap. The ideas stream reads these and folds them into `docs/ROADMAP.md` and `docs/IDEAS.md`, which no other stream edits (docs/STREAM-BRIEF.md); the daily digest reads them too. Keep a file short and current: replace old status rather than appending a diary.

The shape (the digest reads the first heading as the stream's name and the section whose heading has "Next" in it as what it's doing next; the Serves line names the roadmap cards in `docs/ROADMAP.md` the work is for, by their IDs, so each round can match work to cards):

```markdown
# <stream>

Serves: R4, R10

## Status
## Next
## Found
## Suggestions
## Ideas
```

`## Ideas` is where any stream adds ideas for the game, at least one a round when it has one: one line each, saying what a player gets, the data or rule it comes from, and the card it serves (docs/ROADMAP.md, way of working). The ideas stream folds them into `docs/IDEAS.md` each round, credited to the stream.
