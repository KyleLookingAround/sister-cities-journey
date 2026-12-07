# artwork

What the artwork stream owns (docs/OWNERS.md has the rules; the owning stream edits this file, and a change of owner is the coordinator's).

| Area | Owner | Paths |
| --- | --- | --- |
| Posters, graffiti and colour | artwork | `src/render/art/**`, `src/render/decals.ts`, `src/render/palette.ts`, the `--map-*` colours in `src/ui/styles/tokens.css`, the art items in `src/data/packs/**`, `src/render/fonts/**`, `tools/osm-art-spots.mjs`, `tools/atlas.mjs` |
| Journey and station pages (the static pages for search and sharing, their JSON, sitemap, robots and llms.txt) | artwork (7 December 2026, from the owner through the coordinator) | `tools/pages/**`, `src/sim/facts.ts` and `src/app/facts.ts` (the journey's facts, read by the pages and the loading screen), `src/app/share.ts`, the page templates and styles in `tools/pages/`, `src/data/site.json` (the name, tagline, canonical base and supporter link) |
| The page shell, start screen and menus | artwork (the pages stream; the coordinator, 7 December 2026) | `src/main.ts`, `src/app/album.ts`, `src/app/clock.ts`, `src/app/journal.ts`, `src/app/prefs.ts`, `src/app/screen.ts`, `src/app/whatsnew.ts`, `src/coverage.ts`, `src/ui/aboard.ts`, `src/ui/album.ts`, `src/ui/board.ts`, `src/ui/chrome.ts`, `src/ui/coverage-map.ts`, `src/ui/coverage-types.ts`, `src/ui/hud.ts`, `src/ui/journal.ts`, `src/ui/legs.ts`, `src/ui/notice.ts`, `src/ui/overheard.ts`, `src/ui/picker.ts`, `src/ui/rows.ts`, `src/ui/sheet.ts`, `src/ui/sheets.ts`, `src/ui/start.ts`, `src/ui/ticket.ts`, `src/ui/whatsnew.ts`, `src/ui/styles/*.css` (the `--map-*` colours in tokens.css stay with Posters, graffiti and colour). Any stream may make the small edits its own feature needs (a button, a row in Settings) and says so in its report |
