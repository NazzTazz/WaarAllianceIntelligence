begin;
select plan(20);

select has_table('public', 'ingestion_credentials');
select has_table('public', 'ingestion_credential_scopes');
select has_table('public', 'raw_events_v2');
select has_table('public', 'observation_conflicts_v2');
select has_table('public', 'combat_reports_v2');
select has_table('public', 'spy_reports_v2');
select has_table('public', 'army_snapshots_v2');
select has_table('public', 'mine_snapshots_v2');
select has_table('public', 'player_knowledge_v2');

select is(
  (select relrowsecurity from pg_class where oid = 'public.ingestion_credentials'::regclass),
  true,
  'credentials have RLS enabled'
);
select is(
  (select relrowsecurity from pg_class where oid = 'public.ingestion_credential_scopes'::regclass),
  true,
  'credential scopes have RLS enabled'
);
select is((select relrowsecurity from pg_class where oid = 'public.raw_events_v2'::regclass), true, 'raw events have RLS enabled');
select is((select relrowsecurity from pg_class where oid = 'public.observation_conflicts_v2'::regclass), true, 'conflicts have RLS enabled');
select is((select relrowsecurity from pg_class where oid = 'public.combat_reports_v2'::regclass), true, 'combats have RLS enabled');
select is((select relrowsecurity from pg_class where oid = 'public.spy_reports_v2'::regclass), true, 'spies have RLS enabled');
select is((select relrowsecurity from pg_class where oid = 'public.army_snapshots_v2'::regclass), true, 'armies have RLS enabled');
select is((select relrowsecurity from pg_class where oid = 'public.mine_snapshots_v2'::regclass), true, 'mines have RLS enabled');
select is((select relrowsecurity from pg_class where oid = 'public.player_knowledge_v2'::regclass), true, 'knowledge has RLS enabled');

select is(
  (select count(*)::integer from information_schema.role_table_grants
     where table_schema = 'public'
     and table_name in ('ingestion_credentials','ingestion_credential_scopes','raw_events_v2','observation_conflicts_v2','combat_reports_v2','spy_reports_v2','army_snapshots_v2','mine_snapshots_v2','player_knowledge_v2')
     and grantee in ('anon','authenticated')),
  0,
  'browser roles have no direct table grants'
);

select has_function('public', 'wai_ingest_v2', array['text', 'jsonb']);

select * from finish();
rollback;
