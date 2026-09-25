import type { Database } from "./database.ts";
import type { QueryResultRow } from "pg";

interface ReportCountRow extends QueryResultRow { combat: string; spy: string }
interface DailyReportRow extends QueryResultRow { day: string; combat: string; spy: string; snapshots: string }
interface DailyTrafficRow extends QueryResultRow {
  day: string; incoming: string; outgoing: string; errors: string; simulation: string; estimate: string; stats: string
}
interface MinuteTrafficRow extends QueryResultRow {
  at: Date; incoming: string; outgoing: string; errors: string; simulation: string; estimate: string; stats: string
}
interface MinuteIngestionRow extends QueryResultRow {
  at: Date; combat: string; spy: string; snapshots: string
}

async function reports(database: Database, playerId: number | null, days: 7 | 30 | 90) {
  const where = playerId === null ? "" : "and source_player_id = $1";
  const values = playerId === null ? [] : [playerId];
  const totals = await database.query<ReportCountRow>(
    `select count(*) filter (where kind='combat')::text as combat,
            count(*) filter (where kind='spy')::text as spy
       from public.raw_events_v2 where kind in ('combat','spy') ${where}`, values);
  const daily = await database.query<DailyReportRow>(
    `with days as (
       select generate_series((clock_timestamp() at time zone 'UTC')::date - ${days - 1},
                              (clock_timestamp() at time zone 'UTC')::date, interval '1 day')::date as day
     ), counts as (
      select (created_at at time zone 'UTC')::date as day,
              count(*) filter (where kind='combat')::text as combat,
              count(*) filter (where kind='spy')::text as spy,
              count(*) filter (where kind in ('army','mine'))::text as snapshots
         from public.raw_events_v2
        where kind in ('combat','spy','army','mine')
          and created_at >= (((clock_timestamp() at time zone 'UTC')::date - ${days - 1})::timestamp at time zone 'UTC') ${where}
        group by 1
     )
     select to_char(days.day,'YYYY-MM-DD') as day,
            coalesce(counts.combat,'0') as combat, coalesce(counts.spy,'0') as spy,
            coalesce(counts.snapshots,'0') as snapshots
       from days left join counts using(day) order by days.day`, values);
  return {
    totals: { combat: Number(totals.rows[0]?.combat ?? 0), spy: Number(totals.rows[0]?.spy ?? 0) },
    daily: daily.rows.map(row => ({ day: row.day, combat: Number(row.combat),
      spy: Number(row.spy), snapshots: Number(row.snapshots) }))
  };
}

export async function adminOverview(database: Database, days: 7 | 30 | 90 = 30) {
  const reportData = await reports(database, null, days);
  const [minuteTraffic, minuteIngestions] = await Promise.all([
    database.query<MinuteTrafficRow>(
      `with minutes as (
         select generate_series(date_trunc('minute',clock_timestamp()) - interval '59 minutes',
                                date_trunc('minute',clock_timestamp()),interval '1 minute') as at
       ), counts as (
         select minute as at,
                coalesce(sum(requests) filter (where metric='in'),0)::text as incoming,
                coalesce(sum(requests) filter (where metric='out'),0)::text as outgoing,
                coalesce(sum(requests) filter (where metric='error'),0)::text as errors,
                coalesce(sum(requests) filter (where metric='simulation'),0)::text as simulation,
                coalesce(sum(requests) filter (where metric='estimate'),0)::text as estimate,
                coalesce(sum(requests) filter (where metric='stats'),0)::text as stats
           from wai_internal.api_traffic_minute
          where minute >= date_trunc('minute',clock_timestamp()) - interval '59 minutes'
          group by minute
       )
       select minutes.at,coalesce(counts.incoming,'0') as incoming,
              coalesce(counts.outgoing,'0') as outgoing,coalesce(counts.errors,'0') as errors,
              coalesce(counts.simulation,'0') as simulation,coalesce(counts.estimate,'0') as estimate,
              coalesce(counts.stats,'0') as stats
         from minutes left join counts using(at) order by minutes.at`),
    database.query<MinuteIngestionRow>(
      `with minutes as (
         select generate_series(date_trunc('minute',clock_timestamp()) - interval '59 minutes',
                                date_trunc('minute',clock_timestamp()),interval '1 minute') as at
       ), counts as (
         select date_trunc('minute',created_at) as at,
                count(*) filter (where kind='combat')::text as combat,
                count(*) filter (where kind='spy')::text as spy,
                count(*) filter (where kind in ('army','mine'))::text as snapshots
           from public.raw_events_v2
          where created_at >= date_trunc('minute',clock_timestamp()) - interval '59 minutes'
            and kind in ('combat','spy','army','mine')
          group by 1
       )
       select minutes.at,coalesce(counts.combat,'0') as combat,
              coalesce(counts.spy,'0') as spy,coalesce(counts.snapshots,'0') as snapshots
         from minutes left join counts using(at) order by minutes.at`)
  ]);
  const activityTraffic = minuteTraffic.rows.map(row => {
    const incoming=Number(row.incoming),outgoing=Number(row.outgoing),errors=Number(row.errors);
    return {at:row.at,total:incoming+outgoing+errors,in:incoming,out:outgoing,errors};
  });
  const activityServed = minuteTraffic.rows.map(row => ({at:row.at,
    simulation:Number(row.simulation),estimate:Number(row.estimate),stats:Number(row.stats)}));
  const activityIngestions = minuteIngestions.rows.map(row => ({at:row.at,
    combat:Number(row.combat),spy:Number(row.spy),snapshots:Number(row.snapshots)}));
  const traffic = await database.query<DailyTrafficRow>(
    `with days as (
       select generate_series((clock_timestamp() at time zone 'UTC')::date - ${days - 1},
                              (clock_timestamp() at time zone 'UTC')::date, interval '1 day')::date as day
     ), counts as (
       select day,
              coalesce(sum(requests) filter (where metric='in'),0)::text as incoming,
              coalesce(sum(requests) filter (where metric='out'),0)::text as outgoing,
              coalesce(sum(requests) filter (where metric='error'),0)::text as errors,
              coalesce(sum(requests) filter (where metric='simulation'),0)::text as simulation,
              coalesce(sum(requests) filter (where metric='estimate'),0)::text as estimate,
              coalesce(sum(requests) filter (where metric='stats'),0)::text as stats
         from wai_internal.api_traffic_daily
        where day >= (clock_timestamp() at time zone 'UTC')::date - ${days - 1}
        group by day
     )
     select to_char(days.day,'YYYY-MM-DD') as day,
            coalesce(counts.incoming,'0') as incoming, coalesce(counts.outgoing,'0') as outgoing,
            coalesce(counts.errors,'0') as errors, coalesce(counts.simulation,'0') as simulation,
            coalesce(counts.estimate,'0') as estimate,
            coalesce(counts.stats,'0') as stats
       from days left join counts using(day) order by days.day`);
  const trafficDaily = traffic.rows.map(row => {
    const incoming = Number(row.incoming), outgoing = Number(row.outgoing), errors = Number(row.errors);
    return { day: row.day, total: incoming + outgoing + errors,
      in: incoming, out: outgoing, errors };
  });
  const servedDaily = traffic.rows.map(row => ({ day: row.day,
    simulation: Number(row.simulation), estimate: Number(row.estimate), stats: Number(row.stats) }));
  const usage = await database.query<QueryResultRow & { installed: string; active: string; requests: string; recent_errors: boolean }>(
    `select (select count(distinct player_id) from wai_internal.installation_players)::text as installed,
            (select count(distinct player_id) from wai_internal.client_usage_daily
              where day >= (clock_timestamp() at time zone 'UTC')::date - 29)::text as active,
            (select coalesce(sum(requests),0) from wai_internal.client_usage_daily
              where day >= (clock_timestamp() at time zone 'UTC')::date - 29)::text as requests,
            (select coalesce(max(last_error_at) >= clock_timestamp() - interval '10 minutes',false)
               from wai_internal.api_traffic_daily where metric='error') as recent_errors`);
  return { ...reportData, days, traffic: trafficDaily, served: servedDaily,
    activity: {minutes:60,traffic:activityTraffic,ingestions:activityIngestions,served:activityServed},
    recentErrors10m: usage.rows[0]?.recent_errors === true, users: {
    installed: Number(usage.rows[0]?.installed ?? 0),
    active30: Number(usage.rows[0]?.active ?? 0),
    requests30: Number(usage.rows[0]?.requests ?? 0)
  } };
}

export async function adminPlayerActivity(database: Database, playerId: number, days: 7 | 30 | 90 = 30) {
  const reportData = await reports(database, playerId, days);
  const [identity, usage, versions, ips] = await Promise.all([
    database.query<QueryResultRow & { player_name: string | null; alliance_name: string | null; client_version: string | null; last_seen_at: Date | null }>(
      `select player_name, alliance_name, client_version, last_seen_at
         from public.player_knowledge_v2 where player_id=$1
        order by last_seen_at desc limit 1`, [playerId]),
    database.query<QueryResultRow & { day: string; status: string; ingest: string; accepted: string; first_seen_at: Date | null; last_seen_at: Date | null }>(
      `select to_char(day,'YYYY-MM-DD') as day,
              sum(requests) filter (where action='status')::text as status,
              sum(requests) filter (where action='ingest')::text as ingest,
              sum(accepted_events)::text as accepted,
              min(first_seen_at) as first_seen_at, max(last_seen_at) as last_seen_at
         from wai_internal.client_usage_daily where player_id=$1
        group by day order by day desc limit 90`, [playerId]),
    database.query<QueryResultRow & { client_version: string; first_seen_at: Date; last_seen_at: Date; requests: string }>(
      `select client_version,min(first_seen_at) first_seen_at,max(last_seen_at) last_seen_at,
              sum(requests)::text requests
         from wai_internal.client_usage_daily
        where player_id=$1 and client_version<>'inconnue'
        group by client_version order by last_seen_at desc limit 20`, [playerId]),
    database.query<QueryResultRow & { ip: string; first_seen_at: Date; last_seen_at: Date; requests: string }>(
      `select host(ip) as ip,min(first_seen_at) first_seen_at,max(last_seen_at) last_seen_at,
              sum(requests)::text requests
         from wai_internal.client_ip_daily
        where player_id=$1 and day >= (clock_timestamp() at time zone 'UTC')::date - 29
        group by ip order by last_seen_at desc limit 20`, [playerId])
  ]);
  const row = identity.rows[0];
  return { playerId, days, identity: row ? {
    name: row.player_name, alliance: row.alliance_name,
    clientVersion: row.client_version, lastSeenAt: row.last_seen_at
  } : null, ...reportData,
  usage: usage.rows.map(item => ({ day: item.day, status: Number(item.status ?? 0),
    ingest: Number(item.ingest ?? 0), accepted: Number(item.accepted ?? 0),
    firstSeenAt: item.first_seen_at, lastSeenAt: item.last_seen_at })),
  versions: versions.rows.map(item => ({ version: item.client_version, firstSeenAt: item.first_seen_at,
    lastSeenAt: item.last_seen_at, requests: Number(item.requests) })),
  ips: ips.rows.map(item => ({ ip: item.ip, firstSeenAt: item.first_seen_at,
    lastSeenAt: item.last_seen_at, requests: Number(item.requests) })) };
}
