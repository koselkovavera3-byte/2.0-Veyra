-- VEYRA AI Runtime P0: guarded run lifecycle transitions.
-- Complements 202612120001 reservation. Does not enable the HTTP endpoint.
-- A future runtime must add a bounded execution lease/recovery policy before enabling live runs.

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
      started_at = pg_catalog.now()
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
    pg_catalog.jsonb_build_object('lifecycle', 'claimed')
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
      completed_at = pg_catalog.now()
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

revoke all on function public.veyra_claim_ai_run(uuid, uuid) from public, anon, authenticated;
revoke all on function public.veyra_finish_ai_run(uuid, uuid, boolean, text, text) from public, anon, authenticated;
grant execute on function public.veyra_claim_ai_run(uuid, uuid) to service_role;
grant execute on function public.veyra_finish_ai_run(uuid, uuid, boolean, text, text) to service_role;
