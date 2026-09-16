-- Identity is durable; alliance evidence and installation scopes are revisable.
-- No client-facing function accepts a declaration as evidence.
alter table public.ingestion_credential_scopes
  add column membership_retired boolean not null default false;

create table wai_internal.installation_players (
  token_hash text primary key references public.ingestion_credentials(token_hash),
  player_id bigint not null check (player_id between 1 and 9007199254740991)
);
create index installation_players_player on wai_internal.installation_players(player_id);
insert into wai_internal.installation_players(token_hash, player_id)
select token_hash, min(source_player_id) from public.ingestion_credential_scopes
group by token_hash having count(distinct source_player_id) = 1
  and min(source_player_id) between 1 and 9007199254740991;

create table wai_internal.membership_proofs (
  player_id bigint primary key check (player_id between 1 and 9007199254740991),
  alliance_key text,
  revision bigint not null default 0,
  verified_at timestamptz,
  invalidated boolean not null default true,
  lease text,
  lease_until timestamptz,
  retry_at timestamptz,
  failures integer not null default 0
);
create table wai_internal.membership_worker (
  singleton boolean primary key default true check (singleton),
  lease text,
  lease_until timestamptz,
  next_at timestamptz
);
insert into wai_internal.membership_worker(singleton) values(true);
grant select on wai_internal.installation_players, wai_internal.membership_proofs to wai_app;

-- An operator-provisioned credential with one unambiguous player is an existing
-- identity proof. Shared credentials, including historical inactive scopes, fail.
create function wai_internal.membership_identity(p_token text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_player bigint; v_count integer;
begin
  perform 1 from public.ingestion_credentials where token_hash=p_token and active;
  if not found then return null; end if;
  select count(distinct source_player_id), min(source_player_id) into v_count,v_player
    from public.ingestion_credential_scopes where token_hash=p_token;
  if v_count<>1 or v_player not between 1 and 9007199254740991
    or not exists(select 1 from public.ingestion_credential_scopes where token_hash=p_token and active)
    then return null; end if;
  insert into wai_internal.installation_players(token_hash,player_id) values(p_token,v_player)
    on conflict(token_hash) do nothing;
  if not exists(select 1 from wai_internal.installation_players where token_hash=p_token and player_id=v_player)
    then return null; end if;
  return v_player;
end $$;

-- Reservation and completion are short transactions. No SQL lock is held while
-- calling Waar. A global lease bounds concurrent scrapes and enforces a shared
-- minimum interval. A lost worker's result cannot overwrite its successor.
create function wai_internal.membership_begin(
  p_token text,p_player bigint,p_declared text,p_lease text,p_ttl integer,p_interval integer
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v wai_internal.membership_proofs%rowtype; w wai_internal.membership_worker%rowtype;
begin
  if wai_internal.membership_identity(p_token) is distinct from p_player then
    return jsonb_build_object('state','forbidden'); end if;
  select * into w from wai_internal.membership_worker where singleton for update;
  perform pg_advisory_xact_lock(p_player);
  insert into wai_internal.membership_proofs(player_id) values(p_player) on conflict do nothing;
  select * into v from wai_internal.membership_proofs where player_id=p_player for update;
  if v.lease is not null and v.lease_until>clock_timestamp() then
    return jsonb_build_object('state','pending'); end if;
  if not v.invalidated and v.verified_at+make_interval(secs=>p_ttl)>clock_timestamp()
    and (p_declared is null or p_declared=v.alliance_key)
    and exists(select 1 from public.ingestion_credential_scopes where token_hash=p_token
      and source_player_id=p_player and alliance_key=v.alliance_key and active)
    and not exists(select 1 from public.ingestion_credential_scopes where token_hash=p_token
      and source_player_id=p_player and alliance_key<>v.alliance_key and active) then
    return jsonb_build_object('state','ready'); end if;
  update wai_internal.membership_proofs set invalidated=true where player_id=p_player;
  if v.retry_at>clock_timestamp() or w.lease_until>clock_timestamp() or w.next_at>clock_timestamp() then
    return jsonb_build_object('state','pending'); end if;
  update wai_internal.membership_proofs set lease=p_lease,lease_until=clock_timestamp()+interval '120 seconds'
    where player_id=p_player;
  update wai_internal.membership_worker set lease=p_lease,lease_until=clock_timestamp()+interval '120 seconds',
    next_at=clock_timestamp()+make_interval(secs=>p_interval) where singleton;
  return jsonb_build_object('state','reserved');
end $$;

create function wai_internal.membership_finish(p_player bigint,p_lease text,p_key text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v wai_internal.membership_proofs%rowtype;
begin
  perform 1 from wai_internal.membership_worker where singleton and lease=p_lease
    and lease_until>clock_timestamp() for update;
  if not found then return false; end if;
  perform pg_advisory_xact_lock(p_player);
  select * into v from wai_internal.membership_proofs where player_id=p_player for update;
  if not found or v.lease is distinct from p_lease or v.lease_until<=clock_timestamp() then return false; end if;
  if p_key is null then
    update wai_internal.membership_proofs set lease=null,lease_until=null,failures=least(failures+1,6),
      retry_at=clock_timestamp()+make_interval(secs=>least(600,30*(2^least(failures,5))::integer))
      where player_id=p_player;
  else
    if p_key !~ '^id:[1-9][0-9]*$' and p_key<>'solo:'||p_player::text then
      raise exception 'invalid verified membership'; end if;
    -- Include operator-provisioned installations not yet used since migration.
    insert into wai_internal.installation_players(token_hash,player_id)
      select token_hash,p_player from public.ingestion_credential_scopes
      group by token_hash having count(distinct source_player_id)=1 and min(source_player_id)=p_player
      on conflict(token_hash) do nothing;
    -- Lock credentials before scopes: revocation either precedes the transition
    -- or waits for it. Only installations with an active scope can transition.
    perform 1 from public.ingestion_credentials c
      join wai_internal.installation_players i using(token_hash)
      where i.player_id=p_player order by c.token_hash for share of c;
    perform 1 from public.ingestion_credential_scopes s
      where s.source_player_id=p_player order by s.token_hash,s.alliance_key for update;
    with eligible as (
      select s.token_hash from public.ingestion_credential_scopes s
      join public.ingestion_credentials c using(token_hash)
      join wai_internal.installation_players i using(token_hash)
      where i.player_id=p_player and s.source_player_id=p_player and s.active and c.active
        and not exists(select 1 from public.ingestion_credential_scopes other
          where other.token_hash=s.token_hash and other.source_player_id<>p_player)
      group by s.token_hash
    ), retired as (
      update public.ingestion_credential_scopes s set active=false,membership_retired=true
      from eligible e where s.token_hash=e.token_hash and s.source_player_id=p_player
        and s.active and s.alliance_key<>p_key returning s.token_hash
    )
    insert into public.ingestion_credential_scopes(token_hash,source_player_id,alliance_key)
      select token_hash,p_player,p_key from eligible
      on conflict(token_hash,source_player_id,alliance_key) do update
        set active=true,membership_retired=false
        where ingestion_credential_scopes.active or ingestion_credential_scopes.membership_retired;
    update wai_internal.membership_proofs set alliance_key=p_key,
      revision=revision+case when alliance_key is distinct from p_key then 1 else 0 end,
      verified_at=clock_timestamp(),invalidated=false,lease=null,lease_until=null,retry_at=null,failures=0
      where player_id=p_player;
  end if;
  update wai_internal.membership_worker set lease=null,lease_until=null where singleton;
  return true;
end $$;

revoke all on function wai_internal.membership_identity(text),
  wai_internal.membership_begin(text,bigint,text,text,integer,integer),
  wai_internal.membership_finish(bigint,text,text) from public;
grant execute on function wai_internal.membership_identity(text),
  wai_internal.membership_begin(text,bigint,text,text,integer,integer),
  wai_internal.membership_finish(bigint,text,text) to wai_app;

-- Row locking needs UPDATE privileges in PostgreSQL. Keep that privilege inside
-- a narrow definer function instead of granting scope mutation to the API role.
create function wai_internal.membership_lock(p_token text,p_player bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(p_player);
  perform 1 from public.ingestion_credentials where token_hash=p_token for share;
  perform 1 from public.ingestion_credential_scopes
    where token_hash=p_token and source_player_id=p_player order by alliance_key for share;
end $$;
revoke all on function wai_internal.membership_lock(text,bigint) from public;
grant execute on function wai_internal.membership_lock(text,bigint) to wai_app;

-- New installations still require their own MP. Existing installations in a
-- different alliance are no longer a reason to reject that identity proof.
create or replace function wai_internal.activation_confirm(p_id text,p_token text,p_code text,p_key text)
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
    or exists(select 1 from public.ingestion_credentials where token_hash=p_token) then return false; end if;
  insert into public.ingestion_credentials(token_hash) values(p_token);
  insert into public.ingestion_credential_scopes(token_hash,source_player_id,alliance_key) values(p_token,v_row.player_id,p_key);
  insert into wai_internal.installation_players(token_hash,player_id) values(p_token,v_row.player_id);
  -- Force subsequent data requests to synchronize all installations.
  update wai_internal.membership_proofs set invalidated=true,lease=null,lease_until=null where player_id=v_row.player_id;
  update wai_internal.activation_challenges set state='consumed' where id=p_id;
  return true;
end $$;

-- Scope revocation must not be confused with retirement during a transition.
-- Existing operator SQL "set active=false" also clears the retirement marker.
create function wai_internal.scope_revocation_marker() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not new.active and new.membership_retired=old.membership_retired then
    new.membership_retired=false;
  end if;
  return new;
end $$;
create trigger scope_revocation_marker before update of active on public.ingestion_credential_scopes
  for each row execute function wai_internal.scope_revocation_marker();
revoke all on function wai_internal.scope_revocation_marker() from public;

-- Activation and membership share the same technical account I/O budget.
create function wai_internal.waartools_reserve(p_lease text,p_interval integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare w wai_internal.membership_worker%rowtype;
begin
  select * into w from wai_internal.membership_worker where singleton for update;
  if w.lease_until>clock_timestamp() or w.next_at>clock_timestamp() then return false; end if;
  update wai_internal.membership_worker set lease=p_lease,lease_until=clock_timestamp()+interval '120 seconds',
    next_at=clock_timestamp()+make_interval(secs=>p_interval) where singleton;
  return true;
end $$;
create function wai_internal.waartools_release(p_lease text)
returns void language sql security definer set search_path = '' as $$
  update wai_internal.membership_worker set lease=null,lease_until=null where singleton and lease=p_lease;
$$;
revoke all on function wai_internal.waartools_reserve(text,integer),wai_internal.waartools_release(text) from public;
grant execute on function wai_internal.waartools_reserve(text,integer),wai_internal.waartools_release(text) to wai_app;
