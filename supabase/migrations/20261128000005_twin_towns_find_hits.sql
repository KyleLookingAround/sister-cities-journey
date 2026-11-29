-- Twin Towns Express: the limit on looking players up counts misses (names not found) separately, so a party member
-- who keeps finding their lead isn't stopped, while trying many names still is. Only the twin-towns-where function
-- uses this table.

alter table twin_towns.find_attempts add column if not exists hit boolean not null default false;
