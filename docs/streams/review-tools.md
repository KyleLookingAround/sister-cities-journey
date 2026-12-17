# review-tools

## Status

6 December 2026: the three review tools are built (docs/REVIEW-TOOLS.md). **Golden views**: 53 key views in `tools/golden.json`, rendered by `tools/golden.mjs` on Low at 640 × 360, waiting on the world's own state and stepping a held clock, compared with references in `tools/golden/` (1.6 MB of JPEGs) by a block SSIM, with a side-by-side report sorted by change; all 53 in about 13 minutes here, 13 quick ones in about 4. Two runs of one build differ by at most 0.2% of a picture (rain), far under the slight line. **Line strips on change**: `--lines` runs `tools/linestrip.mjs` coarsely for each line a branch's data or tiles change. **The digest**: `tools/digest.mjs` makes the owner's one page from git and the docs. CI: `.github/workflows/golden.yml`, non-blocking, quick on stream branches and every view on the coordinator's branch, the report as the `golden-report` artifact.

The references were first taken on 30 November and again today. Against 30 November, 40 of the 45 views then had changed, which is the week's work showing (the Landwasser gorge in rock, Loch Eil flat, the subway closed, the sea at Dawlish, new trees and ground).

## Next

- Watch the first CI runs' timings on the runners and move views in or out of the quick set to keep it near 5 minutes.
- When a stream's report shows an intended change, the coordinator retakes those references on its branch (`node tools/golden.mjs <ids> --accept`).
- A golden view for each new place or fault worth guarding, as the streams add them (send me the moment and the camera, or add it to `tools/golden.json` with a note in your report).

## Found

- **Changed in your golden tool by architecture, 17 December (the coordinator asked)**: `tools/golden.mjs` writes where each shot was taken from (`current/<id>.json`: the run, the journey's time, the camera), `--accept` keeps it with the reference, and a shot taken from elsewhere than its reference says so. `--twice` shoots every view again on fresh pages and fails on any that differ beyond noise or moved. The tier 0 views that looked unsteady (Chiavari, Larisa, Aveiro) were steady run to run; their references had been taken on a build whose data planned other trains at midday.
The first review, from today's references (6 December, on the coordinator's branch as merged here). Each is a view in `tools/golden.json`, so a fix shows as a change in the next report.

- `albula-landwasser-along`: from alongside the train still hangs in the air over the gorge; the viaduct's arches show below and to one side of it, and the gorge walls are vertical smears (junctions; outside camera: area-review).
- `albula-landwasser-seat`: from the seat a green hump of ground fills the window where the gorge should open below (junctions).
- `albula-winter-along`, `albula-winter-seat`: in January above Preda the view is a white-out from the window and alongside, nothing but haze; so whether the trees are bare or snowy can't be seen (climate).
- `hope-valley-seat`: a lone grey slab, like a wall with nothing either side, stands in the field beside the line after Edale (canopy: boundaries, or junctions).
- `stk-longsight-ahead`: a long flat brown wall runs beside the line at Longsight, the height of a fence for a kilometre; it may be a real barrier drawn too plain (canopy).
- `stk-concourse`: the walk in at Piccadilly starts outside on grass, with the departure boards as black boxes hanging in the air and panels floating (slice-polish).
- `rev-picc-platform`: a large white slab hangs detached at the top right over Piccadilly's platform, a part of the shed roof (slice-polish).
- `blackpool-north-pier`: at North Pier from high, no pier and no sea: the beach ends in a grey smear (junctions: coast; piers are on its list).
- `brighton-palace-pier`: the pier is there, but the sea is a raised flat sheet with a hard straight edge, and green land beyond it (junctions: the sea beyond the built squares).
- `channel-portal`: no tunnel mouth in sight from alongside 12 s before the Channel Tunnel, and flat orange bands lie along the line (junctions; maybe a ground-cover colour).
- `crossing-traffic`: the Kneippallee crossing's lights are up but no road traffic waits, and a flat dark-grey sheet lies in the foreground (trams for traffic, junctions for the sheet).
- `crossing-down`: from 38 m back along the line, no barriers are in sight (the view may need aiming; junctions).
- `london-bus-westminster`: Westminster Bridge is a bare deck with no parapets, level with the water (trams; junctions for bridges).

Good now, guarded by a view: Loch Eil flat on a skeleton line, the Landwasser's rock walls and piers from high, the M60 under one arch, Stockport's closed subway, the Schwebebahn, the Eiffel Tower from Métro 6 by day and night, Dawlish's sea and groynes, Béziers' vineyards.

## Suggestions

- The coordinator publishes the digest each morning (`git fetch origin main && node tools/digest.mjs --inline`, then the one file `build/digest/index.html`), and attaches the coordinator branch's full golden report link from that day's run.
- A stream that changes the look links its branch's golden report in its message to the coordinator.
- `tools/linestrip.mjs` (the area review's) gained `--out <dir>` so `--lines` can put its sheets in the golden report; nothing else in it changed.
