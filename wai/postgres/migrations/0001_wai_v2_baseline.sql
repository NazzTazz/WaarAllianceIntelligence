-- Autonomous WAI baseline for PostgreSQL 17.
-- Supabase migrations remain immutable history; this is a separate lineage.

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'wai_app') then
    create role wai_app
      nologin
      nosuperuser
      nocreatedb
      nocreaterole
      noinherit
      nobypassrls;
  end if;
end
$$;

revoke all on schema public from public;

create table public.ingestion_credentials (
  token_hash text primary key,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  constraint ingestion_credentials_hash_format check (token_hash ~ '^[0-9a-f]{64}$')
);

create table public.ingestion_credential_scopes (
  token_hash text not null references public.ingestion_credentials(token_hash) on delete cascade,
  source_player_id bigint not null check (source_player_id > 0),
  alliance_key text not null check (length(btrim(alliance_key)) > 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (token_hash, source_player_id, alliance_key)
);

create table public.raw_events_v2 (
  event_id text primary key,
  kind text not null check (kind in ('combat', 'spy', 'army', 'mine')),
  report_id bigint,
  source_player_id bigint not null check (source_player_id > 0),
  source_player_name text,
  source_alliance_id bigint check (source_alliance_id is null or source_alliance_id > 0),
  source_alliance_name text,
  alliance_key text not null check (length(btrim(alliance_key)) > 0),
  occurred_at text,
  observed_at timestamptz not null,
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  created_at timestamptz not null default now()
);

create table public.observation_conflicts_v2 (
  id bigint generated always as identity primary key,
  event_id text not null,
  source_player_id bigint not null check (source_player_id > 0),
  alliance_key text not null check (length(btrim(alliance_key)) > 0),
  existing_payload jsonb not null,
  received_payload jsonb not null,
  received_at timestamptz not null default now()
);

create table public.combat_reports_v2 (
  source_player_id bigint not null check (source_player_id > 0),
  report_id bigint not null check (report_id > 0),
  event_id text not null unique,
  alliance_key text not null check (length(btrim(alliance_key)) > 0),
  occurred_at text,
  observed_at timestamptz not null,
  direction text not null default '',
  attaquant text not null default '',
  attaquant_id bigint check (attaquant_id is null or attaquant_id > 0),
  defenseur text not null default '',
  defenseur_id bigint check (defenseur_id is null or defenseur_id > 0),
  resultat_source text not null default '',
  vainqueur text,
  perdant text,
  butin_or bigint not null default 0 check (butin_or >= 0),
  glwaare bigint not null default 0,
  cranes_affiches bigint not null default 0 check (cranes_affiches >= 0),
  pertes_attaquant_soldats bigint not null default 0 check (pertes_attaquant_soldats >= 0),
  pertes_attaquant_lanciers bigint not null default 0 check (pertes_attaquant_lanciers >= 0),
  pertes_attaquant_archers bigint not null default 0 check (pertes_attaquant_archers >= 0),
  pertes_attaquant_chevaliers bigint not null default 0 check (pertes_attaquant_chevaliers >= 0),
  pertes_defenseur_soldats bigint not null default 0 check (pertes_defenseur_soldats >= 0),
  pertes_defenseur_lanciers bigint not null default 0 check (pertes_defenseur_lanciers >= 0),
  pertes_defenseur_archers bigint not null default 0 check (pertes_defenseur_archers >= 0),
  pertes_defenseur_chevaliers bigint not null default 0 check (pertes_defenseur_chevaliers >= 0),
  primary key (source_player_id, report_id)
);

create table public.spy_reports_v2 (
  source_player_id bigint not null check (source_player_id > 0),
  report_id bigint not null check (report_id > 0),
  event_id text not null unique,
  alliance_key text not null check (length(btrim(alliance_key)) > 0),
  occurred_at text,
  observed_at timestamptz not null,
  cible text not null default '',
  cible_id bigint check (cible_id is null or cible_id > 0),
  or_cible bigint not null default 0 check (or_cible >= 0),
  population bigint not null default 0 check (population >= 0),
  glwaare bigint not null default 0,
  moral text,
  primary key (source_player_id, report_id)
);

create table public.army_snapshots_v2 (
  event_id text primary key,
  source_player_id bigint not null check (source_player_id > 0),
  alliance_key text not null check (length(btrim(alliance_key)) > 0),
  observed_at timestamptz not null,
  or_disponible bigint,
  glwaare bigint,
  soldats bigint not null default 0 check (soldats >= 0),
  lanciers bigint not null default 0 check (lanciers >= 0),
  archers bigint not null default 0 check (archers >= 0),
  chevaliers bigint not null default 0 check (chevaliers >= 0),
  attaque bigint,
  defense bigint,
  moral bigint,
  boosted boolean not null default false,
  barracks_level bigint check (barracks_level is null or barracks_level >= 0),
  barracks_multiplier numeric(8, 4) not null default 1 check (barracks_multiplier >= 1)
);

create table public.mine_snapshots_v2 (
  event_id text primary key,
  source_player_id bigint not null check (source_player_id > 0),
  alliance_key text not null check (length(btrim(alliance_key)) > 0),
  observed_at timestamptz not null,
  or_disponible bigint,
  glwaare bigint,
  niveau bigint not null default 0 check (niveau >= 0),
  production_h bigint,
  taxes bigint,
  niveau_suivant bigint,
  cout_suivant bigint,
  glwaare_requise bigint,
  production_suivante_h bigint,
  prisonniers bigint,
  production_prisonniers_h bigint,
  pertes_prisonniers_h bigint,
  coffre_contenu bigint,
  coffre_protection_niveau bigint,
  coffre_or_protege bigint
);

create table public.player_knowledge_v2 (
  player_id bigint not null,
  alliance_key text not null,
  player_name text,
  alliance_id bigint,
  alliance_name text,
  identity_confirmed_at timestamptz,
  alliance_confirmed_at timestamptz,
  army_confirmed_at timestamptz,
  army_fingerprint text,
  client_version text not null,
  last_seen_at timestamptz not null default now(),
  primary key (player_id, alliance_key),
  constraint player_knowledge_v2_player_id_positive check (player_id > 0),
  constraint player_knowledge_v2_alliance_id_positive check (alliance_id is null or alliance_id > 0),
  constraint player_knowledge_v2_alliance_key_nonempty check (length(btrim(alliance_key)) > 0)
);

create index if not exists raw_events_v2_player_observed_idx on public.raw_events_v2 (source_player_id, observed_at desc);
create index if not exists credential_scopes_player_idx on public.ingestion_credential_scopes (source_player_id, alliance_key) where active;
create index if not exists raw_events_v2_alliance_observed_idx on public.raw_events_v2 (alliance_key, observed_at desc);
create index if not exists conflicts_v2_event_idx on public.observation_conflicts_v2 (event_id, received_at desc);
create index if not exists combat_v2_alliance_observed_idx on public.combat_reports_v2 (alliance_key, observed_at desc);
create index if not exists combat_v2_attacker_idx on public.combat_reports_v2 (alliance_key, attaquant_id, report_id desc);
create index if not exists combat_v2_defender_idx on public.combat_reports_v2 (alliance_key, defenseur_id, report_id desc);
create index if not exists spy_v2_target_idx on public.spy_reports_v2 (alliance_key, cible_id, report_id desc);
create index if not exists army_v2_player_observed_idx on public.army_snapshots_v2 (source_player_id, observed_at desc);
create index if not exists mine_v2_player_observed_idx on public.mine_snapshots_v2 (source_player_id, observed_at desc);

comment on table public.ingestion_credentials is
  'SHA-256 hashes of shared WAI access tokens; raw tokens are never stored.';
comment on table public.ingestion_credential_scopes is
  'Server-side identities and alliance scopes authorized for each WAI credential.';
comment on table public.observation_conflicts_v2 is
  'Quarantine for divergent observations; conflicts never overwrite accepted events.';
comment on table public.player_knowledge_v2 is
  'Latest WAI knowledge confirmations, separate from historical snapshots.';
comment on column public.raw_events_v2.source_player_name is
  'Optional display metadata; source_player_id is the authoritative identity.';
comment on column public.player_knowledge_v2.player_name is
  'Latest real display name observed for the player, or null when unknown.';
comment on column public.army_snapshots_v2.moral is
  'Actual player morale (normally 90-110), not the army-page progress percentage.';
comment on column public.army_snapshots_v2.boosted is
  'Whether the army boost was active when the snapshot was collected.';
comment on column public.army_snapshots_v2.barracks_multiplier is
  'Exact alliance barracks attack multiplier; 1 for players without an alliance.';

create function public.wai_ingest_v2(p_token_hash text, p_batch jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_scope public.ingestion_credential_scopes%rowtype;
  v_raw jsonb;
  v_projection jsonb;
  v_prior public.raw_events_v2%rowtype;
  v_status text;
  v_results jsonb := '[]'::jsonb;
  v_accepted integer := 0;
  v_duplicates integer := 0;
  v_conflicts integer := 0;
begin
  select s.* into v_scope
  from public.ingestion_credential_scopes s
  join public.ingestion_credentials c on c.token_hash = s.token_hash
  where s.token_hash = p_token_hash
    and s.source_player_id = (p_batch->'scope'->>'source_player_id')::bigint
    and s.alliance_key = p_batch->'scope'->>'alliance_key'
    and s.active
    and c.active;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'unauthorized_scope');
  end if;

  for v_raw in select value from jsonb_array_elements(coalesce(p_batch->'raw', '[]'::jsonb))
  loop
    if (v_raw->>'source_player_id')::bigint <> v_scope.source_player_id
       or v_raw->>'alliance_key' <> v_scope.alliance_key then
      raise exception 'event outside credential scope' using errcode = '42501';
    end if;

    perform pg_advisory_xact_lock(hashtextextended(v_raw->>'event_id', 0));
    -- The event-scoped advisory lock serializes every WAI writer for this key.
    -- A second row lock would require UPDATE rights on otherwise immutable raw data.
    select * into v_prior from public.raw_events_v2 where event_id = v_raw->>'event_id';

    if not found then
      insert into public.raw_events_v2 (
        event_id, kind, report_id, source_player_id, source_player_name,
        source_alliance_id, source_alliance_name, alliance_key,
        occurred_at, observed_at, payload
      ) values (
        v_raw->>'event_id', v_raw->>'kind', nullif(v_raw->>'report_id', '')::bigint,
        (v_raw->>'source_player_id')::bigint, v_raw->>'source_player_name',
        nullif(v_raw->>'source_alliance_id', '')::bigint, v_raw->>'source_alliance_name',
        v_raw->>'alliance_key', v_raw->>'occurred_at', (v_raw->>'observed_at')::timestamptz,
        v_raw->'payload'
      );

      if v_raw->>'kind' = 'combat' then
        select value into v_projection from jsonb_array_elements(coalesce(p_batch->'combats', '[]'::jsonb))
          where value->>'event_id' = v_raw->>'event_id' limit 1;
        if v_projection is null then raise exception 'missing combat projection'; end if;
        insert into public.combat_reports_v2 select (jsonb_populate_record(null::public.combat_reports_v2, v_projection)).*;
      elsif v_raw->>'kind' = 'spy' then
        select value into v_projection from jsonb_array_elements(coalesce(p_batch->'spies', '[]'::jsonb))
          where value->>'event_id' = v_raw->>'event_id' limit 1;
        if v_projection is null then raise exception 'missing spy projection'; end if;
        insert into public.spy_reports_v2 select (jsonb_populate_record(null::public.spy_reports_v2, v_projection)).*;
      elsif v_raw->>'kind' = 'army' then
        select value into v_projection from jsonb_array_elements(coalesce(p_batch->'armies', '[]'::jsonb))
          where value->>'event_id' = v_raw->>'event_id' limit 1;
        if v_projection is null then raise exception 'missing army projection'; end if;
        insert into public.army_snapshots_v2 select (jsonb_populate_record(null::public.army_snapshots_v2, v_projection)).*;
      elsif v_raw->>'kind' = 'mine' then
        select value into v_projection from jsonb_array_elements(coalesce(p_batch->'mines', '[]'::jsonb))
          where value->>'event_id' = v_raw->>'event_id' limit 1;
        if v_projection is null then raise exception 'missing mine projection'; end if;
        insert into public.mine_snapshots_v2 select (jsonb_populate_record(null::public.mine_snapshots_v2, v_projection)).*;
      end if;

      v_status := 'ingested';
      v_accepted := v_accepted + 1;
    elsif v_prior.payload = v_raw->'payload' and v_prior.alliance_key = v_scope.alliance_key then
      v_status := 'already_known';
      v_duplicates := v_duplicates + 1;
    else
      insert into public.observation_conflicts_v2 (
        event_id, source_player_id, alliance_key, existing_payload, received_payload
      ) values (
        v_raw->>'event_id', v_scope.source_player_id, v_scope.alliance_key,
        v_prior.payload, v_raw->'payload'
      );
      v_status := 'conflict';
      v_conflicts := v_conflicts + 1;
    end if;

    v_results := v_results || jsonb_build_array(jsonb_build_object(
      'event_id', regexp_replace(v_raw->>'event_id', '^' || v_scope.source_player_id::text || ':', ''),
      'status', v_status
    ));
  end loop;

  update public.ingestion_credentials set last_used_at = now() where token_hash = p_token_hash;
  return jsonb_build_object(
    'ok', true, 'accepted', v_accepted, 'duplicates', v_duplicates,
    'conflicts', v_conflicts, 'results', v_results
  );
end;
$$;

revoke all on all tables in schema public from public;
revoke all on all sequences in schema public from public;
revoke all on function public.wai_ingest_v2(text, jsonb) from public;

grant usage on schema public to wai_app;
grant select on public.ingestion_credentials to wai_app;
grant update (last_used_at) on public.ingestion_credentials to wai_app;
grant select on public.ingestion_credential_scopes to wai_app;
grant select, insert on public.raw_events_v2 to wai_app;
grant insert on public.observation_conflicts_v2 to wai_app;
grant select, insert on public.combat_reports_v2 to wai_app;
grant select, insert on public.spy_reports_v2 to wai_app;
grant select, insert on public.army_snapshots_v2 to wai_app;
grant select, insert on public.mine_snapshots_v2 to wai_app;
grant select, insert, update on public.player_knowledge_v2 to wai_app;
grant usage, select on sequence public.observation_conflicts_v2_id_seq to wai_app;
grant execute on function public.wai_ingest_v2(text, jsonb) to wai_app;
