-- Automatic, idempotent installation registration for WAI #87.

create function public.wai_register_credential(
  p_token_hash text,
  p_source_player_id bigint,
  p_alliance_id bigint
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_alliance_key text;
  v_credential_active boolean;
  v_scope_active boolean;
  v_credential_inserted integer := 0;
  v_scope_inserted integer := 0;
begin
  if p_token_hash !~ '^[0-9a-f]{64}$'
     or p_source_player_id is null
     or p_source_player_id <= 0
     or (p_alliance_id is not null and p_alliance_id <= 0) then
    return jsonb_build_object('ok', false, 'error', 'invalid_registration');
  end if;

  v_alliance_key := case
    when p_alliance_id is null then 'solo:' || p_source_player_id::text
    else 'id:' || p_alliance_id::text
  end;

  insert into public.ingestion_credentials (token_hash)
  values (p_token_hash)
  on conflict (token_hash) do nothing;
  get diagnostics v_credential_inserted = row_count;

  select active into v_credential_active
  from public.ingestion_credentials
  where token_hash = p_token_hash;

  if v_credential_active is not true then
    return jsonb_build_object('ok', false, 'error', 'credential_revoked');
  end if;

  insert into public.ingestion_credential_scopes (
    token_hash, source_player_id, alliance_key
  ) values (
    p_token_hash, p_source_player_id, v_alliance_key
  )
  on conflict (token_hash, source_player_id, alliance_key) do nothing;
  get diagnostics v_scope_inserted = row_count;

  select active into v_scope_active
  from public.ingestion_credential_scopes
  where token_hash = p_token_hash
    and source_player_id = p_source_player_id
    and alliance_key = v_alliance_key;

  if v_scope_active is not true then
    return jsonb_build_object('ok', false, 'error', 'scope_revoked');
  end if;

  update public.ingestion_credentials
  set last_used_at = now()
  where token_hash = p_token_hash;

  return jsonb_build_object(
    'ok', true,
    'registered', v_credential_inserted = 1 or v_scope_inserted = 1,
    'source_player_id', p_source_player_id,
    'alliance_id', p_alliance_id,
    'alliance_key', v_alliance_key
  );
end;
$$;

comment on function public.wai_register_credential(text, bigint, bigint) is
  'Idempotently registers one browser credential for a player/alliance scope. Identity validation may be added before this function without changing its contract.';

revoke all on function public.wai_register_credential(text, bigint, bigint) from public;
grant execute on function public.wai_register_credential(text, bigint, bigint) to wai_app;
