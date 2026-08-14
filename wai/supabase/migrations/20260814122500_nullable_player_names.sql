-- Player IDs are authoritative. Display names may be absent until Waar exposes
-- one on a page or WAI recovers one from prior observations.

alter table public.raw_events_v2
  alter column source_player_name drop not null;

alter table public.player_knowledge_v2
  alter column player_name drop not null;

-- Remove labels fabricated by older clients without rewriting genuine history.
update public.raw_events_v2
set source_player_name = null
where btrim(source_player_name) ~* '^Joueur[[:space:]]+[0-9]+$';

update public.player_knowledge_v2
set player_name = null
where btrim(player_name) ~* '^Joueur[[:space:]]+[0-9]+$';

comment on column public.raw_events_v2.source_player_name is
  'Optional display metadata; source_player_id is the authoritative identity.';

comment on column public.player_knowledge_v2.player_name is
  'Latest real display name observed for the player, or null when unknown.';
