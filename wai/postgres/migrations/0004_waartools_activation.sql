-- Candidate tokens have no ingestion rights until a verified proof is consumed.
create schema if not exists wai_internal;
revoke all on schema wai_internal from public;
grant usage on schema wai_internal to wai_app;

create table wai_internal.activation_challenges (
  id text primary key check (id ~ '^[0-9a-f]{32}$'),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  player_id bigint not null check (player_id > 0),
  alliance_key text,
  code_hash text not null check (code_hash ~ '^[0-9a-f]{64}$'),
  state text not null check (state in ('pending','sending','sent','uncertain','consumed','expired','failed')),
  attempts integer not null default 0,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '10 minutes')
);
create table wai_internal.activation_limits (
  bucket text primary key,
  started_at timestamptz not null,
  hits integer not null
);
grant select, update on wai_internal.activation_challenges to wai_app;

create function wai_internal.activation_limit(p_bucket text, p_seconds integer, p_max integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_hits integer;
begin
  insert into wai_internal.activation_limits(bucket, started_at, hits) values(p_bucket, now(), 1)
  on conflict(bucket) do update set
    hits = case when activation_limits.started_at + make_interval(secs => p_seconds) <= now() then 1 else activation_limits.hits + 1 end,
    started_at = case when activation_limits.started_at + make_interval(secs => p_seconds) <= now() then now() else activation_limits.started_at end
  returning hits into v_hits;
  return v_hits <= p_max;
end; $$;
revoke all on function wai_internal.activation_limit(text,integer,integer) from public;

create function wai_internal.activation_begin(p_id text,p_token text,p_player bigint,p_code text,p_ip text,p_limits jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_row wai_internal.activation_challenges%rowtype;
begin
  perform pg_advisory_xact_lock(1835100004);
  -- Consume every counter, even when another limit is already exceeded.
  if not wai_internal.activation_limit('ip:' || p_ip,3600,coalesce((p_limits->>'ip_hour')::integer,10)) then return jsonb_build_object('limited',true); end if;
  select * into v_row from wai_internal.activation_challenges where token_hash=p_token;
  if found then
    if v_row.player_id <> p_player then return jsonb_build_object('refused',true); end if;
    return jsonb_build_object('id',v_row.id,'state',case when v_row.expires_at<=now() and v_row.state<>'consumed' then 'expired' else v_row.state end,'expires_at',v_row.expires_at,'created',false);
  end if;
  if exists(select 1 from public.ingestion_credentials where token_hash=p_token) then return jsonb_build_object('refused',true); end if;
  if not wai_internal.activation_limit('candidate:' || p_token,3600,coalesce((p_limits->>'candidate_hour')::integer,5))
    or not wai_internal.activation_limit('minute:' || p_player::text,60,coalesce((p_limits->>'player_minute')::integer,1))
    or not wai_internal.activation_limit('hour:' || p_player::text,3600,coalesce((p_limits->>'player_hour')::integer,5))
    or not wai_internal.activation_limit('global',3600,coalesce((p_limits->>'global_hour')::integer,60)) then return jsonb_build_object('limited',true); end if;
  delete from wai_internal.activation_challenges where expires_at < now()-interval '1 day';
  delete from wai_internal.activation_limits where started_at < now()-interval '1 day';
  update wai_internal.activation_challenges set state='expired' where expires_at<=now() and state not in ('consumed','failed','expired');
  insert into wai_internal.activation_challenges(id,token_hash,player_id,code_hash,state) values(p_id,p_token,p_player,p_code,'pending') returning * into v_row;
  return jsonb_build_object('id',v_row.id,'state',v_row.state,'expires_at',v_row.expires_at,'created',true);
end; $$;
revoke all on function wai_internal.activation_begin(text,text,bigint,text,text,jsonb) from public;
grant execute on function wai_internal.activation_begin(text,text,bigint,text,text,jsonb) to wai_app;

create function wai_internal.activation_confirm(p_id text,p_token text,p_code text,p_key text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_row wai_internal.activation_challenges%rowtype;
begin
  select * into v_row from wai_internal.activation_challenges where id=p_id for update;
  if not found or v_row.token_hash<>p_token then return false; end if;
  perform pg_advisory_xact_lock(v_row.player_id);
  if v_row.state='consumed' then
    return v_row.code_hash=p_code and v_row.alliance_key=p_key and exists(
      select 1 from public.ingestion_credentials c join public.ingestion_credential_scopes s using(token_hash)
      where c.token_hash=p_token and c.active and s.active and s.source_player_id=v_row.player_id and s.alliance_key=p_key);
  end if;
  if v_row.expires_at<=now() or v_row.attempts>=5 or v_row.state not in ('sent','uncertain','sending') then return false; end if;
  if v_row.code_hash<>p_code then
    update wai_internal.activation_challenges set attempts=attempts+1 where id=p_id;
    return false;
  end if;
  if v_row.alliance_key is null or v_row.alliance_key<>p_key
    or exists(select 1 from public.ingestion_credentials where token_hash=p_token)
    or exists(select 1 from public.ingestion_credential_scopes s join public.ingestion_credentials c using(token_hash)
      where s.source_player_id=v_row.player_id and s.active and c.active and s.alliance_key<>p_key) then return false; end if;
  insert into public.ingestion_credentials(token_hash) values(p_token);
  insert into public.ingestion_credential_scopes(token_hash,source_player_id,alliance_key) values(p_token,v_row.player_id,p_key);
  update wai_internal.activation_challenges set state='consumed' where id=p_id;
  return true;
end; $$;
revoke all on function wai_internal.activation_confirm(text,text,text,text) from public;
grant execute on function wai_internal.activation_confirm(text,text,text,text) to wai_app;

-- No route or application code may revive the former unproved registration RPC.
revoke execute on function public.wai_register_credential(text,bigint,bigint) from wai_app;

create function wai_internal.activation_confirm_limit(p_token text,p_ip text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare a boolean; b boolean;
begin
  perform pg_advisory_xact_lock(1835100004);
  a := wai_internal.activation_limit('confirm-ip:' || p_ip,60,30);
  b := wai_internal.activation_limit('confirm-token:' || p_token,60,15);
  return a and b;
end; $$;
revoke all on function wai_internal.activation_confirm_limit(text,text) from public;
grant execute on function wai_internal.activation_confirm_limit(text,text) to wai_app;
