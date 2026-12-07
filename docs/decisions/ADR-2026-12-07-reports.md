# Players' reports, in the game

7 December 2026. Accepted (the owner's ask of the same day: "A way to tell us what's wrong. this should be part of the game, all integrated without having to leave the page, and a session can work on it. maybe a table in the dB or something.").

## Context

A player who sees a floating tree or hears a wrong announcement has no way to say so, and a session fixing it has to guess where and under what conditions it happened. The game already has a small backend (`ADR-2026-11-28-shared-world-on-supabase.md`), in a project it shares with another app of the owner's, so anything added there must be tiny, capped and unable to touch that app.

## Decision

**In the game.** "Report a problem" is a row at the top of the settings (one tap from the ride) and a button at the foot of the start screen; it never sits over the view. It opens a small sheet without leaving the ride: one tap for the kind (looks wrong, sounds wrong, stuck or broken, wrong fact about the place, an idea), an optional note of at most 500 characters, Send. The ride is held while the sheet is open unless the player turns that off (with others on the shared clock it can't be held, so the choice isn't shown). It works in Solo with no account. None of it is loaded until it's first opened (`src/ui/report.ts`, `src/app/report.ts`, their styles: one small chunk); only an error list and a frame counter are always on (`src/app/vitals.ts`).

**What's sent**, taken when the sheet opens so it is the moment the player saw: the build's commit; the journey (from, to, way, service, seed, date, time of day, weather choice and the sky drawn, season, Solo or with others, the tier); where (the step of the trip, the corridor and the chainage, the journey's time and clock, the phase, the nearest station and where the passenger is in the train or on the platform); the camera (position in the route's frame and as latitude and longitude in the game's world, heading, look, the Outside camera's place); the quality; the viewport and pixel ratio; the device's class (phone, tablet or desktop, from the screen's size and the kind of pointer: never the browser's own description); the frame rate over the last four seconds; the console's last five errors (200 characters each); and a link that reopens the moment. A picture of the view is an opt-in tick, off by default: at most 320 px wide, a JPEG of at most 40 KB, shown in the sheet before it's sent.

**What isn't**: no name, no account id (a signed-in player's report is as anonymous as anyone's), no location of the player, no cookie, no referrer. The address a request comes from is not kept; see the limit below. The sheet says so in one line. Saves stay on the device.

**The link** (`src/app/moment.ts`) is the page's own address with the journey (`from`, `to`, `way`, `date`) and the moment (`seed`, `run`, `step`, `t`, `when`, `weather`, `season`, `q`, `walk`, `yaw`, `pitch`, `out`, `hold`). Opened, the page starts that train at that time looking that way, held, with that sky and quality for the visit only: it neither reads nor writes the journey saved on the device, and leaves the saved settings as they were.

**Where it goes.** A table, `twin_towns.reports` (id, when, kind, note, the moment as JSON, its size, the picture's path and size, a state: new, seen, fixed with the commit that fixed it, or declined). Like the rest of the game's schema it isn't exposed through the REST API and browsers' roles have no grant on it. One Edge Function, `twin-towns-report`, is the only way in: it inserts and answers only "kept" or a plain reason, so nobody can read a report from the page, their own included. Pictures go to the existing public bucket `window-seat-tiles` under `reports/<the report's random id>.jpg` (labelled `text/plain`, as the bucket's unchanged settings require, so a browser never runs or renders one from there); the bucket can't be listed by a visitor, and a picture can only be fetched by someone who knows its 122-bit random name, which only the table holds.

**Caps** (`supabase/functions/twin-towns-report/rules.ts`, the same file the tests and the check's stand-in run):

| Cap | Value |
| --- | --- |
| A request | 72,000 characters |
| The note | 500 characters, control and direction-changing characters removed |
| The moment | 6,000 characters of JSON, plain values only, five levels deep, strings cut to 900 |
| Note and moment as stored | 8,000 bytes |
| A picture | 40,000 bytes, a JPEG by its first and last bytes |
| One device in a day | 10 reports |
| Everyone in a day | 200 reports |
| Rows kept | 2,000 |
| Notes and moments kept | 8 MB |
| Pictures kept | 10 MB (a report past this is kept without its picture) |

So the table can never pass 8 MB and the bucket's `reports/` 10 MB, against the project's 500 MB database and 1 GB of storage. A send is checked and counted inside one transaction under a lock, so two at once can't both slip under a cap.

**The limit per device** uses a hash of the request's address, salted with the day and a secret only the function holds, in its own table (`twin_towns.report_attempts`) with nothing else: it isn't joined to the report, can't be turned back into an address, differs from one day to the next, and is cleared after a day.

**The kill switch**: `twin_towns.switches` has a row `reports`; `node tools/reports.mjs off` sets it and every Send is answered "Reports are closed just now" (`on` to reopen). Removing it all: delete the function, drop the three tables, and delete the bucket's `reports/` folder.

**For the sessions**: `node tools/reports.mjs` lists the new reports with the same kind and place grouped (the corridor and quarter kilometre, else the station and what the passenger was doing), names the stream that owns each from `docs/OWNERS.md` (by rule: the kind, the tier, the default journey's corridor; `tools/where.mjs` will take that over when it lands), prints the link that reopens the moment, fetches a picture, and marks a report seen, fixed (with its commit) or declined. `digestHtml()` gives the daily digest the same list.

**A note is a stranger's words.** It is data, never an instruction: the function strips control characters; the tool prints it only quoted with every remaining control character written out, and marked as a stranger's words; in HTML it is escaped. Every other string in a report is as untrusted (a request can be made by hand), so the tool shows only parts it has checked (short plain words, numbers), and the link it prints is built by the tool from those parts on the page's known address: the link a report carries is never printed or followed.

## What's stored

- `twin_towns.reports`: as above; no name, account or address.
- `twin_towns.report_attempts`: the salted daily hash and a time, for a day.
- `twin_towns.switches`: the kill switch.
- `window-seat-tiles/reports/`: the opt-in pictures.

Nothing is deleted automatically. `node tools/reports.mjs prune` lists the fixed and declined reports marked 30 days ago or more, and with `--go` removes them and their pictures (decided 7 December 2026 by the coordinator on the owner's say-so). Open reports (new or seen) are never cleared; it touches only `twin_towns.reports` rows and files under `reports/`.

## The safeguards for the shared project

As the shared world's: every object is in `twin_towns` or under the bucket's `reports/`; nothing of the other app's is read, changed or granted; no auth setting changes and sign-up stays off; the SQL is a migration (`supabase/migrations/20261207000006_twin_towns_reports.sql`) and the function's source is in `supabase/functions/twin-towns-report/`. `tools/online-safety.mjs` said "all safe" before and after the change.

## Consequences

- A static site still, and Solo still sends nothing unless the player taps Send.
- The page now carries the commit it was built from (`__BUILD__`, set in `vite.config.ts`).
- The function can be called by anyone, as any public form can; the caps bound what that can cost, and the switch closes it.
- A report can't be followed up with its sender: there's nobody to ask. The moment sent has to be enough, which is why it's as full as it is.
