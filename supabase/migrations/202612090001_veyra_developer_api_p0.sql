-- VEYRA Developer API P0: private key registry and usage ledger.
-- Apply only after reviewing in Supabase SQL Editor. Never expose service role keys.
create extension if not exists pgcrypto;

create table if not exists public.veyra_workspaces (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references auth.users(id) on delete cascade,
  name text not null default 'Моё пространство',
  created_at timestamptz not null default now(),
  unique(id, owner_id)
);

create or replace function public.veyra_create_workspace_for_user()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.veyra_workspaces(owner_id) values(new.id)
  on conflict(owner_id) do nothing;
  return new;
end;
$$;
drop trigger if exists veyra_create_workspace_after_signup on auth.users;
create trigger veyra_create_workspace_after_signup after insert on auth.users
for each row execute function public.veyra_create_workspace_for_user();
insert into public.veyra_workspaces(owner_id) select id from auth.users
on conflict(owner_id) do nothing;
revoke all on function public.veyra_create_workspace_for_user() from public, anon, authenticated;

create table if not exists public.veyra_api_keys (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  owner_id uuid not null references auth.users(id) on delete cascade,
  foreign key(workspace_id, owner_id)
    references public.veyra_workspaces(id, owner_id) on delete cascade,
  label text not null check(char_length(label) between 1 and 80),
  key_prefix text not null check(key_prefix ~ '^vyr_[A-Za-z0-9]{8}$'),
  key_hash char(64) not null unique check(key_hash ~ '^[a-f0-9]{64}$'),
  scopes text[] not null default array['requests:run']::text[],
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  expires_at timestamptz,
  revoked_at timestamptz,
  unique(id,workspace_id,owner_id)
);
create index if not exists veyra_api_keys_owner_created_idx
on public.veyra_api_keys(owner_id,created_at desc);

create or replace function public.enforce_veyra_api_key_active_limit()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare active_key_count integer;
begin
  -- Empty search_path prevents object shadowing inside this SECURITY DEFINER function.
  if new.revoked_at is null and (new.expires_at is null or new.expires_at>pg_catalog.now()) then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.owner_id::text,0));
    select count(*)::integer into active_key_count from public.veyra_api_keys
    where owner_id=new.owner_id and id<>new.id
      and revoked_at is null and (expires_at is null or expires_at>pg_catalog.now());
    if active_key_count>=5 then
      raise exception 'ACTIVE_API_KEY_LIMIT_REACHED' using errcode='23514';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists veyra_api_keys_active_limit on public.veyra_api_keys;
create trigger veyra_api_keys_active_limit before insert or update of owner_id, revoked_at, expires_at on public.veyra_api_keys
for each row execute function public.enforce_veyra_api_key_active_limit();
revoke all on function public.enforce_veyra_api_key_active_limit() from public,anon,authenticated;

create table if not exists public.veyra_api_usage (
  id uuid primary key default gen_random_uuid(),
  api_key_id uuid not null,
  workspace_id uuid not null,
  owner_id uuid not null references auth.users(id) on delete cascade,
  request_id text not null check(char_length(request_id) between 1 and 128),
  trace_id text,
  endpoint text not null check(char_length(endpoint) between 1 and 160),
  status_code integer not null check(status_code between 100 and 599),
  units integer not null default 1 check(units between 1 and 100000),
  created_at timestamptz not null default now(),
  foreign key(api_key_id,workspace_id,owner_id)
    references public.veyra_api_keys(id,workspace_id,owner_id) on delete cascade
);
create index if not exists veyra_api_usage_owner_created_idx
on public.veyra_api_usage(owner_id,created_at desc);

alter table public.veyra_workspaces enable row level security;
alter table public.veyra_api_keys enable row level security;
alter table public.veyra_api_usage enable row level security;
revoke all on public.veyra_workspaces from anon,authenticated;
revoke all on public.veyra_api_keys from anon,authenticated;
revoke all on public.veyra_api_usage from anon,authenticated;
grant select on public.veyra_workspaces to service_role;
grant select,insert,update,delete on public.veyra_api_keys to service_role;
grant select,insert,update,delete on public.veyra_api_usage to service_role;
