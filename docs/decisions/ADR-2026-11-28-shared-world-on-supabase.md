# A shared world on Supabase

28 November 2026. Accepted (the owner's decisions of the same day).

## Context

The owner wants players to see each other: strangers on the platform, people walking to their seats, friends riding the same train. The game is a static site with a seeded, timetabled journey, so every player can run the same trains from the same clock without sending them; only the passengers need to move over the network, a few bytes each (`docs/IDEAS.md`, Multiplayer). It needs a small hosted service. The owner chose Supabase, in the project they already have for another app ("house-reno", ref `akxxnonhxipldvwsadna`), with accounts that are only a username and a password.

## Decision

**Solo first.** The game starts in Solo with no account and makes no request to Supabase at all; supabase-js (the one new dependency, pinned) is loaded lazily, only once the player chooses With others on the start screen or in the settings. The choice is kept on the device; switching reloads into the other mode, and Solo leaves the live channel and clears where the player was. Solo plays exactly as before.

**The shared clock.** With others, a shared departure leaves every ten minutes of real UTC time. Everyone in one shares its seed (a hash of the route and the slot) and its clock (the route's start less three minutes at the slot's start, then true pace, with no faster rates or skips), so they see the same trains, the same delays, and players on the same train are in the same car. A player joins the slot under way if one of its trains can still be caught, else the next (`src/sim/shared.ts`).

**Presence.** Each departure is a private Realtime channel, `tt:<route>:<YYYY-MM-DD:HH:MM>`. Each player broadcasts a small array four times a second: username, train, the seat they hold, a wave counter, whose journey they've joined, and where they are, as a seat (car, seat), a spot in the train (along and across from its middle) or a spot on foot (the route's local metres). Receivers check every field, ease between updates, and draw the others with the sim's passenger figures (`src/render/others.ts`). The sim leaves the seats other players hold free (`JourneyOptions.avoid`); whoever sat first, or whose name sorts first, keeps a contested seat.

**Join a player.** A signed-in player can type another's exact username and join their journey: the same departure and train, in the free seat nearest theirs. They become a small travelling party: the joined player leads (their train choice carries the party; the shared clock carries everyone at true pace), each member picks where to look, and "Leave" returns a member to travelling on their own from where they are. The lead sees who's travelling with them. Each player's client tells a function where it rides every ten seconds; a lookup answers only an exact, case-insensitive name, only while that player is riding and allows it ("Others can join me: Anyone / No one", Anyone by default), and gives the same "Not found or not riding just now" for a name that doesn't exist, a player who's offline and one who said No one. There's no listing of who's online, and each player may try ten names in ten minutes.

**Accounts.** Public sign-up stays disabled in the shared project. The `twin-towns-signup` Edge Function makes game accounts with the service role: username 3 to 20 letters, digits, `_` or `-`, unique ignoring case, a short blocklist; password 8 to 72 characters; five sign-ups an hour from one address (stored as a salted hash, never the address) and 300 an hour in all. The auth user gets the made-up address `<username>@players.twin-towns.invalid` (confirmed, never mailed), `app_metadata.app = 'twin-towns'` (only the service role can set it, so the policies trust it) and `user_metadata { app, username }`. Sign-in is supabase-js's `signInWithPassword` with that address. There is no email, so **a forgotten password can't be recovered**; the owner accepted that, and the sheet says so.

**No chat.** Only a wave (set phrases may follow); names are the only words players send.

## What's stored, and what leaves the device

- On the server: the account (username, the made-up address, a password hash, Supabase's sign-in records), `twin_towns.players` (user id, username, when made), `twin_towns.whereabouts` (route, departure, train, seat, whether others may join, when; while riding with others, cleared on leaving and ignored after two minutes), and short-lived rate-limit rows (`signup_attempts` with a salted address hash, cleared after a day; `find_attempts`, cleared after an hour). Live presence passes through Realtime and isn't stored.
- Leaving the device, With others only: the username and password at sign-up and sign-in, the presence above while on a departure, and where the player rides. Saves, settings and the journey's progress stay on the device, as before.

## Sharing house-reno, and the safeguards

- Everything of the game's is in its own schema, `twin_towns`, which is **not** exposed through the REST API (the API's exposed schemas are unchanged: `public, graphql_public`); only the two Edge Functions reach it, over their own database connection. RLS is on for every table; browsers' roles (`anon`, `authenticated`) have no grants there.
- The only objects outside `twin_towns` are two policies on `realtime.messages` that allow a signed-in game player (by `app_metadata`) to receive and send broadcast and presence on topics starting `tt:`; they name nothing else, so any other channel is untouched.
- Nothing of house-reno's is read, changed or granted: `public.items`, `public.members`, `public.pinterest_seen`, the `photos` bucket, `public.is_household` and their policies, and its auth users. Its policies all require household membership, so a game user is `authenticated` but sees and changes nothing. `tools/online-safety.mjs` proves it with a real game account (no rows of items, members or pinterest_seen readable, inserts and updates refused, the photos bucket unlistable and refusing uploads, `is_household()` false, the game's schema unreachable through the REST API, public sign-up still off).
- No auth setting was changed; `disable_signup` stays true.
- The service role key stays in the functions' environment. The page carries only the project URL and its publishable key, which are public by design.
- Every SQL change is a migration in `supabase/migrations/`, applied in order by `node tools/supabase.mjs migrate` (recorded in `twin_towns.migrations`); the functions' source is in `supabase/functions/` and deploys with `node tools/supabase.mjs deploy <slug>`.

## Consequences

- A static site still: no server of our own, and Solo needs nothing online.
- The game depends on the house-reno project's plan and limits (Realtime connections, function calls); a busy game could crowd the other app. If it grows, it moves to a project of its own: the migrations and functions replay there.
- Presence carries names that the receiver can't verify against the sender (Realtime broadcast doesn't stamp them), so a player could pretend to be another in a channel; acceptable for a prototype without chat. Verified names would need the server to relay presence.
- Removing the game from the project: delete the game's auth users (`raw_app_meta_data->>'app' = 'twin-towns'`), `drop schema twin_towns cascade`, drop the two `realtime.messages` policies, and delete the two functions.
