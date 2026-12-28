-- Waar wipes armies, mines and glwaare at every era. Observations are kept, but
-- the player-facing API must only expose those belonging to the current era.
create table wai_internal.eras (
  number integer primary key check (number > 0),
  starts_at timestamptz not null unique
);
revoke all on wai_internal.eras from public;
grant select on wai_internal.eras to wai_app;

insert into wai_internal.eras (number, starts_at)
values (27, '2026-12-24 00:41:16+01');

-- A future era may be registered ahead of time: it only applies once started.
-- Without any started era, nothing is filtered.
create function wai_internal.current_era_start() returns timestamptz
language sql stable set search_path = '' as $$
  select coalesce(max(e.starts_at), '-infinity'::timestamptz)
    from wai_internal.eras e where e.starts_at <= now()
$$;

-- Report dates are stored as displayed by Waar (Paris wall time). A report from
-- a previous era can be collected late, so its own date must be checked as well.
-- The text is reordered rather than cast: a malformed date must never raise.
-- LIKE is enough here, and much cheaper per row than a regular expression.
create function wai_internal.waar_time_key(p_occurred_at text) returns text
language sql immutable as $$
  select case when p_occurred_at like '__/__/____ __:__:__'
    then substr(p_occurred_at, 7, 4) || '-' || substr(p_occurred_at, 4, 2) || '-'
      || substr(p_occurred_at, 1, 2) || ' ' || substr(p_occurred_at, 12, 8) end
$$;

create function wai_internal.current_era_key() returns text
language sql stable set search_path = '' as $$
  select to_char(wai_internal.current_era_start() at time zone 'Europe/Paris', 'YYYY-MM-DD HH24:MI:SS')
$$;

revoke all on function wai_internal.current_era_start(), wai_internal.waar_time_key(text),
  wai_internal.current_era_key() from public;
grant execute on function wai_internal.current_era_start(), wai_internal.waar_time_key(text),
  wai_internal.current_era_key() to wai_app;
