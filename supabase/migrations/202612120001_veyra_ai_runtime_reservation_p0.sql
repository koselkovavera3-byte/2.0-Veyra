-- VEYRA AI Runtime P0: atomic idempotent run + quota reservation.
-- This migration does NOT enable the HTTP runtime. Apply only after review in Supabase.
-- The quota limit/window are supplied by trusted server configuration, never by HTTP callers.

alter table public.veyra_ai_runs
  add column if not exists idempotency_key uuid;

create unique index if not exists veyra_ai_runs_owner_idempotency_uidx
  on public.veyra_ai_runs(owner_id, idempotency_key)
  where idempotency_key is not null;

create unique index if not exists veyra_api_usage_run_reservation_uidx
  on public.veyra_api_usage(owner_id, trace_id)
  where endpoint = '/api/v1/requests/run' and trace_id is not null;

create or replace function public.veyra_reserve_ai_run(
  p_api_key_id uuid,
  p_owner_id uuid,
  p_workspace_id uuid,
  p_key_hash text,
  p_idempotency_key uuid,
  p_agent_key text,
  p_input_summary text,
  p_quota_limit integer,
  p_quota_window_seconds integer
)
returns table(run_id uuid, request_id uuid, replayed boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key public.veyra_api_keys%rowtype;
  v_run public.veyra_ai_runs%rowtype;
  v_run_id uuid;
  v_request_id uuid;
  v_used bigint;
begin
  if p_api_key_id is null or p_owner_id is null or p_workspace_id is null
    or p_idempotency_key is null
    or p_key_hash is null or p_key_hash !~ '^[a-f0-9]{64}$'
    or p_agent_key is null or pg_catalog.char_length(p_agent_key) not between 1 and 100
    or p_input_summary is null or pg_catalog.char_length(p_input_summary) > 2000
    or p_quota_limit is null or p_quota_limit < 1
    or p_quota_window_seconds is null or p_quota_window_seconds < 1
  then
    raise exception 'INVALID_RESERVATION_ARGUMENTS' using errcode = '22023';
  end if;

  -- Serialize all reservations for this workspace to prevent concurrent quota overspend.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_workspace_id::text, 731904)
  );

  select * into v_key
  from public.veyra_api_keys k
  where k.id = p_api_key_id
    and k.owner_id = p_owner_id
    and k.workspace_id = p_workspace_id
    and k.key_hash = p_key_hash
    and k.revoked_at is null
    and (k.expires_at is null or k.expires_at > pg_catalog.now())
    and k.scopes @> array['requests:run']::text[];

  if not found then
    raise exception 'API_KEY_INVALID_OR_UNAUTHORIZED' using errcode = '42501';
  end if;

  -- A replay returns the original run and never reserves another usage unit.
  select r.* into v_run
  from public.veyra_ai_runs r
  where r.owner_id = p_owner_id
    and r.workspace_id = p_workspace_id
    and r.idempotency_key = p_idempotency_key;

  if found then
    return query select v_run.id, v_run.request_id, true;
    return;
  end if;

  select coalesce(pg_catalog.sum(u.units), 0) into v_used
  from public.veyra_api_usage u
  where u.workspace_id = p_workspace_id
    and u.endpoint = '/api/v1/requests/run'
    and u.created_at >= pg_catalog.now()
      - pg_catalog.make_interval(secs => p_quota_window_seconds);

  if v_used >= p_quota_limit then
    raise exception 'AI_REQUEST_QUOTA_EXCEEDED' using errcode = 'P0001';
  end if;

  v_request_id := pg_catalog.gen_random_uuid();
  v_run_id := pg_catalog.gen_random_uuid();

  insert into public.veyra_ai_runs(
    id, workspace_id, owner_id, request_id, idempotency_key,
    agent_key, status, input_summary
  ) values (
    v_run_id, p_workspace_id, p_owner_id, v_request_id, p_idempotency_key,
    p_agent_key, 'queued', p_input_summary
  );

  insert into public.veyra_ai_run_events(
    run_id, owner_id, event_type, message, metadata
  ) values (
    v_run_id, p_owner_id, 'queued', 'Запрос принят и зарезервирован.',
    pg_catalog.jsonb_build_object('source', 'api', 'reservation', 'created')
  );

  -- 202 represents an accepted reservation. A failed provider call remains charged
  -- under this initial policy; refunds require a separate explicit product decision.
  insert into public.veyra_api_usage(
    api_key_id, workspace_id, owner_id, request_id, trace_id,
    endpoint, status_code, units
  ) values (
    p_api_key_id, p_workspace_id, p_owner_id, v_request_id,
    v_run_id::text, '/api/v1/requests/run', 202, 1
  );

  return query select v_run_id, v_request_id, false;
end;
$$;

revoke all on function public.veyra_reserve_ai_run(
  uuid, uuid, uuid, text, uuid, text, text, integer, integer
) from public, anon, authenticated;
grant execute on function public.veyra_reserve_ai_run(
  uuid, uuid, uuid, text, uuid, text, text, integer, integer
) to service_role;
