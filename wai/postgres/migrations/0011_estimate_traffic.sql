-- Keep historical simulation counts while recording the new estimate endpoint separately.
alter table wai_internal.api_traffic_daily
  drop constraint api_traffic_daily_metric_check,
  add constraint api_traffic_daily_metric_check
    check (metric in ('in', 'out', 'error', 'simulation', 'estimate', 'stats'));

alter table wai_internal.api_traffic_minute
  drop constraint api_traffic_minute_metric_check,
  add constraint api_traffic_minute_metric_check
    check (metric in ('in', 'out', 'error', 'simulation', 'estimate', 'stats'));
