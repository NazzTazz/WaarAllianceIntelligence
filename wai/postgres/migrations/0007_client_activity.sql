-- Daily usage survives IP expiry; full addresses are retained for 30 UTC days.
create table wai_internal.client_usage_daily (
  day date not null,
  player_id bigint not null check (player_id between 1 and 9007199254740991),
  action text not null check (action in ('status', 'ingest')),
  client_version text not null check (length(client_version) between 1 and 40),
  requests bigint not null default 0 check (requests >= 0),
  accepted_events bigint not null default 0 check (accepted_events >= 0),
  first_seen_at timestamptz not null,
  last_seen_at timestamptz not null,
  primary key (day, player_id, action, client_version)
);
create index client_usage_daily_player_day on wai_internal.client_usage_daily(player_id, day desc);

create table wai_internal.client_ip_daily (
  day date not null,
  player_id bigint not null check (player_id between 1 and 9007199254740991),
  ip inet not null,
  requests bigint not null default 0 check (requests >= 0),
  first_seen_at timestamptz not null,
  last_seen_at timestamptz not null,
  primary key (day, player_id, ip)
);
create index client_ip_daily_player_day on wai_internal.client_ip_daily(player_id, day desc);
create index raw_events_v2_reports_created on public.raw_events_v2(created_at desc, kind)
  where kind in ('combat', 'spy');
create index raw_events_v2_player_created on public.raw_events_v2(source_player_id, created_at desc);

grant select, insert, update on wai_internal.client_usage_daily, wai_internal.client_ip_daily to wai_app;
grant delete on wai_internal.client_ip_daily to wai_app;
