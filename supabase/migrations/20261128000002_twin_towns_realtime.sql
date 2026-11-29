-- Twin Towns Express: who may use the game's live channels. The game's channels are private Realtime channels whose
-- topics start 'tt:'; Realtime checks these policies on realtime.messages when a client joins one. Only a signed-in
-- game player (marked by the sign-up function in app_metadata, which a user can't change themselves) may receive or
-- send there, and only broadcast and presence. The policies name only 'tt:' topics, so any other channel the shared
-- project's other app may use is untouched.

drop policy if exists "twin towns players receive" on realtime.messages;
create policy "twin towns players receive" on realtime.messages
  for select to authenticated
  using (
    realtime.topic() like 'tt:%'
    and realtime.messages.extension in ('broadcast', 'presence')
    and (auth.jwt() -> 'app_metadata' ->> 'app') = 'twin-towns'
  );

drop policy if exists "twin towns players send" on realtime.messages;
create policy "twin towns players send" on realtime.messages
  for insert to authenticated
  with check (
    realtime.topic() like 'tt:%'
    and realtime.messages.extension in ('broadcast', 'presence')
    and (auth.jwt() -> 'app_metadata' ->> 'app') = 'twin-towns'
  );
