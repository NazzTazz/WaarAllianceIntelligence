alter table public.army_snapshots_v2
  add column if not exists boosted boolean not null default false,
  add column if not exists barracks_level bigint check (barracks_level is null or barracks_level >= 0),
  add column if not exists barracks_multiplier numeric(8, 4) not null default 1
    check (barracks_multiplier >= 1);

-- Before this migration, `moral` contained the progress-bar percentage rather
-- than the player's actual 90–110 morale. Those observations cannot be
-- converted safely without the original UI bounds, so keep them unknown.
update public.army_snapshots_v2 set moral = null;

comment on column public.army_snapshots_v2.moral is
  'Actual player morale (normally 90–110), not the army-page progress percentage.';
comment on column public.army_snapshots_v2.boosted is
  'Whether the army boost was active when the snapshot was collected.';
comment on column public.army_snapshots_v2.barracks_multiplier is
  'Exact alliance barracks attack multiplier; 1 for players without an alliance.';
