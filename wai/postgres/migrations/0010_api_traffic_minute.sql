-- Short-lived global activity buckets for the admin sparklines.
create table wai_internal.api_traffic_minute (
  minute timestamptz not null,
  metric text not null check (metric in ('in', 'out', 'error', 'simulation', 'stats')),
  requests bigint not null default 0 check (requests >= 0),
  primary key (minute, metric)
);

grant select, insert, update, delete on wai_internal.api_traffic_minute to wai_app;
