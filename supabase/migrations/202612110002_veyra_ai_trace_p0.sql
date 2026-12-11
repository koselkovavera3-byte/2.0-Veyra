-- VEYRA AI run history / trace foundation.
-- Read APIs are owner-scoped. Only trusted server-side service_role may write.
-- This migration does not enable AI execution or create synthetic run records.

create table if not exists public.veyra_ai_runs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  owner_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null default gen_random_uuid(),
  agent_key text not null check (char_length(agent_key) between 1 and 100),
  status text not null default 'queued'
    check (status in ('queued', 'running', 'succeeded', 'failed', 'cancelled')),
  input_summary text not null default '' check (char_length(input_summary) <= 2000),
  output_summary text not null default '' check (char_length(output_summary) <= 8000),
  error_code text check (error_code is null or char_length(error_code) <= 120),
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (workspace_id, owner_id)
    references public.veyra_workspaces(id, owner_id) on delete cascade,
  unique (id, owner_id),
  unique (owner_id, request_id),
  check (
    (status in ('queued', 'running') and completed_at is null)
    or (status in ('succeeded', 'failed', 'cancelled') and completed_at is not null)
  )
);

create table if not exists public.veyra_ai_run_events (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null,
  owner_id uuid not null references auth.users(id) on delete cascade,
  event_type text not null check (char_length(event_type) between 1 and 80),
  message text not null default '' check (char_length(message) <= 2000),
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now(),
  foreign key (run_id, owner_id)
    references public.veyra_ai_runs(id, owner_id) on delete cascade
);

create index if not exists veyra_ai_runs_owner_created_idx
  on public.veyra_ai_runs(owner_id, created_at desc);
create index if not exists veyra_ai_run_events_run_created_idx
  on public.veyra_ai_run_events(owner_id, run_id, created_at asc);

alter table public.veyra_ai_runs enable row level security;
alter table public.veyra_ai_run_events enable row level security;
revoke all on public.veyra_ai_runs, public.veyra_ai_run_events from public, anon, authenticated;
grant select, insert, update on public.veyra_ai_runs to service_role;
grant select, insert on public.veyra_ai_run_events to service_role;
