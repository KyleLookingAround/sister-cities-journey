# data-cache

What the data-cache stream owns (docs/OWNERS.md has the rules; the owning stream edits this file, and a change of owner is the coordinator's).

| Area | Owner | Paths |
| --- | --- | --- |
| The shared raw store of fetched source data | data-cache | `tools/rawstore.mjs`, `test/rawstore.test.ts`, the bucket's `raw/` prefix (the calls to it in each fetcher stay with the fetcher's owner) |
