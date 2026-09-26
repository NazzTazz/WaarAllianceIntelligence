-- Operations: prospective observations, durable acquisition evidence and bounded diagnostics.
create table wai_internal.operations_coverage (
  singleton boolean primary key default true check(singleton),
  started_at timestamptz not null default clock_timestamp(),
  last_gap_started_at timestamptz,
  last_gap_closed_at timestamptz
);
insert into wai_internal.operations_coverage(singleton) values(true);
grant select,update on wai_internal.operations_coverage to wai_app;
create table wai_internal.client_observations (
  player_id bigint primary key check (player_id between 1 and 9007199254740991),
  created_at timestamptz not null default clock_timestamp(),
  client_version text check (client_version is null or length(client_version) between 1 and 40),
  version_at timestamptz,
  last_activity_at timestamptz not null,
  version_conflict boolean not null default false
);
create table wai_internal.onboarding_journeys (
  player_id bigint primary key check (player_id between 1 and 9007199254740991),
  created_at timestamptz not null default clock_timestamp(),
  origin text not null check (origin in ('activation','manual')),
  first_challenge_id text,
  first_sent_at timestamptz,
  last_sent_at timestamptz,
  delivery_confirmed_at timestamptz,
  uncertain_at timestamptz,
  credential_at timestamptz,
  first_snapshot_at timestamptz,
  evidence text not null check (evidence in ('confirmed','unconfirmed','historical')),
  updated_at timestamptz not null default clock_timestamp()
);
create table wai_internal.update_reminders (
  request_id uuid primary key,
  actor_player_id bigint not null,
  player_id bigint not null check (player_id between 1 and 9007199254740991),
  target_version text not null,
  state text not null check (state in ('sending','sent','failed','uncertain')),
  created_at timestamptz not null default clock_timestamp(),
  completed_at timestamptz,
  retry_after timestamptz,
  error_code text check (error_code is null or length(error_code) <= 40)
);
create index update_reminders_target on wai_internal.update_reminders(player_id,target_version,created_at desc);
create unique index update_reminders_sending on wai_internal.update_reminders(player_id,target_version) where state='sending';
create table wai_internal.api_error_events (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default clock_timestamp(),
  player_id bigint,
  status_code integer not null check (status_code between 400 and 599),
  route text not null check (length(route) between 1 and 120),
  method text not null check (length(method) between 1 and 8),
  application_code text check(application_code is null or length(application_code) between 1 and 60),
  request_id text not null check(length(request_id) between 1 and 100)
);
create index api_error_events_time on wai_internal.api_error_events(occurred_at desc);
create index api_error_events_player on wai_internal.api_error_events(player_id,occurred_at desc);
grant select,insert,update on wai_internal.client_observations,wai_internal.onboarding_journeys,wai_internal.update_reminders to wai_app;

create function wai_internal.version_compare(p_left text,p_right text) returns integer
language plpgsql immutable strict set search_path='' as $$
declare a text[]; b text[]; pa text[]; pb text[]; i integer; ax text; bx text;
begin
  a:=regexp_match(p_left,'^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$');
  b:=regexp_match(p_right,'^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$');
  if a is null or b is null then return null; end if;
  for i in 1..3 loop
    if length(a[i])>16 or length(b[i])>16 or a[i]::numeric>9007199254740991 or b[i]::numeric>9007199254740991 then return null; end if;
    if a[i]::numeric<b[i]::numeric then return -1; end if;
    if a[i]::numeric>b[i]::numeric then return 1; end if;
  end loop;
  if a[4] is null and b[4] is null then return 0; end if;
  if a[4] is null then return 1; end if;
  if b[4] is null then return -1; end if;
  pa:=string_to_array(a[4],'.');pb:=string_to_array(b[4],'.');
  for i in 1..greatest(array_length(pa,1),array_length(pb,1)) loop
    if i>array_length(pa,1) then return -1; end if;
    if i>array_length(pb,1) then return 1; end if;
    ax:=pa[i];bx:=pb[i];
    if ax ~ '^[0-9]+$' and ax ~ '^0[0-9]+$' or bx ~ '^[0-9]+$' and bx ~ '^0[0-9]+$' then return null; end if;
    if ax ~ '^[0-9]+$' and bx !~ '^[0-9]+$' then return -1; end if;
    if ax !~ '^[0-9]+$' and bx ~ '^[0-9]+$' then return 1; end if;
    if ax ~ '^[0-9]+$' then
      if length(ax)>40 or length(bx)>40 then return null; end if;
      if ax::numeric<bx::numeric then return -1; end if;
      if ax::numeric>bx::numeric then return 1; end if;
    else
      if ax collate "C" < bx collate "C" then return -1; end if;
      if ax collate "C" > bx collate "C" then return 1; end if;
    end if;
  end loop;
  return 0;
end $$;
revoke all on function wai_internal.version_compare(text,text) from public;
grant execute on function wai_internal.version_compare(text,text) to wai_app;
grant select,insert,delete on wai_internal.api_error_events to wai_app;
grant usage,select on sequence wai_internal.api_error_events_id_seq to wai_app;

-- Only currently demonstrable old facts are imported. There is no inferred MP send date.
insert into wai_internal.onboarding_journeys(player_id,origin,credential_at,first_snapshot_at,evidence)
select i.player_id,'manual',min(c.created_at),
  (select min(e.created_at) from public.raw_events_v2 e where e.source_player_id=i.player_id and e.kind in ('army','mine')),
  'historical'
from wai_internal.installation_players i join public.ingestion_credentials c using(token_hash)
group by i.player_id;

create function wai_internal.observe_activation_journey() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.state not in ('sending','sent','uncertain','consumed') or (tg_op='UPDATE' and old.state=new.state) then return new; end if;
  -- A completed historical acquisition cannot become incomplete again.
  insert into wai_internal.onboarding_journeys(player_id,origin,first_challenge_id,first_sent_at,last_sent_at,delivery_confirmed_at,uncertain_at,evidence)
  values(new.player_id,'activation',new.id,
    case when new.state='sent' then clock_timestamp() end,
    case when new.state='sent' then clock_timestamp() end,
    case when new.state='consumed' then clock_timestamp() end,
    case when new.state='uncertain' then clock_timestamp() end,
    case when new.state in ('sending','uncertain') then 'unconfirmed' else 'confirmed' end)
  on conflict(player_id) do update set
    origin=case when onboarding_journeys.first_snapshot_at is null then 'activation' else onboarding_journeys.origin end,
    first_challenge_id=coalesce(onboarding_journeys.first_challenge_id,excluded.first_challenge_id),
    first_sent_at=coalesce(onboarding_journeys.first_sent_at,excluded.first_sent_at),
    last_sent_at=coalesce(excluded.last_sent_at,onboarding_journeys.last_sent_at),
    delivery_confirmed_at=coalesce(excluded.delivery_confirmed_at,onboarding_journeys.delivery_confirmed_at),
    uncertain_at=coalesce(excluded.uncertain_at,onboarding_journeys.uncertain_at),
    evidence=case when onboarding_journeys.first_snapshot_at is not null then onboarding_journeys.evidence
                  when excluded.evidence='confirmed' then 'confirmed' else onboarding_journeys.evidence end,
    updated_at=clock_timestamp();
  if new.state='consumed' then
    update wai_internal.onboarding_journeys j set
      credential_at=coalesce(j.credential_at,
        (select min(c.created_at) from wai_internal.installation_players i
          join public.ingestion_credentials c using(token_hash) where i.player_id=new.player_id)),
      updated_at=clock_timestamp() where j.player_id=new.player_id;
  end if;
  return new;
end $$;
create trigger operations_activation after insert or update of state on wai_internal.activation_challenges
  for each row execute function wai_internal.observe_activation_journey();

create function wai_internal.observe_credential_journey() returns trigger language plpgsql security definer set search_path='' as $$
declare v_player bigint;
begin
  select i.player_id into v_player from wai_internal.installation_players i where i.token_hash=new.token_hash;
  if v_player is null or v_player<>new.source_player_id then return new; end if;
  insert into wai_internal.onboarding_journeys(player_id,origin,credential_at,evidence)
    values(v_player,'manual',clock_timestamp(),'historical')
    on conflict(player_id) do update set credential_at=coalesce(onboarding_journeys.credential_at,excluded.credential_at),
      updated_at=clock_timestamp();
  return new;
end $$;
create trigger operations_credential after insert on public.ingestion_credential_scopes
  for each row execute function wai_internal.observe_credential_journey();

create function wai_internal.observe_installation_journey() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if not exists(select 1 from public.ingestion_credential_scopes s
    where s.token_hash=new.token_hash and s.source_player_id=new.player_id) then return new; end if;
  insert into wai_internal.onboarding_journeys(player_id,origin,credential_at,evidence)
    values(new.player_id,'manual',clock_timestamp(),'historical')
    on conflict(player_id) do update set credential_at=coalesce(onboarding_journeys.credential_at,excluded.credential_at),
      updated_at=clock_timestamp();
  return new;
end $$;
create trigger operations_installation after insert on wai_internal.installation_players
  for each row execute function wai_internal.observe_installation_journey();

create function wai_internal.observe_snapshot_journey() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.kind not in ('army','mine') then return new; end if;
  update wai_internal.onboarding_journeys set first_snapshot_at=coalesce(first_snapshot_at,new.created_at),updated_at=clock_timestamp()
    where player_id=new.source_player_id and credential_at is not null and first_snapshot_at is null
      and new.created_at>=credential_at and (first_sent_at is null or new.created_at>=first_sent_at);
  return new;
end $$;
create trigger operations_snapshot after insert on public.raw_events_v2
  for each row execute function wai_internal.observe_snapshot_journey();
