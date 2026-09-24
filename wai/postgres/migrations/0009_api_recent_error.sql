-- Record only the time of the latest API error for the admin dashboard indicator.
alter table wai_internal.api_traffic_daily
  add column last_error_at timestamptz;
