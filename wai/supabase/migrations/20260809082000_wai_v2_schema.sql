-- Reproducible WAI v2 schema. Edge Functions are the only application access path.

create table if not exists public.ingestion_credentials (
  token_hash text primary key,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  constraint ingestion_credentials_hash_format check (token_hash ~ '^[0-9a-f]{64}$')
);

create table if not exists public.raw_events_v2 (
  event_id text primary key,
  kind text not null check (kind in ('combat', 'spy', 'army', 'mine')),
  report_id bigint,
  source_player_id bigint not null check (source_player_id > 0),
  source_player_name text not null,
  source_alliance_id bigint check (source_alliance_id is null or source_alliance_id > 0),
  source_alliance_name text,
  alliance_key text not null check (length(btrim(alliance_key)) > 0),
  occurred_at text,
  observed_at timestamptz not null,
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  created_at timestamptz not null default now()
);

create table if not exists public.observation_conflicts_v2 (
  id bigint generated always as identity primary key,
  event_id text not null,
  source_player_id bigint not null check (source_player_id > 0),
  alliance_key text not null check (length(btrim(alliance_key)) > 0),
  existing_payload jsonb not null,
  received_payload jsonb not null,
  received_at timestamptz not null default now()
);

create table if not exists public.combat_reports_v2 (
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

create table if not exists public.spy_reports_v2 (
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

create table if not exists public.army_snapshots_v2 (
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
  moral bigint
);

create table if not exists public.mine_snapshots_v2 (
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

create table if not exists public.player_knowledge_v2 (
  player_id bigint not null,
  alliance_key text not null,
  player_name text not null,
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
create index if not exists raw_events_v2_alliance_observed_idx on public.raw_events_v2 (alliance_key, observed_at desc);
create index if not exists conflicts_v2_event_idx on public.observation_conflicts_v2 (event_id, received_at desc);
create index if not exists combat_v2_alliance_observed_idx on public.combat_reports_v2 (alliance_key, observed_at desc);
create index if not exists combat_v2_attacker_idx on public.combat_reports_v2 (alliance_key, attaquant_id, report_id desc);
create index if not exists combat_v2_defender_idx on public.combat_reports_v2 (alliance_key, defenseur_id, report_id desc);
create index if not exists spy_v2_target_idx on public.spy_reports_v2 (alliance_key, cible_id, report_id desc);
create index if not exists army_v2_player_observed_idx on public.army_snapshots_v2 (source_player_id, observed_at desc);
create index if not exists mine_v2_player_observed_idx on public.mine_snapshots_v2 (source_player_id, observed_at desc);

alter table public.ingestion_credentials enable row level security;
alter table public.raw_events_v2 enable row level security;
alter table public.observation_conflicts_v2 enable row level security;
alter table public.combat_reports_v2 enable row level security;
alter table public.spy_reports_v2 enable row level security;
alter table public.army_snapshots_v2 enable row level security;
alter table public.mine_snapshots_v2 enable row level security;
alter table public.player_knowledge_v2 enable row level security;

revoke all on table public.ingestion_credentials from anon, authenticated;
revoke all on table public.raw_events_v2 from anon, authenticated;
revoke all on table public.observation_conflicts_v2 from anon, authenticated;
revoke all on table public.combat_reports_v2 from anon, authenticated;
revoke all on table public.spy_reports_v2 from anon, authenticated;
revoke all on table public.army_snapshots_v2 from anon, authenticated;
revoke all on table public.mine_snapshots_v2 from anon, authenticated;
revoke all on table public.player_knowledge_v2 from anon, authenticated;

comment on table public.ingestion_credentials is 'SHA-256 hashes of shared WAI access tokens; raw tokens are never stored.';
comment on table public.observation_conflicts_v2 is 'Quarantine for divergent observations; conflicts never overwrite accepted events.';
comment on table public.player_knowledge_v2 is 'Latest WAI knowledge confirmations, separate from historical snapshots.';
