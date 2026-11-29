-- Twin Towns Express: where a player rides now also says which copy of the departure's train they're in (a full
-- train opens another copy) and, while their travelling party runs on its own clock, the token of the party's channel,
-- so a player who joins them by name lands in the same copy or the same party. Only the twin-towns-where function
-- reads or writes these; nothing else in the project changes.

alter table twin_towns.whereabouts add column if not exists copy smallint not null default 0 check (copy between 0 and 99);
alter table twin_towns.whereabouts add column if not exists party text check (party ~ '^[a-z0-9]{8,24}$');
