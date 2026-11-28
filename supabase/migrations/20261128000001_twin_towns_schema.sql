-- Twin Towns Express: the game's own schema in a Supabase project it shares with another app.
-- Nothing here reads, changes or grants anything on the other app's objects (public.*, storage, its function).
-- The schema is not exposed through the REST API: only the sign-up function reaches it, over its own database
-- connection, so the roles a browser holds (anon, authenticated) get nothing here at all.

create schema if not exists twin_towns;
revoke all on schema twin_towns from public, anon, authenticated;

-- Who plays: one row a game account, made by the sign-up function. The username is the account's name as typed
-- (shown to others); its lower case is unique. Deleting the auth user deletes the row.
create table if not exists twin_towns.players (
  user_id uuid primary key references auth.users (id) on delete cascade,
  username text not null check (username ~ '^[A-Za-z0-9_-]{3,20}$'),
  created_at timestamptz not null default now()
);
create unique index if not exists players_username_lower on twin_towns.players (lower(username));

-- Sign-up attempts, for the per-address rate limit: a salted hash of the address, never the address itself.
-- Rows older than a day are cleared by the function as it goes.
create table if not exists twin_towns.signup_attempts (
  id bigint generated always as identity primary key,
  ip_hash text not null,
  ok boolean not null,
  at timestamptz not null default now()
);
create index if not exists signup_attempts_ip_at on twin_towns.signup_attempts (ip_hash, at);

-- Row level security on every table. A signed-in game player may read their own player row; nothing else is
-- open to a browser (and the schema isn't exposed, so even that is only for completeness).
alter table twin_towns.players enable row level security;
alter table twin_towns.signup_attempts enable row level security;
revoke all on all tables in schema twin_towns from public, anon, authenticated;

drop policy if exists "game players read their own row" on twin_towns.players;
create policy "game players read their own row" on twin_towns.players
  for select to authenticated
  using ((auth.jwt() -> 'app_metadata' ->> 'app') = 'twin-towns' and user_id = auth.uid());
