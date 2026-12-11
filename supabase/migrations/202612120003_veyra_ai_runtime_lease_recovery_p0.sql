-- VEYRA AI Runtime P0: bounded execution lease and safe stale-run recovery.
-- This migration does not enable the HTTP runtime. Apply only after review in Supabase.

alter table public.veyra_ai_runs
  add column if not exists lease_expires_at timestamptz;

create index if not exists veyra_ai_runs_expired_lease_idx
  on public.veyra_ai_runs(workspace_id, lease_expires_at)
  where status = 'running' and lease_expires_at is not null;

create or replace function public.veyra_claim_ai_run(
  p_run_id uuid,
  p_owner_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_updated_id uuid;
begin
  if p_run_id is null or p_owner_id is null then
    raise exception 'INVALID_RUN_CLAIM' using errcode = '22023';
  end if;

  update public.veyra_ai_runs
  set status = 'running',
      started_at = pg_catalog.now(),
      lease_expires_at = pg_catalog.now() + interval '120 seconds'
  where id = p_run_id
    and owner_id = p_owner_id
    and status = 'queued'
    and started_at is null
    and completed_at is null
  returning id into v_updated_id;

  if v_updated_id is null then
    return false;
  end if;

  insert into public.veyra_ai_run_events(run_id, owner_id, event_type, message, metadata)
  values (
    p_run_id, p_owner_id, 'running', 'AI-обработка начата.',
    pg_catalog.jsonb_build_object('lifecycle', 'claimed', 'lease_seconds', 120)
  );
  return true;
end;
$$;

create or replace function public.veyra_finish_ai_run(
  p_run_id uuid,
  p_owner_id uuid,
  p_succeeded boolean,
  p_output_summary text,
  p_error_code text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_updated_id uuid;
  v_status text;
  v_event_type text;
  v_message text;
begin
  if p_run_id is null or p_owner_id is null
    or p_succeeded is null
    or p_output_summary is null or pg_catalog.char_length(p_output_summary) > 8000
    or (p_error_code is not null and pg_catalog.char_length(p_error_code) > 120)
    or (p_succeeded and p_error_code is not null)
    or (not p_succeeded and (p_error_code is null or p_error_code !~ '^[A-Z0-9_]{1,120}$'))
  then
    raise exception 'INVALID_RUN_COMPLETION' using errcode = '22023';
  end if;

  v_status := case when p_succeeded then 'succeeded' else 'failed' end;
  v_event_type := case when p_succeeded then 'succeeded' else 'failed' end;
  v_message := case when p_succeeded then 'AI-обработка завершена.' else 'AI-обработка завершилась ошибкой.' end;

  update public.veyra_ai_runs
  set status = v_status,
      output_summary = p_output_summary,
      error_code = p_error_code,
      completed_at = pg_catalog.now(),
      lease_expires_at = null
  where id = p_run_id
    and owner_id = p_owner_id
    and status = 'running'
    and completed_at is null
  returning id into v_updated_id;

  if v_updated_id is null then
    return false;
  end if;

  insert into public.veyra_ai_run_events(run_id, owner_id, event_type, message, metadata)
  values (
    p_run_id, p_owner_id, v_event_type, v_message,
    pg_catalog.jsonb_build_object('lifecycle', 'completed', 'error_code', p_error_code)
  );
  return true;
end;
$$;

create or replace function public.veyra_recover_expired_ai_runs(
  p_owner_id uuid,
  p_workspace_id uuid,
  p_limit integer default 20
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_recovered integer;
begin
  if p_owner_id is null or p_workspace_id is null
    or p_limit is null or p_limit < 1 or p_limit > 100
  then
    raise exception 'INVALID_RECOVERY_ARGUMENTS' using errcode = '22023';
  end if;

  with candidates as (
    select r.id
    from public.veyra_ai_runs r
    where r.owner_id = p_owner_id
      and r.workspace_id = p_workspace_id
      and r.status = 'running'
      and r.completed_at is null
      and r.lease_expires_at is not null
      and r.lease_expires_at <= pg_catalog.now()
    order by r.lease_expires_at asc
    limit p_limit
    for update skip locked
  ),
  recovered as (
    update public.veyra_ai_runs r
    set status = 'failed',
        error_code = 'AI_RUN_LEASE_EXPIRED',
        output_summary = '',
        completed_at = pg_catalog.now(),
        lease_expires_at = null
    from candidates c
    where r.id = c.id
      and r.owner_id = p_owner_id
      and r.workspace_id = p_workspace_id
      and r.status = 'running'
    returning r.id, r.owner_id
  )
  insert into public.veyra_ai_run_events(run_id, owner_id, event_type, message, metadata)
  select
    id, owner_id, 'failed',
    'Время выполнения истекло; задание закрыто без повторного запуска.',
    pg_catalog.jsonb_build_object('lifecycle', 'lease_expired', 'retry', false)
  from recovered;

  get diagnostics v_recovered = row_count;
  return v_recovered;
end;
$$;

revoke all on function public.veyra_claim_ai_run(uuid, uuid) from public, anon, authenticated;
revoke all on function public.veyra_finish_ai_run(uuid, uuid, boolean, text, text) from public, anon, authenticated;
revoke all on function public.veyra_recover_expired_ai_runs(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.veyra_claim_ai_run(uuid, uuid) to service_role;
grant execute on function public.veyra_finish_ai_run(uuid, uuid, boolean, text, text) to service_role;
grant execute on function public.veyra_recover_expired_ai_runs(uuid, uuid, integer) to service_role;
