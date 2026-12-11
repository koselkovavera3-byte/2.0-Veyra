-- VEYRA project persistence P0.
-- Apply only after review in Supabase SQL Editor. Never expose service-role keys.
-- Project ownership is derived from Supabase Auth on the server, not from client input.

create table if not exists public.veyra_projects (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 160),
  summary text not null default '' check (char_length(summary) <= 2000),
  source_key text check (source_key is null or char_length(source_key) between 1 and 160),
  payload jsonb not null default '{}'::jsonb
    check (jsonb_typeof(payload) = 'object'),
  status text not null default 'draft'
    check (status in ('draft', 'active', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  foreign key (workspace_id, owner_id)
    references public.veyra_workspaces(id, owner_id) on delete cascade,
  unique (id, workspace_id, owner_id),
  check (
    (status = 'archived' and archived_at is not null)
    or (status <> 'archived' and archived_at is null)
  )
);

create unique index if not exists veyra_projects_owner_source_key_uidx
  on public.veyra_projects(owner_id, source_key) where source_key is not null;

create index if not exists veyra_projects_owner_updated_idx
  on public.veyra_projects(owner_id, updated_at desc);
create index if not exists veyra_projects_workspace_updated_idx
  on public.veyra_projects(workspace_id, updated_at desc);

alter table public.veyra_projects enable row level security;
revoke all on public.veyra_projects from public, anon, authenticated;
grant select, insert, update on public.veyra_projects to service_role;
