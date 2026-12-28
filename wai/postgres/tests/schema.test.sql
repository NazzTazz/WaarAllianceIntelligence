\set ON_ERROR_STOP on

begin;

create function pg_temp.assert_true(condition boolean, message text)
returns void
language plpgsql
as $$
begin
  if condition is not true then
    raise exception 'assertion failed: %', message;
  end if;
end
$$;

do $$
declare
  expected_tables text[] := array[
    'ingestion_credentials',
    'ingestion_credential_scopes',
    'raw_events_v2',
    'observation_conflicts_v2',
    'combat_reports_v2',
    'spy_reports_v2',
    'army_snapshots_v2',
    'mine_snapshots_v2',
    'player_knowledge_v2'
  ];
  expected_indexes text[] := array[
    'raw_events_v2_player_observed_idx',
    'credential_scopes_player_idx',
    'raw_events_v2_alliance_observed_idx',
    'conflicts_v2_event_idx',
    'combat_v2_alliance_observed_idx',
    'combat_v2_attacker_idx',
    'combat_v2_defender_idx',
    'spy_v2_target_idx',
    'spy_v2_access_target_idx',
    'combat_v2_access_attacker_idx',
    'combat_v2_access_defender_idx',
    'army_v2_player_observed_idx',
    'mine_v2_player_observed_idx'
  ];
  item text;
  role_row record;
  primary_key_count integer;
begin
  foreach item in array expected_tables loop
    if to_regclass('public.' || item) is null then
      raise exception 'missing table: %', item;
    end if;
  end loop;

  foreach item in array expected_indexes loop
    if to_regclass('public.' || item) is null then
      raise exception 'missing index: %', item;
    end if;
  end loop;

  if to_regprocedure('public.wai_ingest_v2(text,jsonb)') is null then
    raise exception 'missing wai_ingest_v2(text,jsonb)';
  end if;
  if to_regprocedure('public.wai_register_credential(text,bigint,bigint)') is null then
    raise exception 'missing wai_register_credential(text,bigint,bigint)';
  end if;

  select * into role_row from pg_roles where rolname = 'wai_app';
  if not found then
    raise exception 'missing wai_app role';
  end if;
  if role_row.rolcanlogin or role_row.rolsuper or role_row.rolcreatedb
     or role_row.rolcreaterole or role_row.rolbypassrls then
    raise exception 'wai_app has elevated cluster privileges';
  end if;

  if has_table_privilege('wai_app', 'public.ingestion_credentials', 'INSERT') then
    raise exception 'wai_app must not insert credentials directly';
  end if;
  if has_function_privilege('wai_app', 'public.wai_register_credential(text,bigint,bigint)', 'EXECUTE') then
    raise exception 'wai_app must not execute legacy unproved registration';
  end if;
  if not has_column_privilege('wai_app', 'public.ingestion_credentials', 'last_used_at', 'UPDATE') then
    raise exception 'wai_app must update credential last-used time';
  end if;
  if not has_table_privilege('wai_app', 'public.raw_events_v2', 'SELECT,INSERT') then
    raise exception 'wai_app is missing raw-event privileges';
  end if;
  if has_table_privilege('wai_app', 'public.raw_events_v2', 'DELETE') then
    raise exception 'wai_app must not delete raw events';
  end if;

  select count(*) into primary_key_count
  from pg_constraint constraint_row
  join pg_class table_row on table_row.oid = constraint_row.conrelid
  join pg_namespace schema_row on schema_row.oid = table_row.relnamespace
  where constraint_row.contype = 'p'
    and schema_row.nspname = 'public'
    and table_row.relname = any(expected_tables);

  if primary_key_count <> 9 then
    raise exception 'expected 9 domain primary keys, found %', primary_key_count;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.ingestion_credentials'::regclass
      and conname = 'ingestion_credentials_hash_format'
      and contype = 'c'
  ) then
    raise exception 'credential hash constraint is missing';
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.ingestion_credential_scopes'::regclass
      and confrelid = 'public.ingestion_credentials'::regclass
      and contype = 'f'
  ) then
    raise exception 'credential scope foreign key is missing';
  end if;

  if (select count(*) from wai_internal.schema_migrations) <> 13 then
    raise exception 'migration runner did not record the thirteen expected migrations';
  end if;
  if not has_table_privilege('wai_app','wai_internal.client_usage_daily','SELECT,INSERT,UPDATE')
    or not has_table_privilege('wai_app','wai_internal.client_ip_daily','SELECT,INSERT,UPDATE,DELETE')
    or has_table_privilege('wai_app','wai_internal.client_usage_daily','DELETE') then
    raise exception 'client activity privileges are incorrect';
  end if;
  if not has_table_privilege('wai_app','wai_internal.api_traffic_daily','SELECT,INSERT,UPDATE')
    or has_table_privilege('wai_app','wai_internal.api_traffic_daily','DELETE') then
    raise exception 'API traffic privileges are incorrect';
  end if;
  if not has_table_privilege('wai_app','wai_internal.api_traffic_minute','SELECT,INSERT,UPDATE,DELETE') then
    raise exception 'API minute traffic privileges are incorrect';
  end if;
  insert into wai_internal.api_traffic_daily(day,metric,requests)
  values (current_date,'simulation',1),(current_date,'estimate',1);
  insert into wai_internal.api_traffic_minute(minute,metric,requests)
  values (date_trunc('minute',now()),'simulation',1),
         (date_trunc('minute',now()),'estimate',1);
  if not exists (
    select 1 from information_schema.columns
     where table_schema='wai_internal' and table_name='api_traffic_daily'
       and column_name='last_error_at' and data_type='timestamp with time zone'
  ) then
    raise exception 'latest API error timestamp is missing';
  end if;
  if to_regprocedure('wai_internal.admin_bootstrap(bigint,uuid,bigint[],bigint[])') is null then
    raise exception 'administration bootstrap is missing';
  end if;
  if has_function_privilege('wai_app','wai_internal.admin_bootstrap(bigint,uuid,bigint[],bigint[])','EXECUTE') then
    raise exception 'API role must not execute administration bootstrap';
  end if;
  if not has_table_privilege('wai_app','wai_internal.admin_roles','SELECT,INSERT,UPDATE')
    or not has_table_privilege('wai_app','wai_internal.admin_audit','SELECT,INSERT') then
    raise exception 'API role is missing bounded administration privileges';
  end if;
  if has_table_privilege('wai_app','wai_internal.membership_proofs','UPDATE')
    or has_table_privilege('wai_app','public.ingestion_credential_scopes','UPDATE') then
    raise exception 'API role can mutate scopes or membership evidence directly';
  end if;
  if has_function_privilege('wai_app','public.wai_register_credential(text,bigint,bigint)','EXECUTE') then
    raise exception 'unproved provisioning RPC is still executable by API role';
  end if;
end
$$;

-- Historical RPC behavior remains testable by its owner only.
reset role;

select pg_temp.assert_true(
  (public.wai_register_credential(repeat('c', 64), 958, 42)->>'registered')::boolean,
  'first browser credential must be registered'
);

select pg_temp.assert_true(
  not (public.wai_register_credential(repeat('c', 64), 958, 42)->>'registered')::boolean,
  'registration retry must be idempotent'
);

select pg_temp.assert_true(
  (public.wai_register_credential(repeat('d', 64), 958, 42)->>'registered')::boolean,
  'second browser credential must share the same player/alliance scope'
);

select pg_temp.assert_true(
  public.wai_register_credential(repeat('e', 64), 958, null)->>'alliance_key' = 'solo:958',
  'solo scope must be derived from the player id'
);

select pg_temp.assert_true(
  (public.wai_register_credential(repeat('c', 64), 958, 43)->>'registered')::boolean,
  'changing alliance must replace the browser active scope'
);

reset role;

select pg_temp.assert_true(
  not exists (select 1 from public.ingestion_credential_scopes
    where token_hash = repeat('c', 64) and source_player_id = 958 and alliance_key = 'id:42'),
  'the prior active alliance scope must be retired'
);

select pg_temp.assert_true(
  (select count(*) from public.ingestion_credential_scopes
    where token_hash = repeat('c', 64) and source_player_id = 958 and active) = 1,
  'one browser and player must have exactly one active alliance scope'
);

reset role;

select pg_temp.assert_true(
  (public.wai_register_credential(repeat('c', 64), 958, 42)->>'registered')::boolean,
  'returning to a prior alliance must create a fresh active scope'
);

reset role;

select pg_temp.assert_true(
  (select count(*) from public.ingestion_credential_scopes
    where source_player_id = 958 and alliance_key = 'id:42') = 2,
  'two browser credentials must coexist for one player/alliance scope'
);

insert into public.ingestion_credentials (token_hash)
values (repeat('f', 64));

insert into public.ingestion_credential_scopes (
  token_hash, source_player_id, alliance_key, active
) values (
  repeat('f', 64), 958, 'id:99', false
);

reset role;

select pg_temp.assert_true(
  public.wai_register_credential(repeat('f', 64), 958, 99)->>'error' = 'scope_revoked',
  'an explicitly inactive scope must not be reactivated'
);

reset role;

insert into public.ingestion_credentials (token_hash)
values (repeat('a', 64));

insert into public.ingestion_credential_scopes (token_hash, source_player_id, alliance_key)
values (repeat('a', 64), 958, 'alliance-test');

set local role wai_app;

select pg_temp.assert_true(
  (public.wai_ingest_v2(
    repeat('a', 64),
    jsonb_build_object(
      'scope', jsonb_build_object('source_player_id', 958, 'alliance_key', 'alliance-test'),
      'raw', jsonb_build_array(jsonb_build_object(
        'event_id', '958:army:test',
        'kind', 'army',
        'source_player_id', 958,
        'source_player_name', null,
        'alliance_key', 'alliance-test',
        'observed_at', '2026-08-14T12:00:00Z',
        'payload', jsonb_build_object('soldats', 10)
      )),
      'armies', jsonb_build_array(jsonb_build_object(
        'event_id', '958:army:test',
        'source_player_id', 958,
        'alliance_key', 'alliance-test',
        'observed_at', '2026-08-14T12:00:00Z',
        'soldats', 10,
        'lanciers', 0,
        'archers', 0,
        'chevaliers', 0,
        'boosted', false,
        'barracks_multiplier', 1
      ))
    )
  )->>'accepted')::integer = 1,
  'first ingest must be accepted'
);

select pg_temp.assert_true(
  (public.wai_ingest_v2(
    repeat('a', 64),
    jsonb_build_object(
      'scope', jsonb_build_object('source_player_id', 958, 'alliance_key', 'alliance-test'),
      'raw', jsonb_build_array(jsonb_build_object(
        'event_id', '958:army:test',
        'kind', 'army',
        'source_player_id', 958,
        'alliance_key', 'alliance-test',
        'observed_at', '2026-08-14T12:00:00Z',
        'payload', jsonb_build_object('soldats', 10)
      ))
    )
  )->>'duplicates')::integer = 1,
  'duplicate ingest must be idempotent'
);

select pg_temp.assert_true(
  (public.wai_ingest_v2(
    repeat('a', 64),
    jsonb_build_object(
      'scope', jsonb_build_object('source_player_id', 958, 'alliance_key', 'alliance-test'),
      'raw', jsonb_build_array(jsonb_build_object(
        'event_id', '958:army:test',
        'kind', 'army',
        'source_player_id', 958,
        'alliance_key', 'alliance-test',
        'observed_at', '2026-08-14T12:00:00Z',
        'payload', jsonb_build_object('soldats', 11)
      ))
    )
  )->>'conflicts')::integer = 1,
  'divergent event must be quarantined'
);

select pg_temp.assert_true(
  public.wai_ingest_v2(
    repeat('b', 64),
    jsonb_build_object('scope', jsonb_build_object(
      'source_player_id', 958,
      'alliance_key', 'alliance-test'
    ))
  )->>'error' = 'unauthorized_scope',
  'unknown credential must be rejected'
);

reset role;

select pg_temp.assert_true(
  (select count(*) from public.observation_conflicts_v2) = 1,
  'conflict quarantine row must exist'
);

select pg_temp.assert_true(
  (select last_used_at is not null from public.ingestion_credentials where token_hash = repeat('a', 64)),
  'credential usage time must be persisted'
);

rollback;

select 'PostgreSQL schema and transactional ingest checks passed.' as result;
