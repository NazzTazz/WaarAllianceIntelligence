#!/usr/bin/env bash
set -Eeuo pipefail

[[ ${EUID:-$(id -u)} -eq 0 ]] || { echo "read-player-strategy.sh must run as root" >&2; exit 1; }
[[ $# -eq 1 && $1 =~ ^[0-9]+$ ]] || { echo "Usage: read-player-strategy.sh <player_id>" >&2; exit 1; }

player_id=$1
current=/opt/wai/current
[[ -L "$current" ]] || { echo "WAI current release is missing" >&2; exit 1; }
release_sha=$(cat "$current/.wai-release-sha")
[[ "$release_sha" =~ ^[0-9a-f]{40}$ ]] || { echo "Invalid active release SHA" >&2; exit 1; }

export WAI_API_IMAGE="wai-api:$release_sha"
export WAI_SECRETS_DIR=/opt/wai/secrets
compose_file="$current/ops/wai/compose.yaml"

docker compose -f "$compose_file" exec -T postgres sh -ceu '
  export PGPASSWORD="$(cat /run/secrets/postgres_password)"
  exec psql -X -qAt -v ON_ERROR_STOP=1 -v player_id="$1" -U wai_migrator -d wai
' sh "$player_id" <<'SQL'
begin transaction read only;

with
snapshots as (
  select
    observed_at,
    alliance_key,
    or_disponible,
    glwaare,
    soldats,
    lanciers,
    archers,
    chevaliers,
    soldats + lanciers + archers + chevaliers as total_units,
    attaque,
    defense,
    moral,
    boosted,
    barracks_level,
    barracks_multiplier,
    case
      when soldats + lanciers + archers + chevaliers = 0 then 0
      else chevaliers::double precision / (soldats + lanciers + archers + chevaliers)
    end as knight_ratio,
    case
      when soldats + lanciers + archers + chevaliers = 0 then 0
      else lanciers::double precision / (soldats + lanciers + archers + chevaliers)
    end as lancer_ratio
  from public.army_snapshots_v2
  where source_player_id = :'player_id'::bigint
),
latest_snapshot as (
  select
    *,
    floor(greatest(0::double precision, (knight_ratio - 0.25) / 0.05))::integer as bonus_outgoing,
    floor(greatest(0::double precision, (lancer_ratio - 0.25) / 0.05))::integer as bonus_incoming
  from snapshots
  order by observed_at desc
  limit 1
),
personal_combats as (
  select distinct on (report_id)
    report_id,
    observed_at,
    alliance_key,
    direction,
    attaquant,
    attaquant_id,
    defenseur,
    defenseur_id,
    resultat_source,
    vainqueur,
    perdant,
    butin_or,
    glwaare,
    pertes_attaquant_soldats,
    pertes_attaquant_lanciers,
    pertes_attaquant_archers,
    pertes_attaquant_chevaliers,
    pertes_defenseur_soldats,
    pertes_defenseur_lanciers,
    pertes_defenseur_archers,
    pertes_defenseur_chevaliers
  from public.combat_reports_v2
  where source_player_id = :'player_id'::bigint
    and observed_at >= now() - interval '28 days'
  order by report_id, observed_at desc
),
hourly as (
  select
    date_trunc('hour', observed_at at time zone 'Europe/Paris') as hour_local,
    count(*) filter (where attaquant_id = :'player_id'::bigint) as outgoing,
    count(*) filter (where defenseur_id = :'player_id'::bigint) as incoming,
    sum(butin_or) filter (where attaquant_id = :'player_id'::bigint) as loot,
    sum(
      pertes_attaquant_soldats + pertes_attaquant_lanciers
      + pertes_attaquant_archers + pertes_attaquant_chevaliers
    ) filter (where attaquant_id = :'player_id'::bigint) as outgoing_losses,
    sum(
      pertes_defenseur_soldats + pertes_defenseur_lanciers
      + pertes_defenseur_archers + pertes_defenseur_chevaliers
    ) filter (where defenseur_id = :'player_id'::bigint) as incoming_losses
  from personal_combats
  group by 1
),
daily as (
  select
    (observed_at at time zone 'Europe/Paris')::date as day_local,
    count(*) filter (where attaquant_id = :'player_id'::bigint) as outgoing,
    count(*) filter (where defenseur_id = :'player_id'::bigint) as incoming,
    sum(butin_or) filter (where attaquant_id = :'player_id'::bigint) as loot
  from personal_combats
  group by 1
),
opponents as (
  select
    case when attaquant_id = :'player_id'::bigint then defenseur else attaquant end as opponent,
    case when attaquant_id = :'player_id'::bigint then defenseur_id else attaquant_id end as opponent_id,
    count(*) filter (where attaquant_id = :'player_id'::bigint) as outgoing,
    count(*) filter (where defenseur_id = :'player_id'::bigint) as incoming,
    sum(butin_or) filter (where attaquant_id = :'player_id'::bigint) as loot
  from personal_combats
  group by 1, 2
)
select jsonb_pretty(jsonb_build_object(
  'generated_at', now(),
  'player_id', :'player_id'::bigint,
  'latest_snapshot', (
    select to_jsonb(x)
    from (
      select
        observed_at,
        alliance_key,
        or_disponible,
        glwaare,
        soldats,
        lanciers,
        archers,
        chevaliers,
        total_units,
        round((lancer_ratio * 100)::numeric, 4) as lancer_percent,
        round((knight_ratio * 100)::numeric, 4) as knight_percent,
        attaque,
        defense,
        moral,
        boosted,
        barracks_level,
        barracks_multiplier,
        bonus_outgoing,
        9 + bonus_outgoing as outgoing_slots_default,
        bonus_incoming,
        3 + bonus_incoming as incoming_slots_default
      from latest_snapshot
    ) x
  ),
  'snapshot_count', (select count(*) from snapshots),
  'recent_snapshots', coalesce((
    select jsonb_agg(to_jsonb(x) order by observed_at)
    from (
      select
        observed_at,
        soldats,
        lanciers,
        archers,
        chevaliers,
        attaque,
        defense,
        moral,
        boosted,
        barracks_level,
        barracks_multiplier
      from snapshots
      order by observed_at desc
      limit 100
    ) x
  ), '[]'::jsonb),
  'combat_summary_28d', jsonb_build_object(
    'total', (select count(*) from personal_combats),
    'outgoing', (select count(*) from personal_combats where attaquant_id = :'player_id'::bigint),
    'incoming', (select count(*) from personal_combats where defenseur_id = :'player_id'::bigint),
    'active_outgoing_hours', (select count(*) from hourly where outgoing > 0),
    'active_incoming_hours', (select count(*) from hourly where incoming > 0),
    'max_outgoing_per_hour', coalesce((select max(outgoing) from hourly), 0),
    'max_incoming_per_hour', coalesce((select max(incoming) from hourly), 0),
    'avg_outgoing_per_active_hour', coalesce((select round(avg(outgoing)::numeric, 3) from hourly where outgoing > 0), 0),
    'avg_incoming_per_active_hour', coalesce((select round(avg(incoming)::numeric, 3) from hourly where incoming > 0), 0),
    'p90_outgoing_per_active_hour', coalesce((select percentile_disc(0.90) within group (order by outgoing) from hourly where outgoing > 0), 0),
    'p90_incoming_per_active_hour', coalesce((select percentile_disc(0.90) within group (order by incoming) from hourly where incoming > 0), 0),
    'loot', coalesce((select sum(butin_or) from personal_combats where attaquant_id = :'player_id'::bigint), 0),
    'outgoing_losses', coalesce((
      select sum(
        pertes_attaquant_soldats + pertes_attaquant_lanciers
        + pertes_attaquant_archers + pertes_attaquant_chevaliers
      ) from personal_combats where attaquant_id = :'player_id'::bigint
    ), 0),
    'incoming_losses', coalesce((
      select sum(
        pertes_defenseur_soldats + pertes_defenseur_lanciers
        + pertes_defenseur_archers + pertes_defenseur_chevaliers
      ) from personal_combats where defenseur_id = :'player_id'::bigint
    ), 0)
  ),
  'hourly_combats_28d', coalesce((
    select jsonb_agg(to_jsonb(x) order by hour_local)
    from (
      select hour_local, outgoing, incoming, loot, outgoing_losses, incoming_losses
      from hourly
      order by hour_local
    ) x
  ), '[]'::jsonb),
  'daily_combats_28d', coalesce((
    select jsonb_agg(to_jsonb(x) order by day_local)
    from (
      select day_local, outgoing, incoming, loot
      from daily
      order by day_local
    ) x
  ), '[]'::jsonb),
  'top_opponents_28d', coalesce((
    select jsonb_agg(to_jsonb(x) order by total desc, opponent)
    from (
      select opponent, opponent_id, outgoing, incoming, loot, outgoing + incoming as total
      from opponents
      order by total desc, opponent
      limit 25
    ) x
  ), '[]'::jsonb),
  'recent_combats', coalesce((
    select jsonb_agg(to_jsonb(x) order by observed_at)
    from (
      select
        report_id,
        observed_at,
        case when attaquant_id = :'player_id'::bigint then 'outgoing' else 'incoming' end as role,
        attaquant,
        attaquant_id,
        defenseur,
        defenseur_id,
        resultat_source,
        vainqueur,
        perdant,
        butin_or,
        glwaare,
        case
          when attaquant_id = :'player_id'::bigint then
            pertes_attaquant_soldats + pertes_attaquant_lanciers
            + pertes_attaquant_archers + pertes_attaquant_chevaliers
          else
            pertes_defenseur_soldats + pertes_defenseur_lanciers
            + pertes_defenseur_archers + pertes_defenseur_chevaliers
        end as own_losses
      from personal_combats
      order by observed_at desc
      limit 250
    ) x
  ), '[]'::jsonb)
));

rollback;
SQL
