\set ON_ERROR_STOP on
set timezone = 'UTC';
begin;

create temporary table wai_expected_manifest (
  table_name text primary key,
  row_count bigint not null,
  checksum text not null
) on commit drop;

\copy wai_expected_manifest (table_name, row_count, checksum) from '/migration/source-manifest.csv' with (format csv, null '\N')

\copy public.ingestion_credentials (token_hash, active, created_at, last_used_at) from '/migration/ingestion_credentials.csv' with (format csv, null '\N')
\copy public.ingestion_credential_scopes (token_hash, source_player_id, alliance_key, active, created_at) from '/migration/ingestion_credential_scopes.csv' with (format csv, null '\N')
\copy public.raw_events_v2 (event_id, kind, report_id, source_player_id, source_player_name, source_alliance_id, source_alliance_name, alliance_key, occurred_at, observed_at, payload, created_at) from '/migration/raw_events_v2.csv' with (format csv, null '\N')
\copy public.combat_reports_v2 (source_player_id, report_id, event_id, alliance_key, occurred_at, observed_at, direction, attaquant, attaquant_id, defenseur, defenseur_id, resultat_source, vainqueur, perdant, butin_or, glwaare, cranes_affiches, pertes_attaquant_soldats, pertes_attaquant_lanciers, pertes_attaquant_archers, pertes_attaquant_chevaliers, pertes_defenseur_soldats, pertes_defenseur_lanciers, pertes_defenseur_archers, pertes_defenseur_chevaliers) from '/migration/combat_reports_v2.csv' with (format csv, null '\N')
\copy public.spy_reports_v2 (source_player_id, report_id, event_id, alliance_key, occurred_at, observed_at, cible, cible_id, or_cible, population, glwaare, moral) from '/migration/spy_reports_v2.csv' with (format csv, null '\N')
\copy public.army_snapshots_v2 (event_id, source_player_id, alliance_key, observed_at, or_disponible, glwaare, soldats, lanciers, archers, chevaliers, attaque, defense, moral, boosted, barracks_level, barracks_multiplier) from '/migration/army_snapshots_v2.csv' with (format csv, null '\N')
\copy public.mine_snapshots_v2 (event_id, source_player_id, alliance_key, observed_at, or_disponible, glwaare, niveau, production_h, taxes, niveau_suivant, cout_suivant, glwaare_requise, production_suivante_h, prisonniers, production_prisonniers_h, pertes_prisonniers_h, coffre_contenu, coffre_protection_niveau, coffre_or_protege) from '/migration/mine_snapshots_v2.csv' with (format csv, null '\N')
\copy public.observation_conflicts_v2 (id, event_id, source_player_id, alliance_key, existing_payload, received_payload, received_at) from '/migration/observation_conflicts_v2.csv' with (format csv, null '\N')
\copy public.player_knowledge_v2 (player_id, alliance_key, player_name, alliance_id, alliance_name, identity_confirmed_at, alliance_confirmed_at, army_confirmed_at, army_fingerprint, client_version, last_seen_at) from '/migration/player_knowledge_v2.csv' with (format csv, null '\N')

create temporary table wai_actual_manifest on commit drop as
  select 'ingestion_credentials'::text as table_name, count(*)::bigint as row_count,
         md5(coalesce(string_agg(md5(to_jsonb(r)::text), '' order by token_hash), '')) as checksum
  from (select token_hash, active, created_at, last_used_at from public.ingestion_credentials) r
  union all
  select 'ingestion_credential_scopes', count(*)::bigint,
         md5(coalesce(string_agg(md5(to_jsonb(r)::text), '' order by token_hash, source_player_id, alliance_key), ''))
  from (select token_hash, source_player_id, alliance_key, active, created_at from public.ingestion_credential_scopes) r
  union all
  select 'raw_events_v2', count(*)::bigint,
         md5(coalesce(string_agg(md5(to_jsonb(r)::text), '' order by event_id), ''))
  from (select event_id, kind, report_id, source_player_id, source_player_name, source_alliance_id, source_alliance_name, alliance_key, occurred_at, observed_at, payload, created_at from public.raw_events_v2) r
  union all
  select 'combat_reports_v2', count(*)::bigint,
         md5(coalesce(string_agg(md5(to_jsonb(r)::text), '' order by source_player_id, report_id), ''))
  from (select source_player_id, report_id, event_id, alliance_key, occurred_at, observed_at, direction, attaquant, attaquant_id, defenseur, defenseur_id, resultat_source, vainqueur, perdant, butin_or, glwaare, cranes_affiches, pertes_attaquant_soldats, pertes_attaquant_lanciers, pertes_attaquant_archers, pertes_attaquant_chevaliers, pertes_defenseur_soldats, pertes_defenseur_lanciers, pertes_defenseur_archers, pertes_defenseur_chevaliers from public.combat_reports_v2) r
  union all
  select 'spy_reports_v2', count(*)::bigint,
         md5(coalesce(string_agg(md5(to_jsonb(r)::text), '' order by source_player_id, report_id), ''))
  from (select source_player_id, report_id, event_id, alliance_key, occurred_at, observed_at, cible, cible_id, or_cible, population, glwaare, moral from public.spy_reports_v2) r
  union all
  select 'army_snapshots_v2', count(*)::bigint,
         md5(coalesce(string_agg(md5(to_jsonb(r)::text), '' order by event_id), ''))
  from (select event_id, source_player_id, alliance_key, observed_at, or_disponible, glwaare, soldats, lanciers, archers, chevaliers, attaque, defense, moral, boosted, barracks_level, barracks_multiplier from public.army_snapshots_v2) r
  union all
  select 'mine_snapshots_v2', count(*)::bigint,
         md5(coalesce(string_agg(md5(to_jsonb(r)::text), '' order by event_id), ''))
  from (select event_id, source_player_id, alliance_key, observed_at, or_disponible, glwaare, niveau, production_h, taxes, niveau_suivant, cout_suivant, glwaare_requise, production_suivante_h, prisonniers, production_prisonniers_h, pertes_prisonniers_h, coffre_contenu, coffre_protection_niveau, coffre_or_protege from public.mine_snapshots_v2) r
  union all
  select 'observation_conflicts_v2', count(*)::bigint,
         md5(coalesce(string_agg(md5(to_jsonb(r)::text), '' order by id), ''))
  from (select id, event_id, source_player_id, alliance_key, existing_payload, received_payload, received_at from public.observation_conflicts_v2) r
  union all
  select 'player_knowledge_v2', count(*)::bigint,
         md5(coalesce(string_agg(md5(to_jsonb(r)::text), '' order by player_id, alliance_key), ''))
  from (select player_id, alliance_key, player_name, alliance_id, alliance_name, identity_confirmed_at, alliance_confirmed_at, army_confirmed_at, army_fingerprint, client_version, last_seen_at from public.player_knowledge_v2) r;

do $$
declare
  differences text;
begin
  select string_agg(
    format('%s expected=(%s,%s) actual=(%s,%s)',
      coalesce(e.table_name, a.table_name), e.row_count, e.checksum, a.row_count, a.checksum),
    E'\n' order by coalesce(e.table_name, a.table_name)
  ) into differences
  from wai_expected_manifest e
  full join wai_actual_manifest a using (table_name)
  where e.table_name is null
     or a.table_name is null
     or e.row_count <> a.row_count
     or e.checksum <> a.checksum;

  if differences is not null then
    raise exception 'Supabase/PostgreSQL parity mismatch:%', E'\n' || differences;
  end if;
end
$$;

select setval(
  pg_get_serial_sequence('public.observation_conflicts_v2', 'id'),
  coalesce((select max(id) from public.observation_conflicts_v2), 1),
  exists (select 1 from public.observation_conflicts_v2)
);

analyze public.ingestion_credentials;
analyze public.ingestion_credential_scopes;
analyze public.raw_events_v2;
analyze public.combat_reports_v2;
analyze public.spy_reports_v2;
analyze public.army_snapshots_v2;
analyze public.mine_snapshots_v2;
analyze public.observation_conflicts_v2;
analyze public.player_knowledge_v2;

select table_name, row_count, checksum
from wai_actual_manifest
order by table_name;

commit;
