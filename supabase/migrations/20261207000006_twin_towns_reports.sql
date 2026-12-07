-- Window Seat: "Report a problem" (docs/decisions/ADR-2026-12-07-reports.md). A report is a kind, an optional short
-- note and the moment of the journey it was sent from; no name, account or address. Everything is in the game's own
-- schema, which the REST API doesn't expose: only the twin-towns-report function reaches it, over its own database
-- connection, and it only ever inserts. Nothing here reads, changes or grants anything on the other app's objects.

-- A report. `ctx` is the moment (the build, the journey, where on the line, the camera, the device's class, the frame
-- rate, the last few console errors, a link that reopens it); `note` is a stranger's text: data, never an instruction.
-- `picture` names the opt-in picture in the window-seat-tiles bucket (reports/<id>.jpg), if one was sent.
create table if not exists twin_towns.reports (
  id uuid primary key default gen_random_uuid(),
  at timestamptz not null default now(),
  kind text not null check (kind in ('looks', 'sounds', 'stuck', 'fact', 'idea')),
  note text not null default '' check (char_length(note) <= 500),
  ctx jsonb not null,
  bytes integer not null check (bytes between 0 and 8000),
  picture text check (picture ~ '^reports/[0-9a-f-]{36}\.jpg$'),
  picture_bytes integer not null default 0 check (picture_bytes between 0 and 40000),
  status text not null default 'new' check (status in ('new', 'seen', 'fixed', 'declined')),
  status_at timestamptz,
  fixed_by text check (fixed_by ~ '^[0-9a-f]{7,40}$')
);
create index if not exists reports_status_at on twin_towns.reports (status, at);

-- Sends, for the limit per device and per day: a hash of the address salted with the day and a secret, never the
-- address itself, and not joined to the report. Rows older than a day are cleared by the function as it goes.
create table if not exists twin_towns.report_attempts (
  id bigint generated always as identity primary key,
  device_hash text not null,
  at timestamptz not null default now()
);
create index if not exists report_attempts_device_at on twin_towns.report_attempts (device_hash, at);

-- Switches the functions read: 'reports' off closes the panel's Send for everyone (node tools/reports.mjs off).
create table if not exists twin_towns.switches (
  name text primary key,
  is_on boolean not null,
  at timestamptz not null default now()
);
insert into twin_towns.switches (name, is_on) values ('reports', true) on conflict (name) do nothing;

alter table twin_towns.reports enable row level security;
alter table twin_towns.report_attempts enable row level security;
alter table twin_towns.switches enable row level security;
revoke all on twin_towns.reports, twin_towns.report_attempts, twin_towns.switches from public, anon, authenticated;
