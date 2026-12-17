# online

Playing with others, and the players' reports.

## Status

- **Riding with others is switched off for players** (the owner, 7 December 2026: "turn multiplayer off for now till we're happy with it"): one setting, `OTHERS_OFFERED` in `src/app/online.ts`. Nothing of it is on the page, every device rides Solo, the backend hears nothing. `?others=1` turns it on for a look; the checks run with it on (the live two-player part, `ONLINE_CHECK=1`, 20 of 20 on 7 December).
- **Ride with me is built, behind the off switch** (improvement 1): a link, no account, a platform that waits for the lead, friends following the lead's clock and going back to the platform when the lead rides again. Two pages ride together in the online check over a stand-in, in CI, with no backend. Not yet tried on the live backend: that needs the two guest policies, which wait for the owner's plain yes (and for his answer on a backend of the game's own, where they would go instead).
- **Report a problem** is in the game (the settings' top rows and the start screen's foot): a kind, an optional note, Send, with the moment of the journey and a link that reopens it; a picture only if ticked. Solo, no account, loaded on first open. `twin_towns.reports` through one insert-only function, capped (10 a device a day, 200 a day in all, 2,000 rows, 8 MB, pictures 10 MB) with a kill switch. `node tools/reports.mjs` lists, groups, names the owner, reopens and marks. `docs/decisions/ADR-2026-12-07-reports.md`.
- The safety proof (`tools/online-safety.mjs`) said "all safe" before and after the backend change.

## Riding with others as it is: what is weak (two pages, live backend, 7 December 2026)

Two new players on phones' screens, Stockport to Manchester Piccadilly, the setting on.

**Finding each other**
- The first player needed 6 taps or fields and 42 s to be riding with others; the second 9 and 110 s to be beside the first. Each makes an account (a name and a password) before seeing anyone.
- Joining is typing the other's exact username. Nothing can be sent to a friend: no link, no code.
- Joining reloads the page (39 s here), and afterwards the start screen doesn't say whose journey this is unless the player scrolls to the Riding panel; they must still tap Start journey.
- A friend can only be joined once they have tapped Start journey; before that the form shows nothing at all (no error, no word).
- A friend on a different journey can't be joined: "Not found or not riding just now", though they are riding. The joiner has to pick the same journey by hand first.
- The shared departures wait for nobody: by the time the second player arrived the first was already boarding (106 s in). There was no time on the platform together.
- On the start screen two signed-in players on the same departure don't see each other or any sign of each other.

**Seeing each other**
- A friend looks like any other passenger. In none of the pictures from the seat was a name or a set phrase visible over them; the only sign is the pill's "1 other on this train".
- Seated side by side (seats 50 and 51), the friend is outside the window view; turning towards them puts the camera inside their head.
- Nothing points to where a friend is on the platform or in the train.
- A wave or a phrase sent while the other looks out of the window is missed: nothing on the pill says who said what.

**What you can do together**
- Wave, five set phrases, and (the lead) the party's own clock. No choosing seats together: the joiner gets the nearest free seat and that's that.
- The first train only: no walk in, no change of train, no onward leg, no choice of time of day or weather.
- At the end each player has their own "Arrived" card that says nothing of the other. When the lead tapped Ride again they went to a new departure and the member stayed on the old one's arrival card showing "No one else yet": the party is broken until the member taps too.

**What breaks, or costs more than it should**
- A forgotten password loses the account (accepted, but felt).
- Names in presence aren't verified (the decision record says so).
- Seated, each player sent 41 Realtime frames a minute (the design says about 20) and made 6 function calls a minute. The calls are now 1.2 a minute (below).
- The live two-player check had rotted: its wave tapped the pill's toggle. Fixed.

**Small fixes made**: where a player rides is told every 50 s, not every 10 (the server counts it fresh for two minutes; a change still goes at once): 360 function calls a player-hour down to about 72. The check's wave.

## The five improvements, in order of what a player would feel (1 to 4 agreed 7 December 2026 by the coordinator on the owner's say-so, in this order; 5 later; friends only by link, strangers off)

Costs are on the shared project: Realtime messages, function calls, rows. Today a seated player costs about 41 messages a minute sent and 1.2 calls a minute.

1. **Ride with me: a link, and a platform that waits.** "Ride with me" makes a link to send any way the player likes. Opening it loads the same journey, asks for a name only if the device has none, and puts the friend beside them: no username typed, no picking the journey by hand. The party gathers on the platform on its own clock, held until the lead taps "All aboard", so there is time together before the train. Cost: one row an invite (a random token, who made it, the journey; gone after a day; at most 20 a player a day), one call to make it and one to open it; the held platform uses the party's own channel at the lead's existing one message a second. No new tables beyond `twin_towns.invites`.
2. **See your friends.** Party members wear their name always, with a marker that shows through the crowd; the pill lists who is here and says "Sam waves" or "Sam: Morning" for a few seconds; "Look at Sam" turns the view to them; a friend beside you is drawn so the camera never enters them; friends on the start screen show as "Sam is on the platform". Cost: nothing new on the wire for the party's own; the start screen's sign uses the departure channel's presence (one message on arriving, one on leaving).
3. **Choose seats together.** The lead picks a table or a pair and the party fills it; a member can tap a free seat near the party to move. Cost: the seat is already in presence; a move is one message.
4. **Stay together to the end and onward.** One arrival card for the party ("You and Sam arrived at Manchester Piccadilly"), a shared postcard of the party at the destination (drawn on each device from the looks already sent, kept in each player's own album on the device), and "Ride again together" or the lead choosing the next journey carries everyone. Cost: one broadcast a move; where a player rides already holds the journey; no rows, nothing stored for the postcard.
5. **Whole journeys together.** The walk in, a change of train and onward legs for a party, and shared departures on any journey with the time of day the lead chose. The biggest piece of work; cost: the same message rates, one more channel a leg.

Alongside, no change for players: halve the seated message rate to what the design says (find the duplicate sends to the car and the departure), and verified names (the server relaying presence) only if strangers come back; with 1 to 4 the game could return as friends only, by link, with strangers left off, which removes that risk and most of the load.

## What was made and removed on the live backend (7 December 2026)

For the safety proof, the live check and the two-page ride, all through the game's own doors:

- **Made**: throwaway game accounts through the `twin-towns-signup` function, every one named `tt_check_…`: `tt_check_safety` (twice, for `tools/online-safety.mjs`), `tt_check_a` and `tt_check_b` (the online check's own, three runs), `tt_check_ride_a` and `tt_check_ride_b` (the ride, two runs). Each is one auth user (and its identity), one row in `twin_towns.players`, and while riding a row in `twin_towns.whereabouts` and a few in `twin_towns.find_attempts`; ten rows in `twin_towns.signup_attempts` (salted hashes; the function clears them after a day). Four test reports through `twin-towns-report` (each marked `test` in its moment), one with a 506-byte test picture in the bucket's `reports/`.
- **Removed**: the accounts by the online check's own statement, `delete from auth.users where email like 'tt\_check\_%@players.twin-towns.invalid' and raw_app_meta_data->>'app' = 'twin-towns'` (the Management API's query), whose foreign keys take the players, whereabouts and find rows with them; the four test reports (`delete from twin_towns.reports where ctx->>'test' = 'true'`), every row of `twin_towns.report_attempts` (all mine: the table was minutes old) and the one test picture through the Storage API.
- **Left**: 0 `tt_check_` accounts, players or whereabouts rows; 0 reports; 0 pictures under `reports/`; the ten sign-up attempt rows until they lapse; the two game accounts that were there before, untouched. `tools/online-safety.mjs` said "all safe" before the change, after it, and after the last removal.
- **From now**: rides use a stand-in or the fewest accounts possible, and nothing is deleted on that project without telling the coordinator first (deleting there is the owner's call). The online check's live part (`ONLINE_CHECK=1`) makes and deletes its two accounts by design; it isn't run in CI.
- One thing to know: the Management API's REST settings (`/postgrest`), which I read once to confirm the exposed schemas, also returns the project's signing secret, so it passed through this session's output. It wasn't used, kept or written anywhere: a search by the exact value (never printed) found it in no file of the working tree, the build output, the scratch folder or any commit on any branch; it is only in this session's own transcript on its container. The coordinator has told the owner, whose call rotating it is. The shared world's decision record now names the calls not to use; whether the game's schema is exposed is proven by the safety tool's own check, which reads no setting.

## Moving to a project of the game's own (the owner, 7 December 2026: "once we start getting players and generating an income")

Kept to an hour's work. Until then the game stays on the shared project.

1. **The owner makes the project** (a new hosted service is his), keeps public sign-up off, and gives the sessions its reference and publishable key.
2. **Three places name the project**: `REF` in `tools/supabase.mjs` (the tools, the reports tool and the safety tool read it from there); `SUPABASE_URL` and `SUPABASE_KEY` in `src/app/online.ts` (the page; the report panel reads them from there); `tools/online-safety.mjs` holds the publishable key for its own sign-in. Change those three.
3. **The database**: `node tools/supabase.mjs migrate` on the empty project. The migrations make everything in `twin_towns` and the two realtime policies, and run clean on an empty project; outside the schema they touch only `realtime.messages` policies and refer to `auth.users`. If guests by link has been applied, its two policies are a migration like the rest and go with them.
4. **The functions**: `node tools/supabase.mjs deploy` for `twin-towns-signup`, `twin-towns-where` and `twin-towns-report`. They read the project's own address and keys from their environment; nothing in them names the old project.
5. **The reports' pictures**: the bucket `window-seat-tiles` must exist in the new project (public, text/plain, 2 MB a file: the tiles tool makes it), or the report function keeps reports without pictures. Old reports and pictures: copy the rows of `twin_towns.reports` and the files under `reports/`, or start empty.
6. **Accounts**: with friends by link nobody needs one. The few game accounts (two today) can be made again by their owners or left behind.
7. **The map tiles and the raw store are not the online stream's** and need not move the same day: each built line's manifest holds the old bucket's address (44 files under `src/data`, written by `tools/line/tiles.mjs`; `tools/line/storage.mjs` names the project too), and they are public files that go on working from the old project. Moving them is an upload and a rewrite of the manifests by their owners (junctions, cities, the raw store).
8. **Prove it**: `tools/online-safety.mjs` no longer applies (nothing is shared); run the online and report check groups, send one report from the page and read it with `node tools/reports.mjs`, ride two pages with `?others=1`.
9. **Leave the old project clean**, with the owner's yes for each deletion: the game's auth users, `drop schema twin_towns cascade`, the game's policies on `realtime.messages`, the three functions, and (once the tiles have moved) the bucket.

## Next

1. See your friends (2), then Choose seats together (3) and Stay together to the end (4). Ride with me (1) is built against a stand-in. Guests' access is decided (`docs/decisions/ADR-2026-12-07-guests-by-invite.md`) and applied only when Ride with me is ready for its live check, with the safety tool's result before and after sent to the coordinator. It stays off for players until the owner has tried it with `?others=1`.
2. Reports: `prune` is in (a dry run unless `--go`; fixed and declined reports 30 days after marking, never open ones). Use `tools/where.mjs` for owners when area-review lands it; the digest's section (asked of the pipeline session; `digestHtml()` in `tools/reports.mjs` is ready for it).
3. Bring the seated Realtime rate down to the design's 20 a minute.

## Found

- **Changed in riding together and the journey by architecture, 17 December (the coordinator asked while you weren't running):** the online group failed on the coordinator's branch. Both riders took seat 80, and a page riding with a friend threw "Cannot read properties of undefined (reading 'u')" from `Crowd.plan`. A day planned for riding together passed the seats others hold (`avoid`) and the seat to sit near (`near`) to every train in the day, not only the one they were taken on. Once a Pendolino (unit 390, 80 seats a car, 0 to 79) was among the day's trains, the lead's seat 80 on the Northern stopper didn't exist on it, the friend's journey threw, and the friend fell back to the default seat, the lead's own. The seat lists now say which train they're on (`avoidOn`, `nearOn` in `JourneyOptions`, set by `dayOpts` in `src/together.ts`), and a journey applies them only on that train, ignoring any seat number its car doesn't have. The friend now sits in 81, beside the lead. Your `Covers:` line now names what plans the day's trains and seats too (src/sim/journey.ts, crowd.ts, day.ts, units.ts, network.json, src/render/people/**, src/render/traffic/**), so a change like this runs the group.
**Your renderer files moved (architecture, job 5, 15 December 2026).** `src/render/others.ts` is now `src/render/people/others.ts`, beside the crowd that draws it. The imports, the checks' `Covers:` lines, the docs and your owners row follow, and the built site is the same file for file; `git log --follow` keeps their history.

**Unused export deleted (world-on-device, for knip's exports check, 14 December 2026).** Nothing used `saveMode`, `saveOpen` and `MODE_KEY` (src/app/online.ts): nothing called them once `buildAccountUi` went. knip.json now ignores exports used only in their own file, and Check is to fail on a new unused export. Bring one back from git if it's wanted.

**Unused exports deleted (world-on-device's audit, 14 December 2026).** Nothing imported or called `buildAccountUi` (src/together.ts, with `saveMode`, `saveOpen` and `Mode` dropped from its import of src/app/online.ts), in line with the account path going, so they're gone (knip `--include exports`, landed in 0f07cc32). Bring one back from git if it's wanted again.

- The backend's management API answered 502 for a few minutes on 7 December (07:53 UTC); tools that use it should try again rather than stop.
- `vite.config.ts` now sets `__BUILD__` (the commit); `src/ui/sheets.ts`, `src/ui/start.ts`, `src/ui/styles/ride.css` and `src/main.ts` have small additions for the report panel and the moment link.

## Suggestions

- Bring riding with others back as friends only, by link, once 1 and 2 are in; strangers later if at all.
- Put the count of new reports in the daily digest's first screen.
