-- VEYRA Operating Machine P0: durable trace metadata and atomic API request admission.
-- Apply after 202612090001_veyra_developer_api_p0.sql.
-- Prompts, outputs, raw API keys and provider secrets are deliberately not persisted.

create table if not exists public.veyra_api_traces (
  trace_id uuid primary key,
  api_key_id uuid not null,
  workspace_id uuid not null,
  owner_id uuid not null references auth.users(id) on delete cascade,
  request_id text not null check (char_length(request_id) between 1 and 128),
  workflow text not null default 'AI Employee',
  provider text not null check (char_length(provider) between 1 and 40),
  model text not null check (char_length(model) between 1 and 120),
  status text not null check (status in ('RUNNING','SUCCEEDED','FAILED')),
  status_code integer not null default 102 check (status_code between 100 and 599),
  output_length integer not null default 0 check (output_length between 0 and 1000000),
  error_code text,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  foreign key (api_key_id, workspace_id, owner_id)
    references public.veyra_api_keys(id, workspace_id, owner_id) on delete cascade
);

create index if not exists veyra_api_traces_owner_started_idx
  on public.veyra_api_traces(owner_id, started_at desc);
create index if not exists veyra_api_usage_key_created_idx
  on public.veyra_api_usage(api_key_id, created_at desc);

alter table public.veyra_api_traces enable row level security;
revoke all on public.veyra_api_traces from anon, authenticated;
grant select, insert, update, delete on public.veyra_api_traces to service_role;

create or replace function public.veyra_begin_api_request(
  p_api_key_id uuid,
  p_request_id text,
  p_trace_id uuid,
  p_provider text,
  p_model text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key public.veyra_api_keys%rowtype;
  v_recent_count integer;
begin
  select * into v_key
  from public.veyra_api_keys
  where id = p_api_key_id
    and revoked_at is null
    and (expires_at is null or expires_at > pg_catalog.now())
    and scopes @> array['requests:run']::text[]
  for update;

  if not found then
    return pg_catalog.jsonb_build_object('allowed', false, 'reason', 'INVALID_API_KEY');
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_api_key_id::text, 0)
  );

  select pg_catalog.count(*)::integer into v_recent_count
  from public.veyra_api_usage
  where api_key_id = p_api_key_id
    and created_at >= pg_catalog.now() - interval '1 minute';

  if v_recent_count >= 5 then
    return pg_catalog.jsonb_build_object('allowed', false, 'reason', 'RATE_LIMITED');
  end if;

  insert into public.veyra_api_usage (
    api_key_id, workspace_id, owner_id, request_id, trace_id,
    endpoint, status_code, units
  ) values (
    v_key.id, v_key.workspace_id, v_key.owner_id, p_request_id, p_trace_id::text,
    '/api/v1/requests/run', 102, 1
  );

  insert into public.veyra_api_traces (
    trace_id, api_key_id, workspace_id, owner_id, request_id,
    workflow, provider, model, status
  ) values (
    p_trace_id, v_key.id, v_key.workspace_id, v_key.owner_id, p_request_id,
    'AI Employee', p_provider, p_model, 'RUNNING'
  );

  update public.veyra_api_keys
  set last_used_at = pg_catalog.now()
  where id = v_key.id;

  return pg_catalog.jsonb_build_object('allowed', true);
end;
$$;

create or replace function public.veyra_finish_api_request(
  p_trace_id uuid,
  p_status text,
  p_status_code integer,
  p_output_length integer default 0,
  p_error_code text default null
) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_status not in ('SUCCEEDED', 'FAILED')
     or p_status_code < 100 or p_status_code > 599
     or p_output_length < 0 or p_output_length > 1000000 then
    raise exception 'INVALID_TRACE_UPDATE';
  end if;

  update public.veyra_api_traces
  set status = p_status,
      status_code = p_status_code,
      output_length = p_output_length,
      error_code = case
        when p_error_code is null then null
        else pg_catalog.left(p_error_code, 80)
      end,
      finished_at = pg_catalog.now()
  where trace_id = p_trace_id
    and status = 'RUNNING';

  if not found then
    return false;
  end if;

  update public.veyra_api_usage
  set status_code = p_status_code
  where trace_id = p_trace_id::text;

  return true;
end;
$$;

revoke all on function public.veyra_begin_api_request(uuid, text, uuid, text, text)
  from public, anon, authenticated;
revoke all on function public.veyra_finish_api_request(uuid, text, integer, integer, text)
  from public, anon, authenticated;
grant execute on function public.veyra_begin_api_request(uuid, text, uuid, text, text)
  to service_role;
grant execute on function public.veyra_finish_api_request(uuid, text, integer, integer, text)
  to service_role;
