# A shared world on Supabase

28 November 2026. Accepted (the owner's decisions of the same day).

## Context

The owner wants players to see each other: strangers on the platform, people walking to their seats, friends riding the same train. The game is a static site with a seeded, timetabled journey, so every player can run the same trains from the same clock without sending them; only the passengers need to move over the network, a few bytes each (`docs/IDEAS.md`, Multiplayer). It needs a small hosted service. The owner chose Supabase, in the project they already have for another app ("house-reno", ref `akxxnonhxipldvwsadna`), with accounts that are only a username and a password.

## Decision

**Solo first.** The game starts in Solo with no account and makes no request to Supabase at all; supabase-js (the one new dependency, pinned) is loaded lazily, only once the player chooses With others on the start screen or in the settings. The choice is kept on the device; switching reloads into the other mode, and Solo leaves the live channel and clears where the player was. Solo plays exactly as before.

**The shared clock.** With others, a shared departure leaves every two minutes of real UTC time (`SLOT_MIN`). Every departure on one UTC day shares the day's seed (a hash of the route and the date) and runs on its own clock (the route's start less three minutes at the departure's start, then true pace), so the departures are identical copies a couple of minutes apart: the same trains, the same delays, and players on the same train are in the same car. A player joins the departure under way if one of its trains can still be caught, else the next (`src/sim/shared.ts`). **The public world always runs at true pace**: no 4× or 16×. **Skip** hops to the departure that left that much earlier, which is exactly at the point skipped to (`hopBack`: whole departures, never past the passenger's stop, never into another day), keeping the seat if it's free there, else the nearest free one in the same car.

**Full trains.** When the real players holding seats on a train leave fewer than two seats in the ride car free (`copyFull`), the next player to come, not in a party, rides in a second copy of that departure (its own channel, `…:c1`), and so on; a party always rides in its lead's copy, so parties stay together.

**Presence.** Each departure (and copy) is a private Realtime channel, `tt:<route>:<YYYY-MM-DD:HH:MM>[:c<n>]`, and each car of each train on it another, `…:<train>:<car>`; there's no global channel. A player sends a small array: username, train, the seat they hold, a gesture counter and which gesture (a wave or a set phrase), whose journey they've joined, and where they are, as a seat (car, seat), a spot in the train (along and across from its middle) or a spot on foot (the route's local metres). It goes on a change, at most four times a second on the move, at most once a second when seated or still, and every three seconds anyway (`presenceDue`); aboard, the moves go to the car's channel and the departure hears only the three-second keepalive and seat changes. Receivers check every field, ease between updates, drop anyone silent for twelve seconds, and draw at most 32 others with the sim's passenger figures (`src/render/others.ts`, through the small `OtherView` adapter that a crowd owning every passenger can take over later). The sim leaves the seats other players hold free (`JourneyOptions.avoid`); whoever sat first, or whose name sorts first, keeps a contested seat.

**Join a player.** A signed-in player can type another's exact username and join their journey: the same departure, copy and train, in the free seat nearest theirs. They become a small travelling party: the joined player leads (their train choice, their hops and their departure carry the party), each member picks their own seat and where to look, and "Leave" returns a member to travelling on their own from where they are. The lead sees who's travelling with them. Each player's client tells a function where it rides every fifty seconds and on a change (every ten until 7 December 2026: measured at six calls a minute a player, for a row that counts as fresh for two minutes); a lookup answers only an exact, case-insensitive name, only while that player is riding and allows it ("Others can join me: Anyone / No one", Anyone by default), and gives the same "Not found or not riding just now" for a name that doesn't exist, a player who's offline and one who said No one. There's no listing of who's online, and each player may miss ten times in ten minutes (120 lookups in all, so a party member can keep finding their lead; a member who's lost sight of their lead looks them up with a backing-off interval).

**A party's own clock.** A party is in the public world at true pace by default. Its lead can switch it to its own clock: the party moves to its own channel (`tt:party:<random token>`), strangers stop seeing it, and 4×, 16× and Skip work for the lead as in Solo, the lead sending the party's time and rate once a second (`partyTime`). Switching back puts the party on the public departure whose clock is nearest where it had got to (`matchSlot`, within a minute). A member who leaves a party on its own clock rejoins the public world the same way.

**No chat.** A wave and a few set phrases ("Morning", "Thank you", "Is this seat free?", "Sorry", "This is us"), shown over the player's head for a few seconds; names are the only words players type.

**Accounts.** Public sign-up stays disabled in the shared project. The `twin-towns-signup` Edge Function makes game accounts with the service role: username 3 to 20 letters, digits, `_` or `-`, unique ignoring case, a short blocklist; password 8 to 72 characters; five sign-ups an hour from one address (stored as a salted hash, never the address) and 300 an hour in all. The auth user gets the made-up address `<username>@players.twin-towns.invalid` (confirmed, never mailed), `app_metadata.app = 'twin-towns'` (only the service role can set it, so the policies trust it) and `user_metadata { app, username }`. Sign-in is supabase-js's `signInWithPassword` with that address. There is no email, so **a forgotten password can't be recovered**; the owner accepted that, and the sheet says so.

**No chat.** Only a wave (set phrases may follow); names are the only words players send.

## What's stored, and what leaves the device

- On the server: the account (username, the made-up address, a password hash, Supabase's sign-in records), `twin_towns.players` (user id, username, when made), `twin_towns.whereabouts` (route, departure, copy, train, seat, the party's own-clock token, whether others may join, when; while riding with others, cleared on leaving and ignored after two minutes), and short-lived rate-limit rows (`signup_attempts` with a salted address hash, cleared after a day; `find_attempts` (who looked, whether they found someone, when; cleared after an hour)). Live presence passes through Realtime and isn't stored.
- Leaving the device, With others only: the username and password at sign-up and sign-in, the presence above while on a departure, and where the player rides. Saves, settings and the journey's progress stay on the device, as before.

## Sharing house-reno, and the safeguards

- Everything of the game's is in its own schema, `twin_towns`, which is **not** exposed through the REST API (the API's exposed schemas are unchanged: `public, graphql_public`); only the two Edge Functions reach it, over their own database connection. RLS is on for every table; browsers' roles (`anon`, `authenticated`) have no grants there.
- The only objects outside `twin_towns` are two policies on `realtime.messages` that allow a signed-in game player (by `app_metadata`) to receive and send broadcast and presence on topics starting `tt:`; they name nothing else, so any other channel is untouched.
- Nothing of house-reno's is read, changed or granted: `public.items`, `public.members`, `public.pinterest_seen`, the `photos` bucket, `public.is_household` and their policies, and its auth users. Its policies all require household membership, so a game user is `authenticated` but sees and changes nothing. `tools/online-safety.mjs` proves it with a real game account (no rows of items, members or pinterest_seen readable, inserts and updates refused, the photos bucket unlistable and refusing uploads, `is_household()` false, the game's schema unreachable through the REST API, public sign-up still off).
- No auth setting was changed; `disable_signup` stays true.
- The service role key stays in the functions' environment. The page carries only the project URL and its publishable key, which are public by design.
- Every SQL change is a migration in `supabase/migrations/`, applied in order by `node tools/supabase.mjs migrate` (recorded in `twin_towns.migrations`); the functions' source is in `supabase/functions/` and deploys with `node tools/supabase.mjs deploy <slug>`.

## Scaling

- Channels are per departure (and copy), per car and per party, never global, so a message reaches only those who can see its sender; a car holds at most its seats' worth of players before a copy opens.
- Message rates: a seated player sends about one message every three seconds; a walking one at most four a second, to their car or departure only. Fifty players on a departure come to well under a hundred messages a second across all its channels.
- A busy departure grows copies of its train rather than crowding one; a departure every two minutes spreads players over many channels.
- If it grows beyond what the shared project's plan allows (Realtime connections and messages, function calls), the game moves to a Supabase project of its own: replay the migrations, deploy the two functions, and change the URL and key in `src/app/online.ts`. Accounts would need moving with Supabase's tools, or a fresh start (no recovery either way).

## Consequences

- A static site still: no server of our own, and Solo needs nothing online.
- The game depends on the house-reno project's plan and limits (Realtime connections, function calls); a busy game could crowd the other app. If it grows, it moves to a project of its own: the migrations and functions replay there.
- Presence carries names that the receiver can't verify against the sender (Realtime broadcast doesn't stamp them), so a player could pretend to be another in a channel; acceptable for a prototype without chat. Verified names would need the server to relay presence.
- Removing the game from the project: delete the game's auth users (`raw_app_meta_data->>'app' = 'twin-towns'`), `drop schema twin_towns cascade`, drop the two `realtime.messages` policies, and delete the two functions.
