-- Migration RC0.10 : état de connaissance affiché par le panneau global WAI.
-- Cette table n'est jamais exposée directement au userscript : seule l'Edge Function
-- waar-status, authentifiée par le jeton WAI, y accède avec le rôle serveur.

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
  constraint player_knowledge_v2_pkey primary key (player_id, alliance_key),
  constraint player_knowledge_v2_player_id_positive check (player_id > 0),
  constraint player_knowledge_v2_alliance_id_positive check (alliance_id is null or alliance_id > 0),
  constraint player_knowledge_v2_alliance_key_nonempty check (length(btrim(alliance_key)) > 0)
);

alter table public.player_knowledge_v2 enable row level security;
revoke all on table public.player_knowledge_v2 from anon, authenticated;

comment on table public.player_knowledge_v2 is
  'Dernière confirmation de chaque connaissance WAI, distincte des snapshots historiques.';
