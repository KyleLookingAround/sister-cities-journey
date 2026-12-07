# Friends who arrive by link ride as guests, with no account

7 December 2026. Accepted (decided by the coordinator on the owner's say-so, the same day). **Not yet applied**: the two policies go onto the backend only when "Ride with me" is built and ready for its live check, with `tools/online-safety.mjs` run before and after with the additions below. Riding with others returns as friends only, by link, with strangers left off; it stays off for players (`OTHERS_OFFERED`) until the owner has tried it with `?others=1` and says he's happy.

## Context

Riding with others is switched off while it's made better (`docs/streams/online.md`). The first improvement proposed is "Ride with me": a link to send to a friend. Today everyone needs a game account before seeing anyone, and each account is an auth user in a project shared with another app. A friend who taps a link should be riding in seconds, and the shared project should gain no users for it.

## Decision

A friend who opens an invite link types a name on their own device (kept on the device; filtered by the receiving side with the same list the sign-up function uses; shown to the party only) and joins the party's own live channel as an anonymous visitor. The link carries the party's token: 24 random characters from 36 (about 124 bits), made on the lead's device, which is the key to the channel. Nothing is stored: no auth user, no row for the guest. The guest sees and is seen by the party only, never strangers, and can wave and use the set phrases like anyone.

The one change to the backend is a pair of policies on `realtime.messages`, beside the two the game already has:

```sql
-- Guests by invite: a visitor with no account may receive and send broadcast and presence on a party's own channel
-- only. The topic's 24-character random token is the key; no other topic is named, so the departures' channels (and
-- any channel of the other app) stay closed to visitors.
create policy "twin towns guests receive" on realtime.messages
  for select to anon
  using (
    realtime.topic() ~ '^tt:party:[a-z0-9]{24}$'
    and realtime.messages.extension in ('broadcast', 'presence')
  );

create policy "twin towns guests send" on realtime.messages
  for insert to anon
  with check (
    realtime.topic() ~ '^tt:party:[a-z0-9]{24}$'
    and realtime.messages.extension in ('broadcast', 'presence')
  );
```

Parties made for an invite would use 24-character tokens (today's are 12 from the same alphabet; the shape allows 8 to 24), so the guests' policies admit only the long ones.

## Cost and risk

- **Stored**: nothing. **Messages**: the party's existing rates (a seated player about one every three seconds; the lead's clock once a second). **Connections**: one a guest, as for any player.
- **A leaked link is a leaked party**: anyone holding it can listen and send on that one channel until the party ends. What they can send is what any member can: a position, a look, a wave, a set phrase, a name. The lead gets "New link", which moves the party to a fresh token.
- **Names are unverified**, as they are today for accounts; among friends on one channel that is acceptable, and the name filter runs where names are shown.
- **Abuse of the door**: a visitor can only reach topics matching the pattern, which no part of the other app uses; guessing a live token is not feasible. Realtime's own limits on connections and messages apply to the whole project, so a flood on made-up party topics could crowd it: the kill switch is dropping the two policies (one statement), and the game's own setting keeps the feature off the page.
- **What it is not**: no token is minted by us and no secret is held by a function (the alternative considered and set aside: a guest pass signed with the project's signing secret, which the other app's project would accept as a signed-in user).

## What `tools/online-safety.mjs` would add, to prove the other app is untouched

Run as an anonymous visitor (the publishable key only, no sign-in), each must be empty or refused:

1. Reading, inserting into and changing `public.items`, `public.members` and `public.pinterest_seen`; listing and uploading to the `photos` bucket; `is_household()`.
2. Joining a private channel on a topic that is not a party's: `tt:<route>:<date>` (a departure), `tt:daily:<date>`, `tt:party:short` (too short a token), and a topic with no `tt:` at all: every one refused.
3. Joining `tt:party:<24 random characters>`: allowed, broadcast and presence only (a database-changes subscription on it gets nothing).
4. The policies on `realtime.messages` are exactly four, all the game's, and the anonymous ones name only the party pattern (read from `pg_policies`).
5. As today: the game's schema unreachable through the REST API, public sign-up still off.

Before and after applying, with the result quoted.

## Decided

- Guests by link, as above; nothing else outside `twin_towns`.
- The shared world's decision record names two policies on `realtime.messages`; with these there will be four.
- Friends only, by link; strangers off.
- Auth settings don't change and sign-up stays disabled.
