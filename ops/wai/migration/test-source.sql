\set ON_ERROR_STOP on

create table public.ingestion_credentials (
  account_id bigint primary key,
  account_name text not null,
  token_hash text not null unique,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
create table public.ingestion_credential_scopes (
  token_hash text not null,
  source_player_id bigint not null,
  alliance_key text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create table public.raw_events_v2 (
  event_id text primary key,
  kind text not null,
  report_id bigint,
  source_player_id bigint not null,
  source_player_name text not null,
  source_alliance_id bigint,
  source_alliance_name text,
  alliance_key text,
  occurred_at text,
  observed_at timestamptz not null,
  payload jsonb not null,
  received_at timestamptz not null default now()
);
create table public.combat_reports_v2 (
  source_player_id bigint not null, report_id bigint not null, event_id text not null,
  alliance_key text, occurred_at text, observed_at timestamptz not null,
  direction text not null, attaquant text not null, attaquant_id bigint,
  defenseur text not null, defenseur_id bigint, resultat_source text not null,
  vainqueur text, perdant text, butin_or integer not null, glwaare integer not null,
  cranes_affiches integer not null, pertes_attaquant_soldats integer not null,
  pertes_attaquant_lanciers integer not null, pertes_attaquant_archers integer not null,
  pertes_attaquant_chevaliers integer not null, pertes_defenseur_soldats integer not null,
  pertes_defenseur_lanciers integer not null, pertes_defenseur_archers integer not null,
  pertes_defenseur_chevaliers integer not null
);
create table public.spy_reports_v2 (
  source_player_id bigint not null, report_id bigint not null, event_id text not null,
  alliance_key text, occurred_at text, observed_at timestamptz not null,
  cible text not null, cible_id bigint, or_cible integer not null,
  population integer not null, glwaare integer not null, moral text
);
create table public.army_snapshots_v2 (
  event_id text primary key, source_player_id bigint not null, alliance_key text,
  observed_at timestamptz not null, or_disponible integer, glwaare integer,
  soldats integer not null, lanciers integer not null, archers integer not null,
  chevaliers integer not null, attaque integer, defense integer, moral integer
);
create table public.mine_snapshots_v2 (
  event_id text primary key, source_player_id bigint not null, alliance_key text,
  observed_at timestamptz not null, or_disponible integer, glwaare integer,
  niveau integer not null, production_h integer, taxes integer, niveau_suivant integer,
  cout_suivant integer, glwaare_requise integer, production_suivante_h integer,
  prisonniers integer, production_prisonniers_h integer, pertes_prisonniers_h integer,
  coffre_contenu integer, coffre_protection_niveau integer, coffre_or_protege integer
);
create table public.observation_conflicts_v2 (
  id bigint primary key, event_id text not null, source_player_id bigint not null,
  alliance_key text, existing_payload jsonb not null, received_payload jsonb not null,
  received_at timestamptz not null default now()
);
create table public.player_knowledge_v2 (
  player_id bigint not null, alliance_key text not null, player_name text not null,
  alliance_id bigint, alliance_name text, identity_confirmed_at timestamptz,
  alliance_confirmed_at timestamptz, army_confirmed_at timestamptz,
  army_fingerprint text, client_version text not null,
  last_seen_at timestamptz not null default now()
);

insert into public.ingestion_credentials
values (958, 'Fixture', repeat('a', 64), true, '2026-08-15T12:00:00Z', '2026-08-15T12:01:00Z');
insert into public.ingestion_credential_scopes
values (repeat('a', 64), 958, 'id:42', true, '2026-08-15T12:00:00Z');

insert into public.raw_events_v2 values
  ('958:combat:1', 'combat', 1, 958, 'Nazz', 42, 'Les « Tests »', 'id:42', '15/08/2026 12:00:00', '2026-08-15T12:00:01Z', '{"note":"ligne 1\nligne 2"}', '2026-08-15T12:00:02Z'),
  ('958:spy:2', 'spy', 2, 958, 'Nazz', 42, 'Les « Tests »', 'id:42', null, '2026-08-15T12:01:01Z', '{"gold":123}', '2026-08-15T12:01:02Z'),
  ('958:army:3', 'army', null, 958, 'Nazz', 42, 'Les « Tests »', 'id:42', null, '2026-08-15T12:02:01Z', '{"soldats":10}', '2026-08-15T12:02:02Z'),
  ('958:mine:4', 'mine', null, 958, 'Nazz', 42, 'Les « Tests »', 'id:42', null, '2026-08-15T12:03:01Z', '{"niveau":5}', '2026-08-15T12:03:02Z');

insert into public.combat_reports_v2 values
  (958, 1, '958:combat:1', 'id:42', '15/08/2026 12:00:00', '2026-08-15T12:00:01Z',
   'offensive', 'Nazz', 958, 'Cible', 1001, 'victoire', 'Nazz', 'Cible',
   100, 2, 1, 1, 2, 3, 4, 5, 6, 7, 8);
insert into public.spy_reports_v2 values
  (958, 2, '958:spy:2', 'id:42', null, '2026-08-15T12:01:01Z',
   'Cible, avec virgule', 1001, 123, 456, 7, 'excellent');
insert into public.army_snapshots_v2 values
  ('958:army:3', 958, 'id:42', '2026-08-15T12:02:01Z', 1000, 20,
   10, 11, 12, 13, 140, 150, 100);
insert into public.mine_snapshots_v2 values
  ('958:mine:4', 958, 'id:42', '2026-08-15T12:03:01Z', 1000, 20,
   5, 100, 10, 6, 200, 30, 120, 4, 40, 1, 500, 2, 300);
insert into public.observation_conflicts_v2 values
  (7, '958:spy:2', 958, 'id:42', '{"gold":123}', '{"gold":124}', '2026-08-15T12:04:00Z');
insert into public.player_knowledge_v2 values
  (1001, 'id:42', 'Cible', 42, 'Les « Tests »', '2026-08-15T12:00:00Z',
   '2026-08-15T12:00:00Z', null, null, '3.0.0-rc.15', '2026-08-15T12:04:00Z');
