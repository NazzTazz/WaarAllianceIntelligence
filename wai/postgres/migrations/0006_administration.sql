-- T2 administration: PostgreSQL is the only authority for roles and exclusions.
create table wai_internal.admin_roles (
  player_id bigint primary key check (player_id between 1 and 9007199254740991),
  role text check (role is null or role in ('administrator','maintainer')),
  version bigint not null default 1 check (version > 0),
  updated_at timestamptz not null default clock_timestamp(),
  updated_by bigint
);

create table wai_internal.admin_player_access (
  player_id bigint primary key check (player_id between 1 and 9007199254740991),
  blocked boolean not null default false,
  message_override text check (message_override is null or (length(message_override) between 1 and 2000)),
  version bigint not null default 1 check (version > 0),
  updated_at timestamptz not null default clock_timestamp(),
  updated_by bigint
);

create table wai_internal.admin_alliance_access (
  alliance_id bigint primary key check (alliance_id between 1 and 9007199254740991),
  blocked boolean not null default false,
  message_override text check (message_override is null or (length(message_override) between 1 and 2000)),
  version bigint not null default 1 check (version > 0),
  updated_at timestamptz not null default clock_timestamp(),
  updated_by bigint
);

create table wai_internal.admin_messages (
  key text primary key check (key in ('account_blocked','alliance_denied')),
  body text not null check (length(body) between 1 and 2000),
  version bigint not null default 1 check (version > 0),
  updated_at timestamptz not null default clock_timestamp(),
  updated_by bigint
);
insert into wai_internal.admin_messages(key,body) values
  ('account_blocked','Ce compte est bloqué pour WAI. Contactez l’administrateur.'),
  ('alliance_denied','Votre alliance n’est pas autorisée à utiliser WAI. Contactez l’administrateur.');

create table wai_internal.admin_mutation_requests (
  request_id uuid primary key,
  actor_player_id bigint not null,
  fingerprint text not null check (fingerprint ~ '^[0-9a-f]{64}$'),
  response jsonb not null check (jsonb_typeof(response)='object'),
  created_at timestamptz not null default clock_timestamp()
);

create table wai_internal.admin_audit (
  id bigint generated always as identity primary key,
  request_id uuid not null unique references wai_internal.admin_mutation_requests(request_id),
  actor_player_id bigint not null,
  action text not null check (action in ('bootstrap','player_access','alliance_access','default_message','role')),
  target_kind text not null check (target_kind in ('system','player','alliance','message')),
  target_id text not null,
  before_value jsonb,
  after_value jsonb,
  created_at timestamptz not null default clock_timestamp()
);
create index admin_audit_created on wai_internal.admin_audit(created_at desc,id desc);

create function wai_internal.admin_bootstrap(
  p_player bigint,
  p_request uuid,
  p_excluded_players bigint[] default '{}',
  p_denied_alliances bigint[] default '{}'
)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_before jsonb; v_after jsonb; v_response jsonb; v_fingerprint text;
begin
  if p_player not between 1 and 9007199254740991 then raise exception 'invalid player'; end if;
  if exists(select 1 from unnest(p_excluded_players) value where value not between 1 and 9007199254740991)
    or exists(select 1 from unnest(p_denied_alliances) value where value not between 1 and 9007199254740991)
  then raise exception 'invalid exclusion'; end if;
  perform pg_advisory_xact_lock(74201958);
  v_fingerprint=md5(jsonb_build_object('player',p_player,'players',p_excluded_players,'alliances',p_denied_alliances)::text)
    ||md5('wai-admin-bootstrap:'||jsonb_build_object('player',p_player,'players',p_excluded_players,'alliances',p_denied_alliances)::text);
  if exists(select 1 from wai_internal.admin_mutation_requests where request_id=p_request) then
    if exists(select 1 from wai_internal.admin_mutation_requests
      where request_id=p_request and actor_player_id=p_player and fingerprint=v_fingerprint)
    then return false; end if;
    raise exception 'request id conflict';
  end if;
  if not exists(
    select 1 from wai_internal.installation_players i
    join public.ingestion_credentials c using(token_hash)
    join public.ingestion_credential_scopes s using(token_hash)
    where i.player_id=p_player and s.source_player_id=p_player and c.active and s.active
      and not exists(select 1 from public.ingestion_credential_scopes other
        where other.token_hash=i.token_hash and other.source_player_id<>p_player)
  ) then raise exception 'player is not authenticated'; end if;
  select jsonb_build_object(
    'role',(select to_jsonb(r) from wai_internal.admin_roles r where player_id=p_player),
    'excluded_players',coalesce((select jsonb_agg(to_jsonb(a) order by a.player_id) from wai_internal.admin_player_access a where a.player_id=any(p_excluded_players)),'[]'::jsonb),
    'denied_alliances',coalesce((select jsonb_agg(to_jsonb(a) order by a.alliance_id) from wai_internal.admin_alliance_access a where a.alliance_id=any(p_denied_alliances)),'[]'::jsonb)
  ) into v_before;
  insert into wai_internal.admin_roles(player_id,role,updated_by) values(p_player,'maintainer',p_player)
  on conflict(player_id) do update set role='maintainer',version=admin_roles.version+1,
    updated_at=clock_timestamp(),updated_by=p_player where admin_roles.role is distinct from 'maintainer';
  insert into wai_internal.admin_player_access(player_id,blocked,updated_by)
    select distinct value,true,p_player from unnest(p_excluded_players) value
    on conflict(player_id) do update set blocked=true,version=admin_player_access.version+1,
      updated_at=clock_timestamp(),updated_by=p_player where not admin_player_access.blocked;
  insert into wai_internal.admin_alliance_access(alliance_id,blocked,updated_by)
    select distinct value,true,p_player from unnest(p_denied_alliances) value
    on conflict(alliance_id) do update set blocked=true,version=admin_alliance_access.version+1,
      updated_at=clock_timestamp(),updated_by=p_player where not admin_alliance_access.blocked;
  select jsonb_build_object(
    'role',(select to_jsonb(r) from wai_internal.admin_roles r where player_id=p_player),
    'excluded_players',coalesce((select jsonb_agg(to_jsonb(a) order by a.player_id) from wai_internal.admin_player_access a where a.player_id=any(p_excluded_players)),'[]'::jsonb),
    'denied_alliances',coalesce((select jsonb_agg(to_jsonb(a) order by a.alliance_id) from wai_internal.admin_alliance_access a where a.alliance_id=any(p_denied_alliances)),'[]'::jsonb)
  ) into v_after;
  v_response=jsonb_build_object('ok',true,'result',v_after);
  insert into wai_internal.admin_mutation_requests(request_id,actor_player_id,fingerprint,response)
    values(p_request,p_player,v_fingerprint,v_response);
  insert into wai_internal.admin_audit(request_id,actor_player_id,action,target_kind,target_id,before_value,after_value)
    values(p_request,p_player,'bootstrap','system',p_player::text,v_before,v_after);
  return true;
end $$;

revoke all on function wai_internal.admin_bootstrap(bigint,uuid,bigint[],bigint[]) from public;
grant select on wai_internal.admin_roles, wai_internal.admin_player_access,
  wai_internal.admin_alliance_access, wai_internal.admin_messages,
  wai_internal.admin_mutation_requests, wai_internal.admin_audit to wai_app;
grant insert,update on wai_internal.admin_roles, wai_internal.admin_player_access,
  wai_internal.admin_alliance_access, wai_internal.admin_messages to wai_app;
grant insert on wai_internal.admin_mutation_requests, wai_internal.admin_audit to wai_app;
grant usage,select on sequence wai_internal.admin_audit_id_seq to wai_app;
