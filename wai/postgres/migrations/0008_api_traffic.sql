-- Aggregate API traffic without retaining paths, request bodies or unauthenticated identities.
create table wai_internal.api_traffic_daily (
  day date not null,
  metric text not null check (metric in ('in', 'out', 'error', 'simulation', 'stats')),
  requests bigint not null default 0 check (requests >= 0),
  primary key (day, metric)
);

grant select, insert, update on wai_internal.api_traffic_daily to wai_app;
