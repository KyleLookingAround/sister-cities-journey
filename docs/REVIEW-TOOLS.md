# Review tools: golden views, line strips on change, the daily digest

Faults that only show in a picture (the Landwasser gorge filled with ground, slabs along the default journey, green trees in snow, a camera inside a hillside, a loch shore drawn as a wall) were found by eye, hours later. These tools catch them the same day, and give the owner an easy way to follow progress (the owner, 30 November 2026). All three need nothing beyond Playwright; the pictures are compared and composed in the browser's own canvas.

## Golden views: `node tools/golden.mjs`

A fixed list of key views in `tools/golden.json` (53): the default journey both ways (Stockport Viaduct, Heaton Chapel, Levenshulme, the approach, Piccadilly's shed and concourse; day, dusk, night and rain), the Albula (Landwasser from the seat, alongside and high; the spirals; a tunnel's Outside camera; January snow), London to Paris (the Channel Tunnel's mouth, Paris at night), Fürth, Béziers, the Hope Valley's moor, Blackpool's Promenade, the 11 over Westminster Bridge, the Schwebebahn, Métro 6 at Bir-Hakeim by day and night, the West Highland by Loch Eil on a skeleton line (tier 0), the coast (Dawlish's sea wall from the seat and alongside, Blackpool's North Pier, Brighton Palace Pier), Stockport's subway on the walk in, Béziers' vineyards, and where things meet (a level crossing with the barriers down and with road traffic waiting, the line over the A6, the M60 under one arch of Stockport Viaduct). Each view is a journey, a date, a time of day, a weather (clear unless given), a moment and a camera, always seed 1; the file's `note` lists the forms a moment and a camera take. Add a view there when a new place or a fault worth guarding appears; mark it `quick` if it belongs in the quick set.

After `npm run build`, `node tools/golden.mjs` renders each at 640 × 360 on Low quality (as phones draw it, and quick to settle in software WebGL) with the HUD hidden. It jumps to the moment with the journey held, waits for the world round the camera by its state (nothing pending, no line sections waiting, no heights waiting on a skeleton line, the tile count steady over three looks; never a fixed sleep), then holds the page's clock and steps it by 1/15 s a frame (`window.__frameT`, as `tools/trailer.mjs` records), so the eases end the same way every time. Views that start alike share a page, and `--jobs` pages (2) run at once. It takes about 40 minutes for every view on software WebGL, and about 15 with `--quick` (13 views).

Each shot is compared with its reference by a block SSIM: both at 320 × 176, the brightness only, 8 px blocks, a block's change being 1 − SSIM. A view is **changed** when 5% or more of its blocks changed by more than 0.3, **slight** when a little did, **same** otherwise, **new** with no reference, and **failed** when the page broke or its moment wasn't found (the shot is still taken). The noise between two runs of the same build is well under the slight line. A changed view isn't a failure: the exit code is 0 unless the tool breaks, and the report says what changed and how much, for the coordinator and the streams to look at.

`build/golden/` then holds `index.html` (each view's reference, the shot now and the changed blocks in red over it, side by side, the most changed first; phone-friendly), `report.json` (the same as data, read by the digest and CI), and `current/`, `ref/` and `diff/` JPEGs.

- `node tools/golden.mjs albula-landwasser-along stk-picc-shed` or `'/^albula-/'`: only those views.
- `--quick`: the views marked quick (13).
- `--accept`: take the shots just made as the new references, when a change is intended (with `--no-render`, the shots already in `build/golden/current/`, after looking at the report). Every view run with nothing named also drops references no view names any more. A view whose page broke is never taken.
- `--lines [base]`: line strips on change, below.

**Where the references live.** In the repo, as JPEGs in `tools/golden/` (about 32 kB each, about 1.5 MB in all), so CI needs no cache to restore, any branch compares against the references it was cut from, and the digest can show before and after for any day straight from git. Retake them on the coordinator's branch (after a merge whose report shows an intended change) rather than on every branch, so two streams don't both rewrite the same picture; a stream that knowingly changes a view may accept it on its branch. If two branches re-accept the same view, the one landed first is kept (`.gitattributes`, the `golden-ours` merge driver, registered by the session-start hook and by Land), so the second still lands; Land's summary names the views it kept, and the Golden views run after the round shows them, to accept again if still meant.

## Line strips on change: `--lines`

`node tools/golden.mjs --lines [base]` also looks at what the branch changes against base (the coordinator's branch `origin/ccr-6f60bd2f-tyh2n9`, else `origin/main`; and anything not yet committed): a corridor's file (`src/data/network/corridors/`, `tracks/`), a tile set or the route builder's record of it (`src/data/regions/<set>/`, `data/lines/<set>.json`: the corridors the record owns), or the Stockport tiles (`src/data/world/`, `src/data/terrain/`). For each such line (one way of each, at most `--max-lines`, 3) it runs `tools/linestrip.mjs` coarsely (a frame every km from the seat and from high, or about 25 a view on a longer line; contact sheets only, no slit-scan), into `build/golden/lines/<corridor>/`, and adds the sheets to the report. A line takes a few minutes.

## The daily digest: `node tools/digest.mjs`

One page for the owner, `build/digest/index.html`, phone first, in the game's page colours (the page tokens of `src/ui/styles/tokens.css`). It reads git and the docs, so it needs no build:

- **New for players**: the What's new lines (`src/data/whats-new/`, one file an entry) since the date.
- **What changed**: every commit on `origin/main` since the date (merges left out), grouped by the part of the game most of its files touch (lines and places, the world, sound, culture and people, what you see, the journey, screens and settings, checks and tools, plans and notes), each in its own plain words.
- **Players' reports**: the new reports from "Report a problem" (`tools/reports.mjs`, the online stream's), grouped by place and kind with their owning stream and a link back to the moment; "not read here" where the backend can't be reached.
- **How it looks**: the golden views whose references were retaken on main since the date, before and after from git; and, if `build/golden/report.json` is there (or `--golden <file>`), the views that run found changed and not yet taken.
- **The streams**: each stream's `docs/streams/<stream>.md` on main (its first heading as its name, the roadmap cards its `Serves:` line names, the first lines of its Status, and the list under its Next; docs/streams/README.md); without any, the roadmap's Next, in order.
- **The journey and station pages**: how many are in the sitemap by language, how many journeys are listed, and the commonest reason one isn't, from the last build's `build/pages-report.json` (left out without a build).
- **Flaky checks**: the checks that failed and then passed when their group ran once more, in the Check runs since the date, counted and worst first (`tools/flakes.mjs`, from each run's `flaky` artifact; left out where the gh CLI isn't).
- **Questions for you**: the owner's open questions from `docs/ROADMAP.md`.

`--since YYYY-MM-DD` (yesterday by default), `--ref` (origin/main, else main), `--out` (build/digest). **To publish each day**, the coordinator runs `git fetch origin main && node tools/digest.mjs --inline`: `--inline` puts the pictures in the page, so `build/digest/index.html` is one file to publish anywhere (an artifact page, a gist, an email); without it, publish the folder with its `img/`.

## In CI

`.github/workflows/golden.yml` (its own workflow beside Check, on Ubuntu 24.04 with the same cached Playwright install) runs on the coordinator's branch (every view: after each landing round, started by Land, and after a push there that can change the page) and by hand on any branch (`workflow_dispatch`, quick or all); not on every stream push (the coordinator, 7 December 2026), so a stream that changes the look runs `node tools/golden.mjs` locally. It never blocks: the job is `continue-on-error`, and the tool exits 0 when views change. It uploads `build/golden/` as the `golden-report` artifact; download it from the run's page and open `index.html`.
