-- Twin Towns Express: "join a player". While riding with others, each signed-in player's client tells the
-- twin-towns-where function which departure and train it's on every few seconds; another player who types that exact
-- username can be put on the same departure and train. A row is only found while it's fresh (two minutes) and the
-- player allows it ("Others can join me: Anyone"); there's no listing of who's online. Only the function reaches
-- these tables (the schema isn't exposed through the REST API, and RLS is on with no policies for browsers).

create table if not exists twin_towns.whereabouts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  username text not null,
  route text not null check (length(route) <= 64),
  slot integer not null,
  run text not null check (length(run) <= 64),
  seat integer not null default -1,
  open boolean not null default true,
  updated_at timestamptz not null default now()
);
create index if not exists whereabouts_username_lower on twin_towns.whereabouts (lower(username));

-- Looking a player up, for a limit on how often one player may try names.
create table if not exists twin_towns.find_attempts (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  at timestamptz not null default now()
);
create index if not exists find_attempts_user_at on twin_towns.find_attempts (user_id, at);

alter table twin_towns.whereabouts enable row level security;
alter table twin_towns.find_attempts enable row level security;
revoke all on all tables in schema twin_towns from public, anon, authenticated;
