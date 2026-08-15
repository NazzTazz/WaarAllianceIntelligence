\set ON_ERROR_STOP on
set timezone = 'UTC';
begin transaction isolation level repeatable read read only;

\copy (select token_hash, active, created_at, last_used_at from public.ingestion_credentials order by token_hash) to '/migration/ingestion_credentials.csv' with (format csv, null '\N', force_quote *)
\copy (select token_hash, source_player_id, alliance_key, active, created_at from public.ingestion_credential_scopes order by token_hash, source_player_id, alliance_key) to '/migration/ingestion_credential_scopes.csv' with (format csv, null '\N', force_quote *)
\copy (select event_id, kind, report_id, source_player_id, source_player_name, source_alliance_id, source_alliance_name, alliance_key, occurred_at, observed_at, payload, received_at as created_at from public.raw_events_v2 order by event_id) to '/migration/raw_events_v2.csv' with (format csv, null '\N', force_quote *)
\copy (select source_player_id, report_id, event_id, alliance_key, occurred_at, observed_at, direction, attaquant, attaquant_id, defenseur, defenseur_id, resultat_source, vainqueur, perdant, butin_or, glwaare, cranes_affiches, pertes_attaquant_soldats, pertes_attaquant_lanciers, pertes_attaquant_archers, pertes_attaquant_chevaliers, pertes_defenseur_soldats, pertes_defenseur_lanciers, pertes_defenseur_archers, pertes_defenseur_chevaliers from public.combat_reports_v2 order by source_player_id, report_id) to '/migration/combat_reports_v2.csv' with (format csv, null '\N', force_quote *)
\copy (select source_player_id, report_id, event_id, alliance_key, occurred_at, observed_at, cible, cible_id, or_cible, population, glwaare, moral from public.spy_reports_v2 order by source_player_id, report_id) to '/migration/spy_reports_v2.csv' with (format csv, null '\N', force_quote *)
\copy (select event_id, source_player_id, alliance_key, observed_at, or_disponible, glwaare, soldats, lanciers, archers, chevaliers, attaque, defense, moral, false as boosted, null::bigint as barracks_level, 1::numeric(8,4) as barracks_multiplier from public.army_snapshots_v2 order by event_id) to '/migration/army_snapshots_v2.csv' with (format csv, null '\N', force_quote *)
\copy (select event_id, source_player_id, alliance_key, observed_at, or_disponible, glwaare, niveau, production_h, taxes, niveau_suivant, cout_suivant, glwaare_requise, production_suivante_h, prisonniers, production_prisonniers_h, pertes_prisonniers_h, coffre_contenu, coffre_protection_niveau, coffre_or_protege from public.mine_snapshots_v2 order by event_id) to '/migration/mine_snapshots_v2.csv' with (format csv, null '\N', force_quote *)
\copy (select id, event_id, source_player_id, alliance_key, existing_payload, received_payload, received_at from public.observation_conflicts_v2 order by id) to '/migration/observation_conflicts_v2.csv' with (format csv, null '\N', force_quote *)
\copy (select player_id, alliance_key, player_name, alliance_id, alliance_name, identity_confirmed_at, alliance_confirmed_at, army_confirmed_at, army_fingerprint, client_version, last_seen_at from public.player_knowledge_v2 order by player_id, alliance_key) to '/migration/player_knowledge_v2.csv' with (format csv, null '\N', force_quote *)

\pset format csv
\pset tuples_only on
\o /migration/source-manifest.csv
select * from (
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
  from (select event_id, kind, report_id, source_player_id, source_player_name, source_alliance_id, source_alliance_name, alliance_key, occurred_at, observed_at, payload, received_at as created_at from public.raw_events_v2) r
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
  from (select event_id, source_player_id, alliance_key, observed_at, or_disponible, glwaare, soldats, lanciers, archers, chevaliers, attaque, defense, moral, false as boosted, null::bigint as barracks_level, 1::numeric(8,4) as barracks_multiplier from public.army_snapshots_v2) r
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
  from (select player_id, alliance_key, player_name, alliance_id, alliance_name, identity_confirmed_at, alliance_confirmed_at, army_confirmed_at, army_fingerprint, client_version, last_seen_at from public.player_knowledge_v2) r
  order by table_name
) manifest;
\o
\pset format aligned
\pset tuples_only off

commit;
