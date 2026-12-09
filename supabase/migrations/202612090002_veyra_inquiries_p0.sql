-- VEYRA public inquiry intake P0.
-- Apply only after reviewing the privacy notice and configuring the server secrets.
create table if not exists public.veyra_inquiries (
  id uuid primary key default gen_random_uuid(),
  format text not null check (char_length(format) between 1 and 100),
  name text check (name is null or char_length(name) <= 100),
  contact text not null check (char_length(contact) between 3 and 200),
  task text not null check (char_length(task) between 5 and 3000),
  consent_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table if not exists public.veyra_inquiry_rate_limits (
  ip_hash char(64) primary key check (ip_hash ~ '^[a-f0-9]{64}
alter table public.veyra_inquiries enable row level security;
alter table public.veyra_inquiry_rate_limits enable row level security;
revoke all on public.veyra_inquiries from public, anon, authenticated;
revoke all on public.veyra_inquiry_rate_limits from public, anon, authenticated;
revoke all on public.veyra_inquiries from service_role;
revoke all on public.veyra_inquiry_rate_limits from service_role;

create or replace function public.veyra_submit_inquiry(
  p_ip_hash text,
  p_format text,
  p_name text,
  p_contact text,
  p_task text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_window timestamptz;
  v_count integer;
  v_id uuid;
begin
  -- Opportunistic bounded-retention cleanup; only HMAC fingerprints are stored.
  delete from public.veyra_inquiry_rate_limits
    where window_started_at < now() - interval '24 hours';

  if p_ip_hash !~ '^[a-f0-9]{64}
     or char_length(p_format) not between 1 and 100
     or (p_name is not null and char_length(p_name) > 100)
     or char_length(p_contact) not between 3 and 200
     or char_length(p_task) not between 5 and 3000 then
    raise exception 'INVALID_INQUIRY' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_ip_hash, 0));
  select window_started_at, submissions
    into v_window, v_count
    from public.veyra_inquiry_rate_limits
    where ip_hash = p_ip_hash;

  if not found or now() >= v_window + interval '1 hour' then
    insert into public.veyra_inquiry_rate_limits(ip_hash, window_started_at, submissions)
      values (p_ip_hash, now(), 1)
      on conflict (ip_hash) do update
        set window_started_at = excluded.window_started_at, submissions = 1;
  else
    if v_count >= 3 then
      raise exception 'INQUIRY_RATE_LIMITED' using errcode = 'P0001';
    end if;
    update public.veyra_inquiry_rate_limits
      set submissions = v_count + 1
      where ip_hash = p_ip_hash;
  end if;

  insert into public.veyra_inquiries(format, name, contact, task)
    values (p_format, nullif(p_name, ''), p_contact, p_task)
    returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.veyra_submit_inquiry(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.veyra_submit_inquiry(text, text, text, text, text) to service_role;
),
  window_started_at timestamptz not null,
  submissions integer not null check (submissions between 1 and 3)
);

-- Keep expired rate-limit fingerprints from accumulating indefinitely.
create index if not exists veyra_inquiry_rate_limits_window_idx
  on public.veyra_inquiry_rate_limits(window_started_at);

alter table public.veyra_inquiries enable row level security;
alter table public.veyra_inquiry_rate_limits enable row level security;
revoke all on public.veyra_inquiries from public, anon, authenticated;
revoke all on public.veyra_inquiry_rate_limits from public, anon, authenticated;
revoke all on public.veyra_inquiries from service_role;
revoke all on public.veyra_inquiry_rate_limits from service_role;

create or replace function public.veyra_submit_inquiry(
  p_ip_hash text,
  p_format text,
  p_name text,
  p_contact text,
  p_task text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_window timestamptz;
  v_count integer;
  v_id uuid;
begin
  if p_ip_hash !~ '^[a-f0-9]{64}$'
     or char_length(p_format) not between 1 and 100
     or (p_name is not null and char_length(p_name) > 100)
     or char_length(p_contact) not between 3 and 200
     or char_length(p_task) not between 5 and 3000 then
    raise exception 'INVALID_INQUIRY' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_ip_hash, 0));
  select window_started_at, submissions
    into v_window, v_count
    from public.veyra_inquiry_rate_limits
    where ip_hash = p_ip_hash;

  if not found or now() >= v_window + interval '1 hour' then
    insert into public.veyra_inquiry_rate_limits(ip_hash, window_started_at, submissions)
      values (p_ip_hash, now(), 1)
      on conflict (ip_hash) do update
        set window_started_at = excluded.window_started_at, submissions = 1;
  else
    if v_count >= 3 then
      raise exception 'INQUIRY_RATE_LIMITED' using errcode = 'P0001';
    end if;
    update public.veyra_inquiry_rate_limits
      set submissions = v_count + 1
      where ip_hash = p_ip_hash;
  end if;

  insert into public.veyra_inquiries(format, name, contact, task)
    values (p_format, nullif(p_name, ''), p_contact, p_task)
    returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.veyra_submit_inquiry(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.veyra_submit_inquiry(text, text, text, text, text) to service_role;

     or char_length(p_format) not between 1 and 100
     or (p_name is not null and char_length(p_name) > 100)
     or char_length(p_contact) not between 3 and 200
     or char_length(p_task) not between 5 and 3000 then
    raise exception 'INVALID_INQUIRY' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_ip_hash, 0));
  select window_started_at, submissions
    into v_window, v_count
    from public.veyra_inquiry_rate_limits
    where ip_hash = p_ip_hash;

  if not found or now() >= v_window + interval '1 hour' then
    insert into public.veyra_inquiry_rate_limits(ip_hash, window_started_at, submissions)
      values (p_ip_hash, now(), 1)
      on conflict (ip_hash) do update
        set window_started_at = excluded.window_started_at, submissions = 1;
  else
    if v_count >= 3 then
      raise exception 'INQUIRY_RATE_LIMITED' using errcode = 'P0001';
    end if;
    update public.veyra_inquiry_rate_limits
      set submissions = v_count + 1
      where ip_hash = p_ip_hash;
  end if;

  insert into public.veyra_inquiries(format, name, contact, task)
    values (p_format, nullif(p_name, ''), p_contact, p_task)
    returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.veyra_submit_inquiry(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.veyra_submit_inquiry(text, text, text, text, text) to service_role;
),
  window_started_at timestamptz not null,
  submissions integer not null check (submissions between 1 and 3)
);

-- Keep expired rate-limit fingerprints from accumulating indefinitely.
create index if not exists veyra_inquiry_rate_limits_window_idx
  on public.veyra_inquiry_rate_limits(window_started_at);

alter table public.veyra_inquiries enable row level security;
alter table public.veyra_inquiry_rate_limits enable row level security;
revoke all on public.veyra_inquiries from public, anon, authenticated;
revoke all on public.veyra_inquiry_rate_limits from public, anon, authenticated;
revoke all on public.veyra_inquiries from service_role;
revoke all on public.veyra_inquiry_rate_limits from service_role;

create or replace function public.veyra_submit_inquiry(
  p_ip_hash text,
  p_format text,
  p_name text,
  p_contact text,
  p_task text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_window timestamptz;
  v_count integer;
  v_id uuid;
begin
  if p_ip_hash !~ '^[a-f0-9]{64}$'
     or char_length(p_format) not between 1 and 100
     or (p_name is not null and char_length(p_name) > 100)
     or char_length(p_contact) not between 3 and 200
     or char_length(p_task) not between 5 and 3000 then
    raise exception 'INVALID_INQUIRY' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_ip_hash, 0));
  select window_started_at, submissions
    into v_window, v_count
    from public.veyra_inquiry_rate_limits
    where ip_hash = p_ip_hash;

  if not found or now() >= v_window + interval '1 hour' then
    insert into public.veyra_inquiry_rate_limits(ip_hash, window_started_at, submissions)
      values (p_ip_hash, now(), 1)
      on conflict (ip_hash) do update
        set window_started_at = excluded.window_started_at, submissions = 1;
  else
    if v_count >= 3 then
      raise exception 'INQUIRY_RATE_LIMITED' using errcode = 'P0001';
    end if;
    update public.veyra_inquiry_rate_limits
      set submissions = v_count + 1
      where ip_hash = p_ip_hash;
  end if;

  insert into public.veyra_inquiries(format, name, contact, task)
    values (p_format, nullif(p_name, ''), p_contact, p_task)
    returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.veyra_submit_inquiry(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.veyra_submit_inquiry(text, text, text, text, text) to service_role;
